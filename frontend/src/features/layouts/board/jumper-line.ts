// How a jumper is drawn so it only looks joined where it is: a solder dot at every hole it
// joins, and a gap round any pin or soldered trace it merely passes.
import type { LayoutDetail, TraceOut } from '@/api/generated/model'
import { type Cell, cellLabel, STEP } from './geometry'
import type { JumperEnds } from './jumper-move'

export interface Point {
  x: number
  y: number
}

/** A pin, wire end or trace's pad a jumper might pass, and how much room a gap round it needs. */
export interface Obstacle extends Cell {
  room: number
  /** For a trace's pad: which piece of joined-up copper it's on. */
  copper?: number
}

/** Wider than a pad, so the copper round a hole doesn't fill the gap. */
const PART_ROOM = STEP * 0.46
/** Connector pins are drawn nearly as big as their hole's space. */
const CONNECTOR_ROOM = STEP * 0.45 + 2.5

/** Every hole soldered along a trace, with traces that share a hole as one piece of copper. */
function tracePads(traces: Pick<TraceOut, keyof JumperEnds>[]): Obstacle[] {
  const pads = traces.map((t) => joints(t, true))
  const piece = traces.map((_, i) => i)
  const at = new Map<string, number>()
  pads.forEach((cells, i) => {
    for (const cell of cells) {
      const other = at.get(cellLabel(cell))
      if (other === undefined) at.set(cellLabel(cell), i)
      else if (piece[other] !== piece[i]) {
        const [from, to] = [piece[i], piece[other]]
        piece.forEach((p, k) => {
          if (p === from) piece[k] = to
        })
      }
    }
  })
  return pads.flatMap((cells, i) =>
    cells.map((cell) => ({ ...cell, room: PART_ROOM, copper: piece[i] })),
  )
}

/** Everything on the board a jumper could be mistaken for joining. */
export function obstacles(
  layout: Pick<LayoutDetail, 'parts' | 'connectors' | 'jumpers' | 'traces'>,
) {
  const out = tracePads(layout.traces)
  for (const part of layout.parts)
    if (part.on_board)
      for (const p of part.pins) out.push({ strip: p.strip, hole: p.hole, room: PART_ROOM })
  for (const c of layout.connectors)
    for (const p of c.pins)
      if (p.strip != null && p.hole != null)
        out.push({ strip: p.strip, hole: p.hole, room: CONNECTOR_ROOM })
  for (const j of layout.jumpers)
    out.push(
      { strip: j.a_strip, hole: j.a_hole, room: PART_ROOM },
      { strip: j.b_strip, hole: j.b_hole, room: PART_ROOM },
    )
  return out
}

/** Whether a jumper joins every hole along it: a bare link on a strip board's copper side.
 * As the backend's `jumper_touches`, worked out here so it holds while dragging too. */
export const joinsAlong = (
  jumper: { side: string; insulated: boolean },
  boardType: LayoutDetail['board_type'],
) => jumper.side === 'bottom' && !jumper.insulated && boardType !== 'perfboard'

/** The holes a jumper joins: its ends, or all along a straight bare link. */
export function joints(ends: JumperEnds, along: boolean): Cell[] {
  const a = { strip: ends.a_strip, hole: ends.a_hole }
  const b = { strip: ends.b_strip, hole: ends.b_hole }
  const strips = b.strip - a.strip
  const holes = b.hole - a.hole
  if (!along || (strips && holes)) return [a, b]
  const length = Math.max(Math.abs(strips), Math.abs(holes))
  if (!length) return [a]
  return Array.from({ length: length + 1 }, (_, i) => ({
    strip: a.strip + (strips / length) * i,
    hole: a.hole + (holes / length) * i,
  }))
}

/** The obstacles a jumper with these joints doesn't join, itself or by a trace it's soldered to. */
export function notJoined(all: Obstacle[], joined: Cell[]): Obstacle[] {
  const own = new Set(joined.map(cellLabel))
  const copper = new Set(
    all.flatMap((o) => (o.copper !== undefined && own.has(cellLabel(o)) ? [o.copper] : [])),
  )
  for (const o of all) if (o.copper !== undefined && copper.has(o.copper)) own.add(cellLabel(o))
  return all.filter((o) => !own.has(cellLabel(o)))
}

export interface Piece {
  from: Point
  to: Point
  /** Passing a row of pins with no room between them: drawn thin and dotted, so the wire
   * can still be followed. */
  passing: boolean
}

/** A straight wire from a to b in pieces, broken round each point it runs too close to. */
export function wirePieces(a: Point, b: Point, passed: (Point & { room: number })[]): Piece[] {
  const length = Math.hypot(b.x - a.x, b.y - a.y)
  if (!length) return []
  const ux = (b.x - a.x) / length
  const uy = (b.y - a.y) / length
  const gaps: { start: number; end: number; pins: number }[] = []
  for (const p of passed) {
    const along = (p.x - a.x) * ux + (p.y - a.y) * uy
    const off = Math.abs((p.x - a.x) * uy - (p.y - a.y) * ux)
    if (off >= p.room) continue
    const half = Math.sqrt(p.room ** 2 - off ** 2)
    const start = Math.max(0, along - half)
    const end = Math.min(length, along + half)
    if (end > start) gaps.push({ start, end, pins: 1 })
  }
  gaps.sort((g, h) => g.start - h.start)
  const merged: typeof gaps = []
  for (const gap of gaps) {
    const last = merged.at(-1)
    // Less than a few px between two gaps would only be a speck.
    if (last && gap.start < last.end + 3) {
      last.end = Math.max(last.end, gap.end)
      last.pins += 1
    } else merged.push({ ...gap })
  }
  const at = (d: number) => ({ x: a.x + ux * d, y: a.y + uy * d })
  const pieces: Piece[] = []
  let done = 0
  for (const gap of merged) {
    if (gap.start > done) pieces.push({ from: at(done), to: at(gap.start), passing: false })
    if (gap.end - gap.start > STEP * 1.25)
      pieces.push({ from: at(gap.start), to: at(gap.end), passing: true })
    done = gap.end
  }
  if (done < length) pieces.push({ from: at(done), to: at(length), passing: false })
  return pieces
}
