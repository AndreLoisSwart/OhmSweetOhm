// Arrange (docs/pages.md, Design page): lays a design's parts out round its board, so wires
// run short and cross less. Pure, so it can be tested; the canvas applies the result as one
// undo step, and the build sheet lays out each step's diagram with it.
//
// - The anchor (the board with the most signal wires) stays where it is, as it is.
// - Supply and ground wires don't shape the layout: they reach nearly everything. (A build
//   sheet step, holding only its own wires, may let them.)
// - A part wired to the anchor goes on the side where most of its wires land on it, turned
//   so its wired pins face the anchor, in the order of the anchor pins it uses. A side with
//   more parts than fit beside the anchor wraps round its corners onto the neighbouring
//   sides, keeping the order, so wires still don't cross.
// - A part wired only to other parts goes beyond the part it hangs off.
// - A part with only supply and ground wires (a decoupling capacitor) sits beside its host:
//   a part in the same build step first, then the one it is wired to most, then the one
//   sharing most of its nets.
// - A part kept close to another's pin (near.ts) sits beside that part, on that pin's side.
// - Parts with nothing to hang off go in a row below; build step breaks every tie.
// - Every card keeps a clearance on all sides; boards keep a wider one. Extra room can be
//   asked for on a card's sides (the build sheet's stub labels), on those sides alone.
import type { DesignDetail, PinSide, PlacementOut } from '@/api/generated/model'
import { type CardLayout, GRID, layoutCard, type Rotation } from '@/features/parts/card/layout'
import { netPower, netsByPin, partsById, pinName } from './model'
import { pinsOnNet } from './near'
import type { Rect } from './routing'

export interface Arranged {
  x: number
  y: number
  rotation: Rotation
}

/** Clear space kept round a card, on all sides; between two cards the larger one counts. */
export interface Spacing {
  part: number
  /** Round boards: room for their wires to fan out. */
  board: number
}

export const SPACING: Spacing = { part: 80, board: 160 }

/** Extra room on each side of a card, outside its clearance. */
export type Pad = Record<PinSide, number>

export interface ArrangeOptions {
  spacing?: Spacing
  /** Let supply and ground wires shape the layout like signal wires. */
  shapeByPower?: boolean
  /** Extra room a card needs on its sides, as turned. */
  room?: (placement: PlacementOut, layout: CardLayout) => Pad | undefined
}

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
/** Where a crowded side wraps to: past its first end, and past its last. */
const AROUND: Record<PinSide, [PinSide, PinSide]> = {
  left: ['top', 'bottom'],
  right: ['top', 'bottom'],
  top: ['left', 'right'],
  bottom: ['left', 'right'],
}

const snap = (v: number) => Math.round(v / GRID) * GRID
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length
const rank = (step: number | null) => step ?? Infinity
const byStepAndRef = (a: PlacementOut, b: PlacementOut) =>
  rank(a.build_step) - rank(b.build_step) || a.ref.localeCompare(b.ref)
const isVertical = (side: PinSide) => side === 'left' || side === 'right'

/** Whether a score beats another, comparing item by item; a tie doesn't. */
function beats(a: number[], b: number[]) {
  const i = a.findIndex((v, k) => v !== b[k])
  return i !== -1 && a[i] > b[i]
}

/** A card's rect, the clear space it keeps round it, and any extra room on its sides. */
interface Body extends Rect {
  clear: number
  pad?: Pad
}

/** The card with its extra room. */
const padded = (b: Body): Rect =>
  b.pad
    ? {
        x: b.x - b.pad.left,
        y: b.y - b.pad.top,
        width: b.width + b.pad.left + b.pad.right,
        height: b.height + b.pad.top + b.pad.bottom,
      }
    : b

/** Closer than either card's clearance allows. */
const crowds = (a: Body, b: Body) => {
  const m = Math.max(a.clear, b.clear) - 1
  const p = padded(a)
  const q = padded(b)
  return (
    p.x < q.x + q.width + m &&
    q.x < p.x + p.width + m &&
    p.y < q.y + q.height + m &&
    q.y < p.y + p.height + m
  )
}

/** Moves a card along a direction until it crowds none of the others. */
function pushClear(body: Body, others: Body[], dx: number, dy: number): Body {
  const moved = { ...body }
  for (let i = 0; i < 1000 && others.some((o) => crowds(moved, o)); i++) {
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
  clear: number
  /** The side of the anchor (or of its ancestor's) this part went out on; null: the anchor. */
  dir: PinSide | null
}

/** A child waiting to be placed on one side of its parent. */
interface Pending {
  id: number
  layout: CardLayout
  rotation: Rotation
  clear: number
  /** Where along the side it would like its top (or left) edge, to line its pins up. */
  desired: number
  /** Wrapped round a corner from a crowded side: which end of this side, and in what order. */
  wrapped?: { end: 'first' | 'last'; order: number }
}

/**
 * New positions and rotations for a design's parts, by placement id. With `only`, just
 * those parts are arranged, round their own anchor, keeping clear of the others.
 */
export function arrange(
  design: DesignDetail,
  only?: Set<number>,
  { spacing = SPACING, shapeByPower = false, room }: ArrangeOptions = {},
): Map<number, Arranged> {
  const parts = partsById(design)
  const moving = design.placements.filter((p) => !only || only.has(p.id)).sort(byStepAndRef)
  const ids = new Set(moving.map((p) => p.id))
  const byId = new Map(moving.map((p) => [p.id, p]))
  const layoutOf = (p: PlacementOut, rotation: Rotation) =>
    layoutCard(parts.get(p.part_id)!, rotation)
  const clearOf = (p: PlacementOut) =>
    parts.get(p.part_id)!.kind === 'board' ? spacing.board : spacing.part
  const padOf = (p: PlacementOut, layout: CardLayout) => room?.(p, layout)
  const bodyOf = (p: PlacementOut, at: Arranged): Body => {
    const layout = layoutOf(p, at.rotation)
    return {
      x: at.x,
      y: at.y,
      width: layout.width,
      height: layout.height,
      clear: clearOf(p),
      pad: padOf(p, layout),
    }
  }
  const obstacles = design.placements
    .filter((p) => !ids.has(p.id))
    .map((p) => bodyOf(p, { x: p.x, y: p.y, rotation: p.rotation as Rotation }))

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
  const shaping =
    shapeByPower || !wires.some((w) => !w.power) ? wires : wires.filter((w) => !w.power)
  const shaped = new Set(shaping.flatMap((w) => [w.a, w.b]))

  // Keep close: each such part's host, where both are being arranged.
  const nearOf = new Map(
    moving.flatMap((p) =>
      p.near && ids.has(p.near.placement_id) ? [[p.id, p.near.placement_id] as const] : [],
    ),
  )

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
  // A kept-close part with signal wires stays in its host's cluster.
  for (const [id, host] of nearOf)
    if (shaped.has(id) && shaped.has(host))
      for (const [from, to] of [
        [id, host],
        [host, id],
      ]) {
        const counts = neighbours.get(from)!
        if (!counts.has(to)) counts.set(to, 0)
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
    if (nearOf.get(child) === parent)
      return { mine: [pinName(byId.get(child)!.near!.pin)], theirs: pinsOnNet(design, child) }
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
    if (shaped.has(p.id)) continue
    const near = nearOf.get(p.id)
    if (near !== undefined) {
      hostOf.set(p.id, near)
      continue
    }
    if (!wired.has(p.id)) continue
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

  const slotOf = (layout: CardLayout, pin: string) => layout.slots.find((s) => s.pin.name === pin)

  /** A child turned to face its parent from `side`, and where it would like to sit along it. */
  const orient = (parent: Spot, childId: number, link: Link, side: PinSide): Pending => {
    const child = byId.get(childId)!
    // Turned so its wired pins face the parent; a tie keeps the part as it was.
    const facing = OPPOSITE[side]
    const current = child.rotation as Rotation
    const facingPins = (r: Rotation) =>
      link.theirs.filter((pin) => slotOf(layoutOf(child, r), pin)?.side === facing).length
    const rotation = [current, ...ROTATIONS.filter((r) => r !== current)].reduce((best, r) =>
      facingPins(r) > facingPins(best) ? r : best,
    )
    const layout = layoutOf(child, rotation)
    const vertical = isVertical(side)
    const mineSlots = link.mine.flatMap((pin) => slotOf(parent.layout, pin) ?? [])
    const theirSlots = link.theirs.flatMap((pin) => slotOf(layout, pin) ?? [])
    const parentAlong = mineSlots.length
      ? mean(mineSlots.map((s) => (vertical ? s.y : s.x)))
      : (vertical ? parent.layout.height : parent.layout.width) / 2
    const childAlong = theirSlots.length
      ? mean(theirSlots.map((s) => (vertical ? s.y : s.x)))
      : (vertical ? layout.height : layout.width) / 2
    const desired = snap((vertical ? parent.y : parent.x) + parentAlong - childAlong)
    return { id: childId, layout, rotation, clear: clearOf(child), desired }
  }

  /** Lays one cluster out round its anchor, at `origin`, keeping clear of `against`. */
  const placeCluster = (members: number[], origin: Arranged, against: Body[]) => {
    const local = new Map<number, Spot>()
    const bodies = [...against]
    const anchor = members[0]
    const anchorPlacement = byId.get(anchor)!
    local.set(anchor, {
      ...origin,
      layout: layoutOf(anchorPlacement, origin.rotation),
      clear: clearOf(anchorPlacement),
      dir: null,
    })
    bodies.push(bodyOf(anchorPlacement, origin))

    // A tree: each part hangs off its neighbour one step nearer the anchor that it shares
    // most wires with; hosted parts hang off their hosts.
    // Kept-close parts are reached through their host alone, unless that leaves some out
    // (the host itself being reached only through one).
    const reach = (viaHost: boolean) => {
      const depth = new Map([[anchor, 0]])
      const queue = [anchor]
      while (queue.length) {
        const id = queue.shift()!
        for (const n of [...(neighbours.get(id)?.keys() ?? [])].sort(anchorFirst)) {
          const host = nearOf.get(n)
          if (depth.has(n) || (viaHost && host !== undefined && shaped.has(host) && host !== id))
            continue
          depth.set(n, depth.get(id)! + 1)
          queue.push(n)
        }
      }
      return depth
    }
    const strict = reach(true)
    const depth = strict.size === members.length ? strict : reach(false)
    const children = new Map<number, number[]>()
    const adopt = (parent: number, child: number) =>
      children.set(parent, [...(children.get(parent) ?? []), child])
    for (const id of members.slice(1)) {
      const parent = [...(neighbours.get(id) ?? [])]
        .filter(([n]) => depth.get(n) === depth.get(id)! - 1)
        .sort(
          ([a, ca], [b, cb]) =>
            Number(b === nearOf.get(id)) - Number(a === nearOf.get(id)) ||
            cb - ca ||
            anchorFirst(a, b),
        )[0][0]
      adopt(parent, id)
    }
    for (const [child, host] of [...hostOf].sort(([a], [b]) =>
      byStepAndRef(byId.get(a)!, byId.get(b)!),
    ))
      // The host may hang off another itself.
      if (depth.has(host) || hostOf.has(host)) adopt(host, child)

    const order = [anchor]
    for (let i = 0; i < order.length; i++) {
      const parentId = order[i]
      const parent = local.get(parentId)!
      const links = new Map<number, Link>()
      const groups = new Map<PinSide, Pending[]>()
      const perSide = new Map<PinSide, number>()

      for (const childId of children.get(parentId) ?? []) {
        const link = linkOf(parentId, childId)
        links.set(childId, link)
        let side = parent.dir
        if (!side) {
          const mineSlots = link.mine.flatMap((pin) => slotOf(parent.layout, pin) ?? [])
          const tally = (s: PinSide) => mineSlots.filter((slot) => slot.side === s).length
          side = [...SIDES].sort(
            (a, b) =>
              tally(b) - tally(a) ||
              (perSide.get(a) ?? 0) - (perSide.get(b) ?? 0) ||
              SIDES.indexOf(a) - SIDES.indexOf(b),
          )[0]
          perSide.set(side, (perSide.get(side) ?? 0) + 1)
        }
        groups.set(side, [...(groups.get(side) ?? []), orient(parent, childId, link, side)])
      }

      // Round the anchor, a side longer than the anchor (plus its clearance at each end)
      // wraps round its corners: the part sticking out furthest goes first, onto the
      // neighbouring side, turned to face the anchor from there.
      if (!parent.dir) {
        const wrapped: [PinSide, Pending][] = []
        for (const [side, group] of groups) {
          const vertical = isVertical(side)
          const length = vertical ? parent.layout.height : parent.layout.width
          const budget = length + 2 * parent.clear
          const centre = (vertical ? parent.y : parent.x) + length / 2
          const size = (g: Pending) => (vertical ? g.layout.height : g.layout.width)
          const total = () =>
            group.reduce((sum, g) => sum + size(g), 0) +
            group.slice(1).reduce((sum, g, k) => sum + Math.max(g.clear, group[k].clear), 0)
          group.sort(
            (a, b) => a.desired - b.desired || byStepAndRef(byId.get(a.id)!, byId.get(b.id)!),
          )
          const count = { first: 0, last: 0 }
          while (group.length > 1 && total() > budget) {
            const first = group[0]
            const last = group.at(-1)!
            const reach = (g: Pending) => Math.abs(g.desired + size(g) / 2 - centre)
            const end = reach(first) >= reach(last) ? 'first' : 'last'
            const moved = end === 'first' ? group.shift()! : group.pop()!
            const to = AROUND[side][end === 'first' ? 0 : 1]
            // The corner is at this side's first end of `to` for left and top, else its last.
            const corner = side === 'left' || side === 'top' ? 'first' : 'last'
            wrapped.push([
              to,
              {
                ...orient(parent, moved.id, links.get(moved.id)!, to),
                wrapped: { end: corner, order: count[end]++ },
              },
            ])
          }
        }
        for (const [to, g] of wrapped) groups.set(to, [...(groups.get(to) ?? []), g])
      }

      for (const [side, group] of groups) {
        const vertical = isVertical(side)
        const size = (g: Pending) => (vertical ? g.layout.height : g.layout.width)
        const apart = (a: Pending, b: Pending) => Math.max(a.clear, b.clear)
        const core = group
          .filter((g) => !g.wrapped)
          .sort((a, b) => a.desired - b.desired || byStepAndRef(byId.get(a.id)!, byId.get(b.id)!))
        // Packed along the side in order, then centred on where they wanted to be.
        const along = new Map<number, number>()
        let end = -Infinity
        let prev: Pending | null = null
        for (const g of core) {
          const start = Math.max(g.desired, prev ? end + apart(prev, g) : -Infinity)
          along.set(g.id, start)
          end = start + size(g)
          prev = g
        }
        if (core.length) {
          const shift = snap(mean(core.map((g) => g.desired - along.get(g.id)!)))
          for (const g of core) along.set(g.id, along.get(g.id)! + shift)
        }
        // Wrapped parts continue outwards from the core, the first wrapped nearest to it.
        const middle = vertical
          ? parent.y + parent.layout.height / 2
          : parent.x + parent.layout.width / 2
        for (const corner of ['first', 'last'] as const) {
          const list = group
            .filter((g) => g.wrapped?.end === corner)
            .sort((a, b) => a.wrapped!.order - b.wrapped!.order)
          let edge =
            corner === 'first'
              ? core.length
                ? along.get(core[0].id)!
                : middle
              : core.length
                ? along.get(core.at(-1)!.id)! + size(core.at(-1)!)
                : middle
          let neighbour = corner === 'first' ? core[0] : core.at(-1)
          for (const g of list) {
            const gap = neighbour ? apart(neighbour, g) : 0
            const start = corner === 'first' ? edge - gap - size(g) : edge + gap
            along.set(g.id, snap(start))
            edge = corner === 'first' ? start : start + size(g)
            neighbour = g
          }
        }

        const sorted = [...group].sort((a, b) => along.get(a.id)! - along.get(b.id)!)
        for (const g of sorted) {
          const gap = Math.max(parent.clear, g.clear)
          const across =
            side === 'left'
              ? parent.x - gap - g.layout.width
              : side === 'right'
                ? parent.x + parent.layout.width + gap
                : side === 'top'
                  ? parent.y - gap - g.layout.height
                  : parent.y + parent.layout.height + gap
          const at = along.get(g.id)!
          const body = {
            x: vertical ? across : at,
            y: vertical ? at : across,
            width: g.layout.width,
            height: g.layout.height,
            clear: g.clear,
            pad: padOf(byId.get(g.id)!, g.layout),
          }
          const { dx, dy } = OUTWARD[side]
          const clear = pushClear(body, bodies, dx, dy)
          bodies.push(clear)
          local.set(g.id, {
            x: clear.x,
            y: clear.y,
            rotation: g.rotation,
            layout: g.layout,
            clear: g.clear,
            dir: side,
          })
          order.push(g.id)
        }
      }
    }
    return local
  }

  const placedBodies = () => [...spots.entries()].map(([id, s]) => bodyOf(byId.get(id)!, s))
  const spots = new Map<number, Spot>()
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
    const mine = [...local.entries()].map(([id, s]) => bodyOf(byId.get(id)!, s))
    const box = bounds(mine)
    const done = bounds(placedBodies())
    let dx = snap(done.maxX + spacing.board * 2 - box.minX)
    const dy = snap(done.minY - box.minY)
    const hits = () =>
      mine.some((r) => obstacles.some((o) => crowds({ ...r, x: r.x + dx, y: r.y + dy }, o)))
    for (let i = 0; i < 1000 && hits(); i++) dx += GRID * 2
    for (const [id, s] of local) spots.set(id, { ...s, x: s.x + dx, y: s.y + dy })
  })

  // The rest in rows below.
  const rest: PlacementOut[] = []
  // Each followed by what's kept close to it.
  const park = (p: PlacementOut) => {
    if (spots.has(p.id) || rest.includes(p)) return
    rest.push(p)
    for (const other of moving) if (nearOf.get(other.id) === p.id) park(other)
  }
  for (const p of moving) if (!spots.has(nearOf.get(p.id) ?? -1) && !nearOf.has(p.id)) park(p)
  moving.forEach(park)
  if (rest.length) {
    const placed = placedBodies()
    const start = placed.length
      ? { x: bounds(placed).minX, y: bounds(placed).maxY + spacing.board }
      : { x: snap(Math.min(...rest.map((p) => p.x))), y: snap(Math.min(...rest.map((p) => p.y))) }
    const width = Math.max(placed.length ? bounds(placed).maxX - start.x : 0, 800)
    let x = start.x
    let y = start.y
    let rowHeight = 0
    const bodies = [...obstacles, ...placed]
    for (const p of rest) {
      const rotation = p.rotation as Rotation
      const layout = layoutOf(p, rotation)
      const clear = clearOf(p)
      if (x > start.x && x - start.x + layout.width > width) {
        x = start.x
        y += rowHeight + clear
        rowHeight = 0
      }
      const body = pushClear(
        { x, y, width: layout.width, height: layout.height, clear, pad: padOf(p, layout) },
        bodies,
        0,
        1,
      )
      bodies.push(body)
      spots.set(p.id, { x: body.x, y: body.y, rotation, layout, clear, dir: null })
      x += layout.width + clear
      rowHeight = Math.max(rowHeight, layout.height)
    }
  }

  return new Map([...spots].map(([id, { x, y, rotation }]) => [id, { x, y, rotation }]))
}
