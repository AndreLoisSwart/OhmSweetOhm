import { describe, expect, it } from 'vitest'
import {
  liveJunctions,
  midpoint,
  type Point,
  type Rect,
  roundedPath,
  route,
  routeFor,
  routeWires,
  type WireToRoute,
} from './routing'

const A: Rect = { x: 0, y: 0, width: 200, height: 360 }
const B: Rect = { x: 400, y: 60, width: 120, height: 140 }

/** Whether a horizontal or vertical segment passes through a card's inside. */
function crosses(p: Point, q: Point, r: Rect): boolean {
  const [x0, x1] = [Math.min(p.x, q.x), Math.max(p.x, q.x)]
  const [y0, y1] = [Math.min(p.y, q.y), Math.max(p.y, q.y)]
  return x0 < r.x + r.width && x1 > r.x && y0 < r.y + r.height && y1 > r.y
}

const segments = (points: Point[]) => points.slice(1).map((q, i) => [points[i], q] as const)

describe('routeWires', () => {
  it('draws facing pins at the same height as one straight line', () => {
    const routes = routeWires(
      [A, B],
      [{ id: 'w', a: { x: 200, y: 110, side: 'right' }, b: { x: 400, y: 110, side: 'left' } }],
    )
    expect(routes.get('w')).toEqual([
      { x: 200, y: 110 },
      { x: 400, y: 110 },
    ])
  })

  it('goes around a card rather than through it', () => {
    // From A's left side to B's left side: the straight way crosses A.
    const routes = routeWires(
      [A, B],
      [{ id: 'w', a: { x: 0, y: 50, side: 'left' }, b: { x: 400, y: 110, side: 'left' } }],
    )
    const route = routes.get('w')!
    expect(route).toBeDefined()
    for (const [p, q] of segments(route.slice(1, -1))) {
      expect(crosses(p, q, A)).toBe(false)
      expect(crosses(p, q, B)).toBe(false)
    }
    expect(route[0]).toEqual({ x: 0, y: 50 })
    expect(route.at(-1)).toEqual({ x: 400, y: 110 })
  })

  it('spreads wires that would share a path onto separate tracks', () => {
    const wires = [50, 70, 90].map((y, i) => ({
      id: `w${i}`,
      a: { x: 200, y, side: 'right' as const },
      b: { x: 400, y: 190 - i * 20, side: 'left' as const },
    }))
    const routes = routeWires([A, B], wires)
    // Every wire turns down or up somewhere between the cards; no two on the same x.
    const verticals = [...routes.values()].flatMap((points) =>
      segments(points)
        .filter(([p, q]) => p.x === q.x && p.y !== q.y)
        .map(([p]) => p.x),
    )
    expect(routes.size).toBe(3)
    expect(new Set(verticals).size).toBe(verticals.length)
  })

  it("doesn't run through another pin's stub", () => {
    // Two pins one above the other on A's right side; the wire from the lower one must
    // not pass the upper one's stub end.
    const routes = routeWires(
      [A, B],
      [
        { id: 'low', a: { x: 200, y: 110, side: 'right' }, b: { x: 400, y: 90, side: 'left' } },
        { id: 'up', a: { x: 200, y: 90, side: 'right' }, b: { x: 400, y: 190, side: 'left' } },
      ],
    )
    const stubOfUpper = { x: 220, y: 90 }
    for (const [p, q] of segments(routes.get('low')!)) {
      const onIt =
        (p.x === q.x &&
          p.x === stubOfUpper.x &&
          Math.min(p.y, q.y) <= 90 &&
          Math.max(p.y, q.y) >= 90) ||
        (p.y === q.y &&
          p.y === stubOfUpper.y &&
          Math.min(p.x, q.x) <= 220 &&
          Math.max(p.x, q.x) >= 220)
      expect(onIt).toBe(false)
    }
  })
})

describe('path helpers', () => {
  it('rounds corners and finds the middle', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]
    expect(roundedPath(points)).toBe('M 0 0 L 94 0 Q 100 0 100 6 L 100 100')
    expect(midpoint(points)).toEqual({ x: 100, y: 0 })
  })
})

describe('routeFor', () => {
  const route = [
    { x: 200, y: 110 },
    { x: 300, y: 110 },
    { x: 300, y: 210 },
    { x: 400, y: 210 },
  ]

  it('draws the route as computed, not from the measured handle ends', () => {
    // React Flow's ends a few pixels off (a left/right handle's edge, or a re-measure).
    expect(routeFor(route, { x: 205, y: 113 }, { x: 395, y: 207 })).toBe(route)
  })

  it('gives up on a route that no longer meets the pins', () => {
    // The card at the far end is being dragged and isn't saved yet.
    expect(routeFor(route, { x: 200, y: 110 }, { x: 420, y: 230 })).toBeNull()
    expect(routeFor(undefined, { x: 0, y: 0 }, { x: 0, y: 0 })).toBeNull()
  })

  it('goes along when both ends are dragged together', () => {
    // Two pins of one part, or parts kept close: the measured ends still a few pixels off.
    const along = routeFor(route, { x: 235, y: 90 }, { x: 425, y: 190 }, { x: 30, y: -20 })
    expect(along).toEqual(route.map((p) => ({ x: p.x + 30, y: p.y - 20 })))
    // Only the source's card moved.
    expect(routeFor(route, { x: 230, y: 90 }, { x: 400, y: 210 }, { x: 30, y: -20 })).toBeNull()
  })

  it("keeps a new route while the card's own record is still the old one", () => {
    expect(routeFor(route, { x: 200, y: 110 }, { x: 400, y: 210 }, { x: 30, y: -20 })).toBe(route)
  })
})

describe('liveJunctions', () => {
  // Two wires sharing a trunk from the left, parting at 100,0.
  const routes = new Map([
    [
      'a',
      [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
      ],
    ],
    [
      'b',
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ],
    ],
  ])
  const wires = [
    { id: 'a', net: 'GND' },
    { id: 'b', net: 'GND' },
  ]
  const dot = { x: 100, y: 0, net: 'GND' }

  it('leaves the dots alone when nothing is dragged', () => {
    expect(liveJunctions([dot], routes, wires, () => ({ x: 0, y: 0 }))).toEqual([dot])
  })

  it('drops a dot when a wire that met there has lost its route', () => {
    const movedBy = (id: string) => (id === 'b' ? null : { x: 0, y: 0 })
    expect(liveJunctions([dot], routes, wires, movedBy)).toEqual([])
  })

  it('takes a dot along when its wires all move together', () => {
    expect(liveJunctions([dot], routes, wires, () => ({ x: 20, y: 10 }))).toEqual([
      { x: 120, y: 10, net: 'GND' },
    ])
  })
})

describe('parts close together', () => {
  it('squeezes a hemmed-in wire through the gap, never through a card', () => {
    // Two cards 40 px apart, and pins above and below the one in the middle.
    const left: Rect = { x: 0, y: 0, width: 100, height: 200 }
    const right: Rect = { x: 140, y: 0, width: 100, height: 200 }
    const far: Rect = { x: 400, y: 0, width: 100, height: 200 }
    const wire = (id: string, y: number): WireToRoute => ({
      id,
      a: { x: 100, y, side: 'right' },
      b: { x: 400, y, side: 'left' },
    })
    const routes = routeWires([left, right, far], [wire('p', 80), wire('q', 100), wire('r', 120)])
    expect(routes.size).toBe(3)
    for (const points of routes.values())
      for (const [p, q] of segments(points))
        for (const card of [left, right, far]) expect(crosses(p, q, card)).toBe(false)
  })
})

/** The 10 px steps a route runs along, as "x,y>x,y" strings. */
function steps(points: Point[]): Set<string> {
  const out = new Set<string>()
  for (const [p, q] of segments(points)) {
    const n = Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y)) / 10
    for (let i = 0; i < n; i++) {
      const a = { x: p.x + ((q.x - p.x) / n) * i, y: p.y + ((q.y - p.y) / n) * i }
      const b = { x: p.x + ((q.x - p.x) / n) * (i + 1), y: p.y + ((q.y - p.y) / n) * (i + 1) }
      const [s, e] = [a, b].sort((u, v) => u.x - v.x || u.y - v.y)
      out.add(`${s.x},${s.y}>${e.x},${e.y}`)
    }
  }
  return out
}

const shared = (a: Point[], b: Point[]) => [...steps(a)].filter((s) => steps(b).has(s)).length

describe('same-net wires', () => {
  // Two pins on A's right side going to two pins on B's left side.
  const pair = (net?: [string, string]): WireToRoute[] => [
    {
      id: 'p',
      a: { x: 200, y: 90, side: 'right' },
      b: { x: 400, y: 130, side: 'left' },
      net: net?.[0],
    },
    {
      id: 'q',
      a: { x: 200, y: 170, side: 'right' },
      b: { x: 400, y: 150, side: 'left' },
      net: net?.[1],
    },
  ]

  it('share a trunk and branch at a junction', () => {
    // Two neighbouring pins on A feeding one pin on B, below them: on one net they run
    // together, rather than on parallel tracks that only meet at B's stub.
    const wires = (net?: string): WireToRoute[] => [
      { id: 'p', a: { x: 200, y: 90, side: 'right' }, b: { x: 400, y: 170, side: 'left' }, net },
      { id: 'q', a: { x: 200, y: 110, side: 'right' }, b: { x: 400, y: 170, side: 'left' }, net },
    ]
    // They share B's pin, so they're one tree even without a net: p joins q's route
    // just outside A and runs on it the rest of the way.
    for (const net of [undefined, 'GND']) {
      const routes = routeWires([A, B], wires(net))
      const q = routes.get('q')!
      expect(shared(routes.get('p')!, q)).toBe(steps(q).size - 2) // all but q's own stub
    }
    const { junctions } = route([A, B], wires('GND'))
    expect(junctions.length).toBeGreaterThanOrEqual(1)
    expect(junctions.every((j) => j.net === 'GND' && j.x % 10 === 0 && j.y % 10 === 0)).toBe(true)
  })

  it('keep apart on different nets, with no junctions', () => {
    const { routes, junctions } = route([A, B], pair(['GND', '5V']))
    expect(shared(routes.get('p')!, routes.get('q')!)).toBe(0)
    expect(junctions).toEqual([])
    // Wires without a net are each their own.
    expect(route([A, B], pair()).junctions).toEqual([])
  })

  it('cross without a junction when they share no pin', () => {
    // One net only through a part (a charger's B- and OUT-, both ground inside it): p
    // goes under B to its right side, q turns up across p to B's left side.
    const wires: WireToRoute[] = [
      {
        id: 'p',
        a: { x: 200, y: 290, side: 'right' },
        b: { x: 520, y: 110, side: 'right' },
        net: 'GND',
      },
      {
        id: 'q',
        a: { x: 200, y: 310, side: 'right' },
        b: { x: 400, y: 150, side: 'left' },
        net: 'GND',
      },
    ]
    const { routes, junctions } = route([A, B], wires)
    const cells = (r: Point[]) => {
      const out = new Set<string>()
      for (let i = 1; i < r.length; i++) {
        const [s, e] = [r[i - 1], r[i]]
        const n = Math.max(Math.abs(e.x - s.x), Math.abs(e.y - s.y)) / 10
        for (let k = 0; k <= n; k++)
          out.add(`${s.x + ((e.x - s.x) * k) / n},${s.y + ((e.y - s.y) * k) / n}`)
      }
      return out
    }
    const [p, q] = [cells(routes.get('p')!), cells(routes.get('q')!)]
    expect([...p].filter((c) => q.has(c))).toHaveLength(1) // they cross once
    expect(junctions).toEqual([])
  })

  it('branch at the stub when two wires leave one pin', () => {
    const { junctions } = route(
      [A, B],
      [
        {
          id: 'p',
          a: { x: 200, y: 110, side: 'right' },
          b: { x: 400, y: 90, side: 'left' },
          net: 'V',
        },
        {
          id: 'q',
          a: { x: 200, y: 110, side: 'right' },
          b: { x: 400, y: 190, side: 'left' },
          net: 'V',
        },
      ],
    )
    expect(junctions.length).toBeGreaterThanOrEqual(1)
  })
})

describe('wire groups as trees', () => {
  it('joins a branch to the nearest point of the trunk', () => {
    // p runs straight from A to B; q leaves a pin lower down A for the same B pin. The
    // shortest way to join is straight up to p's stub, not a track of its own to B.
    const wires: WireToRoute[] = [
      {
        id: 'p',
        a: { x: 200, y: 90, side: 'right' },
        b: { x: 400, y: 90, side: 'left' },
        net: 'V',
      },
      {
        id: 'q',
        a: { x: 200, y: 190, side: 'right' },
        b: { x: 400, y: 90, side: 'left' },
        net: 'V',
      },
    ]
    const { routes, junctions } = route([A, B], wires)
    const p = routes.get('p')!
    const q = routes.get('q')!
    expect(q[0]).toEqual({ x: 200, y: 190 })
    expect(q.at(-1)).toEqual({ x: 400, y: 90 })
    const extra = [...steps(q)].filter((s) => !steps(p).has(s)).length
    expect(extra).toBe(12) // 2 for the stub, 10 up to the trunk
    expect(junctions).toContainEqual({ x: 220, y: 90, net: 'V' })
  })

  it('draws each wire as its own path through the tree', () => {
    // One pin on A feeding three pins on B: every wire still runs pin to pin, and the
    // tree is drawn no longer than three separate branches off one trunk.
    const wires: WireToRoute[] = [90, 130, 170].map((y, i) => ({
      id: `w${i}`,
      a: { x: 200, y: 130, side: 'right' as const },
      b: { x: 400, y, side: 'left' as const },
      net: 'G',
    }))
    const { routes } = route([A, B], wires)
    expect(routes.size).toBe(3)
    for (const [i, y] of [90, 130, 170].entries()) {
      expect(routes.get(`w${i}`)![0]).toEqual({ x: 200, y: 130 })
      expect(routes.get(`w${i}`)!.at(-1)).toEqual({ x: 400, y })
    }
    const all = new Set([...routes.values()].flatMap((r) => [...steps(r)]))
    // 18 steps across, 8 up and down the far side, and three of B's stubs: the minimum.
    expect(all.size).toBe(32)
  })
})
