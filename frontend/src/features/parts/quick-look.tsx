import { ExternalLink, Info } from 'lucide-react'
import { Tabs } from 'radix-ui'
import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { errorMessage } from '@/api/fetcher'
import type { PartDetail, PartUpdate } from '@/api/generated/model'
import { useGetPart, useUpdatePart } from '@/api/generated/parts/parts'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { EditableText } from '@/components/editable-text'
import { DetailSkeleton } from '@/components/loading'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { AttachmentList } from '@/features/attachments/attachment-list'
import { FootprintSection, PartFields, PartNotes, VerifyNotice } from './part-sections'
import { PinEditor } from './pins/pin-editor'
import type { QuickLookTab } from './use-quick-look'

const TABS: { tab: QuickLookTab; label: string }[] = [
  { tab: 'details', label: 'Details' },
  { tab: 'pins', label: 'Pins' },
  { tab: 'footprint', label: 'Footprint' },
  { tab: 'notes', label: 'Notes and files' },
]

/** Who else a change reaches: the part is the library's, not this design's own. */
function reach(part: PartDetail, designId: number) {
  const others = (part.used_in ?? []).filter((d) => d.id !== designId).map((d) => d.name)
  if (!others.length) return 'Only this design uses it.'
  const named = others.slice(0, 3).join(', ')
  const more = others.length > 3 ? ` and ${others.length - 3} more` : ''
  return `Changes also apply in ${named}${more}.`
}

/**
 * A part's settings in a window over the designer, to check or change something without
 * leaving it. The same sections as the part page, on tabs; all stay mounted, so unsaved pins
 * survive a look at another tab. Closing with unsaved changes asks first.
 */
export function QuickLook({
  look,
  designId,
  onClose,
}: {
  look: { partId: number; tab: QuickLookTab } | null
  designId: number
  onClose: () => void
}) {
  const navigate = useNavigate()
  const content = useRef<HTMLDivElement>(null)
  const [unsaved, setUnsaved] = useState({ pins: false, footprint: false })
  // What to do once unsaved changes are let go.
  const [leaving, setLeaving] = useState<(() => void) | null>(null)
  const onDirty = useCallback(
    (what: 'pins' | 'footprint', dirty: boolean) =>
      setUnsaved((u) => (u[what] === dirty ? u : { ...u, [what]: dirty })),
    [],
  )

  const done = (then?: () => void) => {
    setUnsaved({ pins: false, footprint: false })
    setLeaving(null)
    onClose()
    then?.()
  }
  const leave = (then?: () => void) => {
    if (unsaved.pins || unsaved.footprint) setLeaving(() => () => done(then))
    else done(then)
  }
  const what = [unsaved.pins && 'pins', unsaved.footprint && 'footprint'].filter(Boolean)

  return (
    <Dialog open={look !== null} onOpenChange={(open) => !open && leave()}>
      <DialogContent
        ref={content}
        className="flex h-[min(54rem,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl"
        // Not the first field: Space is still down when it opens.
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          content.current?.focus()
        }}
        // In a field, Esc is the field's own (it reverts it); the next one closes.
        onEscapeKeyDown={(e) => {
          if (!(e.target as Element).closest?.('input, textarea, [contenteditable="true"]')) return
          e.preventDefault()
          setTimeout(() => content.current?.focus())
        }}
      >
        {look && (
          <QuickLookPart
            key={look.partId}
            partId={look.partId}
            tab={look.tab}
            designId={designId}
            unsaved={unsaved}
            onDirty={onDirty}
            onOpenPage={() => leave(() => navigate(`/parts/${look.partId}`))}
          />
        )}
        <ConfirmDialog
          title="Close without saving?"
          description={`The changes to the ${what.join(' and ')} haven't been saved.`}
          confirmLabel="Discard changes"
          open={leaving !== null}
          onOpenChange={(open) => !open && setLeaving(null)}
          onConfirm={() => leaving?.()}
        />
      </DialogContent>
    </Dialog>
  )
}

function QuickLookPart({
  partId,
  tab,
  designId,
  unsaved,
  onDirty,
  onOpenPage,
}: {
  partId: number
  tab: QuickLookTab
  designId: number
  unsaved: { pins: boolean; footprint: boolean }
  onDirty: (what: 'pins' | 'footprint', dirty: boolean) => void
  onOpenPage: () => void
}) {
  const { data: part, error } = useGetPart(partId)
  const updatePart = useUpdatePart()
  const save = (data: PartUpdate) => updatePart.mutate({ partId, data })
  const pinsDirty = useCallback((dirty: boolean) => onDirty('pins', dirty), [onDirty])
  const footprintDirty = useCallback((dirty: boolean) => onDirty('footprint', dirty), [onDirty])

  if (!part)
    return (
      <div className="p-6">
        <DialogTitle className="sr-only">Part</DialogTitle>
        <DialogDescription asChild>
          <div>
            {error ? `Couldn't load this part: ${errorMessage(error)}` : <DetailSkeleton />}
          </div>
        </DialogDescription>
      </div>
    )

  const panel = 'outline-none data-[state=inactive]:hidden'
  return (
    <Tabs.Root defaultValue={tab} className="flex min-h-0 flex-1 flex-col">
      <header
        className="shrink-0 border-t-4 border-b px-4 pt-3 sm:px-6"
        style={{ borderTopColor: `var(--kind-${part.kind})` }}
      >
        <DialogTitle className="sr-only">{part.name}</DialogTitle>
        <div className="flex items-start gap-2 pr-8">
          <EditableText
            value={part.name}
            onSave={(name) => save({ name })}
            aria-label="Name"
            className="-ml-2 min-w-0 flex-1 text-lg font-semibold"
          />
          <Button variant="ghost" size="sm" onClick={onOpenPage} title="Open the part page">
            <ExternalLink />
            <span className="max-sm:sr-only">Part page</span>
          </Button>
        </div>
        <DialogDescription className="flex items-start gap-1.5 text-xs">
          <Info className="mt-px size-3.5 shrink-0" />
          <span>
            This is the library&apos;s part. {reach(part, designId)} The design&apos;s undo
            doesn&apos;t cover changes made here.
          </span>
        </DialogDescription>
        <Tabs.List
          className="mt-2 flex overflow-x-auto [scrollbar-width:none] sm:gap-1"
          aria-label="Part settings"
        >
          {TABS.map(({ tab, label }) => (
            <Tabs.Trigger
              key={tab}
              value={tab}
              className="flex shrink-0 items-center gap-1.5 border-b-2 border-transparent px-2 py-2 sm:px-3 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:bg-muted data-[state=active]:border-primary data-[state=active]:text-foreground"
            >
              {label}
              {(tab === 'pins' || tab === 'footprint') && unsaved[tab] && (
                <span className="size-1.5 rounded-full bg-status-amber" title="Unsaved changes">
                  <span className="sr-only">(unsaved changes)</span>
                </span>
              )}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
      </header>
      {/* The pins' save bar sticks above the phone's tab bar on the part page; not here. */}
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 max-md:[&_.sticky]:bottom-0">
        <VerifyNotice part={part} save={save} className="mb-6" />
        <Tabs.Content value="details" forceMount className={panel}>
          <PartFields part={part} save={save} />
        </Tabs.Content>
        <Tabs.Content value="pins" forceMount className={panel}>
          <PinEditor part={part} onDirty={pinsDirty} />
        </Tabs.Content>
        <Tabs.Content value="footprint" forceMount className={panel}>
          <FootprintSection part={part} onDirty={footprintDirty} />
        </Tabs.Content>
        <Tabs.Content value="notes" forceMount className={panel}>
          <div className="grid gap-8 lg:grid-cols-2">
            {/* The editor's toolbar sticks below the page's top bar; there is none here. */}
            <section className="[&_.sticky]:top-0">
              <h2 className="mb-2 text-sm font-medium">Notes</h2>
              <PartNotes part={part} save={save} />
            </section>
            <AttachmentList ownerType="part" ownerId={part.id} />
          </div>
        </Tabs.Content>
      </div>
    </Tabs.Root>
  )
}
