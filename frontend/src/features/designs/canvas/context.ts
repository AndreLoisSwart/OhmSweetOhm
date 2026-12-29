import { createContext } from 'react'
import type { Grab } from './grab'
import type { LabelSpot } from './labels'
import type { Point } from './routing'

/** Pin hover and tap, handled by the canvas (it knows the nets). Stable for its life. */
export const PinEventsContext = createContext<{
  hover: (key: string | null) => void
  tap: (key: string) => void
}>({ hover: () => {}, tap: () => {} })

/** Each wire's routed corner points, where its label goes (labels.ts) and its ends' grab
 * zones (grab.ts), by edge id. */
export const RoutesContext = createContext<{
  routes: Map<string, Point[]>
  labels: Map<string, LabelSpot>
  grabs: Map<string, Grab>
}>({ routes: new Map(), labels: new Map(), grabs: new Map() })

/** A pin on the canvas: its card (placement id) and handle (pin name). */
export interface PinTarget {
  nodeId: string
  handle: string
}

/** Moves one end of a wire to another pin (a dragged grab zone); null when read-only. */
export const WireMoveContext = createContext<
  ((wireId: string, end: 'a' | 'b', to: PinTarget) => void) | null
>(null)

/** Fit, but never past 1.25×: labels are sized to be read at 1×. The padding leaves
 * room for wires that loop round the outside of the cards. */
export const FIT = { padding: 0.2, maxZoom: 1.25 }

/** On a phone, fitting a whole design makes labels unreadably small: fit no smaller than
 * 0.75× and let the user pan to the rest. */
export const PHONE_FIT = { padding: 0.1, minZoom: 0.75, maxZoom: 1.25 }

/** Library rows carry the part's id under this type when dragged onto the canvas. */
export const PART_DRAG_TYPE = 'application/x-ohm-part'

/** Where each placement is on the design's board layouts, by placement id (step 16). */
export interface OnBoard {
  layoutId: number
  layout: string
  /** Its first pin's hole, or null when it's off that board. */
  at: string | null
}
export const BoardsContext = createContext<Map<number, OnBoard[]>>(new Map())
