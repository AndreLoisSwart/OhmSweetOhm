import { cn } from 'cn'
import { Maximize } from 'lucide-react'
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type {
  ConnectorOut,
  DesignDetail,
  JumperOut,
  TraceOut,
  LayoutDetail,
  LayoutPartOut,
} from '@/api/generated/model'
import { Button } from '@/components/ui/button'
import { inkOn, NAME_SIZE, placeNames } from './connector-labels'
import { type BoardHighlight, PLACEMENT_MIME } from './highlight'
import {
  type BoardView,
  boardSize,
  boxRect,
  type Cell,
  cellAt,
  cellLabel,
  footprintOffsets,
  holeX,
  MARGIN,
  netColor,
  type ConnectorOutline,
  connectorBoxes,
  frontEdge,
  leadLine,
  rotate,
  STEP,
  stripLabel,
  stripY,
} from './geometry'
import { type CutTarget, cutTarget, type Selection, straightEnd, type Tool } from './tools'
import { type Moving, type NearRing, nearRings } from './near'
import { pinName } from '@/features/designs/canvas/model'
import { joinsAlong, type Obstacle, obstacles } from './jumper-line'
import { JumperWire } from './jumper-wire'
import { type Grab, type JumperEnds, movedJumper, movedTrace, sameEnds } from './jumper-move'
import type { BoardShading, Level } from './build-steps'
import type { PathResult } from './path'
import { PathLayer } from './path-layer'

interface Viewport {
  x: number
  y: number
  k: number
}

/** The whole board in view, centred. */
function fitted(box: { width: number; height: number }, size: { width: number; height: number }) {
  if (!box.width || !box.height) return { x: 0, y: 0, k: 1 }
  const k = Math.min(box.width / size.width, box.height / size.height, 2) * 0.96
  return { k, x: (box.width - size.width * k) / 2, y: (box.height - size.height * k) / 2 }
}

/** Keeps the pointer's events coming here while dragging, off the board too. */
function capture(event: ReactPointerEvent) {
  try {
    ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
  } catch {
    // A pointer that's already gone: nothing to capture.
  }
}

/** How strongly a build step's things are drawn: as they are, greyed, or ghosted. */
// As the schematic greys earlier steps (canvas.css); ghosts a little stronger than there,
// as they sit on the board's busy copper.
const STEP_OPACITY: Record<Level, number> = { normal: 1, dim: 0.45, faded: 0.25 }
const STEP_FILTER: Record<Level, string | undefined> = {
  normal: undefined,
  dim: 'grayscale(1)',
  faded: undefined,
}

/** Bare copper, carrying no net. */
const COPPER = 'var(--board-pad)'

/** Half a connector pin's width: nearly fills its hole's space. */
const PIN_RADIUS = STEP * 0.45

const MIN_ZOOM = 0.25
const MAX_ZOOM = 4

/** A part, connector, jumper or trace being dragged: it moves by whole holes. */
interface Drag {
  kind: 'part' | 'connector' | 'jumper' | 'trace'
  id: number
  startX: number
  startY: number
  dStrip: number
  dHole: number
  moved: boolean
  /** A jumper's or trace's: an end, or the whole of it, turned (R) about the hole it was
   * grabbed by. */
  grab?: Grab
  pivot?: Cell
  turns?: number
}

export function BoardCanvas({
  layout,
  design,
  flipped,
  tool,
  selected,
  onSelect,
  highlight,
  hoveredPin,
  pinNames,
  armed,
  onPlace,
  onMove,
  onMoveConnector,
  onMoveJumper,
  onMoveTrace,
  onCut,
  jumperStart,
  onJumperPoint,
  connectorPreview,
  armedRotation,
  onConnectorAt,
  shading,
  path,
  pathStart,
  pathWaiting,
  onPathPoint,
  readOnly,
}: {
  layout: LayoutDetail
  design: DesignDetail
  flipped: boolean
  tool: Tool
  selected: Selection
  onSelect: (selection: Selection) => void
  highlight: BoardHighlight
  /** The selected connector's pin being pointed at in the Inspector, by its number. */
  hoveredPin: number | null
  /** Every connector's pin names shown, not just the selected or hovered one's. */
  pinNames: boolean
  /** A placement from the tray waiting to be put down with a click (touch). */
  armed: number | null
  onPlace: (placementId: number, at: Cell) => void
  onMove: (part: LayoutPartOut, at: Cell) => void
  onMoveConnector: (connector: ConnectorOut, at: Cell) => void
  /** Settles once the move is saved (or refused), so the canvas can stop drawing it. */
  onMoveJumper: (jumperId: number, ends: JumperEnds) => Promise<unknown>
  onMoveTrace: (traceId: number, ends: JumperEnds) => Promise<unknown>
  onCut: (target: CutTarget) => void
  /** The jumper or trace tool's first hole (a trace's: where the next run starts). */
  jumperStart: Cell | null
  onJumperPoint: (cell: Cell) => void
  /** The connector tool's pins, for the preview: how many, and holes between them. */
  connectorPreview: {
    pins: number
    step: number
    rotation: number
    /** Its type's housing, once the types have loaded. */
    outline?: ConnectorOutline
  } | null
  /** How a part armed from the tray will be turned when it's put down. */
  armedRotation: number
  onConnectorAt: (cell: Cell) => void
  /** Stepping through the build order: earlier steps greyed, later ones ghosted. */
  shading: BoardShading | null
  /** The traced path between two holes (Shift-click), drawn over the board. */
  path: PathResult | null
  /** Its first end, while the second is still to pick. */
  pathStart: Cell | null
  /** The path's first end is picked from the Inspector: the next click picks the other. */
  pathWaiting: boolean
  onPathPoint: (cell: Cell) => void
  readOnly: boolean
}) {
  const view: BoardView = { strips: layout.strips, holes: layout.holes, flipped }
  const size = boardSize(view)
  const container = useRef<HTMLDivElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, k: 1 })
  const [drag, setDrag] = useState<Drag | null>(null)
  // A dropped jumper, drawn where it was dropped until the server answers: otherwise it
  // shows at its old place for a moment in between.
  const [settling, setSettling] = useState<{
    kind: 'jumper' | 'trace'
    id: number
    ends: JumperEnds
  } | null>(null)
  const pan = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null)
  // Where the pointer is on the drawing, for the tools' previews.
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null)
  // The connector under the pointer: its pins' names show.
  const [hoveredConnector, setHoveredConnector] = useState<number | null>(null)
  const hoverCell = hover ? cellAt(hover.x, hover.y, view) : null

  // Whether the user has panned or zoomed since the last fit.
  const touched = useRef(false)
  const fit = () => {
    const box = container.current?.getBoundingClientRect()
    touched.current = false
    if (box) setViewport(fitted(box, size))
  }

  // Kept fitted as the space for it changes (the page settling, a panel opening),
  // until the user pans or zooms.
  useLayoutEffect(() => {
    const el = container.current
    if (!el) return
    const refit = () => {
      if (!touched.current) setViewport(fitted(el.getBoundingClientRect(), size))
    }
    refit()
    const observer = new ResizeObserver(refit)
    observer.observe(el)
    return () => observer.disconnect()
    // size is two numbers; refit when either changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.width, size.height])

  // Wheel zooms around the pointer; it's a native listener so it can stop the page
  // scrolling.
  useEffect(() => {
    const el = container.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      touched.current = true
      const box = el.getBoundingClientRect()
      const px = event.clientX - box.left
      const py = event.clientY - box.top
      setViewport((v) => {
        const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.k * Math.exp(-event.deltaY * 0.0015)))
        return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  /** A screen point in the board's drawing coordinates. */
  const toBoard = (clientX: number, clientY: number) => {
    const box = container.current!.getBoundingClientRect()
    return {
      x: (clientX - box.left - viewport.x) / viewport.k,
      y: (clientY - box.top - viewport.y) / viewport.k,
    }
  }
  const cellFrom = (clientX: number, clientY: number) => {
    const p = toBoard(clientX, clientY)
    return cellAt(p.x, p.y, view)
  }

  // Nets by pin, for tinting pins.
  const netOf = useMemo(() => {
    const map = new Map<string, string>()
    for (const net of design.nets) for (const pin of net.pins) map.set(pin, net.name)
    return map
  }, [design.nets])

  // Where each pin on the board is, and its colour, for the traced path.
  const pinCells = useMemo(() => {
    const map = new Map<string, Cell>()
    for (const part of layout.parts)
      for (const pin of part.pins) map.set(pin.key, { strip: pin.strip, hole: pin.hole })
    for (const c of layout.connectors)
      for (const p of c.pins)
        if (p.pin && p.strip != null && p.hole != null && !map.has(p.pin))
          map.set(p.pin, { strip: p.strip, hole: p.hole })
    return map
  }, [layout])
  // What jumpers leave a gap round.
  const passes = useMemo(() => obstacles(layout), [layout])
  const pinColor = (key: string) => {
    const net = netOf.get(key)
    return net ? netColor(net) : 'oklch(0.55 0.02 260)'
  }

  /**
   * Shift-click (or Cmd/Ctrl-click) a pin or hole with Select to trace the path from it;
   * caught before parts, jumpers and the board see the click.
   */
  const onPathDown = (event: ReactPointerEvent) => {
    if (event.button !== 0 || armed !== null || tool !== 'select') return
    if (!(event.shiftKey || event.metaKey || event.ctrlKey || pathWaiting)) return
    event.stopPropagation()
    event.preventDefault()
    onPathPoint(cellFrom(event.clientX, event.clientY))
  }

  const onBackgroundDown = (event: ReactPointerEvent) => {
    // The middle button pans with any tool.
    if (event.button !== 0 && event.button !== 1) return
    if (event.button === 0 && !readOnly) {
      const p = toBoard(event.clientX, event.clientY)
      if (armed !== null) return onPlace(armed, cellAt(p.x, p.y, view))
      if (tool === 'cut') return onCut(cutTarget(p.x, p.y, view))
      if (tool === 'jumper' || tool === 'trace') return onJumperPoint(cellAt(p.x, p.y, view))
      if (tool === 'connector') return onConnectorAt(cellAt(p.x, p.y, view))
    }
    touched.current = true
    pan.current = { x: event.clientX, y: event.clientY, vx: viewport.x, vy: viewport.y }
    capture(event)
  }

  /** Selecting and dragging only with the select tool; other tools see through parts. */
  const selecting = tool === 'select' && armed === null
  const onPartDown = (event: ReactPointerEvent, part: LayoutPartOut) => {
    if (event.button !== 0 || !selecting) return
    event.stopPropagation()
    onSelect({ kind: 'part', id: part.placement_id })
    if (readOnly) return
    capture(event)
    setDrag({
      kind: 'part',
      id: part.placement_id,
      startX: event.clientX,
      startY: event.clientY,
      dStrip: 0,
      dHole: 0,
      moved: false,
    })
  }

  const onConnectorDown = (event: ReactPointerEvent, connector: ConnectorOut) => {
    if (event.button !== 0 || !selecting) return
    event.stopPropagation()
    const at = cellFrom(event.clientX, event.clientY)
    const pin = connector.pins.find((p) => p.strip === at.strip && p.hole === at.hole)?.index
    onSelect({ kind: 'connector', id: connector.id, pin })
    if (readOnly) return
    capture(event)
    setDrag({
      kind: 'connector',
      id: connector.id,
      startX: event.clientX,
      startY: event.clientY,
      dStrip: 0,
      dHole: 0,
      moved: false,
    })
  }

  /**
   * A jumper or trace is dragged by an end (its handles, once selected) or by its
   * middle.
   */
  const onLinkDown = (
    event: ReactPointerEvent,
    kind: 'jumper' | 'trace',
    id: number,
    grab: Grab = 'body',
  ) => {
    if (event.button !== 0 || !selecting) return
    event.stopPropagation()
    onSelect({ kind, id })
    if (readOnly) return
    capture(event)
    // Grabbed close to one of its ends, selected or not: move just that end.
    if (grab === 'body') {
      const item =
        kind === 'jumper'
          ? layout.jumpers.find((j) => j.id === id)
          : layout.traces.find((t) => t.id === id)
      const p = toBoard(event.clientX, event.clientY)
      const near = (strip: number, hole: number) =>
        Math.hypot(p.x - holeX(hole, view), p.y - stripY(strip)) < STEP * 0.45
      if (item && near(item.a_strip, item.a_hole)) grab = 'a'
      else if (item && near(item.b_strip, item.b_hole)) grab = 'b'
    }
    setDrag({
      kind,
      id,
      startX: event.clientX,
      startY: event.clientY,
      dStrip: 0,
      dHole: 0,
      moved: false,
      grab,
      pivot: cellFrom(event.clientX, event.clientY),
      turns: 0,
    })
  }

  /** Where a jumper or trace is drawn: where it's being dragged to, or where it is. */
  const linkEnds = (kind: 'jumper' | 'trace', j: JumperEnds & { id: number }): JumperEnds => {
    if (drag?.kind === kind && drag.id === j.id) {
      const move = kind === 'trace' ? movedTrace : movedJumper
      return move(j, drag.grab ?? 'body', drag, drag.turns, drag.pivot, flipped)
    }
    return settling?.kind === kind && settling.id === j.id ? settling.ends : j
  }
  const jumperEnds = (j: JumperOut) => linkEnds('jumper', j)
  const traceEnds = (t: TraceOut) => linkEnds('trace', t)

  const selectedJumper =
    selected?.kind === 'jumper' ? layout.jumpers.find((j) => j.id === selected.id) : undefined
  const selectedTrace =
    selected?.kind === 'trace' ? layout.traces.find((t) => t.id === selected.id) : undefined

  // R turns a jumper or trace dragged by its middle, a quarter clockwise each time.
  // Caught before the page's own keys, which would otherwise act on the selection too.
  const turning = (drag?.kind === 'jumper' || drag?.kind === 'trace') && drag.grab === 'body'
  useEffect(() => {
    if (!turning) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'r' || event.ctrlKey || event.metaKey || event.altKey) return
      event.preventDefault()
      event.stopImmediatePropagation()
      setDrag((d) => (d ? { ...d, turns: (d.turns ?? 0) + 1 } : d))
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [turning])

  const onPointerMove = (event: ReactPointerEvent) => {
    if (drag) {
      const dx = (event.clientX - drag.startX) / viewport.k
      const dy = (event.clientY - drag.startY) / viewport.k
      const dHole = Math.round(dx / STEP) * (flipped ? -1 : 1)
      const dStrip = Math.round(dy / STEP)
      if (dHole !== drag.dHole || dStrip !== drag.dStrip || (!drag.moved && Math.hypot(dx, dy) > 4))
        setDrag({ ...drag, dHole, dStrip, moved: drag.moved || Math.hypot(dx, dy) > 4 })
      return
    }
    if (pan.current) {
      // Worked out now: React runs an update function later, by which time the button
      // may be up and the pan gone.
      const start = pan.current
      const x = start.vx + event.clientX - start.x
      const y = start.vy + event.clientY - start.y
      setViewport((v) => ({ ...v, x, y }))
      return
    }
    if (armed !== null || tool !== 'select') setHover(toBoard(event.clientX, event.clientY))
  }

  const onPointerUp = (event: ReactPointerEvent) => {
    if (drag) {
      const moved = drag.moved && (drag.dHole || drag.dStrip)
      if (drag.kind === 'part') {
        const part = layout.parts.find((p) => p.placement_id === drag.id)
        if (part && moved && part.strip != null && part.hole != null)
          onMove(part, { strip: part.strip + drag.dStrip, hole: part.hole + drag.dHole })
      } else if (drag.kind === 'jumper' || drag.kind === 'trace') {
        const kind = drag.kind
        const j =
          kind === 'jumper'
            ? layout.jumpers.find((x) => x.id === drag.id)
            : layout.traces.find((x) => x.id === drag.id)
        // A click without moving leaves it; a turn counts even without a move.
        const by = drag.moved ? drag : { dStrip: 0, dHole: 0 }
        const move = kind === 'trace' ? movedTrace : movedJumper
        const to = j && move(j, drag.grab ?? 'body', by, drag.turns, drag.pivot, flipped)
        if (j && to && !sameEnds(j, to)) {
          const id = j.id
          setSettling({ kind, id, ends: to })
          // Refusals are shown by the mutation; either way, draw the saved one again.
          void (kind === 'trace' ? onMoveTrace : onMoveJumper)(id, to)
            .catch(() => {})
            .finally(() => setSettling((s) => (s?.kind === kind && s.id === id ? null : s)))
        }
      } else {
        const c = layout.connectors.find((x) => x.id === drag.id)
        if (c && moved && c.strip != null && c.hole != null)
          onMoveConnector(c, { strip: c.strip + drag.dStrip, hole: c.hole + drag.dHole })
      }
      setDrag(null)
      return
    }
    if (pan.current) {
      const moved = Math.hypot(event.clientX - pan.current.x, event.clientY - pan.current.y) > 4
      pan.current = null
      // A click on the empty board clears the selection.
      if (!moved) onSelect(null)
    }
  }

  const onDrop = (event: React.DragEvent) => {
    const id = Number(event.dataTransfer.getData(PLACEMENT_MIME))
    if (!id || readOnly) return
    event.preventDefault()
    onPlace(id, cellFrom(event.clientX, event.clientY))
  }

  const onBoard = layout.parts.filter((p) => p.on_board)
  const armedPart = armed !== null ? design.placements.find((p) => p.id === armed) : undefined
  const armedPins =
    armedPart && hoverCell
      ? footprintOffsets(
          design.parts.find((p) => p.id === armedPart.part_id)?.pins ?? [],
          armedRotation,
          layout.pitch_mm,
        ).map((o) => ({
          name: o.name,
          strip: hoverCell.strip + o.strip,
          hole: hoverCell.hole + o.hole,
        }))
      : []

  // Keep close: the rings that matter to the part being dragged, put down or selected.
  const live = ((): Moving | null => {
    if (armed !== null)
      return armedPins.length
        ? { id: armed, pins: new Map(armedPins.map((p) => [p.name, p])) }
        : null
    if (drag?.kind !== 'part') return null
    const part = layout.parts.find((p) => p.placement_id === drag.id)
    const pins = part?.pins.map(
      (p) => [pinName(p.key), { strip: p.strip + drag.dStrip, hole: p.hole + drag.dHole }] as const,
    )
    return pins ? { id: drag.id, pins: new Map(pins) } : null
  })()
  const ringsFor = live?.id ?? armed ?? (selected?.kind === 'part' ? selected.id : null)
  const rings = ringsFor === null ? [] : nearRings(layout, design, ringsFor, live)

  const copperOpacity = flipped ? 0.85 : 0.35
  const strips = Array.from({ length: layout.strips }, (_, i) => i + 1)
  const holes = Array.from({ length: layout.holes }, (_, i) => i + 1)

  return (
    <div
      ref={container}
      className={cn(
        'relative h-full w-full touch-none overflow-hidden bg-background select-none',
        (armed !== null || tool !== 'select') && 'cursor-crosshair',
      )}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes(PLACEMENT_MIME)) event.preventDefault()
      }}
      onDrop={onDrop}
    >
      <svg
        ref={svg}
        className="absolute inset-0 h-full w-full"
        onPointerDownCapture={onPathDown}
        onPointerDown={onBackgroundDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => setHover(null)}
        role="img"
        aria-label={`${layout.name}: ${layout.strips} by ${layout.holes} ${layout.board_type}, ${flipped ? 'copper side' : 'component side'}`}
      >
        <defs>
          <pattern
            id="short-hatch"
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="6" height="6" fill="oklch(0.6 0.2 25 / 0.35)" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="oklch(0.6 0.22 25)" strokeWidth="3" />
          </pattern>
        </defs>
        <g transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.k})`}>
          {/* The board, with its cut edge showing below. */}
          {[4, 0].map((drop) => (
            <rect
              key={drop}
              x={MARGIN - 4}
              y={MARGIN - 4 + drop}
              width={layout.holes * STEP + 8}
              height={layout.strips * STEP + 8}
              rx={5}
              fill={drop ? 'var(--board-edge)' : 'var(--board)'}
              stroke="var(--board-edge)"
            />
          ))}
          {/* Labels: strip letters down the side, hole numbers along the top. */}
          {strips.map((s) => (
            <text
              key={`s${s}`}
              x={MARGIN - 12}
              y={stripY(s) + 3.5}
              textAnchor="middle"
              className="fill-muted-foreground font-mono"
              fontSize={10}
            >
              {stripLabel(s)}
            </text>
          ))}
          {holes.map((h) => (
            <text
              key={`h${h}`}
              x={holeX(h, view)}
              y={MARGIN - 10}
              textAnchor="middle"
              className="fill-muted-foreground font-mono"
              fontSize={9}
            >
              {h}
            </text>
          ))}
          {/* Copper, tinted by the net it carries. */}
          {layout.segments.map((seg, i) => {
            const horizontal = seg.a_strip === seg.b_strip
            const xs = [holeX(seg.a_hole, view), holeX(seg.b_hole, view)]
            const x = Math.min(...xs) - STEP * 0.42
            const y = stripY(seg.a_strip) - STEP * 0.36
            const width = Math.abs(xs[1] - xs[0]) + STEP * 0.84
            const height = stripY(seg.b_strip) - stripY(seg.a_strip) + STEP * 0.72
            const short = seg.short
            // A pad on its own (perfboard) is round, as on the real board.
            const pad = horizontal && seg.a_hole === seg.b_hole && layout.board_type === 'perfboard'
            return (
              <rect
                key={i}
                x={horizontal && !pad ? x : holeX(seg.a_hole, view) - STEP * 0.36}
                y={y}
                width={horizontal && !pad ? width : STEP * 0.72}
                height={height}
                rx={pad ? STEP * 0.36 : 3}
                fill={
                  short ? 'url(#short-hatch)' : seg.nets.length ? netColor(seg.nets[0]) : COPPER
                }
                opacity={short ? 1 : copperOpacity}
              >
                <title>
                  {short
                    ? `Short: ${seg.nets.join(' + ') || 'joins pins the design keeps apart'}`
                    : seg.nets.length
                      ? seg.nets.join(' + ')
                      : 'Unused copper'}
                </title>
              </rect>
            )
          })}
          {/* Traces: copper bands joining every pad they run over. */}
          {layout.traces.map((t) => (
            <TraceBand
              key={t.id}
              trace={t}
              ends={traceEnds(t)}
              view={view}
              opacity={
                (t.short ? 1 : (t.side === 'top') !== flipped ? 0.95 : 0.45) *
                STEP_OPACITY[shading?.trace(t.id) ?? 'normal']
              }
              selected={selected?.kind === 'trace' && selected.id === t.id}
            />
          ))}
          {/* Holes. */}
          {strips.map((s) =>
            holes.map((h) => (
              <circle
                key={`${s}-${h}`}
                cx={holeX(h, view)}
                cy={stripY(s)}
                r={3}
                fill={
                  highlight.holes.has(cellLabel({ strip: s, hole: h }))
                    ? 'var(--status-red)'
                    : 'var(--board-hole)'
                }
                stroke="var(--board-pad)"
                strokeOpacity={flipped ? 0.8 : 0.45}
                strokeWidth={0.8}
              />
            )),
          )}
          {/* Cuts: a gap in the copper at a hole, or a bar between two. */}
          {layout.cuts.map((cut) =>
            cut.between ? (
              <line
                key={cut.id}
                x1={(holeX(cut.hole, view) + holeX(cut.hole + 1, view)) / 2}
                x2={(holeX(cut.hole, view) + holeX(cut.hole + 1, view)) / 2}
                y1={stripY(cut.strip) - STEP * 0.42}
                y2={stripY(cut.strip) + STEP * 0.42}
                stroke="oklch(0.6 0.22 25)"
                strokeWidth={3}
                opacity={flipped ? 1 : 0.5}
              >
                <title>Cut between {cut.at} and the next hole</title>
              </line>
            ) : (
              <g key={cut.id} opacity={flipped ? 1 : 0.5}>
                <circle
                  cx={holeX(cut.hole, view)}
                  cy={stripY(cut.strip)}
                  r={STEP * 0.42}
                  fill="var(--board)"
                  stroke="oklch(0.6 0.22 25)"
                  strokeWidth={2}
                />
                <title>Cut at {cut.at}</title>
              </g>
            ),
          )}
          {/* Where a trace is clicked: over the holes, which would otherwise take it. */}
          {layout.traces.map((t) => {
            const e = traceEnds(t)
            return (
              <line
                key={t.id}
                x1={holeX(e.a_hole, view)}
                y1={stripY(e.a_strip)}
                x2={holeX(e.b_hole, view)}
                y2={stripY(e.b_strip)}
                stroke="transparent"
                strokeWidth={STEP * 0.6}
                strokeLinecap="round"
                className={cn(selecting && 'cursor-pointer')}
                onPointerDown={(event) => onLinkDown(event, 'trace', t.id)}
              >
                <title>
                  Trace {t.a} → {t.b}, {t.pads} pads
                  {t.short ? ': short' : t.nets.length ? `: ${t.nets.join(' + ')}` : ''}
                </title>
              </line>
            )
          })}
          {/* Bottom links lie on the copper. */}
          {layout.jumpers
            .filter((j) => j.side === 'bottom')
            .map((j) => (
              <g
                key={j.id}
                opacity={STEP_OPACITY[shading?.jumper(j.id) ?? 'normal']}
                style={{ filter: STEP_FILTER[shading?.jumper(j.id) ?? 'normal'] }}
              >
                <JumperLine
                  jumper={jumperEnds(j)}
                  view={view}
                  along={joinsAlong(j, layout.board_type)}
                  passes={passes}
                  color={j.insulated ? `var(--wire-${j.color})` : 'oklch(0.7 0.02 260)'}
                  opacity={flipped ? 0.95 : 0.35}
                  selected={selected?.kind === 'jumper' && selected.id === j.id}
                  selectable={selecting}
                  onPointerDown={(e) => onLinkDown(e, 'jumper', j.id)}
                  label={`Bottom link ${j.a} → ${j.b}${j.insulated ? ' (insulated)' : ''}`}
                />
              </g>
            ))}
          {/* Parts. */}
          {onBoard.map((part) => {
            const dragging = drag?.kind === 'part' && drag.id === part.placement_id
            const dx = dragging ? drag.dHole * STEP * (flipped ? -1 : 1) : 0
            const dy = dragging ? drag.dStrip * STEP : 0
            const isSelected = selected?.kind === 'part' && selected.id === part.placement_id
            const body = part.body ? boxRect(part.body, view) : null
            const first = part.pins[0]
            return (
              <g
                key={part.placement_id}
                transform={`translate(${dx} ${dy})`}
                opacity={STEP_OPACITY[shading?.part(part.placement_id) ?? 'normal']}
                style={{ filter: STEP_FILTER[shading?.part(part.placement_id) ?? 'normal'] }}
                className={cn(
                  selecting && !readOnly && 'cursor-grab',
                  dragging && 'cursor-grabbing',
                )}
                onPointerDown={(e) => onPartDown(e, part)}
              >
                {body && (
                  <rect
                    {...body}
                    rx={4}
                    className={cn(
                      isSelected ? 'stroke-primary' : 'stroke-foreground/60',
                      flipped ? 'fill-transparent' : 'fill-muted/35',
                    )}
                    strokeWidth={isSelected ? 2.5 : 1.5}
                    strokeDasharray={part.mount === 'socketed' ? '6 3' : undefined}
                    opacity={flipped ? 0.4 : 1}
                  />
                )}
                {/* Leads: from the body to the pins outside it. */}
                {body &&
                  part.pins.map((pin) => {
                    const lead = leadLine({ x: holeX(pin.hole, view), y: stripY(pin.strip) }, body)
                    return (
                      lead && (
                        <line
                          key={pin.key}
                          {...lead}
                          className="stroke-foreground/60"
                          strokeWidth={2.5}
                          opacity={flipped ? 0.4 : 1}
                        />
                      )
                    )
                  })}
                {part.pins.map((pin) => {
                  const net = netOf.get(pin.key)
                  const lit = highlight.pins.has(pin.key)
                  return (
                    <circle
                      key={pin.key}
                      cx={holeX(pin.hole, view)}
                      cy={stripY(pin.strip)}
                      r={lit ? 7 : 5}
                      fill={net ? netColor(net) : 'oklch(0.55 0.02 260)'}
                      className={cn(lit ? 'stroke-status-red' : 'stroke-background')}
                      strokeWidth={lit ? 3 : 1.5}
                    >
                      <title>
                        {pin.key} at {pin.at}
                        {net ? ` · ${net}` : ' · not wired'}
                      </title>
                    </circle>
                  )
                })}
                {(body || first) && (
                  <text
                    x={body ? body.x + 4 : holeX(first.hole, view) + 7}
                    y={body ? body.y + 12 : stripY(first.strip) - 7}
                    fontSize={11}
                    className={cn(
                      'pointer-events-none font-mono font-semibold',
                      isSelected ? 'fill-primary' : 'fill-foreground',
                    )}
                    opacity={flipped ? 0.5 : 1}
                  >
                    {part.ref}
                  </text>
                )}
              </g>
            )
          })}
          {/* Connectors. */}
          {layout.connectors
            .filter((c) => c.strip != null)
            .map((c) => {
              const dragging = drag?.kind === 'connector' && drag.id === c.id
              const dx = dragging ? drag.dHole * STEP * (flipped ? -1 : 1) : 0
              const dy = dragging ? drag.dStrip * STEP : 0
              const isSelected = selected?.kind === 'connector' && selected.id === c.id
              // Its housing, the edge it faces, and the room its wires need in front.
              const body = c.body ? boxRect(c.body, view) : null
              const clear = c.keep_clear ? boxRect(c.keep_clear, view) : null
              const front = c.body ? frontEdge(c.body, c.rotation, view) : null
              return (
                <g
                  key={c.id}
                  transform={`translate(${dx} ${dy})`}
                  opacity={STEP_OPACITY[shading?.connector(c.id) ?? 'normal']}
                  style={{ filter: STEP_FILTER[shading?.connector(c.id) ?? 'normal'] }}
                  onPointerDown={(e) => onConnectorDown(e, c)}
                  onPointerEnter={() => setHoveredConnector(c.id)}
                  onPointerLeave={() => setHoveredConnector((id) => (id === c.id ? null : id))}
                  className={cn('group', selecting && !readOnly && 'cursor-grab')}
                >
                  {clear && (
                    <rect
                      {...clear}
                      className="pointer-events-none fill-amber-500/5 stroke-amber-600/60"
                      strokeWidth={1}
                      strokeDasharray="4 3"
                    >
                      <title>Room for {c.ref}'s wires</title>
                    </rect>
                  )}
                  {body && (
                    <rect
                      {...body}
                      rx={2}
                      className={cn(
                        'fill-muted/25 transition-colors group-hover:fill-primary/15',
                        isSelected ? 'stroke-primary' : !c.color && 'stroke-foreground/45',
                      )}
                      stroke={isSelected || !c.color ? undefined : `var(--wire-${c.color})`}
                      strokeWidth={isSelected || c.color ? 2 : 1.25}
                    />
                  )}
                  {front && (
                    <line
                      {...front}
                      className={cn(
                        isSelected ? 'stroke-primary' : !c.color && 'stroke-foreground/70',
                      )}
                      stroke={isSelected || !c.color ? undefined : `var(--wire-${c.color})`}
                      strokeWidth={3}
                      strokeLinecap="round"
                    />
                  )}
                  {c.pins.map((p) => {
                    if (p.strip == null || p.hole == null) return null
                    const net = p.pin ? netOf.get(p.pin) : undefined
                    const fill = p.pin ? pinColor(p.pin) : null
                    const lit =
                      highlight.holes.has(cellLabel({ strip: p.strip, hole: p.hole })) ||
                      (p.pin != null && highlight.pins.has(p.pin))
                    return (
                      <g key={p.index}>
                        {/* Pin 1 square, the others round, as on a printed board. */}
                        <rect
                          x={holeX(p.hole, view) - PIN_RADIUS}
                          y={stripY(p.strip) - PIN_RADIUS}
                          width={PIN_RADIUS * 2}
                          height={PIN_RADIUS * 2}
                          rx={p.index === 1 ? 1.5 : PIN_RADIUS}
                          className={cn(
                            !fill && 'fill-card',
                            lit
                              ? 'stroke-status-red'
                              : isSelected
                                ? 'stroke-primary'
                                : 'stroke-foreground/70',
                          )}
                          fill={fill ?? undefined}
                          fillOpacity={0.85}
                          strokeWidth={lit ? 3 : isSelected ? 2 : 1.25}
                        >
                          <title>
                            {c.ref} pin {p.index}: {p.pin ?? 'nothing'}
                            {p.pin && (net ? ` · ${net}` : ' · not wired')}
                          </title>
                        </rect>
                        <text
                          x={holeX(p.hole, view)}
                          y={stripY(p.strip)}
                          fontSize={11}
                          textAnchor="middle"
                          dominantBaseline="central"
                          className={cn(
                            'pointer-events-none font-mono font-bold',
                            !fill && 'fill-foreground',
                          )}
                          fill={fill ? inkOn(fill) : undefined}
                        >
                          {p.index}
                        </text>
                      </g>
                    )
                  })}
                  {c.pins[0]?.strip != null && c.pins[0]?.hole != null && (
                    <text
                      x={body ? body.x : holeX(c.pins[0].hole, view) + 6}
                      // Clear of the pins' names when those go above.
                      y={
                        !body
                          ? stripY(c.pins[0].strip) - 14
                          : placeNames(c, view).side === 'up'
                            ? body.y + body.height + 11
                            : body.y - 4
                      }
                      fontSize={10}
                      className="pointer-events-none fill-foreground font-mono font-semibold"
                      stroke="var(--card)"
                      strokeWidth={3}
                      paintOrder="stroke"
                    >
                      {c.ref}
                    </text>
                  )}
                </g>
              )
            })}
          {/* Cuts between holes again, over the outlines: one often lies on a part's or
              housing's edge (a module between its header rows), and would vanish under it.
              An edge in the card's colour sets it apart from the outline. */}
          <g className="pointer-events-none">
            {layout.cuts
              .filter((cut) => cut.between)
              .map((cut) => {
                const cx = (holeX(cut.hole, view) + holeX(cut.hole + 1, view)) / 2
                const ends = {
                  x1: cx,
                  x2: cx,
                  y1: stripY(cut.strip) - STEP * 0.42,
                  y2: stripY(cut.strip) + STEP * 0.42,
                }
                return (
                  <g key={cut.id} opacity={flipped ? 1 : 0.6}>
                    <line {...ends} className="stroke-card" strokeWidth={6} />
                    <line {...ends} stroke="oklch(0.6 0.22 25)" strokeWidth={3} />
                  </g>
                )
              })}
          </g>
          {/* Top jumpers, over the parts. */}
          {layout.jumpers
            .filter((j) => j.side === 'top')
            .map((j) => (
              <g
                key={j.id}
                opacity={STEP_OPACITY[shading?.jumper(j.id) ?? 'normal']}
                style={{ filter: STEP_FILTER[shading?.jumper(j.id) ?? 'normal'] }}
              >
                <JumperLine
                  jumper={jumperEnds(j)}
                  view={view}
                  along={false}
                  passes={passes}
                  color={`var(--wire-${j.color})`}
                  opacity={flipped ? 0.3 : 0.95}
                  selected={selected?.kind === 'jumper' && selected.id === j.id}
                  selectable={selecting}
                  onPointerDown={(e) => onLinkDown(e, 'jumper', j.id)}
                  label={`Jumper ${j.a} → ${j.b}`}
                />
              </g>
            ))}
          {/* The selected jumper's ends: drag either to move just that end. */}
          {selecting && !readOnly && selectedJumper && (
            <JumperHandles
              jumper={selectedJumper}
              ends={jumperEnds(selectedJumper)}
              view={view}
              onGrab={(event, grab) => onLinkDown(event, 'jumper', selectedJumper.id, grab)}
            />
          )}
          {selecting && !readOnly && selectedTrace && (
            <JumperHandles
              jumper={selectedTrace}
              ends={traceEnds(selectedTrace)}
              view={view}
              onGrab={(event, grab) => onLinkDown(event, 'trace', selectedTrace.id, grab)}
            />
          )}
          {/* Connector pins' names, over everything they'd otherwise be lost under. */}
          {layout.connectors.map((c) => {
            const isSelected = selected?.kind === 'connector' && selected.id === c.id
            if (c.strip == null || !(pinNames || isSelected || hoveredConnector === c.id))
              return null
            const active = isSelected ? (hoveredPin ?? selected.pin) : undefined
            const pin = c.pins.find((p) => p.index === active)
            const dragging = drag?.kind === 'connector' && drag.id === c.id
            const dx = dragging ? drag.dHole * STEP * (flipped ? -1 : 1) : 0
            const dy = dragging ? drag.dStrip * STEP : 0
            return (
              <g
                key={c.id}
                transform={`translate(${dx} ${dy})`}
                opacity={STEP_OPACITY[shading?.connector(c.id) ?? 'normal']}
                className="pointer-events-none"
              >
                {placeNames(c, view).names.map((n) => (
                  <g
                    key={n.index}
                    transform={
                      n.turned
                        ? `rotate(-90 ${n.x + n.width / 2} ${n.y + n.height / 2})`
                        : undefined
                    }
                  >
                    <rect
                      x={n.x}
                      y={n.y}
                      width={n.width}
                      height={n.height}
                      rx={3}
                      className={
                        n.index === active ? 'fill-primary' : 'fill-card stroke-foreground/25'
                      }
                    />
                    <text
                      x={n.x + n.width / 2}
                      y={n.y + n.height / 2}
                      fontSize={NAME_SIZE}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className={cn(
                        'font-mono',
                        n.index === active
                          ? 'fill-primary-foreground font-semibold'
                          : 'fill-foreground',
                      )}
                    >
                      {n.text}
                    </text>
                  </g>
                ))}
                {pin?.strip != null && pin.hole != null && (
                  <circle
                    cx={holeX(pin.hole, view)}
                    cy={stripY(pin.strip)}
                    r={PIN_RADIUS + 4}
                    fill="none"
                    className="stroke-primary"
                    strokeWidth={3}
                  />
                )}
              </g>
            )
          })}
          {/* Ratsnest: what the board doesn't join yet. */}
          {layout.links.map((link, i) => (
            <line
              key={i}
              x1={holeX(link.a_hole, view)}
              y1={stripY(link.a_strip)}
              x2={holeX(link.b_hole, view)}
              y2={stripY(link.b_strip)}
              stroke={netColor(link.net)}
              strokeWidth={1.5}
              strokeDasharray="5 4"
              className="pointer-events-none"
            />
          ))}
          {path && (
            <PathLayer
              path={path}
              layout={layout}
              view={view}
              pinCells={pinCells}
              pinColor={pinColor}
            />
          )}
          {pathStart && (
            <g className="pointer-events-none">
              <circle
                cx={holeX(pathStart.hole, view)}
                cy={stripY(pathStart.strip)}
                r={9}
                fill="none"
                stroke="oklch(0.84 0.17 85)"
                strokeWidth={3}
              />
              <text
                x={holeX(pathStart.hole, view) + 10}
                y={stripY(pathStart.strip) - 9}
                fontSize={11}
                className="fill-foreground font-mono font-bold"
                stroke="var(--card)"
                strokeWidth={3}
                paintOrder="stroke"
              >
                A
              </text>
            </g>
          )}
          {/* The tools' previews. */}
          {tool === 'cut' && hover && (
            <CutGhost target={cutTarget(hover.x, hover.y, view)} view={view} />
          )}
          {tool === 'jumper' && jumperStart && (
            <g className="pointer-events-none">
              <circle
                cx={holeX(jumperStart.hole, view)}
                cy={stripY(jumperStart.strip)}
                r={6}
                className="fill-primary stroke-background"
                strokeWidth={2}
              />
              {hoverCell && (
                <line
                  x1={holeX(jumperStart.hole, view)}
                  y1={stripY(jumperStart.strip)}
                  x2={holeX(hoverCell.hole, view)}
                  y2={stripY(hoverCell.strip)}
                  className="stroke-primary"
                  strokeWidth={4}
                  strokeLinecap="round"
                  opacity={0.6}
                />
              )}
            </g>
          )}
          {tool === 'trace' && jumperStart && (
            <g className="pointer-events-none">
              {hoverCell &&
                (() => {
                  const end = straightEnd(jumperStart, hoverCell)
                  return (
                    <line
                      x1={holeX(jumperStart.hole, view)}
                      y1={stripY(jumperStart.strip)}
                      x2={holeX(end.hole, view)}
                      y2={stripY(end.strip)}
                      stroke={COPPER}
                      strokeWidth={STEP * 0.5}
                      strokeLinecap="round"
                      opacity={0.7}
                    />
                  )
                })()}
              <circle
                cx={holeX(jumperStart.hole, view)}
                cy={stripY(jumperStart.strip)}
                r={6}
                className="fill-primary stroke-background"
                strokeWidth={2}
              />
            </g>
          )}
          {(tool === 'jumper' || tool === 'trace') && !jumperStart && hoverCell && (
            <circle
              cx={holeX(hoverCell.hole, view)}
              cy={stripY(hoverCell.strip)}
              r={6}
              className="pointer-events-none fill-primary/40 stroke-primary"
            />
          )}
          {tool === 'connector' && connectorPreview && hoverCell && (
            <ConnectorGhost
              preview={connectorPreview}
              at={hoverCell}
              view={view}
              pitch={layout.pitch_mm}
            />
          )}
          {rings.map((ring) => (
            <NearRingMark key={ring.id} ring={ring} view={view} zoom={viewport.k} />
          ))}
          {/* Where an armed part would land. */}
          {armedPins.map((cell, i) => (
            <circle
              key={i}
              cx={holeX(cell.hole, view)}
              cy={stripY(cell.strip)}
              r={5}
              className="pointer-events-none fill-primary/50 stroke-primary"
            />
          ))}
        </g>
      </svg>
      <Button
        variant="outline"
        size="icon-sm"
        className="absolute right-2 bottom-2 bg-card"
        aria-label="Fit the board"
        title="Fit the board"
        onClick={fit}
      >
        <Maximize />
      </Button>
    </div>
  )
}

/** A trace: a copper band from end to end, tinted by its net, hatched when it shorts. */
function TraceBand({
  trace,
  ends,
  view,
  opacity,
  selected,
}: {
  trace: TraceOut
  ends: JumperEnds
  view: BoardView
  opacity: number
  selected: boolean
}) {
  const line = {
    x1: holeX(ends.a_hole, view),
    y1: stripY(ends.a_strip),
    x2: holeX(ends.b_hole, view),
    y2: stripY(ends.b_strip),
  }
  return (
    <g className="pointer-events-none">
      {selected && (
        <line {...line} className="stroke-primary" strokeWidth={STEP * 0.7} strokeLinecap="round" />
      )}
      <line
        {...line}
        stroke={
          trace.short ? 'url(#short-hatch)' : trace.nets.length ? netColor(trace.nets[0]) : COPPER
        }
        strokeWidth={STEP * 0.5}
        strokeLinecap="round"
        opacity={opacity}
      />
      {/* On top (component side) of a double-sided board: a dashed centre line. */}
      {trace.side === 'top' && (
        <line
          {...line}
          className="stroke-background"
          strokeWidth={STEP * 0.12}
          strokeDasharray={`${STEP * 0.3} ${STEP * 0.3}`}
          opacity={opacity}
        />
      )}
    </g>
  )
}

/** The ring a part belongs in, round the pin it's kept close to; amber while it's outside. */
function NearRingMark({ ring, view, zoom }: { ring: NearRing; view: BoardView; zoom: number }) {
  const x = holeX(ring.centre.hole, view)
  const y = stripY(ring.centre.strip)
  const r = ring.holes * STEP
  const color = ring.outside ? 'var(--status-amber)' : 'var(--primary)'
  // The label reads the same at any zoom. Under the ring when there's no room above it.
  const px = 1 / zoom
  const labelY = y - r < 24 * px ? y + r + 18 * px : y - r - 8 * px
  return (
    <g className="pointer-events-none">
      <circle cx={x} cy={y} r={r} fill={color} fillOpacity={0.08} />
      <circle
        cx={x}
        cy={y}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={2.5}
        strokeDasharray="7 5"
      />
      <circle cx={x} cy={y} r={9} fill="none" stroke={color} strokeWidth={2.5} />
      <text
        x={x}
        y={labelY}
        textAnchor="middle"
        className="fill-foreground font-mono font-semibold"
        fontSize={13 * px}
        stroke="var(--background)"
        strokeWidth={5 * px}
        paintOrder="stroke"
      >
        {ring.ref} → {ring.pin}:{' '}
        {ring.distance === null
          ? `within ${ring.holes} holes`
          : `${ring.distance.toFixed(1)} of ${ring.holes} holes`}
      </text>
    </g>
  )
}

/** Round handles on a selected jumper's or trace's ends, to drag one end on its own. */
function JumperHandles({
  jumper,
  ends,
  view,
  onGrab,
}: {
  jumper: { a: string; b: string }
  ends: JumperEnds
  view: BoardView
  onGrab: (event: ReactPointerEvent, grab: Grab) => void
}) {
  const handles = [
    { grab: 'a' as const, strip: ends.a_strip, hole: ends.a_hole, at: jumper.a },
    { grab: 'b' as const, strip: ends.b_strip, hole: ends.b_hole, at: jumper.b },
  ]
  return handles.map((end) => (
    <circle
      key={end.grab}
      cx={holeX(end.hole, view)}
      cy={stripY(end.strip)}
      r={6}
      className="cursor-grab fill-primary stroke-background"
      strokeWidth={2}
      onPointerDown={(event) => onGrab(event, end.grab)}
    >
      <title>Drag to move this end ({end.at})</title>
    </circle>
  ))
}

function JumperLine({
  jumper,
  along,
  passes,
  view,
  color,
  opacity,
  selected,
  selectable,
  onPointerDown,
  label,
}: {
  jumper: JumperEnds
  /** It joins every hole along it, not only its ends. */
  along: boolean
  passes: Obstacle[]
  view: BoardView
  color: string
  opacity: number
  selected: boolean
  selectable: boolean
  onPointerDown: (event: ReactPointerEvent) => void
  label: string
}) {
  const ends = {
    x1: holeX(jumper.a_hole, view),
    y1: stripY(jumper.a_strip),
    x2: holeX(jumper.b_hole, view),
    y2: stripY(jumper.b_strip),
  }
  return (
    <g onPointerDown={onPointerDown} className={cn(selectable && 'cursor-pointer')}>
      {selected && (
        <line
          {...ends}
          className="stroke-primary"
          strokeWidth={11}
          strokeLinecap="round"
          opacity={0.55}
        />
      )}
      {/* As one group, so the edge and dots don't show through each other. */}
      <g opacity={opacity}>
        <JumperWire ends={jumper} along={along} passes={passes} view={view} color={color} />
      </g>
      {/* A wider, invisible line, easier to click. */}
      <line {...ends} stroke="transparent" strokeWidth={12} strokeLinecap="round">
        <title>{label}</title>
      </line>
    </g>
  )
}

/** Where the cut tool would cut: a ring at a hole, or a bar between two. */
function CutGhost({ target, view }: { target: CutTarget; view: BoardView }) {
  const y = stripY(target.strip)
  if (target.between) {
    const x = (holeX(target.hole, view) + holeX(target.hole + 1, view)) / 2
    return (
      <line
        x1={x}
        x2={x}
        y1={y - STEP * 0.45}
        y2={y + STEP * 0.45}
        stroke="oklch(0.6 0.22 25)"
        strokeWidth={3}
        opacity={0.7}
        className="pointer-events-none"
      />
    )
  }
  return (
    <circle
      cx={holeX(target.hole, view)}
      cy={y}
      r={STEP * 0.42}
      fill="none"
      stroke="oklch(0.6 0.22 25)"
      strokeWidth={2}
      strokeDasharray="3 2"
      className="pointer-events-none"
    />
  )
}

/** The connector tool's ghost: its housing, the side it faces, the room its wires need,
 * and its pins, pin 1 darker. */
function ConnectorGhost({
  preview,
  at,
  view,
  pitch,
}: {
  preview: NonNullable<Parameters<typeof BoardCanvas>[0]['connectorPreview']>
  at: Cell
  view: BoardView
  pitch: number
}) {
  const boxes = preview.outline
    ? connectorBoxes(preview.outline, preview.pins, preview.step, preview.rotation, at, pitch)
    : null
  return (
    <g className="pointer-events-none">
      {boxes?.keepClear && (
        <rect
          {...boxRect(boxes.keepClear, view)}
          className="fill-amber-500/10 stroke-amber-600/70"
          strokeWidth={1}
          strokeDasharray="4 3"
        />
      )}
      {boxes && (
        <>
          <rect
            {...boxRect(boxes.body, view)}
            rx={2}
            className="fill-primary/10 stroke-primary"
            strokeWidth={1.5}
          />
          <line
            {...frontEdge(boxes.body, preview.rotation, view)}
            className="stroke-primary"
            strokeWidth={3}
            strokeLinecap="round"
          />
        </>
      )}
      {Array.from({ length: preview.pins }, (_, i) => {
        const [along, across] = rotate(i * preview.step, 0, preview.rotation)
        return (
          <rect
            key={i}
            x={holeX(at.hole + Math.round(along), view) - STEP * 0.45}
            y={stripY(at.strip + Math.round(across)) - STEP * 0.45}
            width={STEP * 0.9}
            height={STEP * 0.9}
            rx={i === 0 ? 1.5 : PIN_RADIUS}
            className={cn('stroke-primary', i === 0 ? 'fill-primary/60' : 'fill-primary/30')}
          />
        )
      })}
    </g>
  )
}
