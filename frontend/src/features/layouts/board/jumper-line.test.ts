import { describe, expect, it } from 'vitest'
import { cellLabel } from './geometry'
import { joints, joinsAlong, notJoined, obstacles, wirePieces } from './jumper-line'

const at = (x: number, y = 0, room = 9) => ({ x, y, room })
const spans = (pieces: ReturnType<typeof wirePieces>) =>
  pieces.map((p) => [Math.round(p.from.x), Math.round(p.to.x), p.passing])

describe('joints', () => {
  const ends = { a_strip: 1, a_hole: 5, b_strip: 4, b_hole: 5 }

  it('joins only its ends, unless it is bare on a strip board', () => {
    expect(joints(ends, false).map(cellLabel)).toEqual(['A5', 'D5'])
    expect(joints(ends, true).map(cellLabel)).toEqual(['A5', 'B5', 'C5', 'D5'])
    expect(joints({ ...ends, b_hole: 7 }, true).map(cellLabel)).toEqual(['A5', 'D7'])
  })

  it('knows which jumpers join all along', () => {
    expect(joinsAlong({ side: 'bottom', insulated: false }, 'stripboard')).toBe(true)
    expect(joinsAlong({ side: 'bottom', insulated: false }, 'perfboard')).toBe(false)
    expect(joinsAlong({ side: 'bottom', insulated: true }, 'stripboard')).toBe(false)
    expect(joinsAlong({ side: 'top', insulated: false }, 'stripboard')).toBe(false)
  })

  it('leaves out the holes it joins from what it passes', () => {
    const all = ['A5', 'B5'].map((_, i) => ({ strip: i + 1, hole: 5, room: 9 }))
    expect(notJoined(all, joints(ends, false)).map(cellLabel)).toEqual(['B5'])
    expect(notJoined(all, joints(ends, true))).toEqual([])
  })
})

describe('wirePieces', () => {
  const a = { x: 0, y: 0 }
  const b = { x: 120, y: 0 }

  it('breaks round a pin in its way, and not for one beside it', () => {
    expect(spans(wirePieces(a, b, [at(48)]))).toEqual([
      [0, 39, false],
      [57, 120, false],
    ])
    expect(spans(wirePieces(a, b, [at(48, 24)]))).toEqual([[0, 120, false]])
  })

  it('keeps a piece between neighbouring part pins', () => {
    expect(spans(wirePieces(a, b, [at(48), at(72)]))).toEqual([
      [0, 39, false],
      [57, 63, false],
      [81, 120, false],
    ])
  })

  it('dots the way past a row of connector pins too close to break between', () => {
    expect(spans(wirePieces(a, b, [at(48, 0, 13), at(72, 0, 13)]))).toEqual([
      [0, 35, false],
      [35, 85, true],
      [85, 120, false],
    ])
  })
})

describe('obstacles', () => {
  const line = (a_strip: number, a_hole: number, b_strip: number, b_hole: number) => ({
    a_strip,
    a_hole,
    b_strip,
    b_hole,
  })
  const board = (...traces: ReturnType<typeof line>[]) =>
    obstacles({ parts: [], connectors: [], jumpers: [], traces } as never)
  const passed = (all: ReturnType<typeof obstacles>, jumper: ReturnType<typeof line>) => [
    ...new Set(
      notJoined(all, joints(jumper, false))
        .filter((o) => o.strip === jumper.a_strip)
        .map(cellLabel),
    ),
  ]

  it('has a trace a jumper crosses, at the hole where they cross', () => {
    expect(passed(board(line(1, 5, 4, 5)), line(2, 1, 2, 9))).toEqual(['B5'])
  })

  it('leaves out the trace a jumper is soldered to, and traces joined to that one', () => {
    // From B9 along to B7, then up B7–A7 and back down A5–C5, all one piece of copper.
    const own = [line(2, 7, 2, 9), line(1, 5, 1, 7), line(1, 7, 2, 7), line(1, 5, 3, 5)]
    expect(passed(board(...own), line(2, 1, 2, 9))).toEqual([])
    expect(passed(board(...own, line(1, 3, 3, 3)), line(2, 1, 2, 9))).toEqual(['B3'])
  })
})
