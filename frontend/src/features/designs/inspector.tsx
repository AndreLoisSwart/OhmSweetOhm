import { cn } from 'cn'
import { Cable, CircuitBoard, ExternalLink, Eye, RotateCw, Trash2 } from 'lucide-react'
import { useContext, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import type {
  CanvasPart,
  DesignDetail,
  NetOut,
  PlacementOut,
  WireColor,
  WireOut,
} from '@/api/generated/model'
import { CommitInput } from '@/components/commit-input'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { EditableText } from '@/components/editable-text'
import { Button } from '@/components/ui/button'
import { getListDesignsQueryKey } from '@/api/generated/designs/designs'
import { AttachmentList } from '@/features/attachments/attachment-list'
import { UnverifiedBadge } from '@/features/parts/badges'
import { pinColor, powerRole } from '@/features/parts/card/pin-style'
import { parseOptionalId } from '@/features/parts/fields'
import { TagEditor } from '@/features/tags/tag-editor'
import { useShelfHelp } from '@/lib/use-shelf-help'
import { BoardsContext } from './canvas/context'
import { HighlightContext, usePinnedNet, usePinnedTrace } from './canvas/highlight'
import { describeNet, netsByPin, powerNote, turned } from './canvas/model'
import { ArchiveToggle } from './archive-toggle'
import { NearField } from './near-field'
import { SuggestWiringDialog } from './suggest-wiring-dialog'
import { type DesignActions, quietly } from './use-design-actions'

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

const REF_PATTERN = /^[a-z][a-z0-9_]{0,19}$/i

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  )
}

/** A build step: blank for not ordered, else a whole number from 1 to 999. */
function parseBuildStep(text: string): { value: number | null } | { error: string } {
  const trimmed = text.trim()
  if (!trimmed) return { value: null }
  const step = Number(trimmed)
  return Number.isInteger(step) && step >= 1 && step <= 999
    ? { value: step }
    : { error: 'A build step is a whole number from 1 to 999, or blank' }
}

/** Opens the part's settings over the designer. */
export function QuickLookButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      className="shrink-0"
      onClick={onClick}
      aria-label="Quick look at the part's settings"
      title="Quick look: the part's settings, without leaving the page (Space)"
    >
      <Eye />
    </Button>
  )
}

/** A `ref.PIN` that highlights its net when tapped. */
function PinButton({ pin, net }: { pin: string; net?: NetOut }) {
  const store = useContext(HighlightContext)
  return (
    <button
      type="button"
      className="rounded px-1 text-left font-mono text-xs wrap-anywhere hover:bg-muted"
      onClick={() => store.toggle(net?.pins ?? [pin])}
    >
      {pin}
    </button>
  )
}

/** The board layouts the part is on, each with Show on board (step 16). */
function OnBoards({ designId, placementId }: { designId: number; placementId: number }) {
  const boards = useContext(BoardsContext).get(placementId) ?? []
  if (!boards.length) return null
  return (
    <Section title="Board layouts">
      <ul className="grid gap-1 text-sm">
        {boards.map((b) => (
          <li key={b.layoutId} className="flex items-start gap-2">
            <CircuitBoard className="mt-1 size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 wrap-break-word">
              {b.layout}
              <span className="text-muted-foreground">
                {b.at ? ` · ${b.at}` : ' · off the board'}
              </span>
            </span>
            <Link
              to={`/designs/${designId}/layouts/${b.layoutId}?select=${placementId}`}
              className="mt-0.5 shrink-0 text-xs underline-offset-4 hover:underline"
            >
              Show on board
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function PartInspector({
  placement,
  part,
  design,
  actions,
  readOnly,
  onQuickLook,
}: {
  placement: PlacementOut
  part: CanvasPart
  design: DesignDetail
  actions: DesignActions
  readOnly: boolean
  onQuickLook: (partId: number) => void
}) {
  const store = useContext(HighlightContext)
  const nets = netsByPin(design)
  const [suggesting, setSuggesting] = useState(false)
  const save = (data: Parameters<DesignActions['updatePlacement']>[1]) =>
    quietly(actions.updatePlacement(placement.id, data))
  // The pin assignment helper: for parts with unwired pins, in a design with a board.
  const hasBoard = design.parts.some(
    (p) =>
      p.kind === 'board' &&
      design.placements.some((pl) => pl.part_id === p.id && pl.id !== placement.id),
  )
  const unwired = part.pins.some(
    (pin) => pin.kind !== 'nc' && !nets.has(`${placement.ref}.${pin.name}`),
  )
  const canSuggest = !readOnly && part.kind !== 'board' && hasBoard && unwired
  return (
    <div className="grid grid-cols-1 gap-4">
      <div>
        {readOnly ? (
          <div className="font-mono text-lg font-semibold">{placement.ref}</div>
        ) : (
          <EditableText
            value={placement.ref}
            onSave={(ref) => {
              if (!REF_PATTERN.test(ref)) {
                toast.error('A ref starts with a letter, then letters, digits or _ (up to 20)')
                return
              }
              save({ ref })
            }}
            aria-label="Ref"
            className="-ml-2 font-mono text-lg font-semibold"
          />
        )}
        <div className="flex items-start gap-1 text-sm">
          <Link
            to={`/parts/${part.id}`}
            className="min-w-0 pt-0.5 wrap-break-word underline-offset-4 hover:underline"
          >
            {part.name}
          </Link>
          <QuickLookButton onClick={() => onQuickLook(part.id)} />
        </div>
        {!part.verified && <UnverifiedBadge />}
      </div>
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => save(turned(placement, part))}>
            <RotateCw />
            Rotate ({placement.rotation}°)
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => quietly(actions.removePlacement(placement.id))}
          >
            <Trash2 />
            Remove
          </Button>
        </div>
      )}
      {canSuggest && (
        <>
          <Button
            variant="outline"
            size="sm"
            className="justify-self-start"
            onClick={() => setSuggesting(true)}
          >
            <Cable />
            Suggest wiring
          </Button>
          <SuggestWiringDialog
            design={design}
            placementRef={placement.ref}
            actions={actions}
            open={suggesting}
            onOpenChange={setSuggesting}
          />
        </>
      )}
      <OnBoards designId={design.id} placementId={placement.id} />
      <Section title="Build step">
        {readOnly ? (
          <p className="text-sm">{placement.build_step ?? 'Not ordered'}</p>
        ) : (
          <CommitInput
            value={placement.build_step ?? null}
            format={(step) => (step === null ? '' : String(step))}
            parse={parseBuildStep}
            onSave={(build_step) => save({ build_step })}
            inputMode="numeric"
            placeholder="Not ordered"
            aria-label="Build step"
            title="Parts sharing a number are one step"
            className="w-28"
          />
        )}
      </Section>
      <Section title="Keep close to">
        <NearField design={design} placement={placement} readOnly={readOnly} save={save} />
      </Section>
      <Section title="Note">
        {readOnly ? (
          <p className="text-sm whitespace-pre-wrap">{placement.note || '—'}</p>
        ) : (
          <EditableText
            multiline
            value={placement.note}
            onSave={(note) => save({ note })}
            aria-label="Note"
            placeholder="e.g. mounted on the lid"
            className="-ml-2 field-sizing-content min-h-16 text-sm"
          />
        )}
      </Section>
      <Section title="Pins">
        <ul className="grid grid-cols-1 divide-y text-xs">
          {part.pins.map((pin) => {
            const key = `${placement.ref}.${pin.name}`
            const net = nets.get(key)
            const note = powerNote(design, key)
            const role = powerRole(pin.kind)
            return (
              <li key={pin.id}>
                <button
                  type="button"
                  className="flex w-full items-start gap-2 rounded px-1 py-1.5 text-left hover:bg-muted"
                  onClick={() => store.toggle(net?.pins ?? [key])}
                >
                  <span
                    className="mt-1 size-2 shrink-0 rounded-full border-[1.5px]"
                    style={
                      role === 'load'
                        ? { borderColor: pinColor(pin.kind) }
                        : { background: pinColor(pin.kind), borderColor: pinColor(pin.kind) }
                    }
                  />
                  <span className="w-20 shrink-0 font-mono wrap-anywhere">{pin.name}</span>
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    <span className={cn('block', !net && 'text-muted-foreground/60')}>
                      {net ? net.name : '—'}
                    </span>
                    {note && <span className="block text-muted-foreground">{note}</span>}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </Section>
    </div>
  )
}

function WireInspector({
  wire,
  design,
  actions,
  readOnly,
}: {
  wire: WireOut
  design: DesignDetail
  actions: DesignActions
  readOnly: boolean
}) {
  const nets = netsByPin(design)
  const save = (data: Parameters<DesignActions['updateWire']>[1]) =>
    quietly(actions.updateWire(wire.id, data))
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center gap-1 text-sm">
        <PinButton pin={wire.a} net={nets.get(wire.a)} />
        <span className="text-muted-foreground">↔</span>
        <PinButton pin={wire.b} net={nets.get(wire.b)} />
      </div>
      <Section title="Colour">
        <div className="flex flex-wrap gap-1.5">
          {WIRE_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              title={color}
              aria-label={`Colour ${color}`}
              aria-pressed={wire.color === color}
              disabled={readOnly}
              onClick={() => save({ color })}
              className={cn(
                'size-7 rounded-full border-2 border-[var(--wire-outline)] disabled:cursor-default',
                wire.color === color && 'ring-2 ring-primary ring-offset-2 ring-offset-card',
              )}
              style={{ background: `var(--wire-${color})` }}
            />
          ))}
        </div>
      </Section>
      <Section title="Label">
        {readOnly ? (
          <p className="text-sm">{wire.label || '—'}</p>
        ) : (
          <EditableText
            value={wire.label}
            allowEmpty
            onSave={(label) => save({ label })}
            aria-label="Label"
            placeholder="e.g. 5 V from USB"
            className="-ml-2 text-sm"
          />
        )}
      </Section>
      {!readOnly && (
        <Button
          variant="ghost"
          size="sm"
          className="w-fit"
          onClick={() => quietly(actions.removeWire(wire.id))}
        >
          <Trash2 />
          Remove wire
        </Button>
      )}
    </div>
  )
}

function DesignInspector({
  design,
  actions,
  readOnly,
  onDelete,
}: {
  design: DesignDetail
  actions: DesignActions
  readOnly: boolean
  onDelete: () => void
}) {
  const shelfHelp = useShelfHelp()
  const save = (data: Parameters<DesignActions['updateDesign']>[0]) =>
    quietly(actions.updateDesign(data))
  return (
    <div className="grid grid-cols-1 gap-5">
      <Section title="Description">
        {readOnly ? (
          <p className="text-sm whitespace-pre-wrap">{design.description_md || '—'}</p>
        ) : (
          <EditableText
            multiline
            value={design.description_md}
            onSave={(description_md) => save({ description_md })}
            aria-label="Description"
            placeholder="What it does, where it goes…"
            // About a third of the panel; its corner drags it taller or shorter.
            className="h-[30dvh] min-h-16 resize-y text-sm"
          />
        )}
      </Section>
      {!readOnly && (
        <>
          <Section title="Tags">
            <TagEditor value={design.tags} onChange={(tag_ids) => save({ tag_ids })} />
          </Section>
          {shelfHelp && (
            <Section title="Shelf-help project">
              <CommitInput
                value={design.shelf_project_id}
                format={(id) => (id === null ? '' : String(id))}
                parse={parseOptionalId}
                onSave={(shelf_project_id) => save({ shelf_project_id })}
                inputMode="numeric"
                placeholder="Project id"
                aria-label="Shelf-help project id"
                className="w-28"
              />
            </Section>
          )}
          <Section title="Firmware">
            <div className="flex items-center gap-1">
              <CommitInput
                value={design.firmware_repo}
                format={(repo) => repo ?? ''}
                parse={(text) => ({ value: text.trim() || null })}
                onSave={(firmware_repo) => save({ firmware_repo })}
                placeholder="Repo path or URL"
                aria-label="Firmware repo"
                title="Where this design's firmware lives. An AI assistant checks its pins.h against the design before changing pin code."
                className="font-mono text-xs"
              />
              {design.firmware_repo && /^https?:\/\//i.test(design.firmware_repo) && (
                <Button variant="ghost" size="icon-sm" asChild>
                  <a
                    href={design.firmware_repo}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Open the firmware repo"
                  >
                    <ExternalLink />
                  </a>
                </Button>
              )}
            </div>
          </Section>
        </>
      )}
      {readOnly && design.firmware_repo && (
        <Section title="Firmware">
          <p className="font-mono text-xs break-all">{design.firmware_repo}</p>
        </Section>
      )}
      <Section title={`Nets (${design.nets.length})`}>
        {design.nets.length ? (
          <ul className="grid grid-cols-1 divide-y text-xs">
            {design.nets.map((net) => (
              <li key={net.name} className="flex items-start gap-2 py-1.5">
                <span className="w-24 shrink-0 font-medium wrap-anywhere">{net.name}</span>
                <span className="flex min-w-0 flex-1 flex-wrap gap-x-1">
                  {net.pins.map((pin) => (
                    <PinButton key={pin} pin={pin} net={net} />
                  ))}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No wires yet.</p>
        )}
      </Section>
      {!readOnly && (
        <>
          <AttachmentList ownerType="design" ownerId={design.id} />
          <ArchiveToggle
            archived={design.archived}
            what="design"
            listKey={getListDesignsQueryKey()}
            onToggle={(archived) => actions.updateDesign({ archived })}
          />
          <ConfirmDialog
            title={`Delete ${design.name}?`}
            description="Its placements, wires and files go with it. The parts stay in the library."
            onConfirm={onDelete}
            trigger={
              <Button variant="ghost" size="sm" className="w-fit text-destructive">
                <Trash2 />
                Delete design
              </Button>
            }
          />
        </>
      )}
    </div>
  )
}

/** The net pinned by tapping a pin. Not the hovered one: the panel mustn't shift under
 * the pointer on its way to a button. */
function NetNotice({ design }: { design: DesignDetail }) {
  const pins = usePinnedNet()
  if (!pins.length) return null
  const net = netsByPin(design).get(pins[0])
  const described = net && describeNet(design, net)
  return (
    <div className="rounded-md bg-primary/10 p-2 text-xs wrap-anywhere">
      <div className="font-medium">{described ? described.title : `${pins[0]} (not wired)`}</div>
      {described && <div className="mt-0.5 text-muted-foreground">{described.detail}</div>}
      <TracePath />
    </div>
  )
}

/** Where the pinned net leads through series parts, one hop per line. */
function TracePath() {
  const { hops } = usePinnedTrace()
  if (!hops.length) return null
  return (
    <ul className="mt-1.5 grid gap-0.5 border-t border-primary/20 pt-1.5">
      {hops.map((hop, i) => (
        <li key={i} className="flex flex-wrap items-baseline gap-x-1">
          <span className="text-muted-foreground">→ through</span>
          <span className="font-mono font-medium" title={hop.part}>
            {hop.through}
          </span>
          <span className="text-muted-foreground">→</span>
          {hop.net === null ? (
            <span className="text-muted-foreground">{hop.pins[0]} (not wired)</span>
          ) : (
            <span className="font-mono">
              {hop.net}
              {hop.end ? (
                <span className="font-sans text-muted-foreground"> (stops here)</span>
              ) : (
                <span className="font-sans text-muted-foreground">
                  {' '}
                  ({hop.pins.filter((p) => !p.startsWith(`${hop.through}.`)).join(', ')})
                </span>
              )}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

export function Inspector({
  design,
  placement,
  wire,
  actions,
  readOnly,
  onQuickLook,
  onDeleteDesign,
}: {
  design: DesignDetail
  placement?: PlacementOut
  wire?: WireOut
  actions: DesignActions
  readOnly: boolean
  /** Opens a part's settings over the page (parts/quick-look.tsx). */
  onQuickLook: (partId: number) => void
  onDeleteDesign: () => void
}) {
  const part = placement && design.parts.find((p) => p.id === placement.part_id)
  return (
    <div className="grid grid-cols-1 gap-4">
      <NetNotice design={design} />
      {placement && part ? (
        <PartInspector
          key={placement.id}
          placement={placement}
          part={part}
          design={design}
          actions={actions}
          readOnly={readOnly}
          onQuickLook={onQuickLook}
        />
      ) : wire ? (
        <WireInspector
          key={wire.id}
          wire={wire}
          design={design}
          actions={actions}
          readOnly={readOnly}
        />
      ) : (
        <DesignInspector
          design={design}
          actions={actions}
          readOnly={readOnly}
          onDelete={onDeleteDesign}
        />
      )}
    </div>
  )
}
