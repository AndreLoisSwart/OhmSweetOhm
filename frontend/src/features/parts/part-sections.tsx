// The part page's sections, shared with quick look (quick-look.tsx), so a part is edited the
// same way in both.
import { cn } from 'cn'
import { BadgeCheck, ExternalLink } from 'lucide-react'
import type { ReactNode } from 'react'
import type {
  LogicVoltage,
  PartDetail,
  PartKind,
  PartUpdate,
  Platform,
} from '@/api/generated/model'
import { CommitInput } from '@/components/commit-input'
import { EditableText } from '@/components/editable-text'
import { LazyMarkdownEditor } from '@/components/lazy-markdown-editor'
import { NativeSelect } from '@/components/native-select'
import { Button } from '@/components/ui/button'
import { TagEditor } from '@/features/tags/tag-editor'
import { useAutosave } from '@/lib/use-autosave'
import { useShelfHelp } from '@/lib/use-shelf-help'
import { UnverifiedBadge } from './badges'
import {
  formatAddresses,
  formatVolts,
  parseAddresses,
  parseOptionalId,
  parseUrl,
  parseVolts,
} from './fields'
import { FootprintEditor } from './footprint/footprint-editor'
import {
  LOGIC_VOLTAGE_LABELS,
  LOGIC_VOLTAGES,
  PART_KIND_LABELS,
  PART_KINDS,
  PLATFORM_LABELS,
  PLATFORMS,
} from './labels'
import { LibrariesEditor } from './libraries-editor'

interface SectionProps {
  part: PartDetail
  save: (data: PartUpdate) => void
  className?: string
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string
  htmlFor?: string
  children: ReactNode
}) {
  return (
    <>
      <dt className="pt-1.5 text-sm text-muted-foreground">
        <label htmlFor={htmlFor}>{label}</label>
      </dt>
      <dd className="min-w-0">{children}</dd>
    </>
  )
}

const asText = (s: string | null) => s ?? ''

/** Asks for the pins to be checked, until the part is marked verified. */
export function VerifyNotice({ part, save, className }: SectionProps) {
  if (part.verified) return null
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-lg border border-status-amber/40 bg-status-amber/5 p-3 text-sm',
        className,
      )}
    >
      <UnverifiedBadge />
      <span className="flex-1">
        {part.created_by === 'claude' ? 'An AI assistant entered this part. ' : ''}
        Check the pins against the maker's pinout before relying on them.
      </span>
      <Button size="sm" variant="outline" onClick={() => save({ verified: true })}>
        <BadgeCheck />
        Mark verified
      </Button>
    </div>
  )
}

/** Everything about the part but its pins, footprint and notes. Each field saves itself. */
export function PartFields({ part, save, className }: SectionProps) {
  const shelfHelp = useShelfHelp()
  return (
    <div className={cn('grid gap-x-12 gap-y-8 lg:grid-cols-2', className)}>
      <dl className="grid content-start gap-x-6 gap-y-4 sm:grid-cols-[8rem_1fr]">
        <Field label="Kind" htmlFor="part-kind">
          <NativeSelect
            id="part-kind"
            value={part.kind}
            onChange={(e) => save({ kind: e.target.value as PartKind })}
            className="w-full sm:w-48"
          >
            {PART_KINDS.map((k) => (
              <option key={k} value={k}>
                {PART_KIND_LABELS[k]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {(part.kind === 'passive' || part.series) && (
          <Field label="Series" htmlFor="part-series">
            <label className="flex items-start gap-2 pt-1.5 text-sm">
              <input
                id="part-series"
                type="checkbox"
                checked={part.series}
                onChange={(e) => save({ series: e.target.checked })}
                className="mt-0.5 size-4 accent-primary"
              />
              <span>
                A signal passes through it (resistor, inductor). With trace through on, the canvas
                follows a net on through it.
                <span className="block text-xs text-muted-foreground">
                  Not for capacitors. A part that is just a wire (link, fuse, switch) ties its pins
                  instead.
                </span>
              </span>
            </label>
          </Field>
        )}
        <Field label="Logic voltage" htmlFor="part-logic">
          <NativeSelect
            id="part-logic"
            value={part.logic_voltage}
            onChange={(e) => save({ logic_voltage: e.target.value as LogicVoltage })}
            className="w-full sm:w-48"
          >
            {LOGIC_VOLTAGES.map((v) => (
              <option key={v} value={v}>
                {LOGIC_VOLTAGE_LABELS[v]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Supply" htmlFor="part-supply-min">
          <div className="flex items-center gap-2 text-sm">
            <CommitInput
              id="part-supply-min"
              value={part.supply_min_v}
              format={formatVolts}
              parse={parseVolts}
              onSave={(supply_min_v) => save({ supply_min_v })}
              inputMode="decimal"
              aria-label="Lowest supply voltage"
              placeholder="min"
              className="w-20"
            />
            to
            <CommitInput
              value={part.supply_max_v}
              format={formatVolts}
              parse={parseVolts}
              onSave={(supply_max_v) => save({ supply_max_v })}
              inputMode="decimal"
              aria-label="Highest supply voltage"
              placeholder="max"
              className="w-20"
            />
            V
          </div>
        </Field>
        <Field label="I2C addresses" htmlFor="part-i2c">
          <CommitInput
            id="part-i2c"
            value={part.i2c_addresses}
            format={formatAddresses}
            parse={parseAddresses}
            onSave={(i2c_addresses) => save({ i2c_addresses })}
            placeholder="e.g. 0x76, 0x77 (default first)"
            className="w-full max-w-64 font-mono"
          />
        </Field>
        <Field label="Datasheet" htmlFor="part-datasheet">
          <div className="flex items-center gap-1">
            <CommitInput
              id="part-datasheet"
              type="url"
              value={part.datasheet_url}
              format={(s) => s}
              parse={parseUrl}
              onSave={(datasheet_url) => save({ datasheet_url })}
              placeholder="https://…"
            />
            {part.datasheet_url && (
              <Button variant="ghost" size="icon-sm" asChild>
                <a
                  href={part.datasheet_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Open the datasheet"
                >
                  <ExternalLink />
                </a>
              </Button>
            )}
          </div>
        </Field>
        <Field label="Tags">
          <TagEditor value={part.tags} onChange={(tag_ids) => save({ tag_ids })} />
        </Field>
        {shelfHelp && (
          <Field label="Shelf-help item" htmlFor="part-shelf">
            <CommitInput
              id="part-shelf"
              value={part.shelf_item_id}
              format={(id) => (id === null ? '' : String(id))}
              parse={parseOptionalId}
              onSave={(shelf_item_id) => save({ shelf_item_id })}
              inputMode="numeric"
              placeholder="Item id"
              title="The matching item in Shelf-help. AI assistants use it to cross-reference stock."
              className="w-28"
            />
          </Field>
        )}
        <Field label="Wokwi type" htmlFor="part-wokwi">
          <CommitInput
            id="part-wokwi"
            value={part.wokwi_type}
            format={asText}
            parse={(text) => ({ value: text.trim() || null })}
            onSave={(wokwi_type) => save({ wokwi_type })}
            placeholder="e.g. board-esp32-devkit-c-v4"
            title="For simulating designs in Wokwi later (phase 2)"
            className="w-full max-w-64 font-mono"
          />
        </Field>
        {(part.kind === 'board' || part.platform || part.platformio_board) && (
          <>
            <Field label="Platform" htmlFor="part-platform">
              <NativeSelect
                id="part-platform"
                value={part.platform ?? ''}
                onChange={(e) => save({ platform: (e.target.value || null) as Platform | null })}
                className="w-full max-w-64"
              >
                <option value="">Not set</option>
                {PLATFORMS.map((p) => (
                  <option key={p} value={p}>
                    {PLATFORM_LABELS[p]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="PlatformIO board" htmlFor="part-pio-board">
              <CommitInput
                id="part-pio-board"
                value={part.platformio_board}
                format={asText}
                parse={(text) =>
                  /^[A-Za-z0-9_.-]*$/.test(text.trim())
                    ? { value: text.trim() || null }
                    : { error: 'Letters, digits, dots, dashes and _ only' }
                }
                onSave={(platformio_board) => save({ platformio_board })}
                placeholder="e.g. esp32dev, uno"
                title="The board id in platformio.ini, from PlatformIO's board list"
                className="w-full max-w-64 font-mono"
              />
            </Field>
          </>
        )}
      </dl>

      <section>
        <h2 className="mb-2 text-sm font-medium">Description</h2>
        <EditableText
          multiline
          value={part.description}
          onSave={(description) => save({ description })}
          aria-label="Description"
          placeholder="What it is, which variant, where it came from…"
          className="-ml-2 resize-y text-sm"
        />
        <h2 className="mt-8 mb-1 text-sm font-medium">Libraries</h2>
        <p className="mb-2 text-xs text-muted-foreground">
          What firmware for this part needs, as PlatformIO libraries. A design&apos;s platformio.ini
          lists them for its board.
        </p>
        <LibrariesEditor value={part.libraries} onChange={(libraries) => save({ libraries })} />
      </section>
    </div>
  )
}

export function FootprintSection({
  part,
  onDirty,
}: {
  part: PartDetail
  onDirty?: (dirty: boolean) => void
}) {
  return (
    <>
      <p className="mb-4 text-sm text-muted-foreground">
        Where each pin goes through a protoboard, and the outline the part covers, in mm from its
        first pin. Take them from the maker&apos;s drawing, or measure the board.
      </p>
      <FootprintEditor
        key={part.pins.map((p) => `${p.id}:${p.name}`).join(',')}
        part={part}
        onDirty={onDirty}
      />
    </>
  )
}

export function PartNotes({ part, save }: SectionProps) {
  const notes = useAutosave((notes_md) => save({ notes_md }))
  return (
    <LazyMarkdownEditor
      key={part.id}
      value={part.notes_md}
      onChange={notes.schedule}
      onBlur={notes.flush}
      aria-label="Notes"
      placeholder="Quirks, wiring tips, things learned the hard way…"
    />
  )
}
