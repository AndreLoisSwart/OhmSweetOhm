"""Layout checks (build step 15): the board compared with the design's nets, and the
physical rules. Computed whenever read, never stored. docs/future-enhancements.md has
the list, under Protoboard layouts.
"""

import math
from dataclasses import dataclass, field
from itertools import combinations

from app.modules.checks.schemas import Severity
from app.modules.layouts.board import (
    CONNECTOR_PITCH_MM,
    Board,
    Cell,
    box_covers,
    box_crossing,
    boxes_overlap,
    connector_body,
    connector_cells,
    connector_keep_clear,
    connector_step,
    ends,
    footprint_sig,
    is_bare_bottom,
    is_diagonal,
    jumper_length,
    jumper_path,
    label,
    pads_under,
    socket_strips,
    strip_label,
    trace_path,
)
from app.modules.layouts.models import BoardType, JumperSide, Mount


@dataclass
class Result:
    id: str
    severity: Severity
    message: str
    pins: list[str] = field(default_factory=list)
    holes: list[str] = field(default_factory=list)
    net: str | None = None


@dataclass
class Link:
    """A connection the design needs that the board doesn't make yet (the ratsnest)."""

    net: str
    a: str
    a_hole: Cell
    b: str
    b_hole: Cell


@dataclass
class Summary:
    on_board: int = 0
    off_board: int = 0
    not_placed: int = 0
    missing: int = 0
    cuts: int = 0
    jumpers: int = 0
    jumper_length: float = 0
    traces: int = 0
    # The holes used, as the strips and holes of their bounding box.
    area_strips: int = 0
    area_holes: int = 0


@dataclass
class Checked:
    results: list[Result]
    links: list[Link]
    summary: Summary


def _users(board: Board) -> dict[Cell, list[tuple[str, str]]]:
    """What goes through each hole: pins, connector pins and top jumper ends, as
    (kind, name) with kind pin, connector or jumper."""
    users: dict[Cell, list[tuple[str, str]]] = {}
    for part in board.parts:
        for pin in part.pins:
            users.setdefault(pin.cell, []).append(("pin", pin.key))
    for connector in board.layout.connectors:
        for i, cell in enumerate(connector_cells(connector, board.layout.pitch_mm), start=1):
            users.setdefault(cell, []).append(("connector", f"{connector.ref} pin {i}"))
    for n, jumper in enumerate(board.layout.jumpers, start=1):
        if jumper.side == JumperSide.TOP:
            for cell in ((jumper.a_strip, jumper.a_hole), (jumper.b_strip, jumper.b_hole)):
                users.setdefault(cell, []).append(("jumper", f"jumper {n}"))
    return users


def _footprints(board: Board) -> list[Result]:
    out = []
    for part in board.parts:
        if part.missing:
            out.append(
                Result(
                    "no_footprint",
                    Severity.ERROR,
                    f"{part.ref} is on the board, but its part has no hole for "
                    f"{', '.join(part.missing)}: give it a footprint, or take it off the board",
                    pins=[f"{part.ref}.{name}" for name in part.missing],
                )
            )
        if part.off_grid:
            out.append(
                Result(
                    "off_grid",
                    Severity.ERROR,
                    f"{part.ref}'s holes for {', '.join(part.off_grid)} aren't on this board's "
                    f"{board.layout.pitch_mm:g} mm grid, so it can't sit on it as it is",
                    pins=[f"{part.ref}.{name}" for name in part.off_grid],
                )
            )
        if part.layout_part.footprint_sig != footprint_sig(part.layout_part.placement.part):
            out.append(
                Result(
                    "layout_out_of_date",
                    Severity.WARNING,
                    f"{part.ref}'s footprint changed after it was placed: check where its pins "
                    "land, then move it to confirm",
                )
            )
    return out


def _physical(board: Board, users: dict[Cell, list[tuple[str, str]]]) -> list[Result]:
    out = []
    edge = sorted(cell for cell in users if not board.inside(cell))
    edge += sorted(
        cell
        for j in board.layout.jumpers
        for cell in ((j.a_strip, j.a_hole), (j.b_strip, j.b_hole))
        if j.side == JumperSide.BOTTOM and not board.inside(cell)
    )
    edge += sorted(cell for t in board.layout.traces for cell in ends(t) if not board.inside(cell))
    if edge:
        names = sorted({name for cell in edge for _, name in users.get(cell, [])})
        out.append(
            Result(
                "layout_off_edge",
                Severity.ERROR,
                f"Off the edge of the board: {', '.join(names) or 'a jumper'}",
                holes=[label(c) for c in edge],
            )
        )
    for cell, here in sorted(users.items()):
        if len(here) < 2 or not board.inside(cell):
            continue
        names = [name for _, name in here]
        jumper = any(kind == "jumper" for kind, _ in here)
        out.append(
            Result(
                "jumper_hole_taken" if jumper else "layout_overlap",
                Severity.ERROR,
                f"{' and '.join(names)} need the same hole, {label(cell)}",
                pins=[name for kind, name in here if kind == "pin"],
                holes=[label(cell)],
            )
        )
    for cell in sorted(board.cut_holes):
        if cell in users:
            names = [name for _, name in users[cell]]
            out.append(
                Result(
                    "cut_under_pin",
                    Severity.ERROR,
                    f"The cut at {label(cell)} is under {', '.join(names)}: it would leave it "
                    "unconnected. Cut beside it instead",
                    pins=[name for kind, name in users[cell] if kind == "pin"],
                    holes=[label(cell)],
                )
            )
    # Holes under a soldered part's body are blocked on top.
    for part in board.parts:
        if part.layout_part.mount != Mount.SOLDERED or part.body is None:
            continue
        own = {pin.key for pin in part.pins}
        blocked = sorted(
            (cell, name)
            for cell, here in users.items()
            if part.covers(cell)
            for _, name in here
            if name not in own
        )
        if blocked:
            out.append(
                Result(
                    "under_body",
                    Severity.ERROR,
                    f"Under {part.ref}, which is soldered flat: "
                    f"{', '.join(f'{name} at {label(cell)}' for cell, name in blocked)}. "
                    "Move them, or socket it",
                    pins=[name for _, name in blocked if "." in name],
                    holes=[label(cell) for cell, _ in blocked],
                )
            )
    # Two bodies in the same space, unless one is raised in sockets over the other.
    for a, b in combinations(board.parts, 2):
        if a.body is None or b.body is None:
            continue
        raised = {a.layout_part.mount, b.layout_part.mount} == {Mount.SOCKETED, Mount.SOLDERED}
        if raised:
            continue
        if boxes_overlap(a.body, b.body):
            out.append(
                Result(
                    "layout_overlap",
                    Severity.ERROR,
                    f"{a.ref} and {b.ref} take up the same space on the board",
                )
            )
    straight = (
        "along a row or down a column"
        if board.layout.board_type == BoardType.PERFBOARD
        else "along or across the strips"
    )
    for n, jumper in enumerate(board.layout.jumpers, start=1):
        if is_diagonal(jumper):
            a, b = (jumper.a_strip, jumper.a_hole), (jumper.b_strip, jumper.b_hole)
            out.append(
                Result(
                    "diagonal_jumper",
                    Severity.NOTE,
                    f"Jumper {n} ({label(a)} → {label(b)}) runs diagonally: straight "
                    f"{straight} is tidier and easier to check",
                    holes=[label(a), label(b)],
                )
            )
    out += _connector_space(board, users)
    out += _bare_links(board)
    out += _top_jumpers(board)
    out += _top_traces(board)
    return out


def _top_jumpers(board: Board) -> list[Result]:
    """A top jumper can't run through what stands flat on the board: a socketed part's
    header strips or a connector's housing. Between a part's header strips is fine (it's
    soldered before the part is plugged in), and so is over a low soldered part. An end
    in a pin's hole or under a housing is `jumper_hole_taken` or `under_connector`."""
    out = []
    pitch = board.layout.pitch_mm
    taken = {pin.cell for part in board.parts for pin in part.pins}
    walls = [
        (f"{part.ref}'s socket", strip, taken)
        for part in board.parts
        for strip in socket_strips(part, pitch)
    ]
    walls += [
        (f"{c.ref}'s housing", body, None)
        for c in board.layout.connectors
        if (body := connector_body(c, pitch))
    ]
    for n, jumper in enumerate(board.layout.jumpers, start=1):
        if jumper.side != JumperSide.TOP:
            continue
        a, b = ends(jumper)
        blocked: dict[str, set[Cell]] = {}
        for name, box, pins in walls:
            middle = box_crossing(box, a, b)
            if middle is None:
                continue
            if any(box_covers(box, end) and (pins is None or end in pins) for end in (a, b)):
                continue
            cells = {c for c in jumper_path(jumper) if box_covers(box, c)}
            # Diagonal, or between holes: the hole nearest to where it runs through.
            blocked.setdefault(name, set()).update(cells or {(round(middle[0]), round(middle[1]))})
        if blocked:
            where = " and ".join(
                f"{name} at {', '.join(label(c) for c in sorted(cells))}"
                for name, cells in sorted(blocked.items())
            )
            out.append(
                Result(
                    "top_jumper_blocked",
                    Severity.ERROR,
                    f"Jumper {n} ({label(a)} → {label(b)}) runs through {where}, flat on the "
                    "board there. Put it on the bottom, insulated, or route round",
                    holes=[label(c) for c in sorted(set().union(*blocked.values()))],
                )
            )
    return out


def _top_traces(board: Board) -> list[Result]:
    """A double-sided perfboard's top traces are soldered on the component side, so they
    can't run where something sits flat on the board: under a soldered part's body, under
    a connector's housing, or on a socketed part's pin holes (its header covers them).
    A soldered part's own pin holes are fine, as for `under_body`: the joint is there."""
    out = []
    pitch = board.layout.pitch_mm
    housings = [
        (c.ref, body) for c in board.layout.connectors if (body := connector_body(c, pitch))
    ]
    for trace in board.layout.traces:
        if trace.side != JumperSide.TOP:
            continue
        blocked: dict[str, list[Cell]] = {}
        for cell in trace_path(trace):
            if not board.inside(cell):
                continue
            for part in board.parts:
                own = any(pin.cell == cell for pin in part.pins)
                if part.layout_part.mount == Mount.SOLDERED and part.covers(cell) and not own:
                    blocked.setdefault(part.ref, []).append(cell)
                elif part.layout_part.mount == Mount.SOCKETED and own:
                    blocked.setdefault(f"{part.ref}'s socket", []).append(cell)
            for ref, body in housings:
                if box_covers(body, cell):
                    blocked.setdefault(ref, []).append(cell)
        if blocked:
            a, b = ends(trace)
            out.append(
                Result(
                    "top_trace_blocked",
                    Severity.ERROR,
                    f"The top trace {label(a)} → {label(b)} runs under "
                    f"{' and '.join(sorted(blocked))}, flat on the board there. "
                    "Put it on the bottom, or route round",
                    holes=sorted({label(c) for cells in blocked.values() for c in cells}),
                )
            )
    return out


def _connector_space(board: Board, users: dict[Cell, list[tuple[str, str]]]) -> list[Result]:
    """Connector housings: nothing else may sit in or under one, and a screw terminal's
    wires need room in front of it."""
    out = []
    pitch = board.layout.pitch_mm
    housed = [(c, body) for c in board.layout.connectors if (body := connector_body(c, pitch))]

    def holes_in(box) -> list[str]:
        return [
            label((s, h))
            for s in range(1, board.layout.strips + 1)
            for h in range(1, board.layout.holes + 1)
            if box_covers(box, (s, h))
        ]

    for c, body in housed:
        own = {f"{c.ref} pin {i}" for i in range(1, c.pin_count + 1)}
        blocked = sorted(
            (cell, name)
            for cell, here in users.items()
            if box_covers(body, cell)
            for _, name in here
            if name not in own
        )
        if blocked:
            out.append(
                Result(
                    "under_connector",
                    Severity.ERROR,
                    f"Under {c.ref}'s housing: "
                    f"{', '.join(f'{name} at {label(cell)}' for cell, name in blocked)}. "
                    f"Move them, or {c.ref}",
                    pins=[name for _, name in blocked if "." in name],
                    holes=[label(cell) for cell, _ in blocked],
                )
            )
    for (a, a_body), (b, b_body) in combinations(housed, 2):
        if boxes_overlap(a_body, b_body):
            out.append(
                Result(
                    "layout_overlap",
                    Severity.ERROR,
                    f"{a.ref} and {b.ref} take up the same space on the board: their housings "
                    "need a free hole between them",
                    holes=[label((a.strip, a.hole)), label((b.strip, b.hole))],
                )
            )
    for c, body in housed:
        for part in board.parts:
            if part.body is not None and boxes_overlap(body, part.body):
                out.append(
                    Result(
                        "layout_overlap",
                        Severity.ERROR,
                        f"{c.ref} and {part.ref} take up the same space on the board",
                        holes=[label((c.strip, c.hole))],
                    )
                )
    for c, _ in housed:
        zone = connector_keep_clear(c, pitch)
        if zone is None:
            continue
        in_way = [
            other.ref
            for other, other_body in housed
            if other is not c and boxes_overlap(zone, other_body)
        ]
        in_way += [p.ref for p in board.parts if p.body is not None and boxes_overlap(zone, p.body)]
        in_way += sorted(
            {name for cell, here in users.items() if box_covers(zone, cell) for _, name in here}
        )
        if in_way:
            out.append(
                Result(
                    "connector_keep_clear",
                    Severity.WARNING,
                    f"{c.ref}'s wires go in on its front, where {', '.join(in_way)} "
                    f"{'is' if len(in_way) == 1 else 'are'} in the way. Turn it to face the "
                    "board's edge, or leave room",
                    holes=holes_in(zone),
                )
            )
    return out


def _bare_links(board: Board) -> list[Result]:
    """Bare bottom wire lying on copper it isn't counted as joining: on a perfboard,
    pads between a jumper's ends; on a stripboard, strips a diagonal link crosses."""
    out = []
    layout = board.layout
    for n, jumper in enumerate(layout.jumpers, start=1):
        if not is_bare_bottom(jumper):
            continue
        a, b = ends(jumper)
        name = f"The bare link {label(a)} → {label(b)} (jumper {n})"
        if layout.board_type == BoardType.PERFBOARD:
            pads = pads_under(a, b, layout.strips, layout.holes)
            if not pads:
                continue
            listed = ", ".join(label(c) for c in pads)
            message = (
                f"{name} passes over {listed}: insulate it, or make it a trace if "
                f"{'that pad' if len(pads) == 1 else 'those pads'} should join"
            )
        elif layout.board_type == BoardType.STRIPBOARD and is_diagonal(jumper):
            lo, hi = sorted((a[0], b[0]))
            if hi - lo < 2:
                continue
            pads = []
            crossed = [strip_label(s) for s in range(lo + 1, hi)]
            message = (
                f"{name} crosses strip{'s' if len(crossed) > 1 else ''} "
                f"{', '.join(crossed)} between its ends and touches their copper: "
                "insulate it, or run it straight"
            )
        else:
            continue
        out.append(
            Result(
                "bare_link_over_pad",
                Severity.WARNING,
                message,
                holes=[label(a), label(b), *(label(c) for c in pads)],
            )
        )
    return out


def _keep_close(board: Board) -> list[Result]:
    """Parts further from the pin they belong near than asked (docs/data-model.md, Keep
    close). Measured in a straight line to the part's pin on that pin's net, else its
    nearest pin; an off-board part's pin is where its connector brings it."""
    out = []
    on_board = {part.layout_part.placement_id: part for part in board.parts}
    off_board = {lp.placement_id for lp in board.off_board}
    for placement in board.design.placements:
        if (link := placement.near) is None:
            continue
        key, limit = link["pin"], link["holes"]
        if placement.id in off_board and link["placement_id"] in on_board:
            out.append(
                Result(
                    "too_far",
                    Severity.WARNING,
                    f"{placement.ref} belongs within {limit} holes of {key}, but it's off "
                    "the board: place it beside that pin",
                    pins=[key],
                )
            )
            continue
        part, host = on_board.get(placement.id), board.present.get(key)
        if part is None or host is None or not part.pins:
            continue
        net = board.net_of.get(key)
        same = [p for p in part.pins if net is not None and board.net_of.get(p.key) == net]
        pin = min(same or part.pins, key=lambda p: math.dist(p.cell, host))
        far = math.dist(pin.cell, host)
        if far > limit + 0.01:
            out.append(
                Result(
                    "too_far",
                    Severity.WARNING,
                    f"{pin.key} is {far:.1f} holes from {key}, and belongs within {limit}: "
                    f"move {placement.ref} closer",
                    pins=[pin.key, key],
                    holes=[label(pin.cell), label(host)],
                )
            )
    return out


def _mains(board: Board) -> list[Result]:
    """Mains on the board: an AC pin above 50 V (or with no voltage) soldered in or on a
    connector, or anything else on such a pin's net, e.g. a relay's contacts. One result
    per net. Copper this close together isn't made for it."""
    mains = {
        f"{p.ref}.{pin.name}"
        for p in board.design.placements
        for pin in p.part.pins
        if pin.is_mains
    }
    nets = {board.net_of[key] for key in mains}
    here: dict[str, list[str]] = {}
    for key in board.present:
        if board.net_of[key] in nets:
            here.setdefault(board.net_of[key], []).append(key)
    return [
        Result(
            "mains_on_board",
            Severity.ERROR,
            f"{', '.join(sorted(keys))}: mains on this board. Its holes and copper are too "
            "close together for that. Keep mains off the board, in a closed, certified supply",
            pins=sorted(keys),
            holes=sorted({label(board.present[k]) for k in keys}),
            net=name if name in board.nets else None,
        )
        for name, keys in sorted(here.items())
    ]


def _connectors(board: Board) -> list[Result]:
    out = []
    for connector in board.layout.connectors:
        if connector_step(connector, board.layout.pitch_mm) is None:
            out.append(
                Result(
                    "connector_off_grid",
                    Severity.ERROR,
                    f"{connector.ref}'s pins are {CONNECTOR_PITCH_MM[connector.type]:g} mm apart, "
                    f"which doesn't fit this board's {board.layout.pitch_mm:g} mm holes",
                )
            )
        if connector.strip is None:
            out.append(
                Result(
                    "connector_not_placed",
                    Severity.WARNING,
                    f"{connector.ref} isn't on the board yet",
                )
            )
        carried = {p.index for p in connector.pins if p.placement is not None and p.pin is not None}
        empty = [i for i in range(1, connector.pin_count + 1) if i not in carried]
        if empty:
            out.append(
                Result(
                    "unassigned_connector_pin",
                    Severity.WARNING,
                    f"{connector.ref} pin {', '.join(map(str, empty))} "
                    f"{'carries' if len(empty) == 1 else 'carry'} nothing",
                )
            )
    return out


def _nearest(board: Board, a: list[str], b: list[str]) -> tuple[str, str, float]:
    best = None
    for x in a:
        for y in b:
            (s1, h1), (s2, h2) = board.present[x], board.present[y]
            distance = abs(s1 - s2) + abs(h1 - h2)
            if best is None or distance < best[2]:
                best = (x, y, distance)
    return best


def _connections(board: Board) -> tuple[list[Result], list[Link]]:
    out: list[Result] = []
    links: list[Link] = []
    on_board = {part.layout_part.placement_id for part in board.parts}
    off_board = {lp.placement_id: lp for lp in board.off_board}
    by_ref = {p.ref: p for p in board.design.placements}
    unconnected: dict[str, list[str]] = {}

    for name, keys in board.nets.items():
        here = [k for k in keys if k in board.present]
        # Off-board pins need a connector when their net reaches the board.
        # (A connector pin standing in for a pin on the board isn't a placement's pin.)
        reaches = any(
            (p := by_ref.get(k.split(".")[0])) is not None and p.id in on_board for k in keys
        ) or bool(here)
        for key in keys:
            placement = by_ref.get(key.split(".")[0])
            if placement is None:
                continue
            if key not in board.present and placement.id in off_board and reaches:
                unconnected.setdefault(placement.ref, []).append(key)
        groups: dict[object, list[str]] = {}
        for key in here:
            groups.setdefault(board.node(key), []).append(key)
        if len(groups) < 2:
            continue
        # Join the pieces nearest first (a minimum spanning tree), for the ratsnest.
        pieces = list(groups.values())
        joined = [pieces.pop(0)]
        while pieces:
            best = None
            for i, piece in enumerate(pieces):
                for done in joined:
                    a, b, distance = _nearest(board, done, piece)
                    if best is None or distance < best[3]:
                        best = (i, a, b, distance)
            i, a, b, _ = best
            links.append(Link(name, a, board.present[a], b, board.present[b]))
            joined.append(pieces.pop(i))
        missing = [link for link in links if link.net == name]
        out.append(
            Result(
                "layout_missing",
                Severity.ERROR,
                f"{name} isn't joined on the board: "
                + "; ".join(
                    f"{link.a} ({label(link.a_hole)}) to {link.b} ({label(link.b_hole)})"
                    for link in missing
                ),
                pins=sorted(here),
                holes=sorted({label(board.present[k]) for k in here}),
                net=name,
            )
        )
    for ref, keys in sorted(unconnected.items()):
        # In the part's own pin order, so a connector made from them has a straight cable.
        order = {f"{ref}.{pin.name}": i for i, pin in enumerate(by_ref[ref].part.pins)}
        keys.sort(key=lambda k: order.get(k, 0))
        out.append(
            Result(
                "off_board_unconnected",
                Severity.WARNING,
                f"{ref} is off the board: {', '.join(keys)} need a connector pin",
                pins=keys,
            )
        )
    return out, links


def _shorts(board: Board, users: dict[Cell, list[tuple[str, str]]]) -> list[Result]:
    out = []
    by_node: dict[object, list[str]] = {}
    for key in board.present:
        by_node.setdefault(board.node(key), []).append(key)
    for keys in by_node.values():
        nets: dict[str, list[str]] = {}
        for key in sorted(keys):
            nets.setdefault(board.net_of.get(key, key), []).append(key)
        if len(nets) < 2:
            continue
        named = [n if n in board.nets else "not wired in the design" for n in nets]
        hint = _cut_hint(board, nets, users)
        out.append(
            Result(
                "layout_short",
                Severity.ERROR,
                "Joined on the board but not in the design: "
                + "; ".join(f"{n} ({', '.join(nets[k])})" for n, k in zip(named, nets, strict=True))
                + (f". {hint}" if hint else ""),
                pins=sorted(keys),
                holes=sorted({label(board.present[k]) for k in keys}),
            )
        )
    return out


def _cut_hint(board: Board, nets: dict[str, list[str]], users) -> str:
    """Where to cut, when two nets share one stretch of a strip."""
    if board.layout.board_type == BoardType.PERFBOARD:
        return _trace_hint(board, nets)
    if board.layout.board_type != BoardType.STRIPBOARD:
        return ""
    on_strip: dict[int, list[tuple[int, str]]] = {}
    for net, keys in nets.items():
        for key in keys:
            strip, hole = board.present[key]
            on_strip.setdefault(strip, []).append((hole, net))
    hints = []
    for strip, items in sorted(on_strip.items()):
        items.sort()
        for (h1, n1), (h2, n2) in zip(items, items[1:], strict=False):
            if n1 == n2:
                continue
            free = [h for h in range(h1 + 1, h2) if (strip, h) not in users]
            if free:
                hints.append(f"cut at {label((strip, free[len(free) // 2]))}")
            else:
                hints.append(f"cut between {label((strip, h1))} and {label((strip, h2))}")
    return ("Try: " + ", ".join(dict.fromkeys(hints))) if hints else ""


def _trace_hint(board: Board, nets: dict[str, list[str]]) -> str:
    """On a perfboard: the traces and jumpers carrying the short."""
    key = next(iter(nets.values()))[0]
    node = board.node(key)
    names = [
        f"trace {label(a)} → {label(b)}"
        for t in board.layout.traces
        if board.node(("trace", t.id)) == node
        for a, b in [ends(t)]
    ]
    names += [
        f"jumper {n} ({label(a)} → {label(b)})"
        for n, j in enumerate(board.layout.jumpers, start=1)
        if board.node(("jumper", j.id)) == node
        for a, b in [ends(j)]
    ]
    if not names:
        return ""
    return f"It runs through {', '.join(names)}: move or shorten the one that crosses the other net"


def _summary(board: Board, users, links: list[Link]) -> Summary:
    used = [c for c in users if board.inside(c)]
    for j in board.layout.jumpers:
        used += [(j.a_strip, j.a_hole), (j.b_strip, j.b_hole)]
    for t in board.layout.traces:
        used += [c for c in trace_path(t) if board.inside(c)]
    summary = Summary(
        on_board=len(board.parts),
        off_board=len(board.off_board),
        not_placed=len(board.not_placed),
        missing=len(links),
        cuts=len(board.layout.cuts),
        jumpers=len(board.layout.jumpers),
        jumper_length=round(sum(jumper_length(j) for j in board.layout.jumpers), 1),
        traces=len(board.layout.traces),
    )
    if used:
        strips = [c[0] for c in used]
        holes = [c[1] for c in used]
        summary.area_strips = max(strips) - min(strips) + 1
        summary.area_holes = max(holes) - min(holes) + 1
    return summary


ORDER = {Severity.ERROR: 0, Severity.WARNING: 1, Severity.NOTE: 2}


def check(board: Board) -> Checked:
    users = _users(board)
    connections, links = _connections(board)
    results = [
        *_mains(board),
        *_footprints(board),
        *_physical(board, users),
        *connections,
        *_shorts(board, users),
        *_connectors(board),
        *_keep_close(board),
    ]
    results.sort(key=lambda r: ORDER[r.severity])
    return Checked(results, links, _summary(board, users, links))
