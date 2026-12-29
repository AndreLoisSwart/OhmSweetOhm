from datetime import datetime
from typing import Annotated

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from app.core.schemas import Name, reject_null
from app.modules.checks.schemas import CheckSummary, Severity
from app.modules.designs.models import WireColor
from app.modules.designs.nets import NetRole
from app.modules.designs.schemas import PinRef, Rotation
from app.modules.layouts.build_order import StepKind
from app.modules.layouts.models import BoardType, ConnectorType, JumperSide, Mount
from app.modules.parts.models import Author

# A position on the board, from 1. Generous bounds: a part may be dragged past the edge
# (the checks say so), but not to anywhere at all.
Position = Annotated[int, Field(ge=-100, le=300)]
ConnectorRef = Annotated[
    str, StringConstraints(strip_whitespace=True, pattern=r"^[A-Za-z][A-Za-z0-9_]{0,19}$")
]

# A board's hole spacing in mm, to 0.01 mm.
Pitch = Annotated[float, Field(ge=1, le=10)]

# Board sizes: the user's stripboard and full-size breadboard-pattern board.
DEFAULT_SIZE = {
    BoardType.STRIPBOARD: (24, 37),
    BoardType.BREADBOARD: (14, 62),
    # About 7 × 9 cm, a common perfboard.
    BoardType.PERFBOARD: (24, 30),
}


class LayoutCreate(BaseModel):
    name: Name
    board_type: BoardType = BoardType.STRIPBOARD
    # Strips (rows, lettered) and holes along each. A breadboard pattern has 14 rows.
    strips: Annotated[int, Field(ge=2, le=100)] | None = None
    holes: Annotated[int, Field(ge=2, le=200)] | None = None
    # The distance between holes in mm; 2.54 unless given. Always 2.54 on a breadboard.
    pitch_mm: Pitch | None = None
    # A perfboard with copper on both sides, plated through: traces on either side.
    double_sided: bool = False
    # The board on the shelf: a Shelf-help item id.
    shelf_item_id: int | None = None


class LayoutUpdate(BaseModel):
    """Only the fields sent are changed; shelf_item_id is cleared with null."""

    name: Name | None = None
    notes: str | None = None
    # Changing it re-reads every footprint on the new grid: parts may come off it.
    pitch_mm: Pitch | None = None
    # Resizing keeps A1 where it is: strips come and go at the bottom, holes at the
    # right. Nothing moves; a shrink that would leave something off the board is refused.
    # A breadboard pattern's 14 rows are fixed.
    strips: Annotated[int, Field(ge=2, le=100)] | None = None
    holes: Annotated[int, Field(ge=2, le=200)] | None = None
    # Perfboard only. Turning it off is refused while there are top traces.
    double_sided: bool | None = None
    shelf_item_id: int | None = None
    # Archived layouts are left out of the list unless asked for.
    archived: bool | None = None

    _not_null = field_validator(
        "name", "notes", "pitch_mm", "strips", "holes", "double_sided", "archived"
    )(reject_null)


class PartPlace(BaseModel):
    """A design placement on the board (strip and hole of its footprint's origin), or
    off it. The mount defaults to socketed for boards, soldered for everything else."""

    placement_id: int
    on_board: bool = True
    strip: Position | None = None
    hole: Position | None = None
    rotation: Rotation | None = None
    mount: Mount | None = None

    @model_validator(mode="after")
    def _position(self):
        if self.on_board and (self.strip is None or self.hole is None):
            raise ValueError("A part on the board needs a strip and a hole")
        return self


class PartsPlace(BaseModel):
    parts: Annotated[list[PartPlace], Field(min_length=1, max_length=50)]


class CutIn(BaseModel):
    strip: Position
    hole: Position
    # False: at the hole (its copper removed); true: between it and the next hole.
    between: bool = False


class CutsIn(BaseModel):
    cuts: Annotated[list[CutIn], Field(min_length=1, max_length=200)]


class JumperIn(BaseModel):
    a_strip: Position
    a_hole: Position
    b_strip: Position
    b_hole: Position
    side: JumperSide = JumperSide.TOP
    insulated: bool = False
    color: WireColor | None = None


class JumperUpdate(BaseModel):
    a_strip: Position | None = None
    a_hole: Position | None = None
    b_strip: Position | None = None
    b_hole: Position | None = None
    side: JumperSide | None = None
    insulated: bool | None = None
    color: WireColor | None = None


class TraceIn(BaseModel):
    """A perfboard trace: along a row or down a column, joining every pad between."""

    a_strip: Position
    a_hole: Position
    b_strip: Position
    b_hole: Position
    # Top (the component side) only on a double-sided perfboard.
    side: JumperSide = JumperSide.BOTTOM


class TraceUpdate(BaseModel):
    a_strip: Position | None = None
    a_hole: Position | None = None
    b_strip: Position | None = None
    b_hole: Position | None = None
    side: JumperSide | None = None


class ConnectorIn(BaseModel):
    """Pins are what each connector pin carries, in order: an off-board part's pin as
    `ref.PIN`, or null for none."""

    type: ConnectorType = ConnectorType.HEADER_FEMALE
    pin_count: Annotated[int, Field(ge=1, le=40)]
    ref: ConnectorRef | None = None
    strip: Position | None = None
    hole: Position | None = None
    rotation: Rotation = 0
    pins: list[PinRef | None] = []
    color: WireColor | None = None


class ConnectorUpdate(BaseModel):
    """Only what's sent changes. strip and hole null take it off the board; pins is the
    whole list."""

    type: ConnectorType | None = None
    pin_count: Annotated[int, Field(ge=1, le=40)] | None = None
    ref: ConnectorRef | None = None
    strip: Position | None = None
    hole: Position | None = None
    rotation: Rotation | None = None
    pins: list[PinRef | None] | None = None
    # Null (sent) clears it.
    color: WireColor | None = None


# Snapshots, for undo and revisions ------------------------------------------------------


class PartSnapshot(BaseModel):
    placement_id: int
    ref: str
    on_board: bool
    strip: int | None
    hole: int | None
    rotation: int
    mount: Mount
    footprint_sig: str = ""


class CutSnapshot(BaseModel):
    strip: int
    hole: int
    between: bool


class JumperSnapshot(BaseModel):
    a_strip: int
    a_hole: int
    b_strip: int
    b_hole: int
    side: JumperSide
    insulated: bool
    color: WireColor


class TraceSnapshot(BaseModel):
    a_strip: int
    a_hole: int
    b_strip: int
    b_hole: int
    side: JumperSide = JumperSide.BOTTOM


class ConnectorPinSnapshot(BaseModel):
    index: int
    placement_id: int | None
    pin_id: int | None


class ConnectorSnapshot(BaseModel):
    ref: str
    type: ConnectorType
    pin_count: int
    strip: int | None
    hole: int | None
    rotation: int
    pins: list[ConnectorPinSnapshot]
    color: WireColor | None = None


class LayoutSnapshot(BaseModel):
    parts: list[PartSnapshot] = []
    cuts: list[CutSnapshot] = []
    jumpers: list[JumperSnapshot] = []
    # Null in a snapshot from before traces (step 22): a perfboard's straight bare bottom
    # links were its traces then, and become traces when it's restored.
    traces: list[TraceSnapshot] | None = None
    connectors: list[ConnectorSnapshot] = []
    # The board's size (step 27). Null in older snapshots: restoring keeps the size.
    strips: int | None = None
    holes: int | None = None
    # Null in older snapshots: restoring keeps the board as it is.
    double_sided: bool | None = None


# Answers -------------------------------------------------------------------------------


class BoardPinOut(BaseModel):
    key: str  # `ref.PIN`
    strip: int
    hole: int
    at: str  # e.g. C14


class BodyOut(BaseModel):
    """The outline in board steps (fractional): strips and holes it spans."""

    strip0: float
    hole0: float
    strip1: float
    hole1: float


class LayoutPartOut(BaseModel):
    placement_id: int
    ref: str
    part_id: int
    part_name: str
    on_board: bool
    strip: int | None
    hole: int | None
    at: str | None
    rotation: int
    mount: Mount
    # The footprint it was placed with (sent back in snapshots for undo).
    footprint_sig: str
    pins: list[BoardPinOut]
    body: BodyOut | None
    # Its build steps (LayoutDetail.build_steps): where it's soldered (a socketed part's
    # headers), and where it's plugged in (a socketed part, or an off-board one with a
    # connector). Null when it has no such step.
    step: int | None = None
    plugged_step: int | None = None


class BuildStepOut(BaseModel):
    """One step of building the board (layouts/build_order.py)."""

    model_config = ConfigDict(from_attributes=True)

    number: int
    kind: StepKind
    title: str
    # What to do, in a sentence or two.
    todo: str
    # Its cuts, jumpers or traces, counted ("3 cuts").
    items: list[str]
    # The parts and connectors to fit or plug in, by ref.
    parts: list[str]
    connectors: list[str]
    # The net a traces step lays; null when its traces carry none, or several.
    net: str | None


class UnplacedOut(BaseModel):
    placement_id: int
    ref: str
    part_id: int
    part_name: str
    # Whether every pin (not NC) has a hole: only then can it go on the board.
    has_footprint: bool


class CutOut(BaseModel):
    id: int
    strip: int
    hole: int
    between: bool
    at: str


class JumperOut(BaseModel):
    id: int
    a_strip: int
    a_hole: int
    b_strip: int
    b_hole: int
    a: str
    b: str
    side: JumperSide
    insulated: bool
    # The colour to draw it in: red on a supply net, black on ground (forced), else the
    # colour it was given.
    color: WireColor
    color_forced: bool = False
    # In holes.
    length: float
    # The holes it joins: its ends, and every hole a bare stripboard link lies across.
    touches: list[str]
    # The build step it's soldered in (LayoutDetail.build_steps).
    step: int | None = None


class TraceOut(BaseModel):
    id: int
    a_strip: int
    a_hole: int
    b_strip: int
    b_hole: int
    side: JumperSide
    a: str
    b: str
    # The pads it joins, ends included.
    pads: int
    # Those pads, end to end.
    touches: list[str]
    # The build step it's laid in.
    step: int | None = None
    # The design nets it carries, and whether it joins pins the design keeps apart.
    nets: list[str]
    short: bool


class ConnectorTypeOut(BaseModel):
    """A connector type's pin spacing and housing, in mm from pin 1 at rotation 0 (pins
    along x, front facing +y): `end_mm` past the first and the last pin, `back_mm` and
    `front_mm` either side of the pin row, and `clear_mm` of room for wires in front."""

    type: ConnectorType
    pitch_mm: float
    end_mm: float
    back_mm: float
    front_mm: float
    clear_mm: float


class ConnectorPinOut(BaseModel):
    index: int
    # The off-board pin it carries, `ref.PIN`, or null, and its ids.
    pin: str | None
    placement_id: int | None
    pin_id: int | None
    strip: int | None
    hole: int | None
    # Ground or supply (marked - and + on the build sheet), signal, or null (nothing).
    role: NetRole | None = None


class ConnectorOut(BaseModel):
    id: int
    ref: str
    type: ConnectorType
    pin_count: int
    strip: int | None
    hole: int | None
    at: str | None
    rotation: int
    pins: list[ConnectorPinOut]
    # The build step it's soldered in; null while it isn't on the board.
    step: int | None = None
    color: WireColor | None = None
    # Its housing on the board, and room to leave free in front of it for the wires (a
    # screw terminal's); null off the board. Its front faces down the board at rotation
    # 0, turned clockwise by rotation.
    body: BodyOut | None = None
    keep_clear: BodyOut | None = None


class SegmentOut(BaseModel):
    """A straight run of joined copper and the design nets it carries."""

    a_strip: int
    a_hole: int
    b_strip: int
    b_hole: int
    nets: list[str]
    # It joins pins the design keeps apart (unwired pins count): drawn as a short.
    short: bool


class LinkOut(BaseModel):
    """A connection the board doesn't make yet: the ratsnest."""

    net: str
    a: str
    b: str
    a_strip: int
    a_hole: int
    b_strip: int
    b_hole: int


class LayoutCheck(BaseModel):
    id: str
    severity: Severity
    message: str
    pins: list[str]
    # Holes it's about, e.g. C14.
    holes: list[str]
    net: str | None = None


class LayoutStats(BaseModel):
    on_board: int
    off_board: int
    not_placed: int
    missing: int
    cuts: int
    jumpers: int
    jumper_length: float
    traces: int = 0
    area_strips: int
    area_holes: int


class PlacedRef(BaseModel):
    """Where one of the design's placements is in a layout, for the schematic."""

    placement_id: int
    on_board: bool
    at: str | None


class LayoutSummary(BaseModel):
    id: int
    design_id: int
    name: str
    board_type: BoardType
    strips: int
    holes: int
    pitch_mm: float
    double_sided: bool
    shelf_item_id: int | None
    archived: bool
    updated_at: datetime
    check_summary: CheckSummary
    stats: LayoutStats
    placed: list[PlacedRef]


class LayoutDetail(LayoutSummary):
    notes: str
    created_at: datetime
    parts: list[LayoutPartOut]
    not_placed: list[UnplacedOut]
    cuts: list[CutOut]
    jumpers: list[JumperOut]
    traces: list[TraceOut]
    connectors: list[ConnectorOut]
    segments: list[SegmentOut]
    # Pins (`ref.PIN`) joined inside their part, each group with two or more on the board
    # or a connector: a part's grounds, pins sharing a tie.
    joins: list[list[str]]
    # The order to solder and plug things in, numbered from 1 (layouts/build_order.py).
    # Empty while nothing is on the board.
    build_steps: list[BuildStepOut]
    links: list[LinkOut]
    checks: list[LayoutCheck]


class LayoutRevisionOut(BaseModel):
    id: int
    created_at: datetime
    author: Author
    summary: str


# The build sheet (step 19) ---------------------------------------------------------------


class SheetCutOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    number: int
    cut_id: int
    at: str
    between: bool


class SheetJumperOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    number: int
    jumper_id: int
    a: str
    b: str
    side: str
    insulated: bool
    color: str
    holes: float
    mm: float
    cut_mm: float


class SheetTraceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    number: int
    trace_id: int
    a: str
    b: str
    pads: int
    # "solder bridge" between neighbouring pads, else "tinned wire".
    kind: str
    mm: float
    # Bottom, or top (the component side of a double-sided perfboard).
    side: JumperSide = JumperSide.BOTTOM
    # The net it carries; null when it carries none, or shorts several.
    net: str | None = None


class SheetPartOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    ref: str
    part: str
    at: str | None
    rotation: int
    mount: str
    on_board: bool
    fit_at: str | None


class SheetConnectorOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    ref: str
    type: str
    pin_count: int
    at: str | None
    pins: list[str | None]
    serves: list[str]
    straight: bool


class BuildSheetOut(BaseModel):
    """What to do at the bench, in order. Cuts and jumpers are numbered as on the
    printed drawings; cuts run strip by strip as seen from the copper side."""

    model_config = ConfigDict(from_attributes=True)

    title: str
    board: str
    errors: int
    missing: int
    warnings: list[str]
    cuts: list[SheetCutOut]
    jumpers: list[SheetJumperOut]
    traces: list[SheetTraceOut]
    parts: list[SheetPartOut]
    connectors: list[SheetConnectorOut]
    shopping: list[str]
    steps: list[str]
    # The same as Markdown, with tick boxes.
    text: str
