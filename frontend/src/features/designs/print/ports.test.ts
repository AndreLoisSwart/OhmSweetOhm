import { describe, expect, it } from 'vitest'
import { BRANCH, placePorts } from './ports'

describe('placePorts', () => {
  const port = { net: 'GND', wires: [1], title: 'GND → led (step 3)' }
  // A wire running right, 200 px, between two cards it leaves and enters.
  const routes = new Map([
    [
      '1',
      [
        { x: 0, y: 100 },
        { x: 200, y: 100 },
      ],
    ],
  ])
  const cards = [
    { x: -100, y: 60, width: 100, height: 80 },
    { x: 200, y: 60, width: 100, height: 80 },
  ]

  it('tees off the middle of the wire, square to it, clear of the cards', () => {
    const [placed] = placePorts([port], routes, cards, [])
    expect(placed.tee).toEqual({ x: 100, y: 100 })
    expect(Math.abs(placed.end.y - placed.tee.y)).toBe(BRANCH)
    expect(placed.end.x).toBe(100)
  })

  it('goes the other way from a label already there', () => {
    const above = { x: 40, y: 0, width: 120, height: 90 }
    const [placed] = placePorts([port], routes, cards, [above])
    expect(placed.end.y).toBeGreaterThan(100)
  })

  it('keeps two ports apart', () => {
    const [a, b] = placePorts([port, { ...port, net: '3V3' }], routes, cards, [])
    const apart =
      a.box.x + a.box.width <= b.box.x ||
      b.box.x + b.box.width <= a.box.x ||
      a.box.y + a.box.height <= b.box.y ||
      b.box.y + b.box.height <= a.box.y
    expect(apart).toBe(true)
  })
})
