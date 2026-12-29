import { useCallback, useState } from 'react'

/** The side panels' widths on desktop, in px: dragged between min and max. */
const SIZES = {
  library: { min: 200, max: 440, initial: 256 },
  inspector: { min: 240, max: 560, initial: 320 },
} as const

type Panel = keyof typeof SIZES

export interface PanelSize {
  width: number
  min: number
  max: number
  /** While dragging: the new width. Remembered once the drag ends (`save`). */
  resize: (px: number, save?: boolean) => void
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Private windows and blocked storage: the panels just don't remember.
  }
}

export const clampWidth = (panel: Panel, px: number) =>
  Math.round(Math.min(SIZES[panel].max, Math.max(SIZES[panel].min, px)))

function usePanel(page: string, panel: Panel) {
  const OPEN_KEY = `ohm.${page}.${panel}-open`
  const WIDTH_KEY = `ohm.${page}.${panel}-width`
  const [open, setOpen] = useState(() => read(OPEN_KEY) !== '0')
  const [width, setWidth] = useState(() => {
    const stored = Number(read(WIDTH_KEY))
    return stored ? clampWidth(panel, stored) : SIZES[panel].initial
  })
  const toggle = useCallback(() => {
    setOpen((was) => {
      write(OPEN_KEY, was ? '0' : '1')
      return !was
    })
  }, [OPEN_KEY])
  const resize = useCallback(
    (px: number, save = false) => {
      const next = clampWidth(panel, px)
      setWidth(next)
      if (save) write(WIDTH_KEY, String(next))
    },
    [panel, WIDTH_KEY],
  )
  const size: PanelSize = { width, min: SIZES[panel].min, max: SIZES[panel].max, resize }
  return { open, toggle, size }
}

/**
 * A page's side panels on desktop (the parts library or tray on the left, the inspector on
 * the right): whether each is open, and how wide. Remembered in this browser per page kind
 * (`design`, `layout`), for every design.
 */
export function usePanels(page: 'design' | 'layout' = 'design') {
  return { library: usePanel(page, 'library'), inspector: usePanel(page, 'inspector') }
}
