import { useEffect, useState } from 'react'

export type QuickLookTab = 'details' | 'pins' | 'footprint' | 'notes'

/** Whether Space pressed here belongs to what has the focus: a field, a button, a dialog. */
export const takesSpace = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest(
    'input, textarea, select, button, a[href], [contenteditable="true"], [role="dialog"], [role="alertdialog"], [role="menu"]',
  ) !== null

/** The designers' quick look at a part (quick-look.tsx): Space opens the selected part's. */
export function useQuickLook(selectedPartId: number | undefined) {
  const [look, setLook] = useState<{ partId: number; tab: QuickLookTab } | null>(null)
  const isOpen = look !== null

  useEffect(() => {
    if (selectedPartId === undefined || isOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== ' ' || event.repeat || takesSpace(event.target)) return
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      event.preventDefault()
      setLook({ partId: selectedPartId, tab: 'details' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedPartId, isOpen])

  return {
    look,
    isOpen,
    open: (partId: number, tab: QuickLookTab = 'details') => setLook({ partId, tab }),
    close: () => setLook(null),
  }
}
