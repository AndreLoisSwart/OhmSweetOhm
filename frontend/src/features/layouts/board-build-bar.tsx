import { Ghost, ListOrdered, SkipBack, SkipForward, X } from 'lucide-react'
import { NativeSelect } from '@/components/native-select'
import { Button } from '@/components/ui/button'
import { Toggle } from '@/components/ui/toggle'
import { stepItems } from './board/build-steps'
import type { BoardBuild } from './use-board-build'

/**
 * Over the board while stepping through its build order: what to do, and the schematic's
 * bar (designs/build-order-bar.tsx) without numbering, as the server works the order out.
 */
export function BoardBuildBar({ build }: { build: BoardBuild }) {
  const pill =
    'pointer-events-auto flex h-12 w-max max-w-full items-center gap-2 rounded-full border bg-card px-1.5 text-sm whitespace-nowrap shadow-sm'
  const icon = <ListOrdered className="ml-1.5 size-4.5 shrink-0 text-primary" />
  const skip = 'size-9 rounded-full bg-muted hover:bg-accent [&_svg]:size-5'
  const exit = (
    <Button
      variant="ghost"
      size="sm"
      className="rounded-full"
      onClick={build.close}
      title="Esc or B"
      aria-label="Exit build order"
    >
      <X />
      <span className="@max-xl:hidden">Exit</span>
    </Button>
  )

  if (!build.current)
    return (
      <div className={pill}>
        {icon}
        <span>Nothing on the board yet.</span>
        {exit}
      </div>
    )

  const { current, index, steps } = build
  const items = stepItems(current).join(', ')
  return (
    <div className="flex max-w-full flex-col items-center gap-1.5">
      <p className="max-w-lg rounded-md bg-card/90 px-2 py-1 text-center text-xs text-muted-foreground shadow-sm">
        {current.todo}
      </p>
      <div
        className={`${pill} @max-sm:h-auto @max-sm:w-[calc(100cqw-1rem)] @max-sm:flex-wrap @max-sm:justify-center @max-sm:rounded-3xl @max-sm:py-1.5`}
      >
        <span className="@max-sm:hidden">{icon}</span>
        <div className="flex items-center gap-2 @max-sm:basis-full @max-sm:justify-center">
          <Button
            variant="ghost"
            size="icon"
            className={skip}
            aria-label="Previous step"
            title="Previous step (←)"
            disabled={index === 0}
            onClick={build.prev}
          >
            <SkipBack />
          </Button>
          {/* Fixed widths, so the skip buttons stay under the cursor from step to step. */}
          <NativeSelect
            value={current.number}
            aria-label={`Step ${index + 1} of ${steps.length}`}
            className="h-8 w-56 text-sm font-medium @max-md:w-44"
            onChange={(e) => build.goTo(Number(e.target.value))}
          >
            {steps.map((s) => (
              <option key={s.number} value={s.number}>
                {s.number}/{steps.length} {s.title}
                {s.kind === 'plug_in' ? `: ${[...s.parts, ...s.connectors].join(', ')}` : ''}
              </option>
            ))}
          </NativeSelect>
          <Button
            variant="ghost"
            size="icon"
            className={skip}
            aria-label="Next step"
            title="Next step (→)"
            disabled={index === steps.length - 1}
            onClick={build.next}
          >
            <SkipForward />
          </Button>
        </div>
        <span
          className="w-40 truncate font-mono text-[13px] text-muted-foreground @max-3xl:hidden"
          title={items}
        >
          {items}
        </span>
        <Toggle
          className="rounded-full"
          pressed={build.ghost}
          onPressedChange={build.setGhost}
          aria-label="Ghost later steps"
          title="Ghost later steps instead of hiding them"
        >
          <Ghost />
        </Toggle>
        {exit}
      </div>
    </div>
  )
}
