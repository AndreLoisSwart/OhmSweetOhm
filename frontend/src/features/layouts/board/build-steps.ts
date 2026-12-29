// Build order on the board (build step 29): stepping through the order to solder and plug
// things in, as the server works it out (layouts/build_order.py). Pure, so it can be
// tested.
import type { BuildStepOut, DesignDetail, LayoutDetail } from '@/api/generated/model'
import { cellLabel } from './geometry'
import { boardGraph, identities } from './path'

/** What a step brings, for the bar: "22 traces", or the refs to fit. */
export const stepItems = (step: BuildStepOut) => [...step.items, ...step.parts, ...step.connectors]

/** Which step to show for a wanted number: it, else the last (the layout has changed). */
export const stepIndex = (steps: BuildStepOut[], number: number) =>
  Math.min(Math.max(number, 1), steps.length) - 1

export type Level = 'normal' | 'dim' | 'faded'

/** How each thing on the board is drawn at a step: as it is, greyed, or ghosted. */
export interface BoardShading {
  part: (placementId: number) => Level
  jumper: (id: number) => Level
  trace: (id: number) => Level
  connector: (id: number) => Level
}

export function boardShading(layout: LayoutDetail, step: BuildStepOut): BoardShading {
  const level = (at: number | null | undefined, here = false): Level => {
    if ((at ?? Infinity) > step.number) return 'faded'
    // Checking looks at everything soldered so far.
    return here || at === step.number || step.kind === 'check' ? 'normal' : 'dim'
  }
  const byId = <T extends { id: number }>(items: T[]) => new Map(items.map((i) => [i.id, i]))
  const parts = new Map(layout.parts.map((p) => [p.placement_id, p]))
  const jumpers = byId(layout.jumpers)
  const traces = byId(layout.traces)
  const connectors = byId(layout.connectors)
  return {
    // Modules and cables come back in the step that plugs them in.
    part: (id) => level(parts.get(id)?.step, parts.get(id)?.plugged_step === step.number),
    connector: (id) => {
      const c = connectors.get(id)
      return level(c?.step, c !== undefined && step.connectors.includes(c.ref))
    },
    jumper: (id) => level(jumpers.get(id)?.step),
    trace: (id) => level(traces.get(id)?.step),
  }
}

/**
 * The copper's tints from what's joined by a step: each run carries the design nets of
 * the pins it reaches, and is a short when it reaches two different nets (unwired pins
 * count), as the server works it out for the finished board.
 */
function tints(
  layout: LayoutDetail,
  design: DesignDetail,
  identity: (key: string) => string,
): LayoutDetail['segments'] {
  const graph = boardGraph(layout)
  const netNames = new Set(design.nets.map((n) => n.name))
  // Each node's connected group, found once.
  const group = new Map<string, number>()
  const pinsOf: string[][] = []
  for (const start of graph.keys()) {
    if (group.has(start)) continue
    const id = pinsOf.length
    const pins: string[] = []
    const queue = [start]
    group.set(start, id)
    while (queue.length) {
      const node = queue.shift()!
      if (node.startsWith('p:')) pins.push(node.slice(2))
      for (const next of graph.get(node) ?? [])
        if (!group.has(next)) {
          group.set(next, id)
          queue.push(next)
        }
    }
    pinsOf.push(pins)
  }
  return layout.segments.map((s) => {
    const id = group.get(`h:${cellLabel({ strip: s.a_strip, hole: s.a_hole })}`)
    const all = new Set((id === undefined ? [] : pinsOf[id]).map(identity))
    const nets = [...all].filter((n) => netNames.has(n)).sort()
    return { ...s, nets, short: all.size > 1 }
  })
}

/**
 * The board up to a step. The copper is tinted from what's joined by then, and the
 * ratsnest joins only pins that are in. With later steps hidden, their parts, jumpers,
 * traces and connectors are left out too, so path tracing goes only through what's
 * shown; ghosted, they stay (and are drawn faint).
 */
export function layoutAt(
  layout: LayoutDetail,
  design: DesignDetail,
  step: BuildStepOut,
  keepLater: boolean,
): LayoutDetail {
  const inBy = (at: number | null | undefined) => (at ?? Infinity) <= step.number
  const parts = layout.parts.filter((p) => !p.on_board || inBy(p.step))
  const connectors = layout.connectors.filter((c) => inBy(c.step))
  // The pins that are in, soldered or on a connector, and the connectors' own (`TP1.1`).
  const isIn = new Set([
    ...parts.flatMap((p) => p.pins.map((pin) => pin.key)),
    ...connectors.flatMap((c) => c.pins.flatMap((p) => [`${c.ref}.${p.index}`, p.pin ?? ''])),
  ])
  // A module joins its own pins (its grounds) only once it's plugged in.
  const partOf = new Map(layout.parts.map((p) => [p.ref, p]))
  const working = (key: string) => {
    const part = partOf.get(key.split('.')[0])
    return isIn.has(key) && inBy(part?.plugged_step ?? part?.step)
  }
  const hidden: LayoutDetail = {
    ...layout,
    parts,
    connectors,
    jumpers: layout.jumpers.filter((j) => inBy(j.step)),
    traces: layout.traces.filter((t) => inBy(t.step)),
    joins: layout.joins.map((g) => g.filter(working)).filter((g) => g.length > 1),
    links: layout.links.filter((l) => isIn.has(l.a) && isIn.has(l.b)),
  }
  // Which net a pin is on doesn't wait for its module: from the finished board's joins.
  hidden.segments = tints(hidden, design, identities(layout, design))
  return keepLater ? { ...layout, segments: hidden.segments, links: hidden.links } : hidden
}
