// Where a build sheet port goes (docs/pages.md, Design build sheet): a short branch teed
// off one of its net's drawn wires, then cut, with its label beyond the cut. It keeps off
// cards and other labels, and crosses as few wires as it can. Pure, so it can be tested.
import { GRID } from '@/features/parts/card/layout'
import { labelSize } from '../canvas/labels'
import type { Point, Rect } from '../canvas/routing'
import type { Port } from './sheet'

/** How far the branch runs from its tee before the label. */
export const BRANCH = 40
/** Keep the tee off the pins: no closer to a wire's ends than this. */
const END_CLEARANCE = 30
const CARD_MARGIN = 8
const BOX_MARGIN = 4
const BLOCKED_COST = 10_000 // on a card, a label or another port
const CROSS_COST = 100 // per wire the branch or its label crosses
const OFF_MIDDLE_COST = 0.1 // per px from the middle of the stretch it tees off

export interface PlacedPort {
  port: Port
  /** The wire it tees off, by id. */
  wire: number
  tee: Point
  end: Point
  /** The way the branch runs, a unit step. */
  dir: Point
  box: Rect
}

/** A port label's size: the title in bold, the detail below it. */
export function portSize(port: Port) {
  const title = labelSize(port.title).width + Math.ceil(port.title.length * 0.6)
  const width = Math.max(title, port.detail ? labelSize(port.detail).width : 0)
  return { width, height: port.detail ? 30 : 17 }
}

const overlaps = (a: Rect, b: Rect, margin = 0) =>
  a.x < b.x + b.width + margin &&
  b.x < a.x + a.width + margin &&
  a.y < b.y + b.height + margin &&
  b.y < a.y + a.height + margin

/** An axis-aligned segment as a rect with no thickness. */
const segment = (p: Point, q: Point): Rect => ({
  x: Math.min(p.x, q.x),
  y: Math.min(p.y, q.y),
  width: Math.abs(p.x - q.x),
  height: Math.abs(p.y - q.y),
})

/** The label's box beyond the branch's end, centred across it. */
function boxAt(end: Point, dir: Point, size: { width: number; height: number }): Rect {
  const gap = 4
  if (dir.x > 0) return { x: end.x + gap, y: end.y - size.height / 2, ...size }
  if (dir.x < 0) return { x: end.x - gap - size.width, y: end.y - size.height / 2, ...size }
  if (dir.y > 0) return { x: end.x - size.width / 2, y: end.y + gap, ...size }
  return { x: end.x - size.width / 2, y: end.y - gap - size.height, ...size }
}

export function placePorts(
  ports: Port[],
  routes: Map<string, Point[]>,
  cards: Rect[],
  /** Labels already drawn: wire labels and stubs. */
  taken: Rect[],
): PlacedPort[] {
  const wireSegments = [...routes.values()].flatMap((pts) =>
    pts.slice(1).map((q, i) => segment(pts[i], q)),
  )
  const blocked = [...taken]
  const placed: PlacedPort[] = []

  for (const port of ports) {
    const size = portSize(port)
    let best: { cost: number; placed: PlacedPort } | null = null
    for (const wire of port.wires) {
      const pts = routes.get(String(wire))
      if (!pts || pts.length < 2) continue
      const first = pts[0]
      const last = pts.at(-1)!
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1]
        const q = pts[i]
        const length = Math.abs(q.x - p.x) + Math.abs(q.y - p.y)
        if (!length) continue
        const along = { x: Math.sign(q.x - p.x), y: Math.sign(q.y - p.y) }
        for (let t = 0; t <= length; t += GRID) {
          const tee = { x: p.x + along.x * t, y: p.y + along.y * t }
          const fromEnds = Math.min(
            Math.abs(tee.x - first.x) + Math.abs(tee.y - first.y),
            Math.abs(tee.x - last.x) + Math.abs(tee.y - last.y),
          )
          if (fromEnds < END_CLEARANCE) continue
          for (const dir of [
            { x: -along.y, y: along.x },
            { x: along.y, y: -along.x },
          ]) {
            const end = { x: tee.x + dir.x * BRANCH, y: tee.y + dir.y * BRANCH }
            const box = boxAt(end, dir, size)
            // The branch, less its first few px where it leaves the wire it tees off.
            const branch = segment({ x: tee.x + dir.x * 3, y: tee.y + dir.y * 3 }, end)
            let cost = Math.abs(t - length / 2) * OFF_MIDDLE_COST
            if (
              cards.some((c) => overlaps(c, branch, CARD_MARGIN) || overlaps(c, box, CARD_MARGIN))
            )
              cost += BLOCKED_COST
            if (
              blocked.some((b) => overlaps(b, branch, BOX_MARGIN) || overlaps(b, box, BOX_MARGIN))
            )
              cost += BLOCKED_COST
            cost +=
              CROSS_COST *
              wireSegments.filter((s) => overlaps(s, branch) || overlaps(s, box, BOX_MARGIN)).length
            if (!best || cost < best.cost)
              best = { cost, placed: { port, wire, tee, end, dir, box } }
          }
        }
      }
    }
    if (!best) continue
    placed.push(best.placed)
    blocked.push(best.placed.box, segment(best.placed.tee, best.placed.end))
  }
  return placed
}
