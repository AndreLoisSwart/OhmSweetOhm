import { describe, expect, it } from 'vitest'
import { labelSize, placeLabels } from './labels'
import type { Point, Rect } from './routing'

const box = (at: Point, text: string): Rect => {
  const { width, height } = labelSize(text)
  return { x: at.x - width / 2, y: at.y - height / 2, width, height }
}
const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

describe('placeLabels', () => {
  it('puts a lone label in the middle of its wire', () => {
    const routes = new Map([
      [
        'w',
        [
          { x: 0, y: 100 },
          { x: 400, y: 100 },
        ],
      ],
    ])
    expect(placeLabels(routes, [{ id: 'w', text: 'SDA' }], []).get('w')).toEqual({
      x: 200,
      y: 100,
      crowded: false,
    })
  })

  it('slides labels on neighbouring wires apart', () => {
    const routes = new Map([
      [
        'p',
        [
          { x: 0, y: 100 },
          { x: 400, y: 100 },
        ],
      ],
      [
        'q',
        [
          { x: 0, y: 110 },
          { x: 400, y: 110 },
        ],
      ],
    ])
    const placed = placeLabels(
      routes,
      [
        { id: 'p', text: '5V rail' },
        { id: 'q', text: '5V rail (fused)' },
      ],
      [],
    )
    expect(placed.get('p')!.y).toBe(100)
    expect(placed.get('q')!.y).toBe(110)
    expect(
      overlaps(box(placed.get('p')!, '5V rail'), box(placed.get('q')!, '5V rail (fused)')),
    ).toBe(false)
  })

  it('labels a wire on its own branch, not the trunk it shares', () => {
    // p and q share the run along y = 100, then q branches down to y = 300.
    const routes = new Map([
      [
        'p',
        [
          { x: 0, y: 100 },
          { x: 400, y: 100 },
        ],
      ],
      [
        'q',
        [
          { x: 0, y: 100 },
          { x: 300, y: 100 },
          { x: 300, y: 300 },
          { x: 400, y: 300 },
        ],
      ],
    ])
    const at = placeLabels(routes, [{ id: 'q', text: 'Radar 5V' }], []).get('q')!
    expect(at.y).toBeGreaterThan(100)
  })

  it('keeps off cards', () => {
    const routes = new Map([
      [
        'w',
        [
          { x: 0, y: 100 },
          { x: 400, y: 100 },
        ],
      ],
    ])
    const card = { x: 150, y: 80, width: 100, height: 60 } // over the middle
    const at = placeLabels(routes, [{ id: 'w', text: 'SCL' }], [card]).get('w')!
    expect(overlaps(box(at, 'SCL'), card)).toBe(false)
  })

  it('leaves out wires with no route', () => {
    expect(placeLabels(new Map(), [{ id: 'w', text: 'x' }], []).size).toBe(0)
  })

  it('slides along its wire to leave a crossing wire and its own bend in view', () => {
    const routes = new Map([
      [
        'w',
        [
          { x: 0, y: 100 },
          { x: 400, y: 100 },
          { x: 400, y: 200 },
        ],
      ],
      [
        'x',
        [
          { x: 250, y: 0 },
          { x: 250, y: 300 },
        ],
      ],
    ])
    const at = box(placeLabels(routes, [{ id: 'w', text: 'Backlight' }], []).get('w')!, 'Backlight')
    expect(at.y).toBeLessThan(100)
    expect(at.x > 250 || at.x + at.width < 250).toBe(true)
    expect(at.x + at.width).toBeLessThanOrEqual(400)
  })

  it('marks a label with nowhere clear to go, and gives its place to others', () => {
    // Two cards 60 px apart: a short wire between them, crossed by a long one.
    const routes = new Map([
      [
        'short',
        [
          { x: 100, y: 50 },
          { x: 160, y: 50 },
        ],
      ],
      [
        'long',
        [
          { x: 130, y: -200 },
          { x: 130, y: 300 },
        ],
      ],
    ])
    const cards: Rect[] = [
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 160, y: 0, width: 100, height: 100 },
    ]
    const placed = placeLabels(
      routes,
      [
        { id: 'short', text: 'Speaker - (NOT ground)' },
        { id: 'long', text: 'SDA' },
      ],
      cards,
    )
    expect(placed.get('short')!.crowded).toBe(true)
    expect(placed.get('long')!.crowded).toBe(false)
  })
})
