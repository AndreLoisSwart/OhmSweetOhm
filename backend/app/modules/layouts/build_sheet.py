"""The build sheet (build step 19): what to do at the bench, in order, from a layout.

Cuts are listed strip by strip, left to right as seen from the copper side (hole numbers
falling), the way you work along a turned-over board. Jumpers, cuts and connectors are
numbered here, and the printed drawings use the same numbers.
"""

from dataclasses import dataclass, field
from itertools import groupby

from app.core.config import settings
from app.modules.layouts import board as boards
from app.modules.layouts import build_order
from app.modules.layouts import checks as layout_checks
from app.modules.layouts.board import connector_cells, label
from app.modules.layouts.build_order import BuildStep, StepKind
from app.modules.layouts.models import (
    BoardType,
    ConnectorType,
    JumperSide,
    Layout,
    LayoutPart,
    Mount,
)
from app.modules.parts.models import PinKind

# Extra wire per jumper for its two legs through the board (top jumpers).
LEG_ALLOWANCE_MM = 10
CONNECTOR_NAMES = {
    ConnectorType.HEADER_FEMALE: "female header",
    ConnectorType.HEADER_MALE: "male header",
    ConnectorType.JST_XH: "JST-XH",
    ConnectorType.SCREW_508: "screw terminal (5.08 mm)",
}


@dataclass
class SheetCut:
    number: int
    cut_id: int
    at: str  # "C9" or "C9-10"
    between: bool


@dataclass
class SheetJumper:
    number: int
    jumper_id: int
    a: str
    b: str
    side: str
    insulated: bool
    color: str
    holes: float
    mm: float
    # Wire to cut: a top jumper or insulated link also needs its legs.
    cut_mm: float


@dataclass
class SheetTrace:
    number: int
    trace_id: int
    a: str
    b: str
    pads: int
    # "solder bridge" between neighbouring pads, else "tinned wire".
    kind: str
    mm: float
    # bottom, or top (the component side of a double-sided perfboard).
    side: str = "bottom"
    # The net it carries; null when it carries none, or shorts several.
    net: str | None = None


@dataclass
class SheetPart:
    ref: str
    part: str
    at: str | None
    rotation: int
    mount: str
    on_board: bool
    # Kept close to this pin of a part that is off the board too: it's fitted there.
    fit_at: str | None = None


@dataclass
class SheetConnector:
    ref: str
    type: str
    pin_count: int
    at: str | None
    # pin number → what it carries.
    pins: list[str | None]
    # The off-board parts it serves, and whether the cable runs straight (each part's
    # pins in their own order).
    serves: list[str]
    straight: bool


@dataclass
class Sheet:
    title: str
    board: str
    errors: int
    missing: int
    warnings: list[str]
    cuts: list[SheetCut]
    jumpers: list[SheetJumper]
    traces: list[SheetTrace]
    parts: list[SheetPart]
    connectors: list[SheetConnector]
    shopping: list[str]
    steps: list[str] = field(default_factory=list)
    perfboard: bool = False


BOARD_NAMES = {
    BoardType.STRIPBOARD: "Stripboard",
    BoardType.BREADBOARD: "Breadboard-pattern board",
    BoardType.PERFBOARD: "Perfboard",
}


def trace_kind(pads: int) -> str:
    """Neighbouring pads are bridged with solder; longer runs get tinned wire."""
    return "solder bridge" if pads <= 2 else "tinned wire"


def _header_rows(lp) -> list[int]:
    """Pin counts of a socketed part's header rows, from its footprint: its holes
    grouped into columns (or rows, if the part's header runs the other way)."""
    pins = [p for p in lp.placement.part.pins if p.x_mm is not None and p.kind != PinKind.NC]
    xs = {round(p.x_mm, 1) for p in pins}
    ys = {round(p.y_mm, 1) for p in pins}
    key = (lambda p: round(p.x_mm, 1)) if len(xs) <= len(ys) else (lambda p: round(p.y_mm, 1))
    rows: dict[float, int] = {}
    for p in pins:
        rows[key(p)] = rows.get(key(p), 0) + 1
    return sorted(rows.values(), reverse=True)


def _fit_at(lp: LayoutPart, off_board: set[int]) -> str | None:
    link = lp.placement.near
    both_off = link and not lp.on_board and link["placement_id"] in off_board
    return link["pin"] if both_off else None


def _order_of_work(steps: list[BuildStep]) -> list[str]:
    """The board's build steps, with the traces' nets on one line and the plugging in on
    another: the lists below have the detail."""
    out = []
    for kind, group in groupby(steps, key=lambda s: s.kind):
        same = list(group)
        if kind == StepKind.TRACES:
            nets = ", ".join(s.net or "the others" for s in same)
            out.append(
                "Turn the board over and lay the bottom traces, finishing one net before the "
                f"next: {nets}. Bridge neighbouring pads with solder, and solder tinned wire to "
                "every pad along longer runs."
            )
        elif kind == StepKind.PLUG_IN:
            plugs = "; ".join(
                ", ".join(s.parts) + (f" ({', '.join(s.connectors)})" if s.connectors else "")
                for s in same
            )
            out.append(f"Plug in with the power off, testing each step before the next: {plugs}")
        elif kind == StepKind.PARTS:
            out.append(f"{same[0].todo} In order: {', '.join(same[0].parts)}")
        else:
            out.append(same[0].todo)
    return out


def build(layout: Layout) -> Sheet:
    board = boards.build(layout)
    checked = layout_checks.check(board)
    pitch = layout.pitch_mm
    order = build_order.derive(layout, board)
    net_at = {step.number: step.net for step in order.steps}

    cuts = sorted(layout.cuts, key=lambda c: (c.strip, -c.hole, c.between))
    sheet_cuts = [
        SheetCut(
            n,
            c.id,
            f"{label((c.strip, c.hole))}-{c.hole + 1}" if c.between else label((c.strip, c.hole)),
            c.between,
        )
        for n, c in enumerate(cuts, start=1)
    ]

    jumpers = []
    for n, j in enumerate(layout.jumpers, start=1):
        holes = boards.jumper_length(j)
        mm = holes * pitch
        legs = j.side == JumperSide.TOP or j.insulated
        jumpers.append(
            SheetJumper(
                number=n,
                jumper_id=j.id,
                a=label((j.a_strip, j.a_hole)),
                b=label((j.b_strip, j.b_hole)),
                side=j.side.value,
                insulated=j.insulated,
                color=board.jumper_color(j)[0].value,
                holes=round(holes, 1),
                mm=round(mm, 1),
                cut_mm=round(mm + (LEG_ALLOWANCE_MM if legs else 0)),
            )
        )

    traces = []
    # Numbered in the order they're laid: net by net.
    laid = sorted(layout.traces, key=lambda t: (order.traces[t.id], t.id))
    for n, t in enumerate(laid, start=1):
        pads = len(boards.trace_path(t))
        traces.append(
            SheetTrace(
                number=n,
                trace_id=t.id,
                a=label((t.a_strip, t.a_hole)),
                b=label((t.b_strip, t.b_hole)),
                pads=pads,
                kind=trace_kind(pads),
                mm=round((pads - 1) * pitch, 1),
                side=t.side.value,
                net=net_at[order.traces[t.id]],
            )
        )

    # In the order they're fitted: soldered parts, modules and headers, then cables.
    fitted: dict[str, int] = {}
    for step in order.steps:
        for ref in step.parts:
            fitted.setdefault(ref, len(fitted))
    off_board = {lp.placement_id for lp in layout.parts if not lp.on_board}
    parts = [
        SheetPart(
            ref=lp.placement.ref,
            part=lp.placement.part.name,
            at=label((lp.strip, lp.hole)) if lp.on_board and lp.strip is not None else None,
            rotation=lp.rotation,
            mount=lp.mount.value,
            on_board=lp.on_board,
            fit_at=_fit_at(lp, off_board),
        )
        for lp in sorted(
            layout.parts,
            key=lambda p: (
                not p.on_board,
                fitted.get(p.placement.ref, len(fitted)),
                p.placement.ref,
            ),
        )
    ]

    connectors = []
    for c in layout.connectors:
        by_index = {p.index: p for p in c.pins}
        carried = []
        serves: list[str] = []
        straight = True
        last: dict[str, int] = {}
        for i in range(1, c.pin_count + 1):
            p = by_index.get(i)
            if p is None or p.placement is None or p.pin is None:
                carried.append(None)
                continue
            carried.append(f"{p.placement.ref}.{p.pin.name}")
            ref = p.placement.ref
            if ref not in serves:
                serves.append(ref)
            place = [x.id for x in p.placement.part.pins].index(p.pin.id)
            if ref in last and place < last[ref]:
                straight = False
            last[ref] = place
        connectors.append(
            SheetConnector(
                ref=c.ref,
                type=CONNECTOR_NAMES[c.type],
                pin_count=c.pin_count,
                at=label((c.strip, c.hole)) if connector_cells(c, pitch) else None,
                pins=carried,
                serves=serves,
                straight=straight,
            )
        )

    # What to have ready: the board, sockets, connectors and wire.
    perfboard = layout.board_type == BoardType.PERFBOARD
    kind = BOARD_NAMES[layout.board_type]
    shelf = ""
    if settings.shelf_help and layout.shelf_item_id:
        shelf = f" (Shelf-help item {layout.shelf_item_id})"
    shopping = [f"{kind}, {layout.strips} × {layout.holes} holes, {pitch:g} mm pitch{shelf}"]
    headers: dict[int, int] = {}
    for lp in layout.parts:
        if lp.on_board and lp.mount == Mount.SOCKETED:
            for count in _header_rows(lp):
                headers[count] = headers.get(count, 0) + 1
    for count, n in sorted(headers.items(), reverse=True):
        shopping.append(f"{n} × {count}-pin female header (sockets)")
    by_type: dict[tuple[str, int], list[str]] = {}
    for c in layout.connectors:
        by_type.setdefault((CONNECTOR_NAMES[c.type], c.pin_count), []).append(c.ref)
    for (name, count), refs in sorted(by_type.items()):
        shopping.append(f"{len(refs)} × {count}-pin {name} ({', '.join(refs)})")
    insulated = sum(j.cut_mm for j in jumpers if j.side == "top" or j.insulated)
    bare = sum(j.cut_mm for j in jumpers if j.side == "bottom" and not j.insulated)
    if insulated:
        shopping.append(f"About {insulated / 10:.0f} cm of insulated hook-up wire for jumpers")
    bare += sum(t.mm + LEG_ALLOWANCE_MM for t in traces if t.kind == "tinned wire")
    if bare:
        what = "traces and bottom jumpers" if perfboard else "bottom links"
        shopping.append(f"About {bare / 10:.0f} cm of bare tinned wire for {what}")

    steps = _order_of_work(order.steps)

    errors = sum(1 for r in checked.results if r.severity.value == "error")
    warnings = [r.message for r in checked.results if r.severity.value == "error"][:5]
    return Sheet(
        title=f"{layout.design.name}: {layout.name}",
        board=shopping[0],
        errors=errors,
        missing=len(checked.links),
        warnings=warnings,
        cuts=sheet_cuts,
        jumpers=jumpers,
        traces=traces,
        parts=parts,
        connectors=connectors,
        shopping=shopping,
        steps=steps,
        perfboard=perfboard,
    )


def as_text(sheet: Sheet) -> str:
    """The sheet as plain text (Markdown), for Claude to walk through or save."""
    out = [f"# Build sheet: {sheet.title}", "", sheet.board, ""]
    if sheet.errors or sheet.missing:
        out += [
            f"**Not finished:** {sheet.errors} error(s), {sheet.missing} connection(s) still "
            "missing. Fix the layout before building.",
            "",
        ]
    out += ["## Order of work", *[f"{i}. {s}" for i, s in enumerate(sheet.steps, 1)], ""]
    if sheet.cuts:
        out += ["## Cuts (copper side, strip by strip)"]
        out += [
            f"- [ ] {c.number}. {c.at}{' (between holes)' if c.between else ''}" for c in sheet.cuts
        ]
        out.append("")
    if sheet.jumpers:
        out += ["## Jumpers"]
        out += [
            f"- [ ] {j.number}. {j.a} → {j.b}, "
            + j.side
            + (" insulated" if j.insulated and j.side == "bottom" else "")
            + f", {j.color}, {j.holes:g} holes ({j.mm:g} mm), cut {j.cut_mm:g} mm"
            for j in sheet.jumpers
        ]
        out.append("")
    if sheet.traces:
        sides = {t.side for t in sheet.traces}
        out += ["## Traces" + (" (copper side)" if sides == {"bottom"} else "")]
        out += [
            f"- [ ] T{t.number}. {t.a} → {t.b}, "
            + (f"{t.side}, " if sides != {"bottom"} else "")
            + f"{t.pads} pads, {t.kind}"
            + (f" ({t.mm:g} mm)" if t.kind == "tinned wire" else "")
            + (f", {t.net}" if t.net else "")
            for t in sheet.traces
        ]
        out.append("")
    out += ["## Parts"]
    out += [
        "- [ ] "
        + f"{p.ref} ({p.part}): "
        + (
            f"pin 1 at {p.at}, turned {p.rotation}°, {p.mount}"
            if p.on_board
            else f"off the board, fit at the module by {p.fit_at}"
            if p.fit_at
            else "off the board"
        )
        for p in sheet.parts
    ]
    out.append("")
    if sheet.connectors:
        out += ["## Connectors and cables"]
        for c in sheet.connectors:
            pins = ", ".join(f"{i} {p or '—'}" for i, p in enumerate(c.pins, 1))
            cable = "straight" if c.straight else "crossed: check the order"
            out.append(
                f"- [ ] {c.ref}: {c.pin_count}-pin {c.type}"
                + (f", pin 1 at {c.at}" if c.at else "")
                + f" → {', '.join(c.serves) or 'nothing'}: {pins} ({cable})"
            )
        out.append("")
    out += ["## To have ready", *[f"- {s}" for s in sheet.shopping]]
    return "\n".join(out) + "\n"
