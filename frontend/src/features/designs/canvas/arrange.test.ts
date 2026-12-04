import { describe, expect, it } from 'vitest'
import type { DesignDetail } from '@/api/generated/model'
import { layoutCard } from '@/features/parts/card/layout'
import { type Arranged, arrange, SPACING } from './arrange'
import { crowded, station } from './fixtures'
import type { Rect } from './routing'

const rectOf = (design: DesignDetail, id: number, at: Arranged): Rect => {
  const placement = design.placements.find((p) => p.id === id)!
  const part = design.parts.find((p) => p.id === placement.part_id)!
  const { width, height } = layoutCard(part, at.rotation)
  return { x: at.x, y: at.y, width, height }
}

const apart = (a: Rect, b: Rect) =>
  a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y

describe('arrange', () => {
  it('keeps the board where it is', () => {
    const at = arrange(station())
    expect(at.get(10)).toEqual({ x: 400, y: 200, rotation: 0 })
  })

  it('puts a sensor on the side of the board its signal wires use, facing it', () => {
    const design = station()
    const at = arrange(design)
    const esp = rectOf(design, 10, at.get(10)!)
    const bme = at.get(11)!
    expect(bme.x).toBeGreaterThan(esp.x + esp.width)
    expect(bme.rotation).toBe(0)
  })

  it('turns a part so its wired pins face the board', () => {
    expect(arrange(station(180)).get(11)!.rotation).toBe(0)
  })

  it('hangs a power-only part off its host in the same build step', () => {
    const design = station()
    const at = arrange(design)
    const bme = rectOf(design, 11, at.get(11)!)
    // The sensor went right of the board, so its capacitor goes beyond it.
    expect(at.get(12)!.x).toBeGreaterThan(bme.x + bme.width)
  })

  it('parks unwired parts below the rest', () => {
    const design = station()
    const at = arrange(design)
    const others = [10, 11, 12].map((id) => rectOf(design, id, at.get(id)!))
    const lowest = Math.max(...others.map((r) => r.y + r.height))
    expect(at.get(13)!.y).toBeGreaterThan(lowest)
  })

  it('leaves no two cards overlapping, on the grid', () => {
    const design = station()
    const at = arrange(design)
    const rects = [...at].map(([id, a]) => rectOf(design, id, a))
    for (const [i, a] of rects.entries())
      for (const b of rects.slice(i + 1)) expect(apart(a, b)).toBe(true)
    for (const a of at.values()) expect([a.x % 10, a.y % 10]).toEqual([0, 0])
  })

  it('with a selection, moves only those and keeps clear of the rest', () => {
    const design = station()
    const at = arrange(design, new Set([11, 12]))
    expect([...at.keys()].sort()).toEqual([11, 12])
    const esp = rectOf(design, 10, { x: 400, y: 200, rotation: 0 })
    const led = rectOf(design, 13, { x: 50, y: 50, rotation: 0 })
    for (const [id, a] of at) {
      expect(apart(rectOf(design, id, a), esp)).toBe(true)
      expect(apart(rectOf(design, id, a), led)).toBe(true)
    }
  })

  it('keeps a wider clearance round the board than between other parts', () => {
    const design = station()
    const at = arrange(design)
    const esp = rectOf(design, 10, at.get(10)!)
    const bme = rectOf(design, 11, at.get(11)!)
    const cap = rectOf(design, 12, at.get(12)!)
    expect(bme.x - (esp.x + esp.width)).toBeGreaterThanOrEqual(SPACING.board)
    expect(cap.x - (bme.x + bme.width)).toBeGreaterThanOrEqual(SPACING.part)
  })

  it('keeps extra room asked for on a card’s side, on that side alone', () => {
    const design = station()
    const plain = arrange(design)
    const at = arrange(design, undefined, {
      room: (p) => (p.ref === 'bme' ? { left: 0, right: 200, top: 0, bottom: 0 } : undefined),
    })
    const esp = rectOf(design, 10, at.get(10)!)
    const bme = rectOf(design, 11, at.get(11)!)
    const cap = rectOf(design, 12, at.get(12)!)
    expect(cap.x - (bme.x + bme.width)).toBeGreaterThanOrEqual(200 + SPACING.part)
    // Its other sides keep the usual clearance.
    expect(bme.x - (esp.x + esp.width)).toBe(plain.get(11)!.x - (esp.x + esp.width))
  })

  it('lets supply wires shape the layout when asked', () => {
    // The capacitor is wired only to the board's 3V3 and GND: it hangs off the board itself
    // rather than beyond the sensor.
    const design = station()
    const at = arrange(design, undefined, { shapeByPower: true })
    const bme = rectOf(design, 11, at.get(11)!)
    expect(at.get(12)!.x).toBeLessThan(bme.x + bme.width)
  })

  it('wraps a crowded side round the board’s corners, in order', () => {
    const design = crowded()
    const at = arrange(design)
    const esp = rectOf(design, 10, at.get(10)!)
    const leds = [...at]
      .filter(([id]) => id !== 10)
      .map(([id, a]) => ({ id, ...rectOf(design, id, a) }))
    // The LEDs' pins are the top half of the board's right side: the topmost ones go over
    // the top, in order, so their wires don't cross.
    const above = leds
      .filter((r) => r.y + r.height <= esp.y - SPACING.board)
      .sort((a, b) => a.x - b.x)
    expect(above.map((r) => r.id)).toEqual([20, 21, 22, 23])
    expect(leds.some((r) => r.y >= esp.y + esp.height)).toBe(false)
    const rects = [esp, ...leds]
    for (const [i, a] of rects.entries())
      for (const b of rects.slice(i + 1)) expect(apart(a, b)).toBe(true)
  })
})
