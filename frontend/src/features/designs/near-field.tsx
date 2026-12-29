import { Magnet } from 'lucide-react'
import type { DesignDetail, PlacementOut, PlacementUpdate } from '@/api/generated/model'
import { CommitInput } from '@/components/commit-input'
import { NativeSelect } from '@/components/native-select'
import { Button } from '@/components/ui/button'
import { partsById } from './canvas/model'

const MAX_HOLES = 50

function parseHoles(text: string): { value: number } | { error: string } {
  const holes = Number(text.trim())
  return text.trim() && Number.isInteger(holes) && holes >= 1 && holes <= MAX_HOLES
    ? { value: holes }
    : { error: `A whole number of holes, from 1 to ${MAX_HOLES}` }
}

/** The Inspector's Keep close to: another part's pin, and how many holes away at most. */
export function NearField({
  design,
  placement,
  readOnly,
  save,
}: {
  design: DesignDetail
  placement: PlacementOut
  readOnly: boolean
  save: (data: PlacementUpdate) => void
}) {
  const near = placement.near
  if (readOnly)
    return <p className="text-sm">{near ? `${near.pin}, within ${near.holes} holes` : 'Nothing'}</p>

  const parts = partsById(design)
  const own = `${placement.ref}.`
  const others = design.placements
    .filter((p) => p.id !== placement.id)
    .map((p) => ({
      ref: p.ref,
      pins: parts
        .get(p.part_id)!
        .pins.filter((pin) => pin.kind !== 'nc')
        .map((pin) => `${p.ref}.${pin.name}`),
    }))
  // What it's wired to comes first: the pin is nearly always one of those.
  const joined = design.nets
    .filter((net) => net.pins.some((key) => key.startsWith(own)))
    .flatMap((net) => net.pins.filter((key) => !key.startsWith(own)))
  const suggestion = near
    ? undefined
    : design.near_suggestions.find((s) => s.placement_id === placement.id)

  return (
    <div className="grid gap-2">
      <NativeSelect
        aria-label="Keep close to"
        title="On a board, warn when it's further than this from the pin. On the canvas it moves with that part."
        value={near?.pin ?? ''}
        onChange={(e) =>
          save({ near: e.target.value ? { pin: e.target.value, holes: near?.holes ?? 5 } : null })
        }
        className="w-full"
      >
        <option value="">Nothing</option>
        {joined.length > 0 && (
          <optgroup label="Wired to it">
            {joined.map((key) => (
              <option key={key}>{key}</option>
            ))}
          </optgroup>
        )}
        {others.map(({ ref, pins }) => {
          const rest = pins.filter((key) => !joined.includes(key))
          return (
            rest.length > 0 && (
              <optgroup key={ref} label={ref}>
                {rest.map((key) => (
                  <option key={key}>{key}</option>
                ))}
              </optgroup>
            )
          )
        })}
      </NativeSelect>
      {near && (
        <label className="flex items-center gap-2 text-sm">
          within
          <CommitInput
            value={near.holes}
            format={String}
            parse={parseHoles}
            onSave={(holes) => save({ near: { pin: near.pin, holes } })}
            inputMode="numeric"
            aria-label="Holes away at most"
            className="w-16"
          />
          holes on a board
        </label>
      )}
      {suggestion && (
        <Button
          variant="outline"
          size="sm"
          className="justify-self-start"
          onClick={() => save({ near: { pin: suggestion.pin } })}
        >
          <Magnet />
          Keep close to {suggestion.pin}
        </Button>
      )}
    </div>
  )
}
