"""Keep close: a part that belongs near another part's pin (a capacitor by a supply pin).

Rules in docs/data-model.md (Keep close). The link is stored on the placement; whether a
board keeps to it is worked out by the layout checks.
"""

from app.core.errors import ConflictError
from app.modules.designs.models import Design, Placement
from app.modules.designs.schemas import NearSuggestion
from app.modules.parts.models import PartKind, Pin, PinKind

DEFAULT_HOLES = 5


def set_near(placement: Placement, host: Placement, pin: Pin, holes: int) -> None:
    """Keeps the placement within `holes` holes of the host's pin."""
    if host is placement:
        raise ConflictError(f"{placement.ref} can't be kept close to itself")
    # Following the links from the host must not come back here.
    step = host.near_placement
    while step is not None:
        if step is placement:
            raise ConflictError(f"{host.ref} is already kept close to {placement.ref}")
        step = step.near_placement
    placement.near_placement, placement.near_pin = host, pin
    placement.near_holes = holes


def clear_near(placement: Placement) -> None:
    placement.near_placement = placement.near_pin = placement.near_holes = None


def forget(design: Design, gone: set[int]) -> None:
    """Clears the links to placements about to be removed."""
    for p in design.placements:
        if p.near_placement_id in gone:
            clear_near(p)


def suggestions(design: Design) -> list[NearSuggestion]:
    """Parts that look like decoupling capacitors and aren't kept close to anything yet:
    passive, no signal passing through, two pins, each wired straight to the same part.
    The pin to stay near is that part's supply (or signal) pin, not its ground."""
    wired: dict[tuple[int, int], list[tuple[Placement, Pin]]] = {}
    for w in design.wires:
        a, b = (w.a_placement, w.a_pin), (w.b_placement, w.b_pin)
        wired.setdefault((a[0].id, a[1].id), []).append(b)
        wired.setdefault((b[0].id, b[1].id), []).append(a)
    out = []
    for p in design.placements:
        pins = [pin for pin in p.part.pins if pin.kind != PinKind.NC]
        if p.near is not None or p.part.kind != PartKind.PASSIVE or p.part.series:
            continue
        if len(pins) != 2:
            continue
        ends = [
            [
                (host, pin)
                for host, pin in wired.get((p.id, own.id), [])
                if host is not p and host.part.kind != PartKind.PASSIVE
            ]
            for own in pins
        ]
        shared = {h.id for h, _ in ends[0]} & {h.id for h, _ in ends[1]}
        options = [
            (host, pin)
            for host, pin in [*ends[0], *ends[1]]
            if host.id in shared and pin.kind != PinKind.GROUND
        ]
        if options:
            host, pin = min(options, key=lambda o: (o[0].ref, o[1].position))
            out.append(NearSuggestion(placement_id=p.id, ref=p.ref, pin=f"{host.ref}.{pin.name}"))
    return out
