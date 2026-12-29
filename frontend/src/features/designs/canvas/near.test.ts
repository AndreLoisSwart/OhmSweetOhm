import { describe, expect, it } from 'vitest'
import type { DesignDetail } from '@/api/generated/model'
import { layoutCard } from '@/features/parts/card/layout'
import { arrange } from './arrange'
import { station } from './fixtures'
import { snapshotOf } from './model'
import { followersOf, newOffer, tethers } from './near'

const sizeOf = ({ width, height }: { width: number; height: number }) => ({ width, height })

/** The station with its capacitor (12) kept close to a pin of another part. */
function kept(host = 10, pin?: string): DesignDetail {
  const design = station()
  const placement = design.placements.find((p) => p.id === host)!
  const part = design.parts.find((p) => p.id === placement.part_id)!
  const name = pin ?? part.pins.find((p) => p.kind.startsWith('power'))!.name
  design.placements = design.placements.map((p) =>
    p.id === 12
      ? { ...p, near: { pin: `${placement.ref}.${name}`, placement_id: host, pin_id: 1, holes: 5 } }
      : p,
  )
  return design
}

describe('keep close', () => {
  it('takes the parts kept close along, and theirs', () => {
    const design = kept()
    expect([...followersOf(design, [10])]).toEqual([12])
    expect([...followersOf(design, [10, 12])]).toEqual([])
    expect([...followersOf(design, [11])]).toEqual([])
    design.placements = design.placements.map((p) =>
      p.id === 13 ? { ...p, near: { pin: 'c1.A', placement_id: 12, pin_id: 1, holes: 5 } } : p,
    )
    expect([...followersOf(design, [10])].sort()).toEqual([12, 13])
  })

  it('draws the tether from where the cards are now', () => {
    const design = kept()
    const [still] = tethers(design, new Map())
    const esp = design.placements.find((p) => p.id === 10)!
    const [moved] = tethers(design, new Map([[10, { x: esp.x + 100, y: esp.y }]]))
    expect(moved.to.x - still.to.x).toBe(100)
    expect(moved.from).toEqual(still.from)
  })

  it('arranges the part beside its host, not the one it would hang off otherwise', () => {
    // Without a link it goes beyond the sensor (11), which is right of the board.
    const free = arrange(station())
    const at = arrange(kept())
    expect(free.get(12)!.x).toBeGreaterThan(free.get(11)!.x)
    const middle = (id: number) => at.get(id)!
    expect(middle(12)).not.toEqual(free.get(12))
    expect(middle(12).x).toBeLessThanOrEqual(middle(11).x)
  })

  it('arranges every part once, none overlapping, whatever is kept close to what', () => {
    const ids = [10, 11, 12, 13]
    const links = ids.flatMap((id) => ids.filter((h) => h !== id).map((host) => [id, host]))
    for (const [id, host] of links)
      for (const [id2, host2] of links) {
        // One link per part, and none round in a circle.
        if (id2 === id || (host2 === id && host === id2)) continue
        const design = station()
        const nearTo = new Map([
          [id, host],
          [id2, host2],
        ])
        design.placements = design.placements.map((p) => {
          const to = design.placements.find((o) => o.id === nearTo.get(p.id))
          const pin = design.parts.find((o) => o.id === to?.part_id)?.pins[0]
          return to && pin
            ? {
                ...p,
                near: { pin: `${to.ref}.${pin.name}`, placement_id: to.id, pin_id: 1, holes: 5 },
              }
            : p
        })
        const at = arrange(design)
        expect([...at.keys()].sort()).toEqual(ids)
        const cards = [...at].map(([key, a]) => {
          const placement = design.placements.find((p) => p.id === key)!
          const part = design.parts.find((p) => p.id === placement.part_id)!
          return { x: a.x, y: a.y, ...sizeOf(layoutCard(part, a.rotation)) }
        })
        for (const [i, a] of cards.entries())
          for (const b of cards.slice(i + 1))
            expect(
              a.x + a.width <= b.x ||
                b.x + b.width <= a.x ||
                a.y + a.height <= b.y ||
                b.y + b.height <= a.y,
            ).toBe(true)
      }
  })

  it('keeps the link through undo', () => {
    const near = snapshotOf(kept()).placements.map((p) => p.near?.holes)
    expect(near.filter(Boolean)).toEqual([5])
  })

  it('offers a link only for what new wires bring', () => {
    const before = { ...station(), near_suggestions: [] }
    const suggestion = { placement_id: 12, ref: 'c1', pin: 'esp.3V3' }
    const wire = { ...before.wires[0], id: 999, a: 'c1.A', b: 'esp.3V3' }
    const wired = { ...before, wires: [...before.wires, wire], near_suggestions: [suggestion] }
    expect(newOffer(before, wired)).toEqual(suggestion)
    // The same suggestion back after its link is removed: no wires changed.
    expect(newOffer({ ...wired, near_suggestions: [] }, wired)).toBeNull()
    expect(newOffer(wired, wired)).toBeNull()
  })
})
