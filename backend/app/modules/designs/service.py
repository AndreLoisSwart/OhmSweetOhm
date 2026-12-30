import re
from collections.abc import Sequence

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.db import utcnow
from app.core.errors import ConflictError, NotFoundError
from app.modules.attachments import storage
from app.modules.attachments.models import Attachment
from app.modules.checks.service import run_checks
from app.modules.designs import build_order, near, revisions, suggest
from app.modules.designs.models import Design, Placement, Wire, WireColor
from app.modules.designs.nets import compute_nets
from app.modules.designs.schemas import (
    BuildOrder,
    CanvasPart,
    DesignCreate,
    DesignDetail,
    DesignSummary,
    DesignUpdate,
    NetOut,
    PartStep,
    PlacementIn,
    PlacementMove,
    PlacementOut,
    PlacementUpdate,
    Snapshot,
    SuggestedWire,
    SuggestedWiring,
    UnassignedPin,
    WireIn,
    WireOut,
    WireUpdate,
)
from app.modules.parts import service as parts
from app.modules.parts.models import Author, Part, Pin, PinKind, PinSide
from app.modules.tags import service as tags
from app.modules.tags.models import Tag

GRID = 10


def get_design(session: Session, design_id: int) -> Design:
    design = session.get(Design, design_id)
    if design is None:
        raise NotFoundError(f"Design {design_id} not found")
    return design


def list_designs(
    session: Session,
    q: str | None = None,
    tag_ids: list[int] | None = None,
    archived: bool = False,
) -> list[Design]:
    """Archived designs only when archived is true; the rest otherwise."""
    query = select(Design).where(Design.archived == archived)
    query = query.order_by(Design.updated_at.desc(), Design.id.desc())
    if q and (q := q.strip()):
        pattern = f"%{q}%"
        query = query.where(or_(Design.name.ilike(pattern), Design.description_md.ilike(pattern)))
    if tag_ids:
        query = query.where(Design.tags.any(Tag.id.in_(tag_ids)))
    return list(session.scalars(query))


def summary(design: Design) -> DesignSummary:
    return DesignSummary(
        id=design.id,
        name=design.name,
        shelf_project_id=design.shelf_project_id,
        firmware_repo=design.firmware_repo,
        archived=design.archived,
        tags=design.tags,
        part_count=design.part_count,
        updated_at=design.updated_at,
        check_summary=run_checks(design).summary,
    )


def detail(design: Design) -> DesignDetail:
    """The design with its parts, wires as `ref.PIN`, computed nets and check results."""
    parts_used = {p.part.id: p.part for p in design.placements}
    checks = run_checks(design)
    return DesignDetail(
        id=design.id,
        name=design.name,
        shelf_project_id=design.shelf_project_id,
        firmware_repo=design.firmware_repo,
        archived=design.archived,
        tags=design.tags,
        part_count=design.part_count,
        updated_at=design.updated_at,
        check_summary=checks.summary,
        checks=checks,
        description_md=design.description_md,
        created_at=design.created_at,
        placements=[PlacementOut.model_validate(p) for p in design.placements],
        wires=[
            WireOut(
                id=w.id,
                a=f"{w.a_placement.ref}.{w.a_pin.name}",
                b=f"{w.b_placement.ref}.{w.b_pin.name}",
                a_placement_id=w.a_placement_id,
                a_pin_id=w.a_pin_id,
                b_placement_id=w.b_placement_id,
                b_pin_id=w.b_pin_id,
                color=w.color,
                label=w.label,
            )
            for w in design.wires
        ],
        parts=[CanvasPart.model_validate(p) for p in parts_used.values()],
        nets=[NetOut(name=n.name, pins=[p.key for p in n.pins]) for n in compute_nets(design)],
        near_suggestions=near.suggestions(design),
    )


def _touch(design: Design) -> None:
    design.updated_at = utcnow()


def create_design(session: Session, data: DesignCreate) -> Design:
    design = Design(
        name=data.name,
        description_md=data.description_md,
        shelf_project_id=data.shelf_project_id,
        firmware_repo=data.firmware_repo,
        tags=tags.get_tags(session, data.tag_ids),
    )
    session.add(design)
    session.commit()
    return design


def update_design(session: Session, design_id: int, data: DesignUpdate) -> Design:
    design = get_design(session, design_id)
    changes = data.model_dump(exclude_unset=True)
    if (tag_ids := changes.pop("tag_ids", None)) is not None:
        design.tags = tags.get_tags(session, tag_ids)
    for field, value in changes.items():
        setattr(design, field, value)
    # Archiving isn't a change to the design: it keeps its place in the list.
    if changes.keys() - {"archived"} or tag_ids is not None:
        _touch(design)
    session.commit()
    return design


def append_description(session: Session, design_id: int, text: str) -> Design:
    """Adds to the description (markdown) after a blank line; never rewrites it."""
    design = get_design(session, design_id)
    current = design.description_md.rstrip()
    design.description_md = f"{current}\n\n{text.strip()}" if current else text.strip()
    _touch(design)
    session.commit()
    return design


def delete_design(session: Session, design_id: int) -> None:
    design = get_design(session, design_id)
    # Placements, wires, tag links and attachments go with it.
    files = storage.stored_paths_of(session, Attachment.design_id, design_id)
    session.delete(design)
    session.commit()
    storage.remove_files(files)


# Placements


def _snap(value: int) -> int:
    return round(value / GRID) * GRID


def _base_ref(part: Part) -> str:
    """`bme` from "BME280 breakout", `esp` from "ESP32 DevKit"; the kind if no letters."""
    match = re.match(r"[a-z]+", part.name.lower())
    return (match.group(0) if match else part.kind.value)[:12]


def _free_ref(taken: set[str], base: str) -> str:
    if base not in taken:
        return base
    n = 2
    while f"{base}{n}" in taken:
        n += 1
    return f"{base}{n}"


def _estimated_width(part: Part, rotation: int) -> int:
    """Roughly the card's width (the canvas computes it exactly), for placing new parts."""
    sides = {side: [p for p in part.pins if p.side == side] for side in PinSide}
    if rotation in (90, 270):
        sides[PinSide.TOP], sides[PinSide.LEFT] = sides[PinSide.LEFT], sides[PinSide.TOP]
        sides[PinSide.BOTTOM], sides[PinSide.RIGHT] = sides[PinSide.RIGHT], sides[PinSide.BOTTOM]

    def label(side: PinSide) -> int:
        return max((len(p.name) for p in sides[side]), default=0) * 7 + 14

    across = max(len(sides[PinSide.TOP]), len(sides[PinSide.BOTTOM])) * 20 + 20
    return max(label(PinSide.LEFT) + label(PinSide.RIGHT) + 20, across, len(part.name) * 8 + 24)


def _next_x(design: Design) -> int:
    if not design.placements:
        return 0
    right = max(p.x + _estimated_width(p.part, p.rotation) for p in design.placements)
    return _snap(right + 80)


def add_placements(
    session: Session, design_id: int, items: list[PlacementIn], claude: str | None = None
) -> Design:
    design = get_design(session, design_id)
    revisions.before_change(session, design, claude)
    taken = {p.ref for p in design.placements}
    for item in items:
        part = parts.get_part(session, item.part_id)
        if item.ref is not None:
            if item.ref in taken:
                raise ConflictError(f'"{item.ref}" is already used in this design')
            ref = item.ref
        else:
            ref = _free_ref(taken, _base_ref(part))
        taken.add(ref)
        placement = Placement(
            part=part,
            ref=ref,
            x=_snap(item.x) if item.x is not None else _next_x(design),
            y=_snap(item.y) if item.y is not None else 0,
            rotation=item.rotation,
            note=item.note,
            build_step=item.build_step,
        )
        design.placements.append(placement)
    _touch(design)
    session.commit()
    return design


def _get_placement(design: Design, placement_id: int) -> Placement:
    placement = next((p for p in design.placements if p.id == placement_id), None)
    if placement is None:
        raise NotFoundError(f"Placement {placement_id} is not in this design")
    return placement


def update_placement(
    session: Session,
    design_id: int,
    placement_id: int,
    data: PlacementUpdate,
    claude: str | None = None,
) -> Design:
    design = get_design(session, design_id)
    revisions.before_change(session, design, claude)
    placement = _get_placement(design, placement_id)
    changes = data.model_dump(exclude_unset=True)
    if "ref" in changes and changes["ref"] != placement.ref:
        if any(p.ref == changes["ref"] for p in design.placements):
            raise ConflictError(f'"{changes["ref"]}" is already used in this design')
    for axis in ("x", "y"):
        if axis in changes:
            changes[axis] = _snap(changes[axis])
    if "near" in changes:
        del changes["near"]
        # From `data`, not `changes`: that leaves out holes when it wasn't given.
        if data.near is None:
            near.clear_near(placement)
        else:
            near.set_near(placement, *_resolve(design, data.near.pin), data.near.holes)
    for field, value in changes.items():
        setattr(placement, field, value)
    _touch(design)
    session.commit()
    return design


def move_placements(
    session: Session, design_id: int, moves: list[PlacementMove], claude: str | None = None
) -> Design:
    """Moves parts together, all or none, so no answer shows only some of them moved."""
    design = get_design(session, design_id)
    placements = [_get_placement(design, m.placement_id) for m in moves]
    revisions.before_change(session, design, claude)
    for placement, move in zip(placements, moves, strict=True):
        placement.x, placement.y = _snap(move.x), _snap(move.y)
    _touch(design)
    session.commit()
    return design


def remove_placement(
    session: Session, design_id: int, placement_id: int, claude: str | None = None
) -> Design:
    design = get_design(session, design_id)
    revisions.before_change(session, design, claude)
    placement = _get_placement(design, placement_id)
    near.forget(design, {placement_id})
    # Its wires go with it.
    design.wires = [
        w for w in design.wires if placement_id not in (w.a_placement_id, w.b_placement_id)
    ]
    design.placements.remove(placement)
    _touch(design)
    session.commit()
    return design


def remove_items(
    session: Session,
    design_id: int,
    *,
    placement_ids: Sequence[int] = (),
    wire_ids: Sequence[int] = (),
    claude: str | None = None,
) -> Design:
    """Several parts (with their wires) and wires in one change (one revision). Nothing
    is removed unless every one is found."""
    design = get_design(session, design_id)
    for placement_id in placement_ids:
        _get_placement(design, placement_id)
    for wire_id in wire_ids:
        _get_wire(design, wire_id)
    revisions.before_change(session, design, claude)
    gone = set(placement_ids)
    design.wires = [
        w
        for w in design.wires
        if w.id not in wire_ids and not {w.a_placement_id, w.b_placement_id} & gone
    ]
    near.forget(design, gone)
    for placement in [p for p in design.placements if p.id in gone]:
        design.placements.remove(placement)
    _touch(design)
    session.commit()
    return design


# Build order


def set_build_order(
    session: Session, design_id: int, data: BuildOrder, claude: str | None = None
) -> Design:
    """Sets the named parts' build steps; the rest keep theirs. All or none."""
    design = get_design(session, design_id)
    by_ref = {p.ref: p for p in design.placements}
    missing = [item.ref for item in data.steps if item.ref not in by_ref]
    if missing:
        raise NotFoundError(f"No part {', '.join(repr(r) for r in missing)} in this design")
    revisions.before_change(session, design, claude)
    for item in data.steps:
        by_ref[item.ref].build_step = item.step
    _touch(design)
    session.commit()
    return design


def suggest_build_order(design: Design) -> BuildOrder:
    """Every part's suggested step (docs/data-model.md). Nothing is saved."""
    steps = build_order.suggest(design)
    return BuildOrder(
        steps=[
            PartStep(ref=ref, step=step) for ref, step in sorted(steps.items(), key=lambda s: s[1])
        ]
    )


# Wires

POWER = (PinKind.POWER_OUT, PinKind.POWER_IN)
ROTATION = [
    WireColor.BLUE,
    WireColor.GREEN,
    WireColor.YELLOW,
    WireColor.ORANGE,
    WireColor.PURPLE,
    WireColor.WHITE,
    WireColor.BROWN,
]


def default_color(a: Pin, b: Pin, signal_wires: int) -> WireColor:
    """Red for power, black for ground, brown for AC, else the next in the rotation."""
    if a.kind in POWER or b.kind in POWER:
        return WireColor.RED
    if PinKind.GROUND in (a.kind, b.kind):
        return WireColor.BLACK
    if PinKind.AC in (a.kind, b.kind):
        return WireColor.BROWN
    return ROTATION[signal_wires % len(ROTATION)]


def _resolve(design: Design, pin_ref: str) -> tuple[Placement, Pin]:
    """`esp.GPIO21` to its placement and pin. Pin names match ignoring case."""
    ref, name = pin_ref.split(".", 1)
    placement = next((p for p in design.placements if p.ref == ref.lower()), None)
    if placement is None:
        raise NotFoundError(f'No part "{ref}" in this design')
    pin = next((p for p in placement.part.pins if p.name.lower() == name.lower()), None)
    if pin is None:
        raise NotFoundError(f'{placement.part.name} ("{ref}") has no pin "{name}"')
    return placement, pin


def resolve_pin(design: Design, pin_ref: str) -> tuple[Placement, Pin]:
    """`esp.GPIO21` to its placement and pin, for other modules (layouts' connectors)."""
    return _resolve(design, pin_ref)


def add_wires(
    session: Session, design_id: int, items: list[WireIn], claude: str | None = None
) -> Design:
    design = get_design(session, design_id)
    revisions.before_change(session, design, claude)
    joined = {
        frozenset({(w.a_placement_id, w.a_pin_id), (w.b_placement_id, w.b_pin_id)})
        for w in design.wires
    }
    # Signal wires so far, so the rotation isn't skipped ahead by power and ground wires.
    count = sum(w.color not in (WireColor.RED, WireColor.BLACK) for w in design.wires)
    for item in items:
        a_placement, a_pin = _resolve(design, item.a)
        b_placement, b_pin = _resolve(design, item.b)
        ends = frozenset({(a_placement.id, a_pin.id), (b_placement.id, b_pin.id)})
        if len(ends) == 1:
            raise ConflictError(f"A wire can't join {item.a} to itself")
        if ends in joined:
            raise ConflictError(f"{item.a} and {item.b} are already wired together")
        joined.add(ends)
        color = item.color or default_color(a_pin, b_pin, count)
        design.wires.append(
            Wire(
                a_placement=a_placement,
                a_pin=a_pin,
                b_placement=b_placement,
                b_pin=b_pin,
                color=color,
                label=item.label,
            )
        )
        count += color not in (WireColor.RED, WireColor.BLACK)
    _touch(design)
    session.commit()
    return design


def _get_wire(design: Design, wire_id: int) -> Wire:
    wire = next((w for w in design.wires if w.id == wire_id), None)
    if wire is None:
        raise NotFoundError(f"Wire {wire_id} is not in this design")
    return wire


def _move_wire(design: Design, wire: Wire, a: str | None, b: str | None) -> None:
    """Moves a wire's ends to other pins, refused as add_wires refuses a new wire."""
    a_placement, a_pin = _resolve(design, a) if a else (wire.a_placement, wire.a_pin)
    b_placement, b_pin = _resolve(design, b) if b else (wire.b_placement, wire.b_pin)
    ends = frozenset({(a_placement.id, a_pin.id), (b_placement.id, b_pin.id)})
    name_a = f"{a_placement.ref}.{a_pin.name}"
    if len(ends) == 1:
        raise ConflictError(f"A wire can't join {name_a} to itself")
    for other in design.wires:
        if other is not wire and ends == frozenset(
            {(other.a_placement_id, other.a_pin_id), (other.b_placement_id, other.b_pin_id)}
        ):
            raise ConflictError(
                f"{name_a} and {b_placement.ref}.{b_pin.name} are already wired together"
            )
    wire.a_placement, wire.a_pin = a_placement, a_pin
    wire.b_placement, wire.b_pin = b_placement, b_pin


def update_wire(
    session: Session, design_id: int, wire_id: int, data: WireUpdate, claude: str | None = None
) -> Design:
    design = get_design(session, design_id)
    revisions.before_change(session, design, claude)
    wire = _get_wire(design, wire_id)
    fields = data.model_dump(exclude_unset=True)
    a, b = fields.pop("a", None), fields.pop("b", None)
    if a or b:
        _move_wire(design, wire, a, b)
    for field, value in fields.items():
        setattr(wire, field, value)
    _touch(design)
    session.commit()
    return design


def remove_wire(
    session: Session, design_id: int, wire_id: int, claude: str | None = None
) -> Design:
    design = get_design(session, design_id)
    revisions.before_change(session, design, claude)
    design.wires.remove(_get_wire(design, wire_id))
    _touch(design)
    session.commit()
    return design


# Revisions


def apply_layout(session: Session, design_id: int, snapshot: Snapshot) -> Design:
    """Sets placements and wires to a snapshot: the canvas's undo and redo."""
    design = get_design(session, design_id)
    revisions.before_change(session, design, None)
    revisions.apply_snapshot(session, design, snapshot)
    session.commit()
    return design


def restore_revision(
    session: Session, design_id: int, revision_id: int, author: Author = Author.USER
) -> Design:
    design = get_design(session, design_id)
    revisions.restore_revision(session, design, revision_id, author)
    session.commit()
    return design


# Lookups by name, for MCP tools (Claude names things, the canvas uses ids).


def placement_by_ref(design: Design, ref: str) -> Placement:
    placement = next((p for p in design.placements if p.ref == ref.strip().lower()), None)
    if placement is None:
        raise NotFoundError(f'No part "{ref}" in this design')
    return placement


def wire_between(design: Design, a: str, b: str) -> Wire:
    ends = {_resolve(design, a), _resolve(design, b)}
    for wire in design.wires:
        if {(wire.a_placement, wire.a_pin), (wire.b_placement, wire.b_pin)} == ends:
            return wire
    raise NotFoundError(f"{a} and {b} aren't wired together")


def suggest_wiring(design: Design, ref: str, board: str | None = None) -> SuggestedWiring:
    found = suggest.suggest(design, ref, board)
    return SuggestedWiring(
        placement=found.placement,
        board=found.board,
        wires=[
            SuggestedWire(a=w.a, b=w.b, reason=w.reason, warning=w.warning) for w in found.wires
        ],
        unassigned=[UnassignedPin(pin=u.pin, reason=u.reason) for u in found.unassigned],
    )
