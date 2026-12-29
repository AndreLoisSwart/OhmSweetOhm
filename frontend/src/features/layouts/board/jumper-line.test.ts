import { describe, expect, it } from 'vitest'
import { cellLabel } from './geometry'
import { joints, joinsAlong, notJoined, wirePieces } from './jumper-line'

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
