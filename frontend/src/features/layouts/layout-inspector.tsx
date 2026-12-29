import { cn } from 'cn'
import {
  Cable,
  CircuitBoard,
  ExternalLink,
  FlipVertical2,
  RotateCw,
  Route,
  Scissors,
  Trash2,
  Undo,
} from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import type {
  ConnectorType,
  DesignDetail,
  LayoutDetail,
  Mount,
  WireColor,
} from '@/api/generated/model'
import { NativeSelect } from '@/components/native-select'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { CommitInput } from '@/components/commit-input'
import { EditableText } from '@/components/editable-text'
import { Button } from '@/components/ui/button'
import { getListLayoutsQueryKey } from '@/api/generated/layouts/layouts'
import { ArchiveToggle } from '@/features/designs/archive-toggle'
import { QuickLookButton } from '@/features/designs/inspector'
import { quietly } from '@/features/designs/use-design-actions'
import { parseOptionalId } from '@/features/parts/fields'
import { useShelfHelp } from '@/lib/use-shelf-help'
import { type Cell, nextRotation } from './board/geometry'
import { middleOf, turnJumper } from './board/jumper-move'
import { boardName, isFixed } from './boards'
import { PitchPicker } from './pitch-picker'
import { ResizeDialog } from './resize-dialog'
import { CONNECTOR_TYPES, type Selection } from './board/tools'
import type { LayoutActions } from './use-layout-actions'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  )
}

const MOUNTS: { mount: Mount; label: string; hint: string }[] = [
  {
    mount: 'socketed',
    label: 'Socketed',
    hint: 'In female headers, raised: holes under it stay usable',
  },
  {
    mount: 'soldered',
    label: 'Soldered',
    hint: 'Straight onto the board: holes under it are blocked',
  },
]

function PartDetails({
  layout,
  design,
  placementId,
  actions,
  readOnly,
  onQuickLook,
  onTraceFrom,
}: {
  layout: LayoutDetail
  design: DesignDetail
  placementId: number
  actions: LayoutActions
  readOnly: boolean
  onQuickLook: (partId: number) => void
  onTraceFrom: (cell: Cell) => void
}) {
  const part = layout.parts.find((p) => p.placement_id === placementId)
  if (!part) return null
  const near = design.placements.find((p) => p.id === placementId)?.near
  const nets = new Map<string, string>()
  for (const net of design.nets) for (const pin of net.pins) nets.set(pin, net.name)
  const move = (change: Partial<{ rotation: 0 | 90 | 180 | 270; mount: Mount }>) =>
    quietly(
      actions.place([
        {
          placement_id: part.placement_id,
          strip: part.strip,
          hole: part.hole,
          ...change,
        },
      ]),
    )
  return (
    <div className="grid grid-cols-1 gap-4 wrap-break-word">
      <div>
        <div className="font-mono text-lg font-semibold">{part.ref}</div>
        <div className="flex items-start gap-1">
          <Link
            to={`/parts/${part.part_id}`}
            className="min-w-0 pt-0.5 text-sm underline-offset-4 hover:underline"
          >
            {part.part_name}
          </Link>
          <QuickLookButton onClick={() => onQuickLook(part.part_id)} />
        </div>
        <div className="mt-1 text-sm text-muted-foreground">
          {part.on_board ? (
            <>
              First pin at <span className="font-mono text-foreground">{part.at}</span>, turned{' '}
              {part.rotation}°
            </>
          ) : (
            'Off the board, on a cable'
          )}
        </div>
        {near && (
          <div className="mt-1 text-sm text-muted-foreground">
            Keep within {near.holes} holes of{' '}
            <span className="font-mono text-foreground">{near.pin}</span>
          </div>
        )}
      </div>
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          {part.on_board ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => move({ rotation: nextRotation(part.rotation) })}
              >
                <RotateCw />
                Rotate
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  quietly(actions.place([{ placement_id: part.placement_id, on_board: false }]))
                }
              >
                <Cable />
                Off board
              </Button>
            </>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => quietly(actions.unplace(part.placement_id))}
            title="Back to not placed"
          >
            <Undo />
            Unplace
          </Button>
          {part.on_board && layout.board_type === 'stripboard' && (
            <Button
              variant="ghost"
              size="sm"
              title="Cut every strip it spans between pins that mustn't be joined, such as a module's two header rows"
              onClick={() => quietly(actions.cutBetweenRows(part.placement_id))}
            >
              <Scissors />
              Cut between rows
            </Button>
          )}
        </div>
      )}
      {part.on_board && (
        <Section title="Mount">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Mount">
            {MOUNTS.map((m) => (
              <Button
                key={m.mount}
                size="sm"
                variant={part.mount === m.mount ? 'secondary' : 'ghost'}
                aria-pressed={part.mount === m.mount}
                title={m.hint}
                disabled={readOnly}
                onClick={() => part.mount !== m.mount && move({ mount: m.mount })}
              >
                {m.label}
              </Button>
            ))}
          </div>
        </Section>
      )}
      {part.on_board && (
        <Section title="Pins">
          <ul className="grid grid-cols-1 divide-y text-xs">
            {part.pins.map((pin) => (
              <li key={pin.key} className="flex items-center gap-2 px-1 py-0.5">
                <span className="w-20 shrink-0 font-mono wrap-anywhere">
                  {pin.key.split('.')[1]}
                </span>
                <span className="w-9 shrink-0 font-mono text-primary">{pin.at}</span>
                <span className="min-w-0 flex-1 wrap-anywhere">{nets.get(pin.key) ?? '—'}</span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="size-6 shrink-0"
                  aria-label={`Trace from ${pin.key}`}
                  title="Trace from here: then click the other end on the board"
                  onClick={() => onTraceFrom({ strip: pin.strip, hole: pin.hole })}
                >
                  <Route />
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Button asChild variant="link" size="sm" className="justify-self-start px-0">
        <Link to={`/designs/${design.id}?select=${part.placement_id}`}>
          <ExternalLink />
          Show in schematic
        </Link>
      </Button>
    </div>
  )
}

function LayoutDetails({
  layout,
  actions,
  readOnly,
  onDelete,
}: {
  layout: LayoutDetail
  actions: LayoutActions
  readOnly: boolean
  onDelete: () => void
}) {
  const s = layout.stats
  const [resizing, setResizing] = useState(false)
  const shelfHelp = useShelfHelp()
  const size = `${boardName(layout.board_type)}, ${layout.strips} × ${layout.holes}`
  const rows: [string, ReactNode][] = [
    [
      'Board',
      readOnly ? (
        size
      ) : (
        <span className="flex flex-wrap items-center gap-1.5">
          {size}
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-1.5 text-xs"
            onClick={() => setResizing(true)}
          >
            Resize…
          </Button>
        </span>
      ),
    ],
    ...(layout.board_type === 'perfboard'
      ? [
          [
            'Copper',
            readOnly ? (
              layout.double_sided ? (
                'Both sides, plated through'
              ) : (
                'Bottom only'
              )
            ) : (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={layout.double_sided}
                  onChange={(e) => quietly(actions.update({ double_sided: e.target.checked }))}
                  className="size-4 accent-primary"
                />
                Both sides, plated through
              </label>
            ),
          ] as [string, ReactNode],
        ]
      : []),
    [
      'Hole spacing',
      !isFixed(layout.board_type) && !readOnly ? (
        <PitchPicker
          value={layout.pitch_mm}
          onChange={(pitch_mm) => quietly(actions.update({ pitch_mm }))}
        />
      ) : (
        `${layout.pitch_mm} mm`
      ),
    ],
    ...(shelfHelp
      ? [
          [
            'Shelf-help item',
            readOnly ? (
              (layout.shelf_item_id ?? '—')
            ) : (
              <CommitInput
                aria-label="Shelf-help item"
                value={layout.shelf_item_id}
                format={(id) => (id === null ? '' : String(id))}
                parse={parseOptionalId}
                onSave={(shelf_item_id) => quietly(actions.update({ shelf_item_id }))}
                inputMode="numeric"
                placeholder="Item id"
                title="The board on your shelf, in Shelf-help. AI assistants use it to check stock."
                className="h-7 w-24"
              />
            ),
          ] as [string, ReactNode],
        ]
      : []),
    ['Parts', `${s.on_board} on, ${s.off_board} off, ${s.not_placed} not placed`],
    ['Still to join', s.missing],
    ['Cuts', s.cuts],
    ['Jumpers', `${s.jumpers}${s.jumpers ? `, ${s.jumper_length} holes long in all` : ''}`],
    ...(layout.board_type === 'perfboard' ? [['Traces', s.traces ?? 0] as [string, number]] : []),
    ['Area used', s.area_strips ? `${s.area_strips} strips × ${s.area_holes} holes` : '—'],
  ]
  return (
    <div className="grid grid-cols-1 gap-4 wrap-break-word">
      <div className="flex items-center gap-2">
        <CircuitBoard className="size-4 shrink-0 text-muted-foreground" />
        {readOnly ? (
          <h2 className="font-semibold">{layout.name}</h2>
        ) : (
          <EditableText
            value={layout.name}
            onSave={(name) => quietly(actions.update({ name }))}
            aria-label="Layout name"
            className="-ml-2 font-semibold"
          />
        )}
      </div>
      <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <ResizeDialog
        layout={layout}
        open={resizing}
        onOpenChange={setResizing}
        onResize={actions.resize}
      />
      <Section title="Notes">
        {readOnly ? (
          <p className="text-sm whitespace-pre-wrap">{layout.notes || '—'}</p>
        ) : (
          <EditableText
            multiline
            allowEmpty
            value={layout.notes}
            onSave={(notes) => quietly(actions.update({ notes }))}
            aria-label="Notes"
            placeholder="e.g. headers on the left edge for the lid"
            className="-ml-2 field-sizing-content min-h-16 text-sm"
          />
        )}
      </Section>
      {!readOnly && layout.board_type === 'stripboard' && s.on_board > 0 && (
        <Button
          variant="outline"
          size="sm"
          className="justify-self-start"
          title="Cut each strip just past its outermost connection, between holes"
          onClick={() => quietly(actions.trim())}
        >
          <Scissors />
          Trim dead copper
        </Button>
      )}
      {!readOnly && (
        <ArchiveToggle
          archived={layout.archived}
          what="layout"
          listKey={getListLayoutsQueryKey(layout.design_id)}
          onToggle={(archived) => actions.update({ archived })}
        />
      )}
      {!readOnly && (
        <ConfirmDialog
          title={`Delete ${layout.name}?`}
          description="The design itself stays as it is; only this board layout goes."
          onConfirm={onDelete}
          trigger={
            <Button variant="ghost" size="sm" className="justify-self-start text-destructive">
              <Trash2 />
              Delete layout
            </Button>
          }
        />
      )}
    </div>
  )
}

const WIRE_COLORS: WireColor[] = [
  'red',
  'black',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
  'gray',
  'white',
  'brown',
]

function JumperDetails({
  layout,
  jumperId,
  actions,
  readOnly,
}: {
  layout: LayoutDetail
  jumperId: number
  actions: LayoutActions
  readOnly: boolean
}) {
  const j = layout.jumpers.find((x) => x.id === jumperId)
  if (!j) return null
  const save = (data: Parameters<LayoutActions['updateJumper']>[1]) =>
    quietly(actions.updateJumper(j.id, data))
  return (
    <div className="grid grid-cols-1 gap-4 wrap-break-word">
      <div>
        <div className="text-lg font-semibold">
          {j.side === 'top' ? 'Jumper' : 'Bottom link'}{' '}
          <span className="font-mono">
            {j.a} → {j.b}
          </span>
        </div>
        <div className="text-sm text-muted-foreground">{j.length} holes long</div>
      </div>
      <Section title="Side">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Side">
          {(['top', 'bottom'] as const).map((side) => (
            <Button
              key={side}
              size="sm"
              variant={j.side === side ? 'secondary' : 'ghost'}
              aria-pressed={j.side === side}
              disabled={readOnly}
              onClick={() => j.side !== side && save({ side })}
            >
              {side === 'top' ? 'Component side' : 'Copper side'}
            </Button>
          ))}
        </div>
        {j.side === 'bottom' && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={j.insulated}
              disabled={readOnly}
              onChange={(e) => save({ insulated: e.target.checked })}
            />
            {layout.board_type === 'perfboard'
              ? 'Insulated (it joins only its ends either way; bare, keep it off other pads)'
              : 'Insulated (touches only its ends; bare, it joins every strip it crosses)'}
          </label>
        )}
      </Section>
      <Section title="Colour">
        {j.color_forced && (
          <p className="mb-1.5 text-xs text-muted-foreground">
            {j.color === 'red' ? 'On a supply rail: always red.' : 'On ground: always black.'}
          </p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {WIRE_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={color}
              aria-pressed={j.color === color}
              disabled={readOnly || j.color_forced}
              onClick={() => save({ color })}
              className="size-6 rounded-full border-2 border-background ring-1 ring-border aria-pressed:ring-2 aria-pressed:ring-primary"
              style={{ background: `var(--wire-${color})` }}
            />
          ))}
        </div>
      </Section>
      {!readOnly && (
        <div className="flex flex-wrap gap-1">
          <Button
            variant="ghost"
            size="sm"
            title="Turn it a quarter clockwise about its middle (R). Drag an end to move just that end."
            onClick={() => save(turnJumper(j, middleOf(j), 1, false))}
          >
            <RotateCw />
            Rotate
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={() => quietly(actions.removeJumper(j.id))}
          >
            <Trash2 />
            Remove
          </Button>
        </div>
      )}
    </div>
  )
}

function ConnectorDetails({
  layout,
  design,
  connectorId,
  activePin,
  onHoverPin,
  onPickPin,
  actions,
  readOnly,
}: {
  layout: LayoutDetail
  design: DesignDetail
  connectorId: number
  /** The pin picked here or on the board, by its number. */
  activePin?: number
  onHoverPin: (pin: number | null) => void
  onPickPin: (connectorId: number, pin: number) => void
  actions: LayoutActions
  readOnly: boolean
}) {
  // A pin picked on the board brings its row into view.
  const activeRow = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (activePin !== undefined) activeRow.current?.scrollIntoView({ block: 'nearest' })
  }, [connectorId, activePin])
  const c = layout.connectors.find((x) => x.id === connectorId)
  if (!c) return null
  // What a pin can carry: pins of the parts off the board, plus whatever it has now.
  const offBoard = new Set(layout.parts.filter((p) => !p.on_board).map((p) => p.placement_id))
  const parts = new Map(design.parts.map((p) => [p.id, p]))
  const choices = design.placements
    .filter((p) => offBoard.has(p.id))
    .flatMap((p) => (parts.get(p.part_id)?.pins ?? []).map((pin) => `${p.ref}.${pin.name}`))
  const current = c.pins.map((p) => p.pin)
  const assign = (index: number, value: string | null) =>
    quietly(
      actions.updateConnector(c.id, {
        pins: current.map((pin, i) => (i === index ? value : pin)),
      }),
    )
  return (
    <div className="grid grid-cols-1 gap-4 wrap-break-word">
      <div>
        <div className="font-mono text-lg font-semibold">{c.ref}</div>
        <div className="text-sm text-muted-foreground">
          {CONNECTOR_TYPES.find((t) => t.type === c.type)?.label}, {c.pin_count} pins
          {c.at ? `, pin 1 at ${c.at}` : ', not on the board'}
        </div>
      </div>
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              quietly(actions.updateConnector(c.id, { rotation: nextRotation(c.rotation) }))
            }
          >
            <RotateCw />
            Rotate
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={() => quietly(actions.removeConnector(c.id))}
          >
            <Trash2 />
            Remove
          </Button>
        </div>
      )}
      <Section title="Type">
        <NativeSelect
          value={c.type}
          disabled={readOnly}
          aria-label="Connector type"
          onChange={(e) =>
            quietly(actions.updateConnector(c.id, { type: e.target.value as ConnectorType }))
          }
        >
          {CONNECTOR_TYPES.map((t) => (
            <option key={t.type} value={t.type}>
              {t.label}
            </option>
          ))}
        </NativeSelect>
      </Section>
      <Section title="Pins">
        <ul className="grid grid-cols-1 gap-1">
          {c.pins.map((pin, i) => (
            <li
              key={pin.index}
              ref={pin.index === activePin ? activeRow : undefined}
              onPointerEnter={(e) => e.pointerType === 'mouse' && onHoverPin(pin.index)}
              onPointerLeave={() => onHoverPin(null)}
              className={cn(
                'flex items-center gap-2 rounded-md text-sm hover:bg-primary/10',
                pin.index === activePin && 'bg-primary/15 ring-1 ring-primary',
              )}
            >
              <button
                type="button"
                aria-label={`Show pin ${pin.index} on the board`}
                aria-pressed={pin.index === activePin}
                title="Show on the board"
                onClick={() => onPickPin(c.id, pin.index)}
                className="h-7 w-7 shrink-0 text-center font-mono text-xs text-muted-foreground"
              >
                {pin.index}
              </button>
              <NativeSelect
                value={pin.pin ?? ''}
                onFocus={() => onPickPin(c.id, pin.index)}
                disabled={readOnly}
                aria-label={`What pin ${pin.index} carries`}
                className="h-7 min-w-0 flex-1 font-mono text-xs"
                onChange={(e) => assign(i, e.target.value || null)}
              >
                <option value="">Nothing</option>
                {[...new Set([...(pin.pin ? [pin.pin] : []), ...choices])].map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </NativeSelect>
            </li>
          ))}
        </ul>
        {!readOnly && (
          <div className="flex flex-wrap gap-1">
            <Button
              variant="ghost"
              size="xs"
              onClick={() => quietly(actions.updateConnector(c.id, { pin_count: c.pin_count + 1 }))}
            >
              Add a pin
            </Button>
            {c.pin_count > 1 && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() =>
                  quietly(actions.updateConnector(c.id, { pin_count: c.pin_count - 1 }))
                }
              >
                Remove the last pin
              </Button>
            )}
          </div>
        )}
      </Section>
      <Section title="Colour">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-label="No colour"
            title="No colour"
            aria-pressed={!c.color}
            disabled={readOnly}
            onClick={() => quietly(actions.updateConnector(c.id, { color: null }))}
            className="size-6 rounded-full border-2 border-background bg-foreground/15 ring-1 ring-border aria-pressed:ring-2 aria-pressed:ring-primary"
          />
          {WIRE_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={color}
              aria-pressed={c.color === color}
              disabled={readOnly}
              onClick={() => quietly(actions.updateConnector(c.id, { color }))}
              className="size-6 rounded-full border-2 border-background ring-1 ring-border aria-pressed:ring-2 aria-pressed:ring-primary"
              style={{ background: `var(--wire-${color})` }}
            />
          ))}
        </div>
      </Section>
    </div>
  )
}

function TraceDetails({
  layout,
  traceId,
  actions,
  readOnly,
}: {
  layout: LayoutDetail
  traceId: number
  actions: LayoutActions
  readOnly: boolean
}) {
  const t = layout.traces.find((x) => x.id === traceId)
  if (!t) return null
  return (
    <div className="grid grid-cols-1 gap-4 wrap-break-word">
      <div>
        <div className="text-lg font-semibold">
          Trace{' '}
          <span className="font-mono">
            {t.a} → {t.b}
          </span>
        </div>
        <div className="text-sm text-muted-foreground">
          {t.pads} pads, {t.pads <= 2 ? 'a solder bridge' : 'tinned wire'}
          {layout.double_sided &&
            `, on the ${t.side === 'top' ? 'top (component side)' : 'bottom'}`}
        </div>
      </div>
      <Section title="Carries">
        <p className={cn('text-sm', t.short && 'text-status-red')}>
          {t.short
            ? `A short: ${t.nets.join(' + ') || 'it joins pins the design keeps apart'}`
            : t.nets.join(' + ') || 'Nothing yet'}
        </p>
      </Section>
      {!readOnly && (
        <div className="flex flex-wrap gap-1">
          <Button
            variant="ghost"
            size="sm"
            title="Turn it a quarter clockwise about its middle (R). Drag an end to lengthen or shorten it."
            onClick={() => quietly(actions.updateTrace(t.id, turnJumper(t, middleOf(t), 1, false)))}
          >
            <RotateCw />
            Rotate
          </Button>
          {layout.double_sided && (
            <Button
              variant="ghost"
              size="sm"
              title="Move it to the other side of the board: it joins the same pads"
              onClick={() =>
                quietly(actions.updateTrace(t.id, { side: t.side === 'top' ? 'bottom' : 'top' }))
              }
            >
              <FlipVertical2 />
              To {t.side === 'top' ? 'bottom' : 'top'}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={() => quietly(actions.removeTrace(t.id))}
          >
            <Trash2 />
            Remove
          </Button>
        </div>
      )}
    </div>
  )
}

/** The selected part, jumper or connector; or the layout itself when nothing is. */
export function LayoutInspector({
  layout,
  design,
  selected,
  actions,
  readOnly,
  onQuickLook,
  onDelete,
  onTraceFrom,
  onHoverPin,
  onPickPin,
}: {
  layout: LayoutDetail
  design: DesignDetail
  selected: Selection
  actions: LayoutActions
  readOnly: boolean
  /** Opens a part's settings over the page (parts/quick-look.tsx). */
  onQuickLook: (partId: number) => void
  onDelete: () => void
  /** A connector's pin pointed at in its list, or no longer. */
  onHoverPin: (pin: number | null) => void
  /** A connector's pin picked in its list, to ring on the board. */
  onPickPin: (connectorId: number, pin: number) => void
  /** Starts tracing the path from a pin; the next click on the board picks the other end. */
  onTraceFrom: (cell: Cell) => void
}) {
  if (selected?.kind === 'trace' && layout.traces.some((t) => t.id === selected.id))
    return (
      <TraceDetails layout={layout} traceId={selected.id} actions={actions} readOnly={readOnly} />
    )
  if (selected?.kind === 'jumper' && layout.jumpers.some((j) => j.id === selected.id))
    return (
      <JumperDetails layout={layout} jumperId={selected.id} actions={actions} readOnly={readOnly} />
    )
  if (selected?.kind === 'connector' && layout.connectors.some((c) => c.id === selected.id))
    return (
      <ConnectorDetails
        layout={layout}
        design={design}
        connectorId={selected.id}
        activePin={selected.pin}
        onHoverPin={onHoverPin}
        onPickPin={onPickPin}
        actions={actions}
        readOnly={readOnly}
      />
    )
  return selected?.kind === 'part' && layout.parts.some((p) => p.placement_id === selected.id) ? (
    <PartDetails
      layout={layout}
      design={design}
      placementId={selected.id}
      actions={actions}
      readOnly={readOnly}
      onQuickLook={onQuickLook}
      onTraceFrom={onTraceFrom}
    />
  ) : (
    <LayoutDetails layout={layout} actions={actions} readOnly={readOnly} onDelete={onDelete} />
  )
}
