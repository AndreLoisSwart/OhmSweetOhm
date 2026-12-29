import { Copy, Cpu, Trash2 } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { errorMessage } from '@/api/fetcher'
import type { PartUpdate } from '@/api/generated/model'
import { useCopyPart, useDeletePart, useGetPart, useUpdatePart } from '@/api/generated/parts/parts'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { EditableText } from '@/components/editable-text'
import { EmptyState } from '@/components/empty-state'
import { useWidePage } from '@/components/layout/page-width'
import { DetailSkeleton } from '@/components/loading'
import { NotFound } from '@/components/not-found'
import { Button } from '@/components/ui/button'
import { AttachmentList } from '@/features/attachments/attachment-list'
import { formatDate } from '@/lib/format'
import { FootprintSection, PartFields, PartNotes, VerifyNotice } from './part-sections'
import { PinEditor } from './pins/pin-editor'

export function PartDetailPage() {
  const partId = Number(useParams().id)
  const navigate = useNavigate()
  // The pin editor and its preview need the room.
  useWidePage()
  const { data: part, error, isPending } = useGetPart(partId)
  const updatePart = useUpdatePart()
  const copyPart = useCopyPart()
  const deletePart = useDeletePart()
  const save = (data: PartUpdate) => updatePart.mutate({ partId, data })

  if (isPending) return <DetailSkeleton />
  if (error) {
    if (error.status === 404 || error.status === 422) return <NotFound />
    return (
      <EmptyState icon={Cpu} title="Couldn't load this part" description={errorMessage(error)} />
    )
  }

  return (
    <div className="max-w-6xl">
      <div className="mb-2 flex flex-wrap items-start gap-2">
        <EditableText
          value={part.name}
          onSave={(name) => save({ name })}
          aria-label="Name"
          className="-ml-2 text-2xl font-semibold tracking-tight"
        />
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Copy part"
            title="Copy: a new part with the same fields, pins and tags"
            onClick={() =>
              copyPart.mutate({ partId }, { onSuccess: (copy) => navigate(`/parts/${copy.id}`) })
            }
          >
            <Copy />
          </Button>
          <ConfirmDialog
            title={`Delete ${part.name}?`}
            description={
              part.used_in?.length
                ? "It's placed in a design, so it can't be deleted until it's removed there."
                : "Its pins and files go with it. This can't be undone."
            }
            onConfirm={() =>
              deletePart.mutate(
                { partId },
                { onSuccess: () => navigate('/parts', { replace: true }) },
              )
            }
            trigger={
              <Button variant="ghost" size="icon" aria-label="Delete part">
                <Trash2 />
              </Button>
            }
          />
        </div>
      </div>

      <VerifyNotice part={part} save={save} className="mb-6" />

      <PartFields part={part} save={save} className="mt-6" />

      <section className="mt-10">
        <h2 className="mb-1 text-lg font-semibold">Pins</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          In the order of the real headers, so the card reads like the board.
        </p>
        <PinEditor part={part} />
      </section>

      <section className="mt-10">
        <h2 className="mb-1 text-lg font-semibold">Footprint</h2>
        <FootprintSection part={part} />
      </section>

      <div className="mt-10 grid gap-10 lg:grid-cols-2">
        <section>
          <h2 className="mb-2 text-sm font-medium">Notes</h2>
          <PartNotes part={part} save={save} />
        </section>
        <div className="grid content-start gap-8">
          <section>
            <h2 className="mb-2 text-sm font-medium">Used in</h2>
            {part.used_in?.length ? (
              <ul className="grid gap-1 text-sm">
                {part.used_in.map((design) => (
                  <li key={design.id}>
                    <Link
                      to={`/designs/${design.id}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {design.name}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Not placed in any design yet.</p>
            )}
          </section>
          <AttachmentList ownerType="part" ownerId={part.id} />
        </div>
      </div>

      <p className="mt-10 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        Added {formatDate(part.created_at)}
        {part.created_by === 'claude' && ' by an AI assistant'} · Updated{' '}
        {formatDate(part.updated_at)}
        {part.verified && (
          <Button
            variant="link"
            size="xs"
            className="h-auto px-0 text-xs text-muted-foreground"
            onClick={() => save({ verified: false })}
          >
            · Mark unverified
          </Button>
        )}
      </p>
    </div>
  )
}
