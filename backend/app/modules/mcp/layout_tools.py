"""Claude's protoboard layout tools (build step 18).

The same service functions as the board canvas, so every rule applies. Positions are
the board's labels (`C14`, and `C9-10` for a cut between two holes). Every change
saves a layout revision first, with a summary of it, so the user can undo it from
History. Layouts themselves aren't deleted here.
"""

from collections.abc import Callable

from pydantic import BaseModel

from app.core.errors import ConflictError, NotFoundError
from app.modules.checks.schemas import CheckSummary, Severity
from app.modules.designs import service as designs
from app.modules.designs.models import WireColor
from app.modules.designs.schemas import PinRef, Rotation
from app.modules.layouts import board as boards
from app.modules.layouts import build_order, picture
from app.modules.layouts import checks as layout_checks
from app.modules.layouts import revisions as layout_revisions
from app.modules.layouts import service as layouts
from app.modules.layouts.models import (
    BoardType,
    ConnectorType,
    JumperSide,
    Layout,
    Mount,
)
from app.modules.layouts.schemas import (
    BuildSheetOut,
    BuildStepOut,
    ConnectorIn,
    ConnectorUpdate,
    JumperIn,
    JumperUpdate,
    LayoutCreate,
    LayoutRevisionOut,
    LayoutStats,
    LayoutUpdate,
    PartPlace,
    TraceIn,
)
from app.modules.parts.models import Author

# --- What Claude sees ---


class BoardPartView(BaseModel):
    ref: str
    part: str
    on_board: bool
    # The footprint's origin (usually pin 1), e.g. C5; null off the board.
    at: str | None
    rotation: int
    mount: Mount
    # Each pin's hole, by pin name.
    pins: dict[str, str]


class NotPlacedView(BaseModel):
    ref: str
    part: str
    # Only a part with a footprint for every pin can go on the board.
    has_footprint: bool


class JumperView(BaseModel):
    a: str
    b: str
    side: JumperSide
    insulated: bool
    color: WireColor
    length: float
    # Its build step (see LayoutView.build_steps).
    step: int | None = None


class TraceView(BaseModel):
    a: str
    b: str
    # bottom, or top on a double-sided perfboard.
    side: JumperSide
    pads: int
    # The design nets it carries; short: it joins pins the design keeps apart.
    nets: list[str]
    short: bool
    step: int | None = None


class ConnectorView(BaseModel):
    ref: str
    type: ConnectorType
    at: str | None
    rotation: int
    # What each pin carries, pin 1 first: `ref.PIN` or null.
    pins: list[str | None]
    step: int | None = None
    # Its housing as the holes it spans (`B1-D3`; `=` in the picture), and for a screw
    # terminal the room its wires need in front (`~`).
    housing: str | None = None
    keep_clear: str | None = None


class CheckView(BaseModel):
    id: str
    severity: Severity
    message: str
    holes: list[str] = []


class LayoutCheckView(BaseModel):
    check_summary: CheckSummary
    stats: LayoutStats
    checks: list[CheckView]
    # Connections the design needs that the board doesn't make yet.
    missing: list[str]


class LayoutView(LayoutCheckView):
    id: int
    design_id: int
    name: str
    board_type: BoardType
    strips: int
    holes: int
    pitch_mm: float
    # A perfboard with copper on both sides, plated through: traces can go on top.
    double_sided: bool
    # The board it's built on: a Shelf-help item id.
    shelf_item_id: int | None
    # Hidden from list_layouts unless archived is asked for.
    archived: bool
    # The board as text: see the legend at its end.
    picture: str
    parts: list[BoardPartView]
    not_placed: list[NotPlacedView]
    cuts: list[str]
    jumpers: list[JumperView]
    traces: list[TraceView]
    connectors: list[ConnectorView]
    # The order to build the board in, worked out from the layout: soldering first, then
    # plugging in by the design's build order. Each jumper, trace and connector has the
    # number of the step it's soldered in.
    build_steps: list[BuildStepOut] = []


class LayoutListItem(BaseModel):
    id: int
    name: str
    board_type: BoardType
    strips: int
    holes: int
    pitch_mm: float
    archived: bool
    check_summary: CheckSummary
    stats: LayoutStats


class Layouts(BaseModel):
    layouts: list[LayoutListItem]


class ConnectorProposal(BaseModel):
    for_part: str
    type: ConnectorType
    pins: list[str]
    why: str


class ConnectorProposals(BaseModel):
    connectors: list[ConnectorProposal]


class LayoutRevisions(BaseModel):
    revisions: list[LayoutRevisionOut]


# --- What Claude sends ---


class BoardPlacement(BaseModel):
    """A part on the board (its footprint's origin, usually pin 1, at a hole) or off it."""

    ref: str
    at: str | None = None
    rotation: Rotation | None = None
    mount: Mount | None = None
    off_board: bool = False


class JumperAdd(BaseModel):
    a: str
    b: str
    side: JumperSide = JumperSide.TOP
    insulated: bool = False
    color: WireColor | None = None


class Ends(BaseModel):
    """A jumper or trace by its two holes, either way round."""

    a: str
    b: str


class TraceAdd(BaseModel):
    a: str
    b: str
    # top only on a double-sided perfboard.
    side: JumperSide = JumperSide.BOTTOM


class ConnectorAdd(BaseModel):
    """pins: what each carries, pin 1 first (`bme.SDA`, or null). pin_count defaults to
    the pins given."""

    pins: list[PinRef | None]
    type: ConnectorType = ConnectorType.HEADER_FEMALE
    at: str | None = None
    rotation: Rotation = 0
    pin_count: int | None = None
    ref: str | None = None


def _check_view(board: boards.Board) -> LayoutCheckView:
    checked = layout_checks.check(board)
    counts = CheckSummary()
    for r in checked.results:
        setattr(counts, r.severity.value, getattr(counts, r.severity.value) + 1)
    s = checked.summary
    return LayoutCheckView(
        check_summary=counts,
        stats=LayoutStats(
            on_board=s.on_board,
            off_board=s.off_board,
            not_placed=s.not_placed,
            missing=s.missing,
            cuts=s.cuts,
            jumpers=s.jumpers,
            jumper_length=s.jumper_length,
            traces=s.traces,
            area_strips=s.area_strips,
            area_holes=s.area_holes,
        ),
        checks=[
            CheckView(id=r.id, severity=r.severity, message=r.message, holes=r.holes)
            for r in checked.results
        ],
        missing=[
            f"{link.net}: {link.a} ({boards.label(link.a_hole)}) to "
            f"{link.b} ({boards.label(link.b_hole)})"
            for link in checked.links
        ],
    )


def layout_view(layout: Layout) -> LayoutView:
    board = boards.build(layout)
    steps = build_order.derive(layout, board)
    placed = {p.layout_part.id: p for p in board.parts}
    pitch = layout.pitch_mm
    return LayoutView(
        **_check_view(board).model_dump(),
        id=layout.id,
        design_id=layout.design_id,
        name=layout.name,
        board_type=layout.board_type,
        strips=layout.strips,
        holes=layout.holes,
        pitch_mm=pitch,
        double_sided=layout.double_sided,
        shelf_item_id=layout.shelf_item_id,
        archived=layout.archived,
        picture=picture.render(board),
        build_steps=[BuildStepOut.model_validate(s) for s in steps.steps],
        parts=[
            BoardPartView(
                ref=lp.placement.ref,
                part=lp.placement.part.name,
                on_board=lp.on_board,
                at=boards.label((lp.strip, lp.hole)) if lp.on_board and lp.strip else None,
                rotation=lp.rotation,
                mount=lp.mount,
                pins={
                    pin.pin.name: boards.label(pin.cell)
                    for pin in (placed[lp.id].pins if lp.id in placed else [])
                },
            )
            for lp in layout.parts
        ],
        not_placed=[
            NotPlacedView(ref=p.ref, part=p.part.name, has_footprint=layouts._has_footprint(p))
            for p in sorted(board.not_placed, key=lambda p: p.ref)
        ],
        cuts=[layouts.cut_label(c) for c in layout.cuts],
        jumpers=[
            JumperView(
                a=boards.label((j.a_strip, j.a_hole)),
                b=boards.label((j.b_strip, j.b_hole)),
                side=j.side,
                insulated=j.insulated,
                color=board.jumper_color(j)[0],
                length=round(boards.jumper_length(j), 1),
                step=steps.jumpers.get(j.id),
            )
            for j in layout.jumpers
        ],
        traces=[
            TraceView(
                a=t.a, b=t.b, side=t.side, pads=t.pads, nets=t.nets, short=t.short, step=t.step
            )
            for t in (layouts._trace_out(board, t, steps.traces.get(t.id)) for t in layout.traces)
        ],
        connectors=[
            ConnectorView(
                ref=c.ref,
                type=c.type,
                at=boards.label((c.strip, c.hole)) if c.strip is not None else None,
                rotation=c.rotation,
                step=steps.connectors.get(c.id),
                housing=boards.box_label(body)
                if (body := boards.connector_body(c, pitch))
                else None,
                keep_clear=boards.box_label(zone)
                if (zone := boards.connector_keep_clear(c, pitch))
                else None,
                pins=[
                    f"{p.placement.ref}.{p.pin.name}"
                    if (p := next((x for x in c.pins if x.index == i), None))
                    and p.placement
                    and p.pin
                    else None
                    for i in range(1, c.pin_count + 1)
                ],
            )
            for c in layout.connectors
        ],
    )


def _hole(text: str) -> tuple[int, int]:
    try:
        return boards.parse_label(text)
    except ValueError as e:
        raise ConflictError(str(e)) from e


def _listed(items: list[str], limit: int = 4) -> str:
    shown = ", ".join(items[:limit])
    return shown if len(items) <= limit else f"{shown} and {len(items) - limit} more"


def _find_between(items, a: str, b: str, what: str):
    """The jumper or trace between two holes, either way round."""
    ends = {_hole(a), _hole(b)}
    found = next(
        (i for i in items if {(i.a_strip, i.a_hole), (i.b_strip, i.b_hole)} == ends),
        None,
    )
    if found is None:
        raise NotFoundError(f"There's no {what} between {a} and {b}")
    return found


def _find_jumper(layout, a: str, b: str):
    return _find_between(layout.jumpers, a, b, "jumper")


def register_layout_tools(tool: Callable, open_session: Callable, READ, WRITE, REMOVE) -> None:
    @tool(READ)
    def list_layouts(design_id: int, archived: bool = False) -> Layouts:
        """The design's protoboard layouts, each with its check counts and stats. Archived
        layouts are left out; archived true lists only them."""
        with open_session() as session:
            return Layouts(
                layouts=[
                    LayoutListItem(
                        **{
                            k: v
                            for k, v in layouts.summary(layout).model_dump().items()
                            if k in LayoutListItem.model_fields
                        }
                    )
                    for layout in layouts.list_layouts(session, design_id, archived)
                ]
            )

    @tool(WRITE)
    def create_layout(
        design_id: int,
        name: str,
        board_type: BoardType = BoardType.STRIPBOARD,
        strips: int | None = None,
        holes: int | None = None,
        pitch_mm: float | None = None,
        double_sided: bool = False,
        shelf_item_id: int | None = None,
    ) -> LayoutView:
        """A new protoboard layout of the design. A stripboard is 24 strips of 37 holes
        unless sized (ask the user the size of theirs); a breadboard pattern is 14 rows
        of 62; a perfboard (a pad per hole, nothing joined) is 24 × 30 unless sized.
        pitch_mm is the hole spacing, 2.54 unless the user's board differs.
        double_sided (perfboard only): copper on both sides, plated through, so each
        pad is joined top to bottom and traces can run on either side.
        shelf_item_id is the board on the shelf: a Shelf-help item tagged protoboard,
        looked up there first, since this app can't check it."""
        data = LayoutCreate(
            name=name,
            board_type=board_type,
            strips=strips,
            holes=holes,
            pitch_mm=pitch_mm,
            double_sided=double_sided,
            shelf_item_id=shelf_item_id,
        )
        with open_session() as session:
            return layout_view(layouts.create_layout(session, design_id, data))

    @tool(WRITE)
    def update_layout(
        layout_id: int,
        name: str | None = None,
        shelf_item_id: int | None = None,
        strips: int | None = None,
        holes: int | None = None,
        double_sided: bool | None = None,
        archived: bool | None = None,
    ) -> LayoutView:
        """Renames the layout, links the Shelf-help board it's built on (0 unlinks; look
        the id up in Shelf-help first), resizes it, or marks a perfboard double-sided
        (plated through; turning it off is refused while traces are on top). Only the
        fields given change.

        Resizing (strips, holes) keeps A1 where it is: strips are added or removed at the
        bottom (the last letters) and holes at the right (the highest numbers), and
        nothing on the board moves. A breadboard pattern's 14 rows are fixed. A shrink
        that would leave a part's pin, a cut, a jumper or trace end, or a connector off
        the board is refused, naming each one and the smallest size that fits: move them
        towards A1 first, or pick a bigger size. To make room at the top or left, resize
        and then move the parts. A resize saves a revision first; a rename doesn't.

        archived: true hides the layout from list_layouts, false brings it back; nothing
        on it is lost. Archive only a layout you made that the user agrees isn't wanted,
        such as one made to get past a mistake (fix layouts in place instead)."""
        fields: dict = {}
        if name is not None:
            fields["name"] = name
        if shelf_item_id is not None:
            fields["shelf_item_id"] = shelf_item_id or None
        if strips is not None:
            fields["strips"] = strips
        if holes is not None:
            fields["holes"] = holes
        if double_sided is not None:
            fields["double_sided"] = double_sided
        if archived is not None:
            fields["archived"] = archived
        size = [f"{n} {what}" for n, what in ((strips, "strips"), (holes, "holes")) if n]
        summary = f"Before resizing the board to {' and '.join(size)}" if size else None
        with open_session() as session:
            return layout_view(
                layouts.update_layout(session, layout_id, LayoutUpdate(**fields), claude=summary)
            )

    @tool(READ)
    def get_layout(layout_id: int) -> LayoutView:
        """Everything on the board: a text picture (read its legend), each part's pins by
        hole, cuts, jumpers, connectors, parts not placed yet, the checks, the
        connections still missing, and stats (jumpers, their length, cuts, area)."""
        with open_session() as session:
            return layout_view(layouts.get_layout(session, layout_id))

    @tool(READ)
    def check_layout(layout_id: int) -> LayoutCheckView:
        """The layout's checks, the connections still missing, and its stats: lighter
        than get_layout, for checking after each change."""
        with open_session() as session:
            return _check_view(boards.build(layouts.get_layout(session, layout_id)))

    @tool(WRITE)
    def place_on_board(layout_id: int, parts: list[BoardPlacement]) -> LayoutView:
        """Puts design parts on the board, moves them, or marks them off the board (on a
        cable, needing a connector). at is the hole for the footprint's origin, usually
        pin 1 (e.g. "C5"). rotation turns it clockwise; left out, a part keeps its
        rotation. mount: socketed (raised in headers: the default for boards) or
        soldered (the default for other parts: holes under it are blocked)."""
        with open_session() as session:
            layout = layouts.get_layout(session, layout_id)
            items, said = [], []
            for p in parts:
                placement = designs.placement_by_ref(layout.design, p.ref)
                if p.off_board:
                    items.append(PartPlace(placement_id=placement.id, on_board=False))
                    said.append(f"{placement.ref} off the board")
                    continue
                if not p.at:
                    raise ConflictError(f"Say where {p.ref} goes (at), or set off_board")
                strip, hole = _hole(p.at)
                items.append(
                    PartPlace(
                        placement_id=placement.id,
                        strip=strip,
                        hole=hole,
                        rotation=p.rotation,
                        mount=p.mount,
                    )
                )
                said.append(f"{placement.ref} at {boards.label((strip, hole))}")
            summary = f"Placed {_listed(said)}"
            return layout_view(layouts.place_parts(session, layout_id, items, claude=summary))

    @tool(WRITE)
    def cut(layout_id: int, at: list[str]) -> LayoutView:
        """Cuts stripboard copper: "B4" at a hole (removing its copper), "C9-10" between
        two neighbouring holes. Never at a hole with a leg in it."""
        with open_session() as session:
            cuts = [layouts.parse_cut(text) for text in at]
            summary = f"Cut {_listed([layouts.cut_label(c) for c in cuts])}"
            return layout_view(layouts.add_cuts(session, layout_id, cuts, claude=summary))

    @tool(REMOVE)
    def uncut(layout_id: int, at: list[str]) -> LayoutView:
        """Removes cuts, written as for cut. A revision is saved first."""
        with open_session() as session:
            layout = layouts.get_layout(session, layout_id)
            existing = {layouts.cut_label(c): c.id for c in layout.cuts}
            wanted = [layouts.cut_label(layouts.parse_cut(text)) for text in at]
            if missing := [w for w in wanted if w not in existing]:
                raise NotFoundError(f"There's no cut at {missing[0]}")
            summary = f"Removed the cuts at {_listed(wanted)}"
            return layout_view(
                layouts.remove_cuts(
                    session, layout_id, [existing[w] for w in wanted], claude=summary
                )
            )

    @tool(WRITE)
    def add_jumpers(layout_id: int, jumpers: list[JumperAdd]) -> LayoutView:
        """Wire links between holes. side top: insulated wire on the component side,
        through two free holes; it can't run through a socketed part's header rows or a
        connector's housing. side bottom: on the copper; on a stripboard a bare one
        joins every strip it lies across (insulated: only its ends). Keep them straight
        along or across the strips. On a perfboard a jumper, top or bottom, joins only its
        ends: join pads with add_traces, and use jumpers to hop over other nets. A jumper
        on a supply net is always red and one on ground black, whatever color says."""
        with open_session() as session:
            items = []
            for j in jumpers:
                a, b = _hole(j.a), _hole(j.b)
                items.append(
                    JumperIn(
                        a_strip=a[0],
                        a_hole=a[1],
                        b_strip=b[0],
                        b_hole=b[1],
                        side=j.side,
                        insulated=j.insulated,
                        color=j.color,
                    )
                )
            summary = (
                "Added jumper"
                + ("s " if len(jumpers) > 1 else " ")
                + _listed([f"{j.a}→{j.b}" for j in jumpers])
            )
            return layout_view(layouts.add_jumpers(session, layout_id, items, claude=summary))

    @tool(WRITE)
    def add_traces(layout_id: int, traces: list[TraceAdd]) -> LayoutView:
        """Perfboard copper: each trace joins every pad from a to b, along a row (A2 to
        A9) or down a column (A2 to F2), never diagonally. Neighbouring pads are bridged
        with solder, longer runs are tinned wire. Bend a path with traces sharing an end.
        Keep traces off other nets' pads: a trace joins everything on its pads.
        On a double-sided perfboard a trace can go on top (side top): it joins the same
        pads, since the holes are plated through, but can't run under a soldered part's
        body, a connector's housing or a socketed part's header. Use the top to keep
        the bottom clear, not to cross another net: crossing at a pad joins them."""
        with open_session() as session:
            items = []
            for t in traces:
                a, b = _hole(t.a), _hole(t.b)
                items.append(
                    TraceIn(a_strip=a[0], a_hole=a[1], b_strip=b[0], b_hole=b[1], side=t.side)
                )
            summary = (
                "Added trace"
                + ("s " if len(traces) > 1 else " ")
                + _listed([f"{t.a}→{t.b}" for t in traces])
            )
            return layout_view(layouts.add_traces(session, layout_id, items, claude=summary))

    @tool(REMOVE)
    def remove_traces(layout_id: int, traces: list[Ends]) -> LayoutView:
        """Removes traces, each by its two end holes (either way round), in one change.
        A revision is saved first; nothing is removed unless every one is found."""
        with open_session() as session:
            layout = layouts.get_layout(session, layout_id)
            ids = [_find_between(layout.traces, t.a, t.b, "trace").id for t in traces]
            said = _listed([f"{t.a}→{t.b}" for t in traces])
            summary = f"Removed the trace{'s' if len(traces) > 1 else ''} {said}"
            return layout_view(
                layouts.remove_items(session, layout_id, trace_ids=ids, claude=summary)
            )

    @tool(REMOVE)
    def remove_jumpers(layout_id: int, jumpers: list[Ends]) -> LayoutView:
        """Removes jumpers, each by its two end holes (either way round), in one change.
        A revision is saved first; nothing is removed unless every one is found."""
        with open_session() as session:
            layout = layouts.get_layout(session, layout_id)
            ids = [_find_jumper(layout, j.a, j.b).id for j in jumpers]
            said = _listed([f"{j.a}→{j.b}" for j in jumpers])
            summary = f"Removed the jumper{'s' if len(jumpers) > 1 else ''} {said}"
            return layout_view(
                layouts.remove_items(session, layout_id, jumper_ids=ids, claude=summary)
            )

    @tool(WRITE)
    def move_jumper(
        layout_id: int, a: str, b: str, to_a: str | None = None, to_b: str | None = None
    ) -> LayoutView:
        """Moves the jumper between holes a and b (either way round): to_a is where the
        end at a goes, to_b where the end at b goes; an end not given stays. Its side,
        colour and insulation are kept. Checked as a new jumper would be."""
        if to_a is None and to_b is None:
            raise ConflictError("Give to_a, to_b or both: where the ends go")
        with open_session() as session:
            jumper = _find_jumper(layouts.get_layout(session, layout_id), a, b)
            # The end at a may be the jumper's second end.
            flipped = (jumper.a_strip, jumper.a_hole) != _hole(a)
            first, second = (to_b, to_a) if flipped else (to_a, to_b)
            fields: dict = {}
            if first is not None:
                fields["a_strip"], fields["a_hole"] = _hole(first)
            if second is not None:
                fields["b_strip"], fields["b_hole"] = _hole(second)
            moved = f"{to_a or a}→{to_b or b}"
            return layout_view(
                layouts.update_jumper(
                    session,
                    layout_id,
                    jumper.id,
                    JumperUpdate(**fields),
                    claude=f"Moved the jumper {a}→{b} to {moved}",
                )
            )

    @tool(READ)
    def propose_connectors(layout_id: int) -> ConnectorProposals:
        """A connector for each off-board part whose connections reach the board: its
        pins in the part's own order, so the cable runs straight, and a type that suits.
        Nothing is changed: add the ones the user agrees to with add_connectors."""
        with open_session() as session:
            layout = layouts.get_layout(session, layout_id)
            return ConnectorProposals(
                connectors=[ConnectorProposal(**p) for p in layouts.propose_connectors(layout)]
            )

    @tool(WRITE)
    def add_connectors(layout_id: int, connectors: list[ConnectorAdd]) -> LayoutView:
        """Generic connectors for off-board parts, named J1, J2… unless given a ref. at is
        pin 1's hole; the rest follow along the strip (rotation 90: down across the
        strips, usually what you want so each pin is on its own strip). Types:
        header_female (default), header_male, jst_xh, screw_508 (two holes a pin)."""
        with open_session() as session:
            layout = None
            for n, c in enumerate(connectors):
                strip, hole = _hole(c.at) if c.at else (None, None)
                data = ConnectorIn(
                    type=c.type,
                    pin_count=c.pin_count or max(len(c.pins), 1),
                    ref=c.ref,
                    strip=strip,
                    hole=hole,
                    rotation=c.rotation,
                    pins=c.pins,
                )
                # One revision for the whole call: before the first connector.
                summary = (
                    "Added connectors for "
                    + _listed(sorted({p.split(".")[0] for x in connectors for p in x.pins if p}))
                    if n == 0
                    else None
                )
                layout = layouts.add_connector(session, layout_id, data, claude=summary)
            if layout is None:
                layout = layouts.get_layout(session, layout_id)
            return layout_view(layout)

    @tool(WRITE)
    def update_connector(
        layout_id: int,
        ref: str,
        at: str | None = None,
        rotation: Rotation | None = None,
        type: ConnectorType | None = None,
        pin_count: int | None = None,
        pins: list[PinRef | None] | None = None,
        color: WireColor | None = None,
    ) -> LayoutView:
        """Moves, turns, retypes, reassigns or colours a connector, found by its ref. pins,
        when given, is the whole list, pin 1 first. color tells it apart from a neighbour."""
        with open_session() as session:
            layout = layouts.get_layout(session, layout_id)
            connector = next((c for c in layout.connectors if c.ref.lower() == ref.lower()), None)
            if connector is None:
                raise NotFoundError(f"There's no connector {ref}")
            fields: dict = {}
            if at is not None:
                fields["strip"], fields["hole"] = _hole(at)
            for name, value in (
                ("rotation", rotation),
                ("type", type),
                ("pin_count", pin_count),
                ("color", color),
                ("pins", pins),
            ):
                if value is not None:
                    fields[name] = value
            return layout_view(
                layouts.update_connector(
                    session,
                    layout_id,
                    connector.id,
                    ConnectorUpdate(**fields),
                    claude=f"Changed {connector.ref}",
                )
            )

    @tool(REMOVE)
    def remove_connectors(layout_id: int, refs: list[str]) -> LayoutView:
        """Removes connectors (J1, J2…) in one change. A revision is saved first; nothing
        is removed unless every one is found."""
        with open_session() as session:
            layout = layouts.get_layout(session, layout_id)
            by_ref = {c.ref.lower(): c for c in layout.connectors}
            if missing := [r for r in refs if r.lower() not in by_ref]:
                raise NotFoundError(f"There's no connector {missing[0]}")
            found = [by_ref[r.lower()] for r in refs]
            summary = f"Removed {_listed([c.ref for c in found])}"
            return layout_view(
                layouts.remove_items(
                    session, layout_id, connector_ids=[c.id for c in found], claude=summary
                )
            )

    @tool(REMOVE)
    def unplace_parts(layout_id: int, refs: list[str]) -> LayoutView:
        """Takes parts back to not placed: neither on the board nor off it (off_board
        means on a cable, needing a connector). Their jumpers, traces and connectors
        stay. A revision is saved first."""
        with open_session() as session:
            layout = layouts.get_layout(session, layout_id)
            in_layout = {lp.placement_id for lp in layout.parts}
            placements = [designs.placement_by_ref(layout.design, r) for r in refs]
            if missing := [p.ref for p in placements if p.id not in in_layout]:
                raise NotFoundError(f"{missing[0]} isn't placed on this layout")
            summary = f"Took {_listed([p.ref for p in placements])} back to not placed"
            return layout_view(
                layouts.remove_items(
                    session,
                    layout_id,
                    placement_ids=[p.id for p in placements],
                    claude=summary,
                )
            )

    @tool(REMOVE)
    def clear_layout(layout_id: int, keep_parts: bool = False) -> LayoutView:
        """Empties the board to start the layout again in place, rather than making a
        new layout: removes every cut, jumper, trace and connector, and takes every part
        back to not placed unless keep_parts. The board's size and type stay. One
        revision is saved first, so restore_layout_revision brings it all back."""
        with open_session() as session:
            summary = "Cleared the board" + (", keeping the parts" if keep_parts else "")
            return layout_view(layouts.clear_layout(session, layout_id, keep_parts, claude=summary))

    @tool(WRITE)
    def cut_between_rows(layout_id: int, ref: str) -> LayoutView:
        """Cuts every strip a part spans between its pins that mustn't be joined, such as
        a module's two header rows on shared strips: at a free hole midway, or between
        holes when none is free."""
        with open_session() as session:
            layout = layouts.get_layout(session, layout_id)
            placement = designs.placement_by_ref(layout.design, ref)
            return layout_view(
                layouts.cut_between_rows(
                    session,
                    layout_id,
                    placement.id,
                    claude=f"Cut the strips between {placement.ref}'s rows",
                )
            )

    @tool(WRITE)
    def trim_dead_copper(layout_id: int) -> LayoutView:
        """Cuts each strip just past its outermost connection, between holes. Optional
        tidying; offer it rather than doing it unasked."""
        with open_session() as session:
            return layout_view(
                layouts.trim_dead_copper(session, layout_id, claude="Trimmed dead copper")
            )

    @tool(READ)
    def get_build_sheet(layout_id: int) -> BuildSheetOut:
        """The build sheet: the order of work, the cuts (strip by strip as seen from the
        copper side), jumpers with the wire length to cut, parts with pin 1's hole,
        connectors and their cables, and what to have ready. `text` is the same as
        Markdown with tick boxes: walk the user through it, or save it next to the
        firmware. errors and missing above 0 mean the layout isn't finished."""
        with open_session() as session:
            return layouts.build_sheet(layouts.get_layout(session, layout_id))

    @tool(READ)
    def list_layout_revisions(layout_id: int) -> LayoutRevisions:
        """Saved versions of the layout, newest first: each is the board as it was before
        the change in its summary."""
        with open_session() as session:
            return LayoutRevisions(
                revisions=layout_revisions.list_revisions(layouts.get_layout(session, layout_id))
            )

    @tool(WRITE)
    def restore_layout_revision(layout_id: int, revision_id: int) -> LayoutView:
        """Puts the board back as it was in a revision. The current board is saved
        first, so this can be undone too."""
        with open_session() as session:
            return layout_view(
                layouts.restore_revision(session, layout_id, revision_id, Author.CLAUDE)
            )
