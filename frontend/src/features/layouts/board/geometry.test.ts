import { describe, expect, it } from 'vitest'
import type { PinOut } from '@/api/generated/model'
import {
  type BoardView,
  cellAt,
  connectorBoxes,
  frontEdge,
  leadLine,
  cellLabel,
  footprintOffsets,
  holeX,
  MARGIN,
  netColor,
  STEP,
  stripLabel,
  stripY,
} from './geometry'

const top: BoardView = { strips: 24, holes: 37, flipped: false }
const bottom: BoardView = { ...top, flipped: true }

describe('board geometry', () => {
  it('labels strips like the board', () => {
    expect(stripLabel(1)).toBe('A')
    expect(stripLabel(24)).toBe('X')
    expect(stripLabel(27)).toBe('AA')
    expect(cellLabel({ strip: 3, hole: 14 })).toBe('C14')
  })

  it('mirrors the bottom view left to right, keeping each hole', () => {
    expect(holeX(1, top)).toBe(MARGIN + STEP / 2)
    expect(holeX(37, bottom)).toBe(MARGIN + STEP / 2)
    expect(holeX(1, bottom)).toBe(holeX(37, top))
    for (const view of [top, bottom]) {
      const cell = { strip: 5, hole: 12 }
      expect(cellAt(holeX(cell.hole, view) + 5, stripY(cell.strip) - 5, view)).toEqual(cell)
    }
  })

  it('turns footprints as the backend does', () => {
    const pins = [
      { name: 'A', x_mm: 0, y_mm: 0 },
      { name: 'K', x_mm: 2.54, y_mm: 0 },
      { name: 'X', x_mm: 6.5, y_mm: 0 },
      { name: 'N', x_mm: null, y_mm: null },
    ] as PinOut[]
    expect(footprintOffsets(pins, 0)).toEqual([
      { name: 'A', strip: 0, hole: 0 },
      { name: 'K', strip: 0, hole: 1 },
    ])
    // A quarter turn clockwise: along the strip becomes across them.
    expect(footprintOffsets(pins, 90)[1]).toEqual({ name: 'K', strip: 1, hole: -0 })
  })

  it('tints ground, supplies and other nets', () => {
    expect(netColor('GND')).toBe(netColor('GND_2'))
    expect(netColor('3V3')).toBe(netColor('5V'))
    expect(netColor('3V3')).not.toBe(netColor('GND'))
    expect(netColor('bme.SDA')).toBe(netColor('bme.SDA'))
  })
})

describe('frontEdge', () => {
  const view = { strips: 10, holes: 10, flipped: false }
  const box = { strip0: 1, hole0: 1, strip1: 3, hole1: 4 }
  it('faces down the board at rotation 0', () => {
    const e = frontEdge(box, 0, view)
    expect(e.y1).toBe(e.y2)
    expect(e.y1).toBeGreaterThan(frontEdge(box, 180, view).y1)
  })
  it('faces along the holes when turned', () => {
    const e = frontEdge(box, 90, view)
    expect(e.x1).toBe(e.x2)
    expect(e.x1).toBeLessThan(frontEdge(box, 270, view).x1)
  })
})

describe('connectorBoxes', () => {
  const xh = { end_mm: 2.45, back_mm: 2.35, front_mm: 3.4, clear_mm: 0 }
  it('lays a JST-XH housing round its pins, deeper in front', () => {
    const { body, keepClear } = connectorBoxes(xh, 2, 1, 0, { strip: 5, hole: 5 }, 2.54)
    expect(body.hole0).toBeCloseTo(5 - 2.45 / 2.54)
    expect(body.hole1).toBeCloseTo(6 + 2.45 / 2.54)
    expect(5 - body.strip0).toBeLessThan(body.strip1 - 5)
    expect(keepClear).toBeNull()
  })
  it('turns with the connector and keeps room in front of a screw terminal', () => {
    const screw = { end_mm: 2.54, back_mm: 3.6, front_mm: 4, clear_mm: 5 }
    const { body, keepClear } = connectorBoxes(screw, 2, 2, 180, { strip: 5, hole: 5 }, 2.54)
    expect(keepClear!.strip1).toBeCloseTo(body.strip0)
  })
})

describe('leadLine', () => {
  const body = { x: 10, y: 20, width: 10, height: 30 }

  it('runs from a pin outside the body to its nearest edge', () => {
    expect(leadLine({ x: 15, y: 5 }, body)).toEqual({ x1: 15, y1: 5, x2: 15, y2: 20 })
    expect(leadLine({ x: 15, y: 60 }, body)).toEqual({ x1: 15, y1: 60, x2: 15, y2: 50 })
    expect(leadLine({ x: 0, y: 30 }, body)).toEqual({ x1: 0, y1: 30, x2: 10, y2: 30 })
  })

  it('is left out for a pin under the body', () => {
    expect(leadLine({ x: 15, y: 30 }, body)).toBeNull()
  })
})
