// Card layout, rotation, nets and colours: pure, so it can be tested and shared by the
// part preview and the design canvas. Settled by the canvas spike (docs/pages.md).
import type { PinKind, PinSide } from '@/api/generated/model'

type Side = PinSide

/** What laying out a card needs from a pin. PinOut, PinIn drafts and spike pins all fit. */
export interface CardPin {
  name: string
  kind: PinKind
  side: Side
  /** Order along the side: top to bottom on left/right, left to right on top/bottom. */
  position: number
}

export interface CardPart<P extends CardPin = CardPin> {
  name: string
  pins: P[]
}

/** Canvas grid in px. Pin pitch and card sizes are multiples of it, so pins sit on it. */
export const GRID = 10
/** Distance between neighbouring pins: two grid steps, roughly 0.1" headers at 1:1. */
export const PITCH = 20
/** Header with the ref and the part's name on up to two lines. */
export const HEADER = 40
/** Narrowest card (less for a short name), so a ref fits beside its marks; and the widest a
 * long name makes one. */
const MIN_WIDTH = 140
const MAX_NAME_WIDTH = 200
/** Estimated width of one character of the name (10px Geist), and the header's padding. */
const NAME_CHAR_W = 5.6
const NAME_PADDING = 16
/** Estimated width of one label character (11px monospace). */
export const CHAR_W = 7

export type Rotation = 0 | 90 | 180 | 270

const CW: Record<Side, Side> = { left: 'top', top: 'right', right: 'bottom', bottom: 'left' }

/**
 * Where a pin ends up after rotating the card clockwise, keeping labels upright.
 * `reversed` means the order along the side flips: turning clockwise, the left side
 * (read top to bottom) becomes the top side read right to left.
 */
export function rotateSide(side: Side, rotation: Rotation): { side: Side; reversed: boolean } {
  let current = side
  let reversed = false
  for (let turn = 0; turn < rotation / 90; turn++) {
    // left→top and right→bottom flip the reading direction; top→right and bottom→left keep it.
    if (current === 'left' || current === 'right') reversed = !reversed
    current = CW[current]
  }
  return { side: current, reversed }
}

export interface PinSlot<P extends CardPin = CardPin> {
  pin: P
  side: Side
  /** Handle centre relative to the card's top-left corner, in px. */
  x: number
  y: number
}

export interface CardLayout<P extends CardPin = CardPin> {
  width: number
  height: number
  /** Top of the header block (below any top-side labels). */
  headerTop: number
  /** The part's name, wrapped to the card: one or two lines, the last one cut if need be. */
  nameLines: string[]
  slots: PinSlot<P>[]
}

const roundUp = (n: number, step: number) => Math.ceil(n / step) * step
const labelLength = (pins: CardPin[]) => Math.max(0, ...pins.map((p) => p.name.length)) * CHAR_W

/** Wraps a name to a card's width, by words. Null if two lines don't hold it all. */
function wrapName(name: string, width: number): string[] | null {
  const max = Math.floor((width - NAME_PADDING) / NAME_CHAR_W)
  const lines: string[] = []
  for (const word of name.split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1)
    if (last !== undefined && last.length + 1 + word.length <= max)
      lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  return lines.length <= 2 && lines.every((line) => line.length <= max) ? lines : null
}

/** The name on two lines however long it is, ending in an ellipsis. */
function clipName(name: string, width: number): string[] {
  const max = Math.floor((width - NAME_PADDING) / NAME_CHAR_W)
  const space = name.lastIndexOf(' ', max)
  const first = space > 0 ? name.slice(0, space) : name.slice(0, max)
  const rest = name.slice(first.length).trim()
  return [first, rest.length > max ? `${rest.slice(0, max - 1).trimEnd()}…` : rest]
}

/** Card size and handle positions for a part at a rotation. All edges land on the grid. */
export function layoutCard<P extends CardPin>(
  part: CardPart<P>,
  rotation: Rotation,
): CardLayout<P> {
  const bySide: Record<Side, { pin: P; order: number }[]> = {
    left: [],
    right: [],
    top: [],
    bottom: [],
  }
  for (const pin of part.pins) {
    const { side, reversed } = rotateSide(pin.side, rotation)
    bySide[side].push({ pin, order: reversed ? -pin.position : pin.position })
  }
  for (const list of Object.values(bySide)) list.sort((a, b) => a.order - b.order)
  const pins = (side: Side) => bySide[side].map((s) => s.pin)

  const band = (side: Side) =>
    bySide[side].length ? roundUp(labelLength(pins(side)) + 14, GRID) : 0
  const topBand = band('top')
  const bottomBand = band('bottom')
  const leftCol = band('left')
  const rightCol = band('right')
  const rows = Math.max(bySide.left.length, bySide.right.length)
  const cols = Math.max(bySide.top.length, bySide.bottom.length)
  const narrowest = Math.min(MIN_WIDTH, Math.max(part.name.length, 8) * 7.5 + 24)
  let width = roundUp(Math.max(leftCol + rightCol + 20, cols * PITCH + 2 * GRID, narrowest), PITCH)
  // The pins set the width; a name that doesn't fit two lines widens it, up to a point.
  while (width < MAX_NAME_WIDTH && !wrapName(part.name, width)) width += PITCH
  const nameLines = wrapName(part.name, width) ?? clipName(part.name, width)
  const rowsTop = topBand + HEADER
  const height = roundUp(rowsTop + rows * PITCH + (rows ? GRID : 0) + bottomBand, PITCH)
  const colsLeft = roundUp((width - cols * PITCH) / 2, GRID)

  const slots: PinSlot<P>[] = []
  for (const side of ['left', 'right', 'top', 'bottom'] as Side[]) {
    bySide[side].forEach(({ pin }, i) => {
      const along = i * PITCH + PITCH / 2
      if (side === 'left') slots.push({ pin, side, x: 0, y: rowsTop + along })
      if (side === 'right') slots.push({ pin, side, x: width, y: rowsTop + along })
      if (side === 'top') slots.push({ pin, side, x: colsLeft + along, y: 0 })
      if (side === 'bottom') slots.push({ pin, side, x: colsLeft + along, y: height })
    })
  }
  return { width, height, headerTop: topBand, nameLines, slots }
}

/** A pin on the canvas: `ref.PIN`, as wires and MCP tools name them. */
export const pinKey = (ref: string, pin: string) => `${ref}.${pin}`

const isPower = (k: PinKind) => k === 'power_out' || k === 'power_in'

/** The colour group a pin kind is drawn in (docs/pages.md, Visual style). */
export function pinColorGroup(kind: PinKind): string {
  if (isPower(kind)) return 'power'
  if (kind === 'ground') return 'ground'
  if (kind === 'ac') return 'ac'
  if (kind.startsWith('i2c')) return 'i2c'
  if (kind.startsWith('spi')) return 'spi'
  if (kind.startsWith('uart')) return 'uart'
  if (kind === 'analog') return 'analog'
  return 'gpio'
}
