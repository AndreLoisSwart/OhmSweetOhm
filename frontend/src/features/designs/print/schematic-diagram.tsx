// A design drawn as plain SVG for printing: the canvas's cards, routes and labels, in fixed
// print colours (never the dark theme), scaled down to fit a box on the page.
import type { DesignDetail, PinKind, PinSide, WireColor } from '@/api/generated/model'
import { layoutCard, pinColorGroup, type Rotation } from '@/features/parts/card/layout'
import { labelSize, placeLabels } from '../canvas/labels'
import { partsById, routeInput } from '../canvas/model'
import { type Point, roundedPath, route } from '../canvas/routing'
import { placePorts } from './ports'
import { type Port, STUB_LENGTH, type Stub } from './sheet'

const PX_PER_MM = 96 / 25.4
const MARGIN = 12

/** Light-theme colours, fixed so a dark screen still prints on white. */
const PIN: Record<string, string> = {
  power: 'oklch(0.6 0.21 27)',
  ground: 'oklch(0.3 0 0)',
  i2c: 'oklch(0.56 0.18 255)',
  spi: 'oklch(0.55 0.2 305)',
  uart: 'oklch(0.58 0.15 150)',
  analog: 'oklch(0.68 0.16 55)',
  gpio: 'oklch(0.72 0 0)',
}
const WIRE: Record<WireColor, string> = {
  red: 'oklch(0.6 0.22 27)',
  black: 'oklch(0.2 0 0)',
  orange: 'oklch(0.72 0.17 55)',
  yellow: 'oklch(0.88 0.17 95)',
  green: 'oklch(0.62 0.17 145)',
  blue: 'oklch(0.55 0.18 255)',
  purple: 'oklch(0.55 0.2 305)',
  gray: 'oklch(0.65 0 0)',
  white: 'oklch(0.98 0 0)',
  brown: 'oklch(0.45 0.08 50)',
}

const OUT: Record<PinSide, Point> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
}

const clip = (text: string, width: number, charWidth: number) => {
  const max = Math.floor(width / charWidth)
  return text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

export function SchematicDiagram({
  design,
  stubs = [],
  ports = [],
  context = new Set(),
  maxWidthMm,
  maxHeightMm,
}: {
  design: DesignDetail
  stubs?: Stub[]
  /** Supply and ground nets that lead on to parts not shown: teed off and cut. */
  ports?: Port[]
  /** Parts built in an earlier step, shown for where this step's wires go. */
  context?: Set<number>
  maxWidthMm: number
  maxHeightMm: number
}) {
  if (!design.placements.length) return <p>No parts.</p>
  const parts = partsById(design)
  const cards = design.placements.map((placement) => {
    const part = parts.get(placement.part_id)!
    return { placement, part, layout: layoutCard(part, placement.rotation as Rotation) }
  })
  const { cards: rects, wires } = routeInput(design)
  const { routes, junctions } = route(rects, wires)
  // Stubs: one per pin, its texts joined.
  const byPin = new Map<string, { texts: string[]; power: boolean }>()
  for (const s of stubs) {
    const entry = byPin.get(s.key) ?? { texts: [], power: false }
    entry.texts.push(s.text)
    entry.power ||= s.power
    byPin.set(s.key, entry)
  }
  const drawnStubs = cards.flatMap(({ placement, layout }) =>
    layout.slots.flatMap((slot) => {
      const entry = byPin.get(`${placement.ref}.${slot.pin.name}`)
      if (!entry) return []
      const from = { x: placement.x + slot.x, y: placement.y + slot.y }
      const dir = OUT[slot.side]
      const to = { x: from.x + dir.x * STUB_LENGTH, y: from.y + dir.y * STUB_LENGTH }
      const text = entry.texts.join(', ')
      const { width, height } = labelSize(text)
      const box: Box =
        slot.side === 'left'
          ? { x: to.x - width, y: to.y - height / 2, width, height }
          : slot.side === 'right'
            ? { x: to.x, y: to.y - height / 2, width, height }
            : slot.side === 'top'
              ? { x: to.x - width / 2, y: to.y - height, width, height }
              : { x: to.x - width / 2, y: to.y, width, height }
      return [{ key: `${placement.ref}.${slot.pin.name}`, from, to, text, box, power: entry.power }]
    }),
  )

  // Wire labels keep off the cards and the stubs' labels.
  const labels = placeLabels(
    routes,
    design.wires.filter((w) => w.label).map((w) => ({ id: String(w.id), text: w.label })),
    [...rects, ...drawnStubs.map((s) => s.box)],
  )

  // Ports: placed last, clear of the cards, the wire labels and the stubs.
  const wireLabelBoxes = design.wires.flatMap((w) => {
    const at = labels.get(String(w.id))
    if (!w.label || !at) return []
    const { width: lw, height: lh } = labelSize(w.label)
    return [{ x: at.x - lw / 2, y: at.y - lh / 2, width: lw, height: lh }]
  })
  const placedPorts = placePorts(ports, routes, rects, [
    ...wireLabelBoxes,
    ...drawnStubs.map((s) => s.box),
  ])
  const wireColor = new Map(design.wires.map((w) => [w.id, WIRE[w.color]]))

  const points = [
    ...rects.flatMap((r) => [
      { x: r.x, y: r.y },
      { x: r.x + r.width, y: r.y + r.height },
    ]),
    ...[...routes.values()].flat(),
    ...[...drawnStubs, ...placedPorts].flatMap(({ box }) => [
      { x: box.x, y: box.y },
      { x: box.x + box.width, y: box.y + box.height },
    ]),
  ]
  const minX = Math.min(...points.map((p) => p.x)) - MARGIN
  const minY = Math.min(...points.map((p) => p.y)) - MARGIN
  const width = Math.max(...points.map((p) => p.x)) + MARGIN - minX
  const height = Math.max(...points.map((p) => p.y)) + MARGIN - minY
  const scale = Math.min(1, (maxWidthMm * PX_PER_MM) / width, (maxHeightMm * PX_PER_MM) / height)

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={width * scale}
      height={height * scale}
      viewBox={`${minX} ${minY} ${width} ${height}`}
      className="block shrink-0"
      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
    >
      {/* Wires, under the cards. */}
      {design.wires.map((w) => {
        const pts = routes.get(String(w.id))
        if (!pts?.length) return null
        const d = roundedPath(pts)
        return (
          <g key={w.id} fill="none">
            <path d={d} fill="none" stroke="oklch(0.35 0 0 / 0.75)" strokeWidth={5} />
            <path d={d} stroke={WIRE[w.color]} strokeWidth={3} />
          </g>
        )
      })}
      {junctions.map((j, i) => (
        <circle key={i} cx={j.x} cy={j.y} r={4} fill="oklch(0.3 0 0)" />
      ))}
      {design.wires.map((w) => {
        const at = labels.get(String(w.id))
        if (!w.label || !at) return null
        const { width: lw, height: lh } = labelSize(w.label)
        return (
          <g key={`label-${w.id}`}>
            <rect
              x={at.x - lw / 2}
              y={at.y - lh / 2}
              width={lw}
              height={lh}
              rx={3}
              fill="white"
              stroke="oklch(0.6 0 0)"
            />
            <text x={at.x} y={at.y + 3.5} fontSize={10} textAnchor="middle">
              {w.label}
            </text>
          </g>
        )
      })}

      {/* Stubs: a wire end that goes somewhere not drawn here. */}
      {drawnStubs.map((s) => (
        <g key={s.key}>
          <line
            x1={s.from.x}
            y1={s.from.y}
            x2={s.to.x}
            y2={s.to.y}
            stroke="oklch(0.3 0 0)"
            strokeWidth={1.5}
          />
          <rect
            x={s.box.x}
            y={s.box.y}
            width={s.box.width}
            height={s.box.height}
            rx={s.power ? 8 : 2}
            fill="white"
            stroke="oklch(0.3 0 0)"
          />
          <text
            x={s.box.x + s.box.width / 2}
            y={s.box.y + s.box.height / 2 + 3.5}
            fontSize={10}
            fontWeight={s.power ? 700 : 400}
            textAnchor="middle"
          >
            {s.text}
          </text>
        </g>
      ))}

      {/* Ports: the net carries on to parts not shown. A branch tees off the wire, is cut
          (two slashes), and its label says where the net goes. */}
      {placedPorts.map(({ port, wire, tee, end, dir, box }) => {
        const d = `M${tee.x} ${tee.y} L${end.x} ${end.y}`
        // The cut, across the branch near its end.
        const c = { x: end.x - dir.x * 10, y: end.y - dir.y * 10 }
        const across = { x: -dir.y, y: dir.x }
        const slash = (k: number) => {
          const m = { x: c.x + dir.x * k, y: c.y + dir.y * k }
          return `M${m.x + across.x * 6 - dir.x * 3} ${m.y + across.y * 6 - dir.y * 3} L${m.x - across.x * 6 + dir.x * 3} ${m.y - across.y * 6 + dir.y * 3}`
        }
        return (
          <g key={`port-${port.net}`}>
            <path d={d} fill="none" stroke="oklch(0.35 0 0 / 0.75)" strokeWidth={5} />
            <path d={d} stroke={wireColor.get(wire)} strokeWidth={3} />
            <circle cx={tee.x} cy={tee.y} r={4} fill="oklch(0.3 0 0)" />
            <path d={`${slash(-3)} ${slash(3)}`} stroke="oklch(0.2 0 0)" strokeWidth={2} />
            <rect
              x={box.x}
              y={box.y}
              width={box.width}
              height={box.height}
              rx={8}
              fill="white"
              stroke="oklch(0.3 0 0)"
            />
            <text
              x={box.x + box.width / 2}
              y={box.y + (port.detail ? 13 : 12)}
              fontSize={10}
              fontWeight={700}
              textAnchor="middle"
            >
              {port.title}
            </text>
            {port.detail && (
              <text
                x={box.x + box.width / 2}
                y={box.y + 25}
                fontSize={10}
                fill="oklch(0.4 0 0)"
                textAnchor="middle"
              >
                {port.detail}
              </text>
            )}
          </g>
        )
      })}

      {cards.map(({ placement, part, layout }) => {
        // Context (built in an earlier step) is greyed so the step's own parts stand out;
        // a board isn't, since the step's wires all land on it.
        const faded = context.has(placement.id) && part.kind !== 'board'
        return (
          <g
            key={placement.id}
            transform={`translate(${placement.x} ${placement.y})`}
            opacity={faded ? 0.5 : 1}
          >
            <rect
              width={layout.width}
              height={layout.height}
              rx={6}
              fill={faded ? 'oklch(0.95 0 0)' : 'white'}
              stroke="oklch(0.45 0 0)"
              strokeWidth={1.5}
              strokeDasharray={part.verified ? undefined : '5 3'}
            />
            <text
              x={layout.width / 2}
              y={layout.headerTop + 17}
              fontSize={12}
              fontWeight={700}
              textAnchor="middle"
            >
              {placement.ref}
              {placement.build_step != null ? ` · ${placement.build_step}` : ''}
              {context.has(placement.id) ? ' (built)' : ''}
            </text>
            <text
              x={layout.width / 2}
              y={layout.headerTop + 30}
              fontSize={9}
              fill="oklch(0.45 0 0)"
              textAnchor="middle"
              fontFamily="system-ui, sans-serif"
            >
              {clip(part.name, layout.width - 12, 5.2)}
            </text>
            {layout.slots.map((slot) => (
              <PinMark
                key={slot.pin.name}
                name={slot.pin.name}
                kind={slot.pin.kind}
                side={slot.side}
                x={slot.x}
                y={slot.y}
              />
            ))}
          </g>
        )
      })}
    </svg>
  )
}

function PinMark({
  name,
  kind,
  side,
  x,
  y,
}: {
  name: string
  kind: PinKind
  side: PinSide
  x: number
  y: number
}) {
  // Labels read inwards from the pin; on the top and bottom they run along the card's edge.
  const at =
    side === 'left'
      ? { x: x + 7, y, anchor: 'start' as const, rotate: 0 }
      : side === 'right'
        ? { x: x - 7, y, anchor: 'end' as const, rotate: 0 }
        : side === 'top'
          ? { x, y: y + 7, anchor: 'start' as const, rotate: 90 }
          : { x, y: y - 7, anchor: 'start' as const, rotate: -90 }
  return (
    <>
      <circle cx={x} cy={y} r={4} fill={PIN[pinColorGroup(kind)]} stroke="white" strokeWidth={1} />
      <text
        x={at.x}
        y={at.y}
        dy={3.5}
        fontSize={10}
        textAnchor={at.anchor}
        transform={at.rotate ? `rotate(${at.rotate} ${at.x} ${at.y})` : undefined}
      >
        {name}
      </text>
    </>
  )
}
