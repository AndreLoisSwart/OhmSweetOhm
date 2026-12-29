// What a connector's pins are called on the board, and where the names go. Pure, so it can
// be tested without React.
import type { ConnectorOut } from '@/api/generated/model'
import { type BoardView, boardSize, boxRect, holeX, MARGIN, rotate, STEP, stripY } from './geometry'

/** Size of the names, and a monospace character's width at it. */
export const NAME_SIZE = 10
const CHAR = 6
const PAD = 3
const NAME_HEIGHT = NAME_SIZE + 4

export type Side = 'up' | 'down' | 'left' | 'right'

export interface PinName {
  index: number
  text: string
  /** The name's box, before turning. */
  x: number
  y: number
  width: number
  height: number
  /** Turned a quarter anticlockwise about its box's centre: names above or below their pins. */
  turned: boolean
}

/**
 * Each pin's name by index: the pin alone (GPIO21) when the whole connector goes to one
 * part, else with its part (esp.GPIO21). Pins carrying nothing have none.
 */
export function pinNames(pins: { index: number; pin?: string | null }[]): Map<number, string> {
  const used = pins.flatMap((p) => (p.pin ? [{ index: p.index, pin: p.pin }] : []))
  const refs = new Set(used.map((p) => p.pin.split('.')[0]))
  return new Map(
    used.map((p) => [
      p.index,
      refs.size === 1 && p.pin.includes('.') ? p.pin.slice(p.pin.indexOf('.') + 1) : p.pin,
    ]),
  )
}

const OPPOSITE: Record<Side, Side> = { up: 'down', down: 'up', left: 'right', right: 'left' }

/** The names beside a connector's housing: in front of it, or behind when there's no room. */
export function placeNames(
  connector: Pick<ConnectorOut, 'pins' | 'rotation' | 'body'>,
  view: BoardView,
): { side: Side; names: PinName[] } {
  const [along, across] = rotate(0, 1, connector.rotation)
  const right = view.flipped ? -along : along
  const front: Side = across > 0 ? 'down' : across < 0 ? 'up' : right > 0 ? 'right' : 'left'

  const texts = pinNames(connector.pins)
  const at = connector.pins.flatMap((p) => {
    const text = texts.get(p.index)
    return text && p.strip != null && p.hole != null
      ? [{ index: p.index, text, x: holeX(p.hole, view), y: stripY(p.strip) }]
      : []
  })
  if (!at.length) return { side: front, names: [] }

  // The edges the names start from: the housing's, or the pins' when it reaches less far.
  const reach = STEP * 0.45
  const body = connector.body ? boxRect(connector.body, view) : null
  const edge = {
    left: Math.min(body?.x ?? Infinity, ...at.map((p) => p.x - reach)),
    right: Math.max(body ? body.x + body.width : -Infinity, ...at.map((p) => p.x + reach)),
    up: Math.min(body?.y ?? Infinity, ...at.map((p) => p.y - reach)),
    down: Math.max(body ? body.y + body.height : -Infinity, ...at.map((p) => p.y + reach)),
  }
  const gap = 4
  const longest = Math.max(...at.map((p) => p.text.length)) * CHAR + 2 * PAD + gap
  const size = boardSize(view)
  // The margin's strip letters and hole numbers stay readable.
  const room: Record<Side, number> = {
    left: edge.left - MARGIN,
    right: size.width - edge.right,
    up: edge.up - MARGIN,
    down: size.height - edge.down,
  }
  const back = OPPOSITE[front]
  const side = room[front] >= longest || room[front] >= room[back] ? front : back

  const names = at.map(({ index, text, x, y }): PinName => {
    const width = text.length * CHAR + 2 * PAD
    const turned = side === 'up' || side === 'down'
    const cx =
      side === 'right'
        ? edge.right + gap + width / 2
        : side === 'left'
          ? edge.left - gap - width / 2
          : x
    const cy =
      side === 'down' ? edge.down + gap + width / 2 : side === 'up' ? edge.up - gap - width / 2 : y
    return {
      index,
      text,
      x: cx - width / 2,
      y: cy - NAME_HEIGHT / 2,
      width,
      height: NAME_HEIGHT,
      turned,
    }
  })
  return { side, names }
}

/** Black or white, whichever reads on one of the net tints (geometry.ts, all oklch). */
export function inkOn(color: string): string {
  const lightness = Number(/^oklch\(([\d.]+)/.exec(color)?.[1] ?? 0)
  return lightness > 0.64 ? 'black' : 'white'
}

const NAMES_KEY = 'ohm.pin-names'

/** Every connector's pin names shown, as last set in this browser. */
export function savedPinNames(): boolean {
  try {
    return localStorage.getItem(NAMES_KEY) === '1'
  } catch {
    return false
  }
}

export function savePinNames(on: boolean) {
  try {
    localStorage.setItem(NAMES_KEY, on ? '1' : '0')
  } catch {
    // A per-viewer convenience: without storage it just isn't remembered.
  }
}
