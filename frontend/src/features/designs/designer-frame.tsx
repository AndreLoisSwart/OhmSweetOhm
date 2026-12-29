// What the schematic and the board layouts share around their canvas: the top bar, the
// panels at the sides and the panel the canvas sits in. On a phone it all goes edge to
// edge; above that, everything is a rounded panel with a gap round it.
import { ArrowLeft, Bot, Redo2, Undo2, X, type LucideIcon } from 'lucide-react'
import { type PointerEvent, type ReactNode, useRef } from 'react'
import { Link } from 'react-router'
import { ReadOnlyBadge } from '@/components/read-only-badge'
import { Button } from '@/components/ui/button'
import { ViewSwitcher } from '@/features/layouts/view-switcher'
import { cn } from '@/lib/utils'
import { quietly } from './use-design-actions'
import type { PanelSize } from './use-panels'

export function DesignerFrame({ phone, children }: { phone: boolean; children: ReactNode }) {
  return <div className={cn('flex min-h-0 flex-1 flex-col', !phone && 'gap-2 p-2')}>{children}</div>
}

/**
 * The top bar. The view switcher comes right after the back arrow and has a fixed width,
 * so it (and the name after it) stays put when changing view. On a phone it's two rows,
 * the name and then the views and tools, so nothing scrolls.
 */
export function DesignerHeader({
  back,
  designId,
  layoutId,
  name,
  phone,
  what,
  children,
}: {
  back: { to: string; label: string }
  designId: number
  /** The open layout, or null for the schematic. */
  layoutId: number | null
  name: ReactNode
  phone: boolean
  /** What can't be edited on a phone, e.g. "Designs". */
  what: string
  /** The tools, in groups (HeaderGroup). */
  children: ReactNode
}) {
  const switcher = <ViewSwitcher designId={designId} current={layoutId} readOnly={phone} />
  return (
    <header
      className={cn(
        'flex shrink-0 items-center px-2',
        phone ? 'flex-wrap gap-1 border-b py-1' : 'h-12 gap-2 rounded-xl border bg-card',
      )}
    >
      <Button asChild variant="ghost" size="icon-sm">
        <Link to={back.to} aria-label={back.label} title={back.label}>
          <ArrowLeft />
        </Link>
      </Button>
      {!phone && switcher}
      <div className="min-w-0 flex-1">{name}</div>
      {phone && (
        <>
          <ReadOnlyBadge what={what} />
          <div className="basis-full" />
          {switcher}
        </>
      )}
      {children}
    </header>
  )
}

/** Tools that belong together, on one tinted strip. */
export function HeaderGroup({ children }: { children: ReactNode }) {
  return (
    <div className="flex shrink-0 items-center gap-0.5 rounded-lg bg-muted/60 p-0.5">
      {children}
    </div>
  )
}

/** A tool that's on or off. Shows its name too where there's room, if given `text`. */
export function HeaderToggle({
  icon: Icon,
  label,
  text,
  title,
  pressed,
  onClick,
}: {
  icon: LucideIcon
  label: string
  text?: string
  title: string
  pressed: boolean
  onClick: () => void
}) {
  return (
    <Button
      variant="ghost"
      size={text ? 'sm' : 'icon-sm'}
      aria-label={label}
      aria-pressed={pressed}
      title={title}
      onClick={onClick}
      className={cn(pressed && 'bg-primary/20 text-primary hover:bg-primary/25 hover:text-primary')}
    >
      <Icon />
      {text && <span className="hidden xl:inline">{text}</span>}
    </Button>
  )
}

export function UndoRedo({
  actions,
}: {
  actions: {
    canUndo: boolean
    canRedo: boolean
    undo: () => Promise<unknown>
    redo: () => Promise<unknown>
  }
}) {
  return (
    <HeaderGroup>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Undo"
        title="Undo (Ctrl+Z)"
        disabled={!actions.canUndo}
        onClick={() => quietly(actions.undo())}
      >
        <Undo2 />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Redo"
        title="Redo (Ctrl+Shift+Z)"
        disabled={!actions.canRedo}
        onClick={() => quietly(actions.redo())}
      >
        <Redo2 />
      </Button>
    </HeaderGroup>
  )
}

/** Says that Claude, or another tab, changed what's open. */
export function ChangedNotice({
  who,
  what,
  phone,
  onHistory,
  onDismiss,
}: {
  who: 'claude' | 'elsewhere' | null
  what: 'design' | 'layout'
  phone: boolean
  onHistory: () => void
  onDismiss: () => void
}) {
  if (!who) return null
  return (
    <div
      className={cn(
        'flex shrink-0 items-center gap-2 bg-primary/10 px-3 py-1.5 text-sm',
        phone ? 'border-b' : 'rounded-xl border',
      )}
    >
      <Bot className="size-4 shrink-0" />
      <span className="flex-1">
        {who === 'claude'
          ? `An AI assistant changed this ${what}.`
          : `This ${what} was changed elsewhere.`}
      </span>
      <Button variant="link" size="sm" className="h-auto px-0" onClick={onHistory}>
        History
      </Button>
      <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={onDismiss}>
        <X />
      </Button>
    </div>
  )
}

/** The canvas and its checks bar. */
export function CanvasPanel({ phone, children }: { phone: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-1 flex-col',
        !phone && 'overflow-hidden rounded-xl border bg-background',
      )}
    >
      {children}
    </div>
  )
}

/**
 * A panel beside the canvas. Drag its inner edge (or focus it and use the arrow keys) to
 * resize it; the width is saved when the drag ends. Its text wraps to the width, so it only
 * ever scrolls up and down.
 */
export function SidePanel({
  side,
  size,
  label,
  className,
  children,
}: {
  side: 'left' | 'right'
  size: PanelSize
  /** e.g. "the details panel", for the handle. */
  label: string
  /** For the scrolling content. */
  className?: string
  children: ReactNode
}) {
  const { width, min, max, resize } = size
  const start = useRef<{ x: number; width: number } | null>(null)
  // Dragging away from the panel widens it.
  const outward = side === 'left' ? 1 : -1
  const move = (e: PointerEvent, save = false) => {
    if (start.current) resize(start.current.width + (e.clientX - start.current.x) * outward, save)
  }
  const end = (e: PointerEvent) => {
    move(e, true)
    start.current = null
  }
  return (
    <aside
      // Capped on a narrow window, so the canvas always keeps some of the row.
      className={cn(
        'relative flex shrink-0 rounded-xl border bg-card',
        side === 'left' ? 'max-w-[28%]' : 'max-w-[38%]',
      )}
      style={{ width }}
    >
      <div
        className={cn(
          'thin-scroll flex min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto',
          className,
        )}
      >
        {children}
      </div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={`Resize ${label}`}
        title="Drag to resize"
        aria-valuenow={width}
        aria-valuemin={min}
        aria-valuemax={max}
        tabIndex={0}
        // In the gap between the panel and the canvas.
        className={cn(
          'group absolute inset-y-3 z-10 flex w-2 cursor-col-resize touch-none justify-center outline-none',
          side === 'left' ? '-right-[9px]' : '-left-[9px]',
        )}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          // The width it's drawn at, which the cap may keep below the saved one.
          start.current = {
            x: e.clientX,
            width: e.currentTarget.parentElement?.offsetWidth ?? width,
          }
        }}
        onPointerMove={(e) => move(e)}
        onPointerUp={end}
        onPointerCancel={end}
        onKeyDown={(e) => {
          const by = e.key === 'ArrowRight' ? 16 : e.key === 'ArrowLeft' ? -16 : 0
          if (!by) return
          e.preventDefault()
          resize(width + by * outward, true)
        }}
      >
        <span className="h-full w-0.5 rounded-full transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary" />
      </div>
    </aside>
  )
}
