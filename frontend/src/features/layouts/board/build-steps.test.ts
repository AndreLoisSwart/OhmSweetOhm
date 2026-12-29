import { describe, expect, it } from 'vitest'
import type { BuildStepOut, DesignDetail, LayoutDetail } from '@/api/generated/model'
import { boardShading, layoutAt, stepIndex, stepItems } from './build-steps'

const design = {
  nets: [
    { name: 'GND', pins: ['m.GND', 'c.K'] },
    { name: 'SIG', pins: ['m.SIG', 's.SIG'] },
  ],
} as unknown as DesignDetail

const step = (number: number, kind: string, fields: Partial<BuildStepOut> = {}) =>
  ({ number, kind, items: [], parts: [], connectors: [], ...fields }) as unknown as BuildStepOut

// A perfboard row of pads, A1 to A9. Module m (socketed) has GND at A1, a second ground
// at A9 joined inside it, and SIG at A5; c's K is at A3; J1 at A7 carries s.SIG.
const steps = [
  step(1, 'headers', { parts: ['m'] }),
  step(2, 'connectors', { connectors: ['J1'] }),
  step(3, 'parts', { parts: ['c'] }),
  step(4, 'traces', { items: ['1 trace'] }),
  step(5, 'traces', { items: ['1 trace'] }),
  step(6, 'check'),
  step(7, 'plug_in', { parts: ['m'] }),
  step(8, 'plug_in', { parts: ['s'], connectors: ['J1'] }),
]
const pin = (key: string, hole: number) => ({ key, at: `A${hole}`, strip: 1, hole })
const part = (id: number, ref: string, at: number | null, plugged: number | null, pins: object[]) =>
  ({ placement_id: id, ref, on_board: at !== null, step: at, plugged_step: plugged, pins }) as const
const layout = {
  board_type: 'perfboard',
  strips: 1,
  holes: 9,
  build_steps: steps,
  jumpers: [],
  traces: [
    { id: 10, step: 4, touches: ['A1', 'A2', 'A3'] },
    { id: 11, step: 5, touches: ['A5', 'A6', 'A7'] },
  ],
  connectors: [
    { id: 20, ref: 'J1', step: 2, pins: [{ index: 1, pin: 's.SIG', strip: 1, hole: 7 }] },
  ],
  parts: [
    part(1, 'm', 1, 7, [pin('m.GND', 1), pin('m.GND2', 9), pin('m.SIG', 5)]),
    part(2, 'c', 3, null, [pin('c.K', 3)]),
    part(3, 's', null, 8, []),
  ],
  segments: Array.from({ length: 9 }, (_, i) => ({
    a_strip: 1,
    a_hole: i + 1,
    b_strip: 1,
    b_hole: i + 1,
  })),
  links: [{ a: 'm.SIG', b: 's.SIG' }],
  joins: [['m.GND', 'm.GND2']],
} as unknown as LayoutDetail

describe('board build steps', () => {
  it('finds a step and what it brings', () => {
    expect(stepIndex(steps, 4)).toBe(3)
    expect(stepIndex(steps, 99)).toBe(7)
    expect(stepIndex([], 1)).toBe(-1)
    expect(stepItems(steps[7])).toEqual(['s', 'J1'])
  })

  it('greys earlier steps, fades later ones, and lights what is plugged in', () => {
    const traces = boardShading(layout, steps[3])
    expect([traces.part(1), traces.part(2), traces.connector(20)]).toEqual(['dim', 'dim', 'dim'])
    expect([traces.trace(10), traces.trace(11)]).toEqual(['normal', 'faded'])
    const check = boardShading(layout, steps[5])
    expect([check.part(1), check.connector(20), check.trace(10)]).toEqual(Array(3).fill('normal'))
    const module = boardShading(layout, steps[6])
    expect([module.part(1), module.part(2), module.connector(20)]).toEqual(['normal', 'dim', 'dim'])
    const cable = boardShading(layout, steps[7])
    expect([cable.part(1), cable.connector(20)]).toEqual(['dim', 'normal'])
  })

  it('shows the board as it is by a step', () => {
    const one = layoutAt(layout, design, steps[0], false)
    expect(one.parts.map((p) => p.ref)).toEqual(['m', 's'])
    expect(one.connectors).toEqual([])
    expect(one.links).toEqual([])
    expect(layoutAt(layout, design, steps[1], false).links).toHaveLength(1)

    const nets = (l: LayoutDetail) => l.segments.map((s) => s.nets.join())
    const four = layoutAt(layout, design, steps[3], false)
    expect(four.traces.map((t) => t.id)).toEqual([10])
    expect(nets(four).slice(0, 7)).toEqual(['GND', 'GND', 'GND', '', 'SIG', '', 'SIG'])
    // The second ground is ground, not a short, even before the module joins them.
    expect(nets(four)[8]).toBe('GND')
    expect(four.segments.some((s) => s.short)).toBe(false)
    expect(four.joins).toEqual([])
    expect(layoutAt(layout, design, steps[6], false).joins).toHaveLength(1)

    // Ghosted, later things stay, but the tints still follow the step.
    const ghosted = layoutAt(layout, design, steps[3], true)
    expect(ghosted.traces).toHaveLength(2)
    expect(nets(ghosted)).toEqual(nets(four))
  })
})
