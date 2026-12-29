// Keep close (docs/data-model.md) on the schematic: the dashed tether from a part to the pin
// it belongs near, the parts that come along when one is moved, and when to offer a link.
import type { DesignDetail, NearSuggestion } from '@/api/generated/model'
import { layoutCard, type Rotation } from '@/features/parts/card/layout'
import { netsByPin, partsById, pinName } from './model'
import type { Point } from './routing'

/** Parts kept close to any of these, directly or through another; without these. */
export function followersOf(design: DesignDetail, ids: Iterable<number>): Set<number> {
  const hosts = new Set(ids)
  const found = new Set<number>()
  for (let before = -1; before !== found.size;) {
    before = found.size
    for (const p of design.placements) {
      if (!p.near || hosts.has(p.id)) continue
      if (hosts.has(p.near.placement_id) || found.has(p.near.placement_id)) found.add(p.id)
    }
  }
  return found
}

/** The part's own pins on the net of the pin it's kept close to: what the distance is
 * measured from. None when they aren't joined. */
export function pinsOnNet(design: DesignDetail, placementId: number): string[] {
  const placement = design.placements.find((p) => p.id === placementId)
  if (!placement?.near) return []
  const net = netsByPin(design).get(placement.near.pin)
  return (net?.pins ?? []).filter((key) => key.startsWith(`${placement.ref}.`)).map(pinName)
}

export interface Tether {
  id: number
  /** The near part's end, and the host pin's. */
  from: Point
  to: Point
  label: string
}

/** The tethers, from where the cards are now (they may be being dragged). */
export function tethers(design: DesignDetail, positions: Map<number, Point>): Tether[] {
  const parts = partsById(design)
  const card = (id: number) => {
    const placement = design.placements.find((p) => p.id === id)
    if (!placement) return null
    const layout = layoutCard(parts.get(placement.part_id)!, placement.rotation as Rotation)
    const at = positions.get(id) ?? placement
    return {
      layout,
      pin: (name: string): Point | null => {
        const slot = layout.slots.find((s) => s.pin.name === name)
        return slot ? { x: at.x + slot.x, y: at.y + slot.y } : null
      },
      middle: { x: at.x + layout.width / 2, y: at.y + layout.height / 2 },
    }
  }
  return design.placements.flatMap((p) => {
    if (!p.near) return []
    const mine = card(p.id)
    const to = card(p.near.placement_id)?.pin(pinName(p.near.pin))
    if (!mine || !to) return []
    const [own] = pinsOnNet(design, p.id)
    return [
      {
        id: p.id,
        from: (own && mine.pin(own)) || mine.middle,
        to,
        label: `${p.ref} is kept within ${p.near.holes} holes of ${p.near.pin}`,
      },
    ]
  })
}

/**
 * The link to offer after a change: a suggestion the new wires brought. Not one that comes
 * back because its link was just removed (or undone).
 */
export function newOffer(before: DesignDetail, after: DesignDetail): NearSuggestion | null {
  const had = new Set(before.wires.map((w) => `${w.a}|${w.b}`))
  if (!after.wires.some((w) => !had.has(`${w.a}|${w.b}`))) return null
  const known = new Set(before.near_suggestions.map((s) => s.placement_id))
  return (
    after.near_suggestions.find(
      (s) =>
        !known.has(s.placement_id) && !before.placements.find((p) => p.id === s.placement_id)?.near,
    ) ?? null
  )
}
