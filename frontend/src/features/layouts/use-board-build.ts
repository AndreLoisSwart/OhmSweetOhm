import { useCallback, useMemo, useState } from 'react'
import type { DesignDetail, LayoutDetail } from '@/api/generated/model'
import { type BoardShading, boardShading, layoutAt, stepIndex } from './board/build-steps'

// The schematic's switch: ghosting later steps is remembered once for both views.
const GHOST_KEY = 'ohm.build-order.ghost'

function readGhost() {
  try {
    return localStorage.getItem(GHOST_KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Stepping through the board's build order (docs/pages.md, Layout page). A view only: the
 * server works the steps out from the layout.
 */
export function useBoardBuild(layout: LayoutDetail, design: DesignDetail) {
  const [open, setOpen] = useState(false)
  // The step being shown, by its number, so it survives the steps changing.
  const [wanted, setWanted] = useState(1)
  const [ghost, setGhostState] = useState(readGhost)

  const steps = layout.build_steps
  const index = steps.length ? stepIndex(steps, wanted) : -1
  const current = index >= 0 ? steps[index] : null
  const stepping = open && current !== null

  /** What the board shows: everything, or the board as it is by the current step. */
  const shown = useMemo(
    () => (stepping ? layoutAt(layout, design, current!, ghost) : layout),
    [stepping, layout, design, current, ghost],
  )
  const shading: BoardShading | null = useMemo(
    () => (stepping ? boardShading(layout, current!) : null),
    [stepping, layout, current],
  )

  const go = useCallback(
    (by: number) => {
      if (!steps.length) return
      setWanted(steps[Math.min(Math.max(index + by, 0), steps.length - 1)].number)
    },
    [steps, index],
  )

  return {
    open,
    steps,
    index,
    current,
    ghost,
    shown,
    shading,
    toggle: () => {
      setOpen((was) => !was)
      // Opens at the first step.
      setWanted(1)
    },
    close: () => setOpen(false),
    goTo: setWanted,
    prev: () => go(-1),
    next: () => go(1),
    setGhost: (on: boolean) => {
      setGhostState(on)
      try {
        localStorage.setItem(GHOST_KEY, on ? '1' : '0')
      } catch {
        // Not remembered, that's all.
      }
    },
  }
}

export type BoardBuild = ReturnType<typeof useBoardBuild>
