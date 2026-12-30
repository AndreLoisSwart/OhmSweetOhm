import { useGetAppInfo } from '@/api/generated/app-info/app-info'
import { isNewer, releaseLinks, setUpdatesEnabled, useUpdates } from '@/lib/updates'

/** Standalone only: the version, and the switch for the daily look for a newer one. */
export function UpdatesSetting() {
  const info = useGetAppInfo().data
  const { enabled, latest } = useUpdates()
  if (!info?.standalone) return null
  const links = latest && isNewer(latest, info.version) ? releaseLinks(latest) : null
  return (
    <section className="grid gap-3">
      <div>
        <h2 className="text-lg font-semibold">Updates</h2>
        <p className="text-sm text-muted-foreground">
          You have version {info.version}.{' '}
          {links && (
            <>
              Version {latest} is available:{' '}
              <a href={links.notes} target="_blank" rel="noreferrer" className="underline">
                what&apos;s new
              </a>
              ,{' '}
              <a href={links.zip} rel="noreferrer" className="underline">
                download
              </a>
              . Close the app, unpack the zip next to the old folder and start the new one. Your
              designs carry over.
            </>
          )}
        </p>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setUpdatesEnabled(e.target.checked)}
          className="mt-0.5 size-4 accent-primary"
        />
        <span>
          Tell me when there&apos;s a new version
          <span className="block text-xs text-muted-foreground">
            Asks GitHub at most once a day. Nothing about you or your designs is sent, but GitHub
            sees your internet address. For this browser only.
          </span>
        </span>
      </label>
    </section>
  )
}
