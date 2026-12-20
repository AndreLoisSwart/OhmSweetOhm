import { useQueryClient } from '@tanstack/react-query'
import { Archive, ArchiveRestore } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { quietly } from './use-design-actions'

/**
 * Archive or bring back a design or layout: hidden from its list, nothing lost. The safe
 * way to put one away, and the only one Claude has (no deletes through MCP).
 */
export function ArchiveToggle({
  archived,
  what,
  listKey,
  onToggle,
}: {
  archived: boolean
  what: 'design' | 'layout'
  /** The list it's hidden from or shown in again, refetched after the change. */
  listKey: readonly unknown[]
  onToggle: (archived: boolean) => Promise<unknown>
}) {
  const queryClient = useQueryClient()
  const toggle = () =>
    quietly(onToggle(!archived).then(() => queryClient.invalidateQueries({ queryKey: listKey })))
  return (
    <div className="grid justify-items-start gap-1">
      {archived && (
        <p className="text-xs text-muted-foreground">
          Archived: hidden from the {what === 'design' ? 'designs list' : 'layouts menu'}.
        </p>
      )}
      <Button variant="ghost" size="sm" onClick={toggle}>
        {archived ? <ArchiveRestore /> : <Archive />}
        {archived ? `Unarchive ${what}` : `Archive ${what}`}
      </Button>
    </div>
  )
}
