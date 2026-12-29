import { describe, expect, it } from 'vitest'
import { inkOn, pinNames, placeNames } from './connector-labels'
import { type BoardView, holeX, netColor, stripY } from './geometry'

const view: BoardView = { strips: 20, holes: 30, flipped: false }

const row = (rotation: number, strip: number, hole: number) => ({
  rotation,
  body: null,
  pins: ['mic.SCK', 'mic.WS'].map((pin, i) => ({
    index: i + 1,
    pin,
    placement_id: 1,
    pin_id: i,
    strip: rotation === 90 ? strip + i : rotation === 270 ? strip - i : strip,
    hole: rotation === 0 ? hole + i : rotation === 180 ? hole - i : hole,
  })),
})

describe('connector pin names', () => {
  it('drops the part when the whole connector goes to it', () => {
    const names = pinNames([
      { index: 1, pin: 'mic.SCK' },
      { index: 2, pin: null },
      { index: 3, pin: 'mic.GND' },
    ])
    expect([...names]).toEqual([
      [1, 'SCK'],
      [3, 'GND'],
    ])
  })

  it('keeps the part when several share the connector', () => {
    const names = pinNames([
      { index: 1, pin: 'mic.SCK' },
      { index: 2, pin: 'amp.SCK' },
    ])
    expect([...names.values()]).toEqual(['mic.SCK', 'amp.SCK'])
  })

  it('puts names in front, turned when the pins run along a strip', () => {
    const down = placeNames(row(0, 10, 10), view)
    expect(down.side).toBe('down')
    expect(down.names.every((n) => n.turned)).toBe(true)
    expect(down.names[0].x + down.names[0].width / 2).toBeCloseTo(holeX(10, view))

    const left = placeNames(row(90, 10, 15), view)
    expect(left.side).toBe('left')
    expect(left.names[1].turned).toBe(false)
    expect(left.names[1].y + left.names[1].height / 2).toBeCloseTo(stripY(11))
  })

  it('swaps left and right on the copper side', () => {
    expect(placeNames(row(90, 10, 15), { ...view, flipped: true }).side).toBe('right')
  })

  it('goes behind the housing when there is no room in front', () => {
    expect(placeNames(row(90, 10, 1), view).side).toBe('right')
    expect(placeNames(row(0, 20, 10), view).side).toBe('up')
  })

  it('picks readable ink for a net tint', () => {
    expect(inkOn(netColor('GND'))).toBe('white')
    expect(inkOn('oklch(0.75 0.14 95)')).toBe('black')
  })
})
