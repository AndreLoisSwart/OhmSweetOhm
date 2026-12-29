import { describe, expect, it } from 'vitest'
import type { DesignDetail, LayoutDetail } from '@/api/generated/model'
import { nearRings } from './near'

const design = {
  placements: [
    { id: 1, ref: 'esp', near: null },
    { id: 2, ref: 'c1', near: { pin: 'esp.5V', placement_id: 1, pin_id: 9, holes: 5 } },
  ],
  nets: [{ name: '5V', pins: ['esp.5V', 'c1.A'] }],
} as unknown as DesignDetail

const part = (id: number, ref: string, pins: [string, number, number][]) => ({
  placement_id: id,
  ref,
  on_board: true,
  pins: pins.map(([name, strip, hole]) => ({ key: `${ref}.${name}`, strip, hole })),
})
const layout = {
  parts: [
    part(1, 'esp', [['5V', 3, 3]]),
    part(2, 'c1', [
      ['A', 3, 9],
      ['B', 3, 5],
    ]),
  ],
  connectors: [],
} as unknown as LayoutDetail

describe('nearRings', () => {
  it("measures from the part's pin on that net, not its nearest one", () => {
    const [ring] = nearRings(layout, design, 2, null)
    expect(ring).toMatchObject({ pin: 'esp.5V', distance: 6, outside: true })
    expect(ring.centre).toEqual({ strip: 3, hole: 3 })
  })

  it('follows either part while it is dragged', () => {
    const near = { id: 2, pins: new Map([['A', { strip: 3, hole: 8 }]]) }
    expect(nearRings(layout, design, 2, near)[0]).toMatchObject({ distance: 5, outside: false })
    const host = { id: 1, pins: new Map([['5V', { strip: 3, hole: 8 }]]) }
    expect(nearRings(layout, design, 1, host)[0]).toMatchObject({ distance: 1, outside: false })
  })

  it('uses the connector of a part off the board, and shows none without one', () => {
    const off = { ...layout, parts: [layout.parts[1]] }
    expect(nearRings(off, design, 2, null)).toEqual([])
    const connectors = [{ pins: [{ pin: 'esp.5V', strip: 3, hole: 7 }] }]
    const cabled = { ...off, connectors } as unknown as LayoutDetail
    expect(nearRings(cabled, design, 2, null)[0].distance).toBe(2)
  })
})
