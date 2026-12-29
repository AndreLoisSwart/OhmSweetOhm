import { type BoardView, cellLabel, holeX, stripY } from './geometry'
import { joints, notJoined, type Obstacle, wirePieces } from './jumper-line'
import type { JumperEnds } from './jumper-move'

/**
 * A jumper as drawn on the board (jumper-line.ts): solder dots at the holes it joins, gaps
 * round the pins it only passes. The edge keeps a black wire readable on a dark board.
 */
export function JumperWire({
  ends,
  along,
  passes,
  view,
  color,
  dashed,
}: {
  ends: JumperEnds
  /** It joins every hole along it, not only its ends. */
  along: boolean
  /** What's on the board that it could run past. */
  passes: Obstacle[]
  view: BoardView
  color: string
  dashed?: boolean
}) {
  const point = (cell: { strip: number; hole: number }) => ({
    x: holeX(cell.hole, view),
    y: stripY(cell.strip),
  })
  const dots = joints(ends, along)
  const pieces = wirePieces(
    point(dots[0]),
    point(dots.at(-1)!),
    notJoined(passes, dots).map((o) => ({ ...point(o), room: o.room })),
  )
  const line = (p: (typeof pieces)[number]) => ({
    x1: p.from.x,
    y1: p.from.y,
    x2: p.to.x,
    y2: p.to.y,
  })
  const whole = pieces.filter((p) => !p.passing)
  return (
    <>
      {whole.map((p, i) => (
        <line key={`e${i}`} {...line(p)} stroke="var(--wire-outline)" strokeWidth={5.5} />
      ))}
      {dots.map((d) => (
        <circle
          key={cellLabel(d)}
          cx={point(d).x}
          cy={point(d).y}
          r={5.5}
          fill={color}
          stroke="var(--wire-outline)"
          strokeWidth={1.25}
        />
      ))}
      {pieces.map((p, i) => (
        <line
          key={i}
          {...line(p)}
          stroke={color}
          strokeWidth={p.passing ? 2 : 4}
          strokeDasharray={p.passing ? '2 4' : dashed ? '5 4' : undefined}
        />
      ))}
    </>
  )
}
