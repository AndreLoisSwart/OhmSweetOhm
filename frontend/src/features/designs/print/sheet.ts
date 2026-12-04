// The schematic build sheet (docs/pages.md, Design build sheet): the design's build steps,
// each with its parts, the wires it brings to tick off, and its own diagram; and a pin map
// per board. Pure, so it can be tested; the page is print-page.tsx.
import type { DesignDetail, PlacementOut, WireOut } from '@/api/generated/model'
import { GRID } from '@/features/parts/card/layout'
import { arrange, SPACING } from '../canvas/arrange'
import { buildSteps, type StepValue } from '../canvas/build-order'
import { labelSize } from '../canvas/labels'
import { netPower, netsByPin, partsById } from '../canvas/model'

/** A wire end drawn as a short stub with a label, instead of a wire. */
export interface Stub {
  /** The pin it leaves, `ref.PIN`. */
  key: string
  text: string
  power: boolean
}

export interface WireToTick {
  wire: WireOut
  /** This step's end first. */
  here: string
  there: string
  /** The other end's step when it's an earlier one; undefined within the step. */
  from?: string
}

export interface SheetStep {
  title: string
  placements: PlacementOut[]
  /** The wires this step brings: a wire belongs to the later of its parts' steps. */
  wires: WireToTick[]
  /** Its diagram: the step's parts and the earlier parts they're wired to, arranged, with
   * the step's signal wires between them. */
  diagram: DesignDetail
  /** The earlier parts in the diagram, by placement id: labelled built, greyed unless boards. */
  context: Set<number>
  /** Every other wire end on the step's parts (supply and ground, and other steps), and a
   * stub for each supply or ground net drawn here that also reaches parts in other steps. */
  stubs: Stub[]
}

/** How far a stub runs out of its pin before its label. */
export const STUB_LENGTH = 28
const snap = (v: number) => Math.ceil(v / GRID) * GRID
const rank = (value: StepValue) => value ?? Infinity
const stepName = (value: StepValue) => (value == null ? 'not in build order' : `step ${value}`)

/** Where a net goes on to, from the steps of the parts it reaches: `steps 1, 3`. */
function stepList(values: StepValue[]): string {
  const numbers = [...new Set(values.filter((v) => v != null))].sort((a, b) => a - b)
  const parts = numbers.length
    ? [`${numbers.length > 1 ? 'steps' : 'step'} ${numbers.join(', ')}`]
    : []
  if (values.some((v) => v == null)) parts.push('not in build order')
  return parts.join(', ')
}

/** Which nets are supply or ground. */
export function powerNets(design: DesignDetail): Set<string> {
  return new Set(
    design.nets.filter((n) => netPower(design, n).role !== 'signal').map((n) => n.name),
  )
}

export function sheetSteps(design: DesignDetail): SheetStep[] {
  const steps = buildSteps(design)
  const groups: { title: string; value: StepValue; ids: Set<number> }[] = steps.length
    ? steps.map((s) => ({
        title: s.value == null ? 'Not in build order' : `Step ${s.value}`,
        value: s.value,
        ids: new Set(s.ids.map(Number)),
      }))
    : [{ title: 'All parts', value: null, ids: new Set(design.placements.map((p) => p.id)) }]

  const stepOf = new Map<number, StepValue>()
  for (const g of groups) for (const id of g.ids) stepOf.set(id, g.value)
  const nets = netsByPin(design)
  const power = powerNets(design)
  const onPower = (key: string) => power.has(nets.get(key)?.name ?? '')
  const parts = partsById(design)
  const placementByRef = new Map(design.placements.map((p) => [p.ref, p]))
  const refOf = (key: string) => key.slice(0, key.indexOf('.'))

  return groups.map(({ title, value, ids }) => {
    const placements = design.placements
      .filter((p) => ids.has(p.id))
      .sort((a, b) => a.ref.localeCompare(b.ref))
    const brought = design.wires.filter(
      (w) =>
        Math.max(rank(stepOf.get(w.a_placement_id)!), rank(stepOf.get(w.b_placement_id)!)) ===
        rank(value),
    )
    const inside = (w: WireOut) => ids.has(w.a_placement_id) && ids.has(w.b_placement_id)

    const wires: WireToTick[] = brought
      .map((wire) => {
        const flip = !ids.has(wire.a_placement_id)
        const there = flip ? wire.a_placement_id : wire.b_placement_id
        return {
          wire,
          here: flip ? wire.b : wire.a,
          there: flip ? wire.a : wire.b,
          from: inside(wire) ? undefined : stepName(stepOf.get(there)!),
        }
      })
      .sort(
        (a, b) =>
          Number(a.from != null) - Number(b.from != null) ||
          Number(onPower(a.here)) - Number(onPower(b.here)) ||
          a.here.localeCompare(b.here, undefined, { numeric: true }),
      )

    // Context: the earlier parts this step's signal wires reach, drawn greyed so the step
    // shows where its parts go. Only through a wire: other parts of their step stay out.
    const context = new Set(
      brought
        .filter((w) => !inside(w) && !onPower(w.a))
        .map((w) => (ids.has(w.a_placement_id) ? w.b_placement_id : w.a_placement_id)),
    )
    const shown = new Set([...ids, ...context])
    const drawnHere = (w: WireOut) => shown.has(w.a_placement_id) && shown.has(w.b_placement_id)
    // The step's wires among the parts shown (the context parts' own wires were built before).
    const own = brought.filter(drawnHere)

    // Every wire of this step between two parts shown is drawn, supply and ground too. A
    // wire whose far end isn't shown becomes a stub on this step's part: labelled with the
    // net for supply and ground (it leads on elsewhere), else with the far pin.
    const stubs = new Map<string, Stub>()
    const stub = (key: string, text: string, isPower: boolean) =>
      stubs.set(`${key}\0${text}`, { key, text, power: isPower })
    for (const w of brought) {
      if (drawnHere(w)) continue
      for (const [key, id, other, otherId] of [
        [w.a, w.a_placement_id, w.b, w.b_placement_id],
        [w.b, w.b_placement_id, w.a, w.a_placement_id],
      ] as const) {
        if (!ids.has(id)) continue
        if (onPower(key)) stub(key, nets.get(key)!.name, true)
        else stub(key, `${other} (${stepName(stepOf.get(otherId)!)})`, false)
      }
    }

    // A supply or ground net drawn here usually goes on to parts in other steps: say where,
    // so the step doesn't look like a closed loop. Its stub (one per net) joins the net's
    // stub from above if it has one; else it goes on the board, on a pin of the net with no
    // wire drawn if there is one (a second GND), else on the step's own parts.
    const ends = new Set(own.flatMap((w) => [w.a, w.b]))
    const drawnNets = new Set(
      [...ends, ...[...stubs.values()].map((s) => s.key)]
        .map((key) => nets.get(key))
        .filter((net) => net && power.has(net.name)),
    )
    for (const net of drawnNets) {
      const away = net!.pins
        .map((key) => placementByRef.get(refOf(key))!)
        .filter((p) => !shown.has(p.id))
      if (!away.length) continue
      const text = `${net!.name} · ${stepList(away.map((p) => stepOf.get(p.id)!))}`
      const existing = [...stubs.entries()].filter(([, s]) => s.power && nets.get(s.key) === net)
      if (existing.length) {
        for (const [k, s] of existing) {
          stubs.delete(k)
          stub(s.key, text, true)
        }
        continue
      }
      const here = net!.pins.filter((key) => shown.has(placementByRef.get(refOf(key))!.id))
      const onBoard = (key: string) => {
        const p = placementByRef.get(refOf(key))!
        return parts.get(p.part_id)?.kind === 'board'
      }
      const pick =
        here.find((k) => onBoard(k) && !ends.has(k)) ??
        here.find(onBoard) ??
        here.find((k) => !ends.has(k)) ??
        here[0]
      if (pick) stub(pick, text, true)
    }

    // The diagram: arranged on its own wires. Facing parts may both carry stubs into the
    // gap between them: leave room for two labels.
    const shownPlacements = design.placements.filter((p) => shown.has(p.id))
    const layoutInput = { ...design, placements: shownPlacements, wires: own }
    const widest = Math.max(0, ...[...stubs.values()].map((s) => labelSize(s.text).width))
    const room = snap(2 * (STUB_LENGTH + widest) + 40)
    const at = arrange(layoutInput, undefined, {
      part: Math.max(SPACING.part, room),
      board: Math.max(SPACING.board, room),
    })
    const diagram: DesignDetail = {
      ...layoutInput,
      placements: shownPlacements.map((p) => ({ ...p, ...at.get(p.id) })),
      wires: own,
    }

    return { title, placements, wires, diagram, context, stubs: [...stubs.values()] }
  })
}

export interface PinRow {
  pin: string
  /** The name firmware uses for it, if it has one. */
  code: string | null
  net: string
  /** Every other pin on the net. */
  to: string[]
}

/** A board's wired pins: what each one carries and where it goes. */
export function pinTable(design: DesignDetail, boardRef: string): PinRow[] {
  const placement = design.placements.find((p) => p.ref === boardRef)
  if (!placement) return []
  const part = partsById(design).get(placement.part_id)!
  const nets = netsByPin(design)
  return part.pins
    .flatMap((pin) => {
      const key = `${boardRef}.${pin.name}`
      const net = nets.get(key)
      const to = net?.pins.filter((k) => !k.startsWith(`${boardRef}.`)) ?? []
      if (!net || !to.length) return []
      return [{ pin: pin.name, code: pin.code_name ?? pin.default_code_name, net: net.name, to }]
    })
    .sort((a, b) => a.pin.localeCompare(b.pin, undefined, { numeric: true }))
}
