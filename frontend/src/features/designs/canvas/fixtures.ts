// A test design: an ESP32 with a BME280 on I2C (step 2), a capacitor on 3V3 and GND that
// belongs to the sensor's step but is wired to the board, and an LED wired to nothing.
import type { CanvasPart, DesignDetail, PartKind, WireOut } from '@/api/generated/model'
import type { Rotation } from '@/features/parts/card/layout'
import { BME280, ESP32_DEVKIT_V1, type Part } from '@/features/parts/card/sample-parts'

export const canvasPart = (id: number, part: Part, kind: PartKind): CanvasPart => ({
  id,
  name: part.name,
  kind,
  logic_voltage: '3v3',
  series: false,
  verified: true,
  pins: part.pins.map((p, i) => ({
    ...p,
    id: id * 100 + i,
    wokwi_name: null,
    tie: null,
    code_name: null,
    default_code_name: null,
    x_mm: null,
    y_mm: null,
  })),
})

const CAP: Part = {
  name: 'Capacitor',
  pins: [
    { name: 'P', kind: 'power_in', side: 'left', position: 0, functions: [], flags: [] },
    { name: 'N', kind: 'ground', side: 'right', position: 0, functions: [], flags: [] },
  ],
} as unknown as Part

export const LED: Part = {
  name: 'LED',
  pins: [
    { name: 'A', kind: 'gpio', side: 'left', position: 0, functions: [], flags: [] },
    { name: 'K', kind: 'ground', side: 'right', position: 0, functions: [], flags: [] },
  ],
} as unknown as Part

let wireId = 1
export const wire = (a: string, b: string, ids: Record<string, number>): WireOut => ({
  id: wireId++,
  a,
  b,
  a_placement_id: ids[a.split('.')[0]],
  a_pin_id: 0,
  b_placement_id: ids[b.split('.')[0]],
  b_pin_id: 0,
  color: 'blue',
  label: '',
})

export function station(bmeRotation: Rotation = 0): DesignDetail {
  const ids = { esp: 10, bme: 11, cap: 12, led: 13 }
  return {
    id: 1,
    name: 'Station',
    shelf_project_id: null,
    firmware_repo: null,
    tags: [],
    part_count: 4,
    updated_at: '2026-12-01T12:00:00Z',
    created_at: '2026-12-01T12:00:00Z',
    description_md: '',
    parts: [
      canvasPart(1, ESP32_DEVKIT_V1, 'board'),
      canvasPart(2, BME280, 'sensor'),
      canvasPart(3, CAP, 'passive'),
      canvasPart(4, LED, 'other'),
    ],
    placements: [
      { id: 10, ref: 'esp', part_id: 1, x: 400, y: 200, rotation: 0, note: '', build_step: 1 },
      {
        id: 11,
        ref: 'bme',
        part_id: 2,
        x: -500,
        y: 900,
        rotation: bmeRotation,
        note: '',
        build_step: 2,
      },
      { id: 12, ref: 'cap', part_id: 3, x: 0, y: 0, rotation: 0, note: '', build_step: 2 },
      { id: 13, ref: 'led', part_id: 4, x: 50, y: 50, rotation: 0, note: '', build_step: null },
    ],
    wires: [
      wire('esp.GPIO21', 'bme.SDA', ids),
      wire('esp.GPIO22', 'bme.SCL', ids),
      wire('esp.3V3', 'bme.VIN', ids),
      wire('esp.GND', 'bme.GND', ids),
      // The capacitor is wired to the board, but belongs to the sensor's step.
      wire('cap.P', 'esp.3V3', ids),
      wire('cap.N', 'esp.GND', ids),
    ],
    nets: [
      { name: '3V3', pins: ['esp.3V3', 'bme.VIN', 'cap.P'] },
      { name: 'GND', pins: ['esp.GND', 'bme.GND', 'cap.N'] },
      { name: 'SDA', pins: ['esp.GPIO21', 'bme.SDA'] },
      { name: 'SCL', pins: ['esp.GPIO22', 'bme.SCL'] },
    ],
  } as unknown as DesignDetail
}

/** An ESP32 with eight LEDs on the GPIOs down its right side: too many for that side. */
export function crowded(): DesignDetail {
  const gpios = ['GPIO23', 'GPIO22', 'GPIO1', 'GPIO3', 'GPIO21', 'GPIO19', 'GPIO18', 'GPIO5']
  const ids: Record<string, number> = { esp: 10 }
  gpios.forEach((_, i) => (ids[`led${i + 1}`] = 20 + i))
  return {
    ...station(),
    parts: [canvasPart(1, ESP32_DEVKIT_V1, 'board'), canvasPart(4, LED, 'actuator')],
    placements: [
      { id: 10, ref: 'esp', part_id: 1, x: 0, y: 0, rotation: 0, note: '', build_step: 1 },
      ...gpios.map((_, i) => ({
        id: 20 + i,
        ref: `led${i + 1}`,
        part_id: 4,
        x: 0,
        y: 0,
        rotation: 0 as const,
        note: '',
        build_step: 2,
      })),
    ],
    wires: gpios.map((g, i) => wire(`esp.${g}`, `led${i + 1}.A`, ids)),
    nets: gpios.map((g, i) => ({ name: g, pins: [`esp.${g}`, `led${i + 1}.A`] })),
  } as DesignDetail
}
