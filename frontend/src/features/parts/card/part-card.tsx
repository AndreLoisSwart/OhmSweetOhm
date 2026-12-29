import { cn } from 'cn'
import { type ComponentProps, type CSSProperties, type ReactNode, useMemo } from 'react'
import type { PartKind, PinSide } from '@/api/generated/model'
import { FLAG_MARKS } from '@/features/parts/labels'
import { HEADER, layoutCard, type PinSlot, type Rotation } from './layout'
import { pinColor, pinTooltip, powerRole, type ShownPin } from './pin-style'

function PinLabel({
  pin,
  side,
  x,
  y,
  lit,
  traced,
  end,
}: {
  pin: ShownPin
  side: PinSide
  x: number
  y: number
  lit: boolean
  traced: boolean
  /** Where a trace stopped at this pin: the supply or ground net it reached. */
  end: string | null
}) {
  const marks = pin.flags.map((f) => FLAG_MARKS[f]).filter(Boolean)
  const vertical = side === 'top' || side === 'bottom'
  const style: CSSProperties =
    side === 'left'
      ? { left: x + 9, top: y, transform: 'translateY(-50%)' }
      : side === 'right'
        ? { right: 9, top: y, transform: 'translateY(-50%)' }
        : side === 'top'
          ? { left: x, top: 9, transform: 'translateX(-50%)' }
          : { left: x, bottom: 9, transform: 'translateX(-50%) rotate(180deg)' }
  return (
    <span
      data-pin={pin.name}
      title={pinTooltip(pin)}
      style={style}
      className={cn(
        'absolute flex items-center gap-0.5 rounded-sm px-0.5 font-mono text-[11px] leading-4 whitespace-nowrap',
        vertical && '[writing-mode:vertical-rl]',
        side === 'right' && 'flex-row-reverse',
        lit
          ? 'bg-primary text-primary-foreground'
          : traced
            ? 'bg-primary/25 text-foreground'
            : 'text-foreground',
      )}
    >
      {pin.name}
      {end && (
        <span className="rounded-[3px] bg-primary/15 px-[3px] text-[9px] leading-3 font-semibold text-primary">
          → {end}
        </span>
      )}
      {marks.map((m) => (
        <span
          key={m}
          className={cn(
            'rounded-[3px] border px-[2px] text-[8px] leading-3 font-semibold',
            lit ? 'border-primary-foreground/60' : 'border-status-amber text-status-amber',
          )}
        >
          {m}
        </span>
      ))}
    </span>
  )
}

/** A plain pin dot, for cards outside the canvas (the part preview). */
function PinDot({ slot }: { slot: PinSlot<ShownPin> }) {
  const color = pinColor(slot.pin.kind)
  const role = powerRole(slot.pin.kind)
  return (
    <span
      title={pinTooltip(slot.pin)}
      className={cn(
        'absolute size-2.5 -translate-1/2 rounded-full border-2',
        // A supply: filled, with a ring round it. A load: a hollow ring.
        role === 'source' && 'outline-[1.5px] outline-offset-[1.5px]',
        role === 'load' ? 'bg-card' : 'border-card',
      )}
      style={{
        left: slot.x,
        top: slot.y,
        ...(role === 'load' ? { borderColor: color } : { background: color }),
        ...(role === 'source' && { outlineColor: color, outlineStyle: 'solid' }),
      }}
    />
  )
}

type Props<P extends ShownPin> = Omit<ComponentProps<'div'>, 'title'> & {
  /** Top line: the placement's ref on the canvas, the part's name in the preview. */
  title: string
  subtitle?: string
  /** Colours the card's top edge and header. */
  kind?: PartKind
  /** A small mark in the top right corner (on the canvas: the part is on a board). */
  badge?: ReactNode
  pins: P[]
  rotation?: Rotation
  selected?: boolean
  /** Names of highlighted pins. */
  lit?: Set<string>
  /** Pins lit faintly by trace through: name → the net the trace stops at there, or null. */
  traced?: Map<string, string | null>
  /** The canvas draws React Flow handles here; elsewhere a plain dot. */
  renderPin?: (slot: PinSlot<P>, lit: boolean, traced: boolean) => ReactNode
}

/**
 * A part as a card: a header and its pins on their sides in header order. The same card
 * is drawn on the canvas and in the part page's preview. Size and pin positions come from
 * layoutCard, so they match what the canvas will show.
 */
export function PartCard<P extends ShownPin>({
  title,
  subtitle,
  kind,
  pins,
  rotation = 0,
  selected,
  lit,
  traced,
  renderPin,
  badge,
  className,
  style,
  ...rest
}: Props<P>) {
  const layout = useMemo(
    () => layoutCard({ name: subtitle ?? title, pins }, rotation),
    [subtitle, title, pins, rotation],
  )
  return (
    <div
      {...rest}
      style={{ ...style, width: layout.width, height: layout.height }}
      className={cn(
        // An outline, not a border: it takes no room, so pins sit exactly where
        // layoutCard puts them and wires meet them square.
        'relative rounded-md bg-card text-card-foreground shadow-sm outline-2 -outline-offset-2',
        selected ? 'outline-primary' : 'outline-border',
        className,
      )}
    >
      {kind && (
        <>
          <div
            className={cn('absolute inset-x-0', layout.headerTop === 0 && 'rounded-t-md')}
            style={{
              top: layout.headerTop,
              height: HEADER,
              background: `color-mix(in oklch, var(--kind-${kind}) 13%, transparent)`,
            }}
          />
          <div
            className="absolute inset-x-0 top-0 h-1 rounded-t-md"
            style={{ background: `var(--kind-${kind})` }}
          />
        </>
      )}
      <div
        className="pointer-events-none absolute inset-x-0 px-2 pt-[5px]"
        style={{ top: layout.headerTop, height: HEADER }}
        title={subtitle}
      >
        {subtitle && (
          <div
            className={cn(
              'truncate font-mono text-xs leading-[13px] font-semibold',
              badge && 'pr-9',
            )}
          >
            {title}
          </div>
        )}
        <div
          className={cn(
            'text-[10px] leading-[10.5px]',
            subtitle ? 'text-muted-foreground' : 'pt-1 font-medium',
          )}
        >
          {layout.nameLines.map((line, i) => (
            <div key={i} className="truncate">
              {line}
            </div>
          ))}
        </div>
      </div>
      {badge && (
        <div className="absolute right-1.5" style={{ top: layout.headerTop + 4 }}>
          {badge}
        </div>
      )}
      {layout.slots.map((slot, i) => {
        const on = lit?.has(slot.pin.name) ?? false
        const faint = !on && (traced?.has(slot.pin.name) ?? false)
        return (
          // By index: names can repeat or be empty while being typed in the pin editor.
          <div key={i}>
            {renderPin ? renderPin(slot, on, faint) : <PinDot slot={slot as PinSlot<ShownPin>} />}
            <PinLabel
              pin={slot.pin}
              side={slot.side}
              x={slot.x}
              y={slot.y}
              lit={on}
              traced={faint}
              end={faint ? (traced?.get(slot.pin.name) ?? null) : null}
            />
          </div>
        )
      })}
    </div>
  )
}
