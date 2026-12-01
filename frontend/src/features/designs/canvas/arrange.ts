// Arrange (docs/pages.md, Design page): lays a design's parts out round its board, so wires
// run short and cross less. Pure, so it can be tested; the canvas applies the result as one
// undo step, and the build sheet lays out each step's diagram with it.
//
// - The anchor (the board with the most signal wires) stays where it is, as it is.
// - Supply and ground wires don't shape the layout: they reach nearly everything.
// - A part wired to the anchor goes on the side where most of its wires land on it, turned
//   so its wired pins face the anchor, in the order of the anchor pins it uses.
// - A part wired only to other parts goes beyond the part it hangs off.
// - A part with only supply and ground wires (a decoupling capacitor) sits beside its host:
//   a part in the same build step first, then the one it is wired to most, then the one
//   sharing most of its nets.
// - Parts with nothing to hang off go in a row below; build step breaks every tie.
import type { DesignDetail, PinSide, PlacementOut } from '@/api/generated/model'
import { type CardLayout, GRID, layoutCard, type Rotation } from '@/features/parts/card/layout'
import { netPower, netsByPin, partsById, pinName } from './model'
import type { Rect } from './routing'

export interface Arranged {
  x: number
  y: number
  rotation: Rotation
}

/** Between a part and the one it hangs off: room for the wires and their labels. */
const GAP = 120
/** Between neighbours along a side. */
const STACK = 40
const ROTATIONS: Rotation[] = [0, 90, 180, 270]
/** Tie order for the anchor's sides. */
const SIDES: PinSide[] = ['right', 'left', 'bottom', 'top']
const OPPOSITE: Record<PinSide, PinSide> = {
  left: 'right',
  right: 'left',
  top: 'bottom',
  bottom: 'top',
}
const OUTWARD: Record<PinSide, { dx: number; dy: number }> = {
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
  top: { dx: 0, dy: -1 },
  bottom: { dx: 0, dy: 1 },
}

const snap = (v: number) => Math.round(v / GRID) * GRID
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length
const rank = (step: number | null) => step ?? Infinity
const byStepAndRef = (a: PlacementOut, b: PlacementOut) =>
  rank(a.build_step) - rank(b.build_step) || a.ref.localeCompare(b.ref)

/** Whether a score beats another, comparing item by item; a tie doesn't. */
function beats(a: number[], b: number[]) {
  const i = a.findIndex((v, k) => v !== b[k])
  return i !== -1 && a[i] > b[i]
}

const overlaps = (a: Rect, b: Rect, margin: number) =>
  a.x < b.x + b.width + margin &&
  b.x < a.x + a.width + margin &&
  a.y < b.y + b.height + margin &&
  b.y < a.y + a.height + margin

/** Moves a rect along a direction until it keeps `margin` clear of every other one. */
function pushClear(rect: Rect, others: Rect[], dx: number, dy: number, margin = STACK): Rect {
  const moved = { ...rect }
  for (let i = 0; i < 500 && others.some((o) => overlaps(moved, o, margin - 1)); i++) {
    moved.x += dx * GRID * 2
    moved.y += dy * GRID * 2
  }
  return moved
}

function bounds(rects: Rect[]) {
  const minX = Math.min(...rects.map((r) => r.x))
  const minY = Math.min(...rects.map((r) => r.y))
  const maxX = Math.max(...rects.map((r) => r.x + r.width))
  const maxY = Math.max(...rects.map((r) => r.y + r.height))
  return { minX, minY, maxX, maxY }
}

interface Wire {
  a: number
  b: number
  aPin: string
  bPin: string
  power: boolean
}

/** The pins a child is joined to its parent by: the parent's, and the child's. */
interface Link {
  mine: string[]
  theirs: string[]
}

interface Spot extends Arranged {
  layout: CardLayout
  /** The side of the anchor (or of its ancestor's) this part went out on; null: the anchor. */
  dir: PinSide | null
}

/**
 * New positions and rotations for a design's parts, by placement id. With `only`, just
 * those parts are arranged, round their own anchor, keeping clear of the others. `gap` is
 * the room left between a part and the one it hangs off (the build sheet widens it to fit
 * its stub labels).
 */
export function arrange(
  design: DesignDetail,
  only?: Set<number>,
  gap = GAP,
): Map<number, Arranged> {
  const parts = partsById(design)
  const moving = design.placements.filter((p) => !only || only.has(p.id)).sort(byStepAndRef)
  const ids = new Set(moving.map((p) => p.id))
  const byId = new Map(moving.map((p) => [p.id, p]))
  const layoutOf = (p: PlacementOut, rotation: Rotation) =>
    layoutCard(parts.get(p.part_id)!, rotation)
  const rectOf = (p: PlacementOut, at: Arranged): Rect => {
    const layout = layoutOf(p, at.rotation)
    return { x: at.x, y: at.y, width: layout.width, height: layout.height }
  }
  const obstacles = design.placements
    .filter((p) => !ids.has(p.id))
    .map((p) => rectOf(p, { x: p.x, y: p.y, rotation: p.rotation as Rotation }))

  // Supply and ground nets, judged on the whole design.
  const netOf = netsByPin(design)
  const power = new Map(design.nets.map((n) => [n.name, netPower(design, n).role !== 'signal']))
  const onPower = (key: string) => {
    const net = netOf.get(key)
    return net ? power.get(net.name)! : false
  }

  const wires: Wire[] = design.wires
    .filter(
      (w) =>
        ids.has(w.a_placement_id) &&
        ids.has(w.b_placement_id) &&
        w.a_placement_id !== w.b_placement_id,
    )
    .map((w) => ({
      a: w.a_placement_id,
      b: w.b_placement_id,
      aPin: pinName(w.a),
      bPin: pinName(w.b),
      power: onPower(w.a),
    }))
  const wired = new Set(wires.flatMap((w) => [w.a, w.b]))
  // A design with nothing but power wires is shaped by them after all.
  const shaping = wires.some((w) => !w.power) ? wires.filter((w) => !w.power) : wires
  const shaped = new Set(shaping.flatMap((w) => [w.a, w.b]))

  const neighbours = new Map<number, Map<number, number>>()
  for (const w of shaping)
    for (const [from, to] of [
      [w.a, w.b],
      [w.b, w.a],
    ]) {
      const counts = neighbours.get(from) ?? new Map<number, number>()
      counts.set(to, (counts.get(to) ?? 0) + 1)
      neighbours.set(from, counts)
    }
  const degree = (id: number) =>
    [...(neighbours.get(id)?.values() ?? [])].reduce((a, b) => a + b, 0)
  const between = (x: number, y: number) =>
    wires.filter((w) => (w.a === x && w.b === y) || (w.a === y && w.b === x))

  const netsOfPart = (p: PlacementOut) =>
    new Map(
      parts.get(p.part_id)!.pins.flatMap((pin) => {
        const net = netOf.get(`${p.ref}.${pin.name}`)
        return net ? [[pin.name, net.name] as const] : []
      }),
    )

  const linkOf = (parent: number, child: number): Link => {
    const pick = (list: Wire[]) => ({
      mine: list.map((w) => (w.a === parent ? w.aPin : w.bPin)),
      theirs: list.map((w) => (w.a === parent ? w.bPin : w.aPin)),
    })
    const direct = between(parent, child)
    const signal = direct.filter((w) => !w.power)
    if (signal.length) return pick(signal)
    if (direct.length) return pick(direct)
    // Hung off a host it isn't wired to: their pins on the nets they share.
    const mine = netsOfPart(byId.get(parent)!)
    const theirs = netsOfPart(byId.get(child)!)
    const shared = new Set([...theirs.values()].filter((n) => [...mine.values()].includes(n)))
    return {
      mine: [...mine].filter(([, n]) => shared.has(n)).map(([pin]) => pin),
      theirs: [...theirs].filter(([, n]) => shared.has(n)).map(([pin]) => pin),
    }
  }

  // Hosts for parts with only supply and ground wires.
  const hostOf = new Map<number, number>()
  for (const p of moving) {
    if (shaped.has(p.id) || !wired.has(p.id)) continue
    const nets = new Set(netsOfPart(p).values())
    let best: { id: number; score: number[] } | null = null
    for (const h of moving) {
      if (!shaped.has(h.id)) continue
      const shared = [...new Set(netsOfPart(h).values())].filter((n) => nets.has(n)).length
      const sameStep = p.build_step != null && p.build_step === h.build_step ? 1 : 0
      const score = [sameStep, between(p.id, h.id).length, shared]
      if (!best || beats(score, best.score)) best = { id: h.id, score }
    }
    if (best && (best.score[1] > 0 || best.score[2] > 0)) hostOf.set(p.id, best.id)
  }

  // Clusters: parts joined by shaping wires. The first has the busiest board.
  const isBoard = (id: number) => parts.get(byId.get(id)!.part_id)!.kind === 'board'
  const anchorFirst = (a: number, b: number) =>
    Number(isBoard(b)) - Number(isBoard(a)) ||
    degree(b) - degree(a) ||
    byStepAndRef(byId.get(a)!, byId.get(b)!)
  const clusters: number[][] = []
  const seen = new Set<number>()
  for (const p of moving) {
    if (!shaped.has(p.id) || seen.has(p.id)) continue
    const members = [p.id]
    seen.add(p.id)
    for (let i = 0; i < members.length; i++)
      for (const n of neighbours.get(members[i])?.keys() ?? [])
        if (!seen.has(n)) {
          seen.add(n)
          members.push(n)
        }
    clusters.push(members.sort(anchorFirst))
  }
  clusters.sort((a, b) => Number(isBoard(b[0])) - Number(isBoard(a[0])) || b.length - a.length)

  const spots = new Map<number, Spot>()

  /** Lays one cluster out round its anchor, at `origin`, keeping clear of `against`. */
  const placeCluster = (members: number[], origin: Arranged, against: Rect[]) => {
    const local = new Map<number, Spot>()
    const rects = [...against]
    const anchor = members[0]
    const anchorPlacement = byId.get(anchor)!
    local.set(anchor, { ...origin, layout: layoutOf(anchorPlacement, origin.rotation), dir: null })
    rects.push(rectOf(anchorPlacement, origin))

    // A tree: each part hangs off its neighbour one step nearer the anchor that it shares
    // most wires with; hosted parts hang off their hosts.
    const depth = new Map([[anchor, 0]])
    const queue = [anchor]
    while (queue.length) {
      const id = queue.shift()!
      for (const n of [...(neighbours.get(id)?.keys() ?? [])].sort(anchorFirst))
        if (!depth.has(n)) {
          depth.set(n, depth.get(id)! + 1)
          queue.push(n)
        }
    }
    const children = new Map<number, number[]>()
    const adopt = (parent: number, child: number) =>
      children.set(parent, [...(children.get(parent) ?? []), child])
    for (const id of members.slice(1)) {
      const parent = [...(neighbours.get(id) ?? [])]
        .filter(([n]) => depth.get(n) === depth.get(id)! - 1)
        .sort(([a, ca], [b, cb]) => cb - ca || anchorFirst(a, b))[0][0]
      adopt(parent, id)
    }
    for (const [child, host] of [...hostOf].sort(([a], [b]) =>
      byStepAndRef(byId.get(a)!, byId.get(b)!),
    ))
      if (depth.has(host)) adopt(host, child)

    const perSide = new Map<PinSide, number>()
    const order = [anchor]
    for (let i = 0; i < order.length; i++) {
      const parentId = order[i]
      const parent = local.get(parentId)!
      const slotOf = (layout: CardLayout, pin: string) =>
        layout.slots.find((s) => s.pin.name === pin)
      const groups = new Map<
        PinSide,
        { id: number; layout: CardLayout; rotation: Rotation; desired: number }[]
      >()

      for (const childId of children.get(parentId) ?? []) {
        const child = byId.get(childId)!
        const link = linkOf(parentId, childId)
        const mineSlots = link.mine.flatMap((pin) => slotOf(parent.layout, pin) ?? [])
        let side = parent.dir
        if (!side) {
          const tally = (s: PinSide) => mineSlots.filter((slot) => slot.side === s).length
          side = [...SIDES].sort(
            (a, b) =>
              tally(b) - tally(a) ||
              (perSide.get(a) ?? 0) - (perSide.get(b) ?? 0) ||
              SIDES.indexOf(a) - SIDES.indexOf(b),
          )[0]
          perSide.set(side, (perSide.get(side) ?? 0) + 1)
        }
        // Turned so its wired pins face the parent; a tie keeps the part as it was.
        const facing = OPPOSITE[side]
        const current = child.rotation as Rotation
        const facingPins = (r: Rotation) =>
          link.theirs.filter((pin) => slotOf(layoutOf(child, r), pin)?.side === facing).length
        const rotation = [current, ...ROTATIONS.filter((r) => r !== current)].reduce((best, r) =>
          facingPins(r) > facingPins(best) ? r : best,
        )
        const layout = layoutOf(child, rotation)
        const theirSlots = link.theirs.flatMap((pin) => slotOf(layout, pin) ?? [])
        const vertical = side === 'left' || side === 'right'
        const parentAlong = mineSlots.length
          ? mean(mineSlots.map((s) => (vertical ? s.y : s.x)))
          : (vertical ? parent.layout.height : parent.layout.width) / 2
        const childAlong = theirSlots.length
          ? mean(theirSlots.map((s) => (vertical ? s.y : s.x)))
          : (vertical ? layout.height : layout.width) / 2
        const desired = snap((vertical ? parent.y : parent.x) + parentAlong - childAlong)
        groups.set(side, [...(groups.get(side) ?? []), { id: childId, layout, rotation, desired }])
      }

      for (const [side, group] of groups) {
        const vertical = side === 'left' || side === 'right'
        group.sort(
          (a, b) => a.desired - b.desired || byStepAndRef(byId.get(a.id)!, byId.get(b.id)!),
        )
        // Packed along the side in order, then centred on where they wanted to be.
        const starts: number[] = []
        let end = -Infinity
        for (const g of group) {
          const start = Math.max(g.desired, end + STACK)
          starts.push(start)
          end = start + (vertical ? g.layout.height : g.layout.width)
        }
        const shift = snap(mean(group.map((g, k) => g.desired - starts[k])))
        group.forEach((g, k) => {
          const along = starts[k] + shift
          const across =
            side === 'left'
              ? parent.x - gap - g.layout.width
              : side === 'right'
                ? parent.x + parent.layout.width + gap
                : side === 'top'
                  ? parent.y - gap - g.layout.height
                  : parent.y + parent.layout.height + gap
          const rect = vertical
            ? { x: across, y: along, width: g.layout.width, height: g.layout.height }
            : { x: along, y: across, width: g.layout.width, height: g.layout.height }
          const { dx, dy } = OUTWARD[side]
          const clear = pushClear(rect, rects, dx, dy)
          rects.push(clear)
          local.set(g.id, {
            x: clear.x,
            y: clear.y,
            rotation: g.rotation,
            layout: g.layout,
            dir: side,
          })
          order.push(g.id)
        })
      }
    }
    return local
  }

  const placedRects = () => [...spots.entries()].map(([id, s]) => rectOf(byId.get(id)!, s))
  clusters.forEach((members, k) => {
    const anchor = byId.get(members[0])!
    const rotation = anchor.rotation as Rotation
    if (k === 0) {
      for (const [id, spot] of placeCluster(
        members,
        { x: anchor.x, y: anchor.y, rotation },
        obstacles,
      ))
        spots.set(id, spot)
      return
    }
    // Later clusters are laid out on their own, then set to the right of the rest.
    const local = placeCluster(members, { x: 0, y: 0, rotation }, [])
    const mine = [...local.entries()].map(([id, s]) => rectOf(byId.get(id)!, s))
    const box = bounds(mine)
    const done = bounds(placedRects())
    let dx = snap(done.maxX + gap * 2 - box.minX)
    const dy = snap(done.minY - box.minY)
    const hits = () =>
      mine.some((r) =>
        obstacles.some((o) => overlaps({ ...r, x: r.x + dx, y: r.y + dy }, o, STACK - 1)),
      )
    for (let i = 0; i < 500 && hits(); i++) dx += GRID * 2
    for (const [id, s] of local) spots.set(id, { ...s, x: s.x + dx, y: s.y + dy })
  })

  // The rest in rows below.
  const rest = moving.filter((p) => !spots.has(p.id))
  if (rest.length) {
    const placed = placedRects()
    const start = placed.length
      ? { x: bounds(placed).minX, y: bounds(placed).maxY + gap }
      : { x: snap(Math.min(...rest.map((p) => p.x))), y: snap(Math.min(...rest.map((p) => p.y))) }
    const width = Math.max(placed.length ? bounds(placed).maxX - start.x : 0, 800)
    let x = start.x
    let y = start.y
    let rowHeight = 0
    // Wider when the caller asked for a wider gap (room for the build sheet's stubs).
    const spacing = Math.max(STACK * 2, gap - GAP + STACK)
    const rects = [...obstacles, ...placed]
    for (const p of rest) {
      const rotation = p.rotation as Rotation
      const layout = layoutOf(p, rotation)
      if (x > start.x && x - start.x + layout.width > width) {
        x = start.x
        y += rowHeight + spacing
        rowHeight = 0
      }
      const clear = pushClear({ x, y, width: layout.width, height: layout.height }, rects, 0, 1)
      rects.push(clear)
      spots.set(p.id, { x: clear.x, y: clear.y, rotation, layout, dir: null })
      x += layout.width + spacing
      rowHeight = Math.max(rowHeight, layout.height)
    }
  }

  return new Map([...spots].map(([id, { x, y, rotation }]) => [id, { x, y, rotation }]))
}
