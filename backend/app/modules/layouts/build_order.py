"""The order to build a board in (build step 29): worked out from the layout, never stored.

A soldering order, not the design's build order, which is for testing. What decides it is
which holes are still open and what's in the way:

1. Prepare the board: cuts, and a stripboard's or breadboard pattern's bottom links.
2. What lies on the component side: top traces, then top jumpers.
3. Female headers for the socketed modules, then the connectors, then the other parts,
   smallest first: every hole is still open.
4. A perfboard's bottom traces, one net at a time (ground, supplies, then signals), then
   its bottom jumpers over them.
5. Checking the copper, with nothing plugged in.
6. Plugging in the modules and cables, in the design's build order: only its steps with
   something to plug in here.

Stages with nothing to do are left out. Steps are numbered from 1.
"""

from dataclasses import dataclass, field
from enum import StrEnum

from app.modules.designs.nets import NetRole
from app.modules.layouts import board as boards
from app.modules.layouts.board import Board, PartOnBoard
from app.modules.layouts.models import BoardType, JumperSide, Layout, Mount, Trace


class StepKind(StrEnum):
    PREPARE = "prepare"
    TOP_TRACES = "top_traces"
    TOP_JUMPERS = "top_jumpers"
    HEADERS = "headers"
    CONNECTORS = "connectors"
    PARTS = "parts"
    TRACES = "traces"
    BOTTOM_JUMPERS = "bottom_jumpers"
    CHECK = "check"
    PLUG_IN = "plug_in"


@dataclass
class BuildStep:
    number: int
    kind: StepKind
    title: str
    # What to do, in a sentence or two.
    todo: str
    # Its cuts, jumpers or traces, counted ("3 cuts").
    items: list[str] = field(default_factory=list)
    # The parts and connectors to fit (or plug in), by ref.
    parts: list[str] = field(default_factory=list)
    connectors: list[str] = field(default_factory=list)
    # The net a traces step lays; null when its traces carry none, or several (a short).
    net: str | None = None


@dataclass
class BoardSteps:
    steps: list[BuildStep] = field(default_factory=list)
    # The step each thing is soldered in, by id (parts by placement id). A socketed
    # part's is its headers'.
    parts: dict[int, int] = field(default_factory=dict)
    connectors: dict[int, int] = field(default_factory=dict)
    jumpers: dict[int, int] = field(default_factory=dict)
    traces: dict[int, int] = field(default_factory=dict)
    # The step a socketed or off-board part is plugged in at, by placement id.
    plugged: dict[int, int] = field(default_factory=dict)


def _count(n: int, what: str) -> str:
    return f"{n} {what}{'' if n == 1 else 's'}"


def _size(part: PartOnBoard) -> float:
    """The area it covers: small parts go in before the big ones around them."""
    if part.body is None:
        return 0
    strip0, hole0, strip1, hole1 = part.body
    return (strip1 - strip0) * (hole1 - hole0)


def _traces_by_net(board: Board, traces: list[Trace]) -> list[tuple[str | None, list[Trace]]]:
    """Ground first, then supplies, then signals; traces on no one net last."""
    groups: dict[str | None, list[Trace]] = {}
    for t in traces:
        nets, short = board.tint(("trace", t.id))
        groups.setdefault(nets[0] if len(nets) == 1 and not short else None, []).append(t)
    rank = {NetRole.GROUND: 0, NetRole.SUPPLY: 1, NetRole.SIGNAL: 2}

    def key(item):
        net, items = item
        first = min(min(boards.ends(t)) for t in items)
        return (3 if net is None else rank[board.roles[net]], first)

    return sorted(groups.items(), key=key)


def derive(layout: Layout, board: Board | None = None) -> BoardSteps:
    board = board or boards.build(layout)
    out = BoardSteps()

    def add(kind: StepKind, title: str, todo: str, **fields) -> int:
        number = len(out.steps) + 1
        out.steps.append(BuildStep(number=number, kind=kind, title=title, todo=todo, **fields))
        return number

    perfboard = layout.board_type == BoardType.PERFBOARD
    top = [j for j in layout.jumpers if j.side == JumperSide.TOP]
    bottom = [j for j in layout.jumpers if j.side == JumperSide.BOTTOM]

    links = [] if perfboard else bottom
    if layout.cuts or links:
        todo = []
        if layout.cuts:
            todo.append(
                f"Turn the board over and make the {_count(len(layout.cuts), 'cut')} (copper side)."
            )
        if links:
            todo.append("Solder the bottom links on the copper side.")
        n = add(
            StepKind.PREPARE,
            "Prepare the board",
            " ".join(todo),
            items=([_count(len(layout.cuts), "cut")] if layout.cuts else [])
            + ([_count(len(links), "bottom link")] if links else []),
        )
        out.jumpers.update({j.id: n for j in links})

    top_traces = [t for t in layout.traces if t.side == JumperSide.TOP]
    if top_traces:
        n = add(
            StepKind.TOP_TRACES,
            "Top traces",
            "Lay the top traces first (component side), before anything covers their pads: "
            "bridge neighbouring pads with solder, tinned wire along longer runs. Keep the "
            "holes that take a pin open.",
            items=[_count(len(top_traces), "trace")],
        )
        out.traces.update({t.id: n for t in top_traces})
    if top:
        n = add(
            StepKind.TOP_JUMPERS,
            "Top jumpers",
            "Fit and solder the top jumpers, shortest first.",
            items=[_count(len(top), "jumper")],
        )
        out.jumpers.update({j.id: n for j in top})

    socketed = [p for p in board.parts if p.layout_part.mount == Mount.SOCKETED]
    if socketed:
        refs = sorted(p.ref for p in socketed)
        n = add(
            StepKind.HEADERS,
            "Female headers",
            f"Solder the female headers for {', '.join(refs)}. Plug the module in while "
            "soldering to keep them straight, then take it out again.",
            parts=refs,
        )
        out.parts.update({p.layout_part.placement_id: n for p in socketed})

    connectors = [c for c in layout.connectors if boards.connector_cells(c, layout.pitch_mm)]
    if connectors:
        n = add(
            StepKind.CONNECTORS,
            "Connectors",
            "Solder the connectors, pin 1 where marked"
            + (", while their holes are still open." if perfboard else "."),
            connectors=[c.ref for c in connectors],
        )
        out.connectors.update({c.id: n for c in connectors})

    soldered = [p for p in board.parts if p.layout_part.mount != Mount.SOCKETED]
    if soldered:
        soldered.sort(key=lambda p: (round(_size(p), 2), p.ref))
        n = add(
            StepKind.PARTS,
            "Parts",
            "Solder the parts, smallest first. Check which way round polarised ones go.",
            parts=[p.ref for p in soldered],
        )
        out.parts.update({p.layout_part.placement_id: n for p in soldered})

    for net, traces in _traces_by_net(
        board, [t for t in layout.traces if t.side == JumperSide.BOTTOM]
    ):
        n = add(
            StepKind.TRACES,
            f"Traces: {net or 'other'}",
            "On the copper side, bridge neighbouring pads with solder, and solder tinned "
            "wire to every pad along longer runs.",
            items=[_count(len(traces), "trace")],
            net=net,
        )
        out.traces.update({t.id: n for t in traces})
    if perfboard and bottom:
        n = add(
            StepKind.BOTTOM_JUMPERS,
            "Bottom jumpers",
            "Solder the bottom jumpers at their ends only, keeping bare wire off other pads.",
            items=[_count(len(bottom), "jumper")],
        )
        out.jumpers.update({j.id: n for j in bottom})

    if not out.steps:
        return out

    add(
        StepKind.CHECK,
        "Check the copper",
        (
            "Check each trace for breaks and for stray solder between pads"
            if perfboard
            else "Check for solder bridges between strips"
        )
        + ", with nothing plugged in.",
    )

    # What's plugged in, by the design's steps (parts not ordered last): modules in their
    # headers, and off-board parts with the connectors that carry them.
    cables: dict[int, list[str]] = {}
    off_board = {lp.placement_id for lp in board.off_board}
    for c in connectors:
        for placement_id in {p.placement_id for p in c.pins} & off_board:
            cables.setdefault(placement_id, []).append(c.ref)
    plugs = [p.layout_part.placement for p in socketed] + [
        lp.placement for lp in board.off_board if lp.placement_id in cables
    ]
    done: set[str] = set()
    for step in sorted({p.build_step for p in plugs}, key=lambda s: (s is None, s or 0)):
        here = sorted((p for p in plugs if p.build_step == step), key=lambda p: p.ref)
        refs = [
            c.ref
            for c in connectors
            if c.ref not in done and any(c.ref in cables.get(p.id, []) for p in here)
        ]
        done.update(refs)
        n = add(
            StepKind.PLUG_IN,
            "Plug in and test",
            "With the power off, plug in what this step lists. Then power up and test it "
            "before going on.",
            parts=[p.ref for p in here],
            connectors=refs,
        )
        out.plugged.update({p.id: n for p in here})
    return out
