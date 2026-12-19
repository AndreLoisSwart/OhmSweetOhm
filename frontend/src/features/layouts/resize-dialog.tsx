import { type FormEvent, useState } from 'react'
import type { LayoutDetail } from '@/api/generated/model'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { isFixed } from './boards'

/**
 * Resizes a layout. A1 stays put: strips come and go at the bottom, holes at the right,
 * and nothing moves. The backend refuses a shrink that would leave anything off the
 * board and says what's in the way (shown as a toast); the dialog stays open to retry.
 */
export function ResizeDialog({
  layout,
  open,
  onOpenChange,
  onResize,
}: {
  layout: LayoutDetail
  open: boolean
  onOpenChange: (open: boolean) => void
  onResize: (strips: number, holes: number) => Promise<unknown>
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* Mounted only while open, so it starts from the board's size each time. */}
        <ResizeForm layout={layout} onClose={() => onOpenChange(false)} onResize={onResize} />
      </DialogContent>
    </Dialog>
  )
}

function ResizeForm({
  layout,
  onClose,
  onResize,
}: {
  layout: LayoutDetail
  onClose: () => void
  onResize: (strips: number, holes: number) => Promise<unknown>
}) {
  const [strips, setStrips] = useState(String(layout.strips))
  const [holes, setHoles] = useState(String(layout.holes))
  const [busy, setBusy] = useState(false)
  const fixed = isFixed(layout.board_type)
  const rowWord = layout.board_type === 'stripboard' ? 'strips' : 'rows'
  const s = Number(strips)
  const h = Number(holes)
  const valid =
    Number.isInteger(s) && s >= 2 && s <= 100 && Number.isInteger(h) && h >= 2 && h <= 200
  const unchanged = s === layout.strips && h === layout.holes
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!valid || unchanged) return
    setBusy(true)
    onResize(s, h)
      .then(onClose)
      .catch(() => {})
      .finally(() => setBusy(false))
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Resize board</DialogTitle>
        <DialogDescription>
          A1 stays where it is: {rowWord} are added or removed at the bottom, holes at the right,
          and nothing on the board moves. A size that would leave something off the board is
          refused.
        </DialogDescription>
      </DialogHeader>
      <div className="flex items-center gap-2 text-sm">
        <Input
          aria-label={rowWord === 'strips' ? 'Strips' : 'Rows'}
          type="number"
          min={2}
          max={100}
          value={strips}
          onChange={(e) => setStrips(e.target.value)}
          disabled={fixed}
          className="w-20"
        />
        <span className="text-muted-foreground">{rowWord} ×</span>
        <Input
          aria-label="Holes"
          type="number"
          min={2}
          max={200}
          value={holes}
          onChange={(e) => setHoles(e.target.value)}
          className="w-20"
        />
        <span className="text-muted-foreground">holes</span>
      </div>
      {fixed && (
        <span className="text-xs text-muted-foreground">
          A breadboard pattern always has its 14 rows: only its length changes.
        </span>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !valid || unchanged}>
          Resize
        </Button>
      </DialogFooter>
    </form>
  )
}
