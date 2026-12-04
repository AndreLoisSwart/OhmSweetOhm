import { describe, expect, it } from 'vitest'
import { station } from '../canvas/fixtures'
import { pinTable, sheetSteps, stepList } from './sheet'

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
    expect(step.stubs).toEqual([{ key: 'cap.N', text: 'GND → led (step 1)', power: true }])
    // The net already leads off on the stub: no port as well.
    expect(step.ports).toEqual([])
  })

  it('gives a supply or ground net drawn here that reaches other steps a port, once', () => {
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
    // Step 2 draws GND between the board and its parts; it leads on to the LED: a port, teed
    // off the step's GND wires.
    expect(two.stubs).toEqual([])
    expect(two.ports).toEqual([
      {
        net: 'GND',
        // esp.GND – bme.GND and cap.N – esp.GND.
        wires: two.diagram.wires.filter((w) => [w.a, w.b].includes('esp.GND')).map((w) => w.id),
        title: 'GND → led (step 3)',
      },
    ])
    // Step 3's ground wire leads to the board, not shown: its stub says where GND goes.
    expect(three.stubs).toEqual([
      { key: 'led.K', text: 'GND → esp, bme, cap (steps 1, 2)', power: true },
    ])
    expect(three.ports).toEqual([])
  })

  it('names what feeds a supply net first, then what else it reaches', () => {
    // Step 2 without its I2C wires: the board isn't brought in, so 3V3 leads off to it. An
    // LED in step 3 is on 3V3 too.
    const design = station()
    const led = design.placements.find((p) => p.ref === 'led')!
    led.build_step = 3
    design.wires = design.wires.filter((w) => !w.a.includes('GPIO') && !w.b.includes('GPIO'))
    design.wires.push({
      ...design.wires[0],
      id: 98,
      a: 'led.A',
      b: 'cap.P',
      a_placement_id: led.id,
      b_placement_id: 12,
    })
    design.nets.find((n) => n.name === '3V3')!.pins.push('led.A')
    const two = sheetSteps(design)[1]
    expect(two.stubs.filter((s) => s.key === 'bme.VIN' || s.key === 'cap.P')).toEqual([
      { key: 'bme.VIN', text: '3V3 ← esp (step 1), also led (step 3)', power: true },
      { key: 'cap.P', text: '3V3 ← esp (step 1), also led (step 3)', power: true },
    ])
  })
})

describe('stepList', () => {
  it('joins runs of three or more', () => {
    expect(stepList([4])).toBe('step 4')
    expect(stepList([2, 3, 4, 5, 7, 9, 8])).toBe('steps 2–5, 7–9')
    expect(stepList([7, 8])).toBe('steps 7, 8')
    expect(stepList([2, null])).toBe('step 2, not in build order')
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
