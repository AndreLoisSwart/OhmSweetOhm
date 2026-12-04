// The schematic build sheet (docs/pages.md, Design build sheet): the design's build steps,
// each with its parts, the wires it brings to tick off, and its own diagram; and a pin map
// per board. Pure, so it can be tested; the page is print-page.tsx.
import type { DesignDetail, NetOut, PlacementOut, WireOut } from '@/api/generated/model'
import { GRID } from '@/features/parts/card/layout'
import { arrange, type Pad } from '../canvas/arrange'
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

/** A supply or ground net leading on to parts not shown: drawn as a short branch teed off
 * one of its wires, cut, with a label. */
export interface Port {
  net: string
  /** The drawn wires on the net, by id: the branch tees off one of them. */
  wires: number[]
  /** `POS ← charger (step 4)`, or `GND → accel, knob, mic +4 (steps 3–5, 7–9)`. */
  title: string
  /** What else it reaches, when the title names its source: `also amp, radar (steps 7, 9)`. */
  detail?: string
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
  /** Every other wire end on the step's parts: supply and ground, and other steps. */
  stubs: Stub[]
  /** Supply and ground nets drawn here that go on to other steps: teed off and cut. */
  ports: Port[]
}

/** How far a stub runs out of its pin before its label. */
export const STUB_LENGTH = 28
const snap = (v: number) => Math.ceil(v / GRID) * GRID
const rank = (value: StepValue) => value ?? Infinity
const stepName = (value: StepValue) => (value == null ? 'not in build order' : `step ${value}`)

/** Steps, runs joined: `step 4`, `steps 2–5, 7`, `not in build order`. */
export function stepList(values: StepValue[]): string {
  const numbers = [...new Set(values.filter((v) => v != null))].sort((a, b) => a - b)
  const runs: string[] = []
  for (let i = 0; i < numbers.length; i++) {
    let j = i
    while (j + 1 < numbers.length && numbers[j + 1] === numbers[j] + 1) j++
    runs.push(j - i >= 2 ? `${numbers[i]}–${numbers[j]}` : numbers.slice(i, j + 1).join(', '))
    i = j
  }
  const out = numbers.length ? [`${numbers.length > 1 ? 'steps' : 'step'} ${runs.join(', ')}`] : []
  if (values.some((v) => v == null)) out.push('not in build order')
  return out.join(', ')
}

/** Parts named in a port label before the rest are counted (`+4`). */
const NAMED = 3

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
  const placementByRef = new Map(design.placements.map((p) => [p.ref, p]))
  const refOf = (key: string) => key.slice(0, key.indexOf('.'))
  const placementOf = (key: string) => placementByRef.get(refOf(key))!

  /** Where a net goes beyond the parts shown: what feeds it, then what else it reaches. */
  const beyond = (net: NetOut, shown: Set<number>) => {
    const away = net.pins.map(placementOf).filter((p) => !shown.has(p.id))
    if (!away.length) return null
    const sources = new Set(netPower(design, net).sources.map((s) => refOf(s.key)))
    const name = (list: PlacementOut[]) => {
      const unique = [...new Map(list.map((p) => [p.id, p])).values()].sort(
        (a, b) => rank(a.build_step) - rank(b.build_step) || a.ref.localeCompare(b.ref),
      )
      const refs = unique.slice(0, NAMED).map((p) => p.ref)
      if (unique.length > NAMED) refs.push(`+${unique.length - NAMED}`)
      return `${refs.join(', ')} (${stepList(unique.map((p) => stepOf.get(p.id)!))})`
    }
    const feeds = away.filter((p) => sources.has(p.ref))
    const rest = away.filter((p) => !sources.has(p.ref))
    if (!feeds.length) return { title: `${net.name} → ${name(rest)}` }
    return {
      title: `${net.name} ← ${name(feeds)}`,
      detail: rest.length ? `also ${name(rest)}` : undefined,
    }
  }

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

    // A supply or ground net drawn here usually goes on to parts in other steps: a port
    // tees off its drawn wires and is cut, labelled with where it goes, so the step doesn't
    // look like a closed loop. A net that already has a stub here says so on the stub.
    const ports: Port[] = []
    const drawnNets = new Set(
      [...own.flatMap((w) => [w.a, w.b]), ...[...stubs.values()].map((s) => s.key)]
        .map((key) => nets.get(key))
        .filter((net) => net != null && power.has(net.name)),
    )
    for (const net of drawnNets) {
      const where = beyond(net!, shown)
      if (!where) continue
      const existing = [...stubs.entries()].filter(([, s]) => s.power && nets.get(s.key) === net)
      for (const [k, s] of existing) {
        stubs.delete(k)
        stub(s.key, [where.title, where.detail].filter(Boolean).join(', '), true)
      }
      if (existing.length) continue
      const onNet = own.filter((w) => nets.get(w.a) === net).map((w) => w.id)
      ports.push({ net: net!.name, wires: onNet, ...where })
    }

    // The diagram: arranged on its own wires, supply and ground included (they're the
    // step's real wires). A card side carrying stubs keeps room for their labels.
    const shownPlacements = design.placements.filter((p) => shown.has(p.id))
    const layoutInput = { ...design, placements: shownPlacements, wires: own }
    const stubText = new Map<string, string[]>()
    for (const s of stubs.values()) stubText.set(s.key, [...(stubText.get(s.key) ?? []), s.text])
    // A stub on a pin that also has a drawn wire sits over that wire: room for its label too.
    const wireRoom = new Map<string, number>()
    for (const w of own)
      for (const key of [w.a, w.b])
        wireRoom.set(
          key,
          Math.max(wireRoom.get(key) ?? 0, (w.label ? labelSize(w.label).width : 0) + 40),
        )
    const at = arrange(layoutInput, undefined, {
      shapeByPower: true,
      room: (p, layout) => {
        const pad: Pad = { left: 0, right: 0, top: 0, bottom: 0 }
        for (const slot of layout.slots) {
          const texts = stubText.get(`${p.ref}.${slot.pin.name}`)
          if (!texts) continue
          const size = labelSize(texts.join(', '))
          const across = slot.side === 'left' || slot.side === 'right' ? size.width : size.height
          const key = `${p.ref}.${slot.pin.name}`
          pad[slot.side] = Math.max(
            pad[slot.side],
            snap(STUB_LENGTH + across + (wireRoom.get(key) ?? 0)),
          )
        }
        return pad
      },
    })
    const diagram: DesignDetail = {
      ...layoutInput,
      placements: shownPlacements.map((p) => ({ ...p, ...at.get(p.id) })),
      wires: own,
    }

    return { title, placements, wires, diagram, context, stubs: [...stubs.values()], ports }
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
