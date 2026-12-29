import { Magnet } from 'lucide-react'
import { useState } from 'react'
import type { DesignDetail, NearSuggestion } from '@/api/generated/model'
import { Button } from '@/components/ui/button'
import { newOffer } from './canvas/near'
import { type DesignActions, quietly } from './use-design-actions'

/** Once a capacitor's two pins are wired to one part here: offers to keep it close. */
export function NearPrompt({ design, actions }: { design: DesignDetail; actions: DesignActions }) {
  const [seen, setSeen] = useState(design)
  const [offer, setOffer] = useState<NearSuggestion | null>(null)
  if (design !== seen) {
    setSeen(design)
    const found = actions.isOwn(design.updated_at) ? newOffer(seen, design) : null
    if (found) setOffer(found)
  }
  // Undone, unwired or set since: nothing left to ask.
  const open =
    offer &&
    design.near_suggestions.find(
      (s) => s.placement_id === offer.placement_id && s.pin === offer.pin,
    )
  if (!open) return null
  return (
    <div
      role="status"
      className="flex w-max max-w-[90cqw] flex-wrap items-center gap-2 rounded-lg border bg-card py-1.5 pr-1.5 pl-3 text-sm shadow-lg"
    >
      <Magnet className="size-4 shrink-0 text-primary" />
      <span>
        Keep <span className="font-mono">{open.ref}</span> close to{' '}
        <span className="font-mono">{open.pin}</span>?
      </span>
      <Button
        size="sm"
        onClick={() => {
          setOffer(null)
          quietly(actions.updatePlacement(open.placement_id, { near: { pin: open.pin } }))
        }}
      >
        Keep close
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setOffer(null)}>
        Not now
      </Button>
    </div>
  )
}
