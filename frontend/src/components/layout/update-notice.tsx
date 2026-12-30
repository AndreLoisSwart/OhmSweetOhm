import { X } from 'lucide-react'
import { useEffect } from 'react'
import { useGetAppInfo } from '@/api/generated/app-info/app-info'
import { Button } from '@/components/ui/button'
import { checkForUpdate, hideUpdate, isNewer, releaseLinks, useUpdates } from '@/lib/updates'

/** Standalone only: a line at the top when a newer release is out. HA shows its own. */
export function UpdateNotice() {
  const info = useGetAppInfo().data
  const { enabled, latest, hidden } = useUpdates()
  const standalone = info?.standalone ?? false

  useEffect(() => {
    if (standalone && enabled) void checkForUpdate()
  }, [standalone, enabled])

  if (!standalone || !enabled || !latest || latest === hidden) return null
  if (!isNewer(latest, info!.version)) return null
  const links = releaseLinks(latest)
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b bg-primary/10 px-4 py-1.5 text-sm"
    >
      <span className="font-medium">Version {latest} is available</span>
      <a href={links.notes} target="_blank" rel="noreferrer" className="underline">
        What&apos;s new
      </a>
      <a href={links.zip} rel="noreferrer" className="underline">
        Download
      </a>
      <Button
        variant="ghost"
        size="icon-sm"
        className="ml-auto"
        onClick={() => hideUpdate(latest)}
        aria-label={`Hide until the release after ${latest}`}
        title="Hide until the next release"
      >
        <X />
      </Button>
    </div>
  )
}
