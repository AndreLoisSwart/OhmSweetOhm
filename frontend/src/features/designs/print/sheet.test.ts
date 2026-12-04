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

  it('draws the step’s parts and the earlier parts they’re wired to, with every wire between them', () => {
    expect(two.diagram.placements.map((p) => p.ref)).toEqual(['esp', 'bme', 'cap'])
    expect([...two.context]).toEqual([10])
    expect(two.diagram.wires.map((w) => `${w.a} ${w.b}`)).toEqual([
      'esp.GPIO21 bme.SDA',
      'esp.GPIO22 bme.SCL',
      'esp.3V3 bme.VIN',
      'esp.GND bme.GND',
      'cap.P esp.3V3',
      'cap.N esp.GND',
    ])
    // Nothing leads anywhere not shown, so no stubs.
    expect(two.stubs).toEqual([])
    // The board's wires belong to step 2, so step 1 shows none of them yet.
    expect(one.stubs).toEqual([])
  })

  it('stubs a supply or ground wire that leads to a part not shown, with the net', () => {
    // The LED is built in step 1 and only reached by a ground wire: not brought in.
    const design = station()
    design.placements.find((p) => p.ref === 'led')!.build_step = 1
    const led = design.placements.find((p) => p.ref === 'led')!.id
    design.wires.push({
      ...design.wires[0],
      id: 99,
      a: 'cap.N',
      b: 'led.K',
      a_placement_id: 12,
      b_placement_id: led,
    })
    design.nets.find((n) => n.name === 'GND')!.pins.push('led.K')
    const step = sheetSteps(design)[1]
    expect(step.diagram.placements.map((p) => p.ref)).not.toContain('led')
    expect(step.stubs).toEqual([{ key: 'cap.N', text: 'GND · step 1', power: true }])
  })

  it('stubs a supply or ground net drawn here that reaches parts in other steps, once', () => {
    // The LED is built in step 3, grounded to the board.
    const design = station()
    const led = design.placements.find((p) => p.ref === 'led')!
    led.build_step = 3
    design.wires.push({
      ...design.wires[0],
      id: 99,
      a: 'led.K',
      b: 'esp.GND',
      a_placement_id: led.id,
      b_placement_id: 10,
    })
    design.nets.find((n) => n.name === 'GND')!.pins.push('led.K')
    const [, two, three] = sheetSteps(design)
    // Step 2 draws GND between the board and its parts; it leads on to the LED, from the board.
    expect(two.stubs).toEqual([{ key: 'esp.GND', text: 'GND · step 3', power: true }])
    // Step 3's ground wire leads to the board, not shown: its stub says where GND goes.
    expect(three.stubs).toEqual([{ key: 'led.K', text: 'GND · steps 1, 2', power: true }])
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
