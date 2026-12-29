// Keep close on the board: the ring round a pin that a part belongs within, live while
// either of them is dragged. The server's check (too_far) is the judge; this is the same sum.
import type { DesignDetail, LayoutDetail } from '@/api/generated/model'
import { pinsOnNet } from '@/features/designs/canvas/near'
import { pinName } from '@/features/designs/canvas/model'
import type { Cell } from './geometry'

export interface NearRing {
  /** The part that belongs inside. */
  id: number
  ref: string
  pin: string
  centre: Cell
  holes: number
  /** How far it is now, in holes; null while it isn't on the board. */
  distance: number | null
  outside: boolean
}

/** Where a part's pins are at the moment, by pin name: dragged, or about to be put down. */
export interface Moving {
  id: number
  pins: Map<string, Cell>
}

/** The rings that matter to one part: round the pin it belongs near, and round its own pins
 * that others belong near. */
export function nearRings(
  layout: Pick<LayoutDetail, 'parts' | 'connectors'>,
  design: DesignDetail,
  about: number,
  moving: Moving | null,
): NearRing[] {
  const pinsOf = (id: number): Map<string, Cell> => {
    if (moving?.id === id) return moving.pins
    const part = layout.parts.find((p) => p.placement_id === id && p.on_board)
    return new Map(part?.pins.map((p) => [pinName(p.key), { strip: p.strip, hole: p.hole }]))
  }
  const cellOf = (id: number, key: string): Cell | null => {
    const own = pinsOf(id).get(pinName(key))
    if (own) return own
    // A part off the board: where a connector brings its pin.
    for (const c of layout.connectors)
      for (const p of c.pins)
        if (p.pin === key && p.strip != null && p.hole != null)
          return { strip: p.strip, hole: p.hole }
    return null
  }
  return design.placements.flatMap((p) => {
    if (!p.near || (p.id !== about && p.near.placement_id !== about)) return []
    const centre = cellOf(p.near.placement_id, p.near.pin)
    if (!centre) return []
    const pins = pinsOf(p.id)
    const same = pinsOnNet(design, p.id).flatMap((name) => pins.get(name) ?? [])
    const from = same.length ? same : [...pins.values()]
    const distance = from.length
      ? Math.min(...from.map((c) => Math.hypot(c.strip - centre.strip, c.hole - centre.hole)))
      : null
    return [
      {
        id: p.id,
        ref: p.ref,
        pin: p.near.pin,
        centre,
        holes: p.near.holes,
        distance,
        outside: distance !== null && distance > p.near.holes + 0.01,
      },
    ]
  })
}
