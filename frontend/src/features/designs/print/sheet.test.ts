import { describe, expect, it } from 'vitest'
import { station } from '../canvas/fixtures'
import { pinTable, sheetSteps } from './sheet'

describe('sheetSteps', () => {
  const [one, two, rest] = sheetSteps(station())

  it('has a block per build step, then the parts not ordered', () => {
    expect([one.title, two.title, rest.title]).toEqual(['Step 1', 'Step 2', 'Not in build order'])
    expect(two.placements.map((p) => p.ref)).toEqual(['bme', 'cap'])
  })

  it('gives a wire to the later of its two parts’ steps, this step’s end first', () => {
    expect(one.wires).toEqual([])
    expect(two.wires.map((w) => `${w.here} → ${w.there} (${w.from})`)).toEqual([
      'bme.SCL → esp.GPIO22 (step 1)',
      'bme.SDA → esp.GPIO21 (step 1)',
      'bme.GND → esp.GND (step 1)',
      'bme.VIN → esp.3V3 (step 1)',
      'cap.N → esp.GND (step 1)',
      'cap.P → esp.3V3 (step 1)',
    ])
  })

  it('draws the step’s parts and the earlier parts they’re wired to, power as stubs', () => {
    expect(two.diagram.placements.map((p) => p.ref)).toEqual(['esp', 'bme', 'cap'])
    expect([...two.context]).toEqual([10])
    expect(two.diagram.wires.map((w) => `${w.a} ${w.b}`)).toEqual([
      'esp.GPIO21 bme.SDA',
      'esp.GPIO22 bme.SCL',
    ])
    expect(two.stubs.some((s) => !s.power)).toBe(false)
    expect(two.stubs).toContainEqual({ key: 'bme.VIN', text: '3V3', power: true })
    // Stubs go on the step's own parts, not on the context.
    expect(two.stubs.some((s) => s.key.startsWith('esp.'))).toBe(false)
    // The board's wires belong to step 2, so step 1 shows none of them yet.
    expect(one.stubs).toEqual([])
  })
})

describe('pinTable', () => {
  it('lists the board’s wired pins and where they go', () => {
    const rows = pinTable(station(), 'esp')
    expect(rows.find((r) => r.pin === 'GPIO21')).toMatchObject({ net: 'SDA', to: ['bme.SDA'] })
    expect(rows.find((r) => r.pin === '3V3')?.to).toEqual(['bme.VIN', 'cap.P'])
    expect(rows.some((r) => r.pin === 'GPIO23')).toBe(false)
  })
})
