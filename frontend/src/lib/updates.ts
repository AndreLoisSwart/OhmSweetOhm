// Tells users of the standalone version about a newer release (docs/standalone.md, Update
// notice). The browser asks GitHub itself, at most once a day, so it goes through whatever
// proxy the PC uses. Nothing about the user or the app is sent. The choice, the last answer
// and a hidden notice are kept in this browser.
import { useSyncExternalStore } from 'react'

const REPO = 'AndreLoisSwart/OhmSweetOhm'
const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`
const RELEASES = `https://github.com/${REPO}/releases`
const DAY_MS = 24 * 60 * 60 * 1000
const KEY = 'ohm.updates'

export interface Updates {
  enabled: boolean
  /** When GitHub was last asked, answered or not (ms). */
  checkedAt: number | null
  /** The newest release GitHub told of, e.g. 0.7.0. */
  latest: string | null
  /** The version whose notice was hidden. */
  hidden: string | null
}

const START: Updates = { enabled: true, checkedAt: null, latest: null, hidden: null }
const VERSION = /^\d+\.\d+\.\d+$/

/** Whether version a is newer than b. False when either isn't a plain x.y.z. */
export function isNewer(a: string, b: string): boolean {
  if (!VERSION.test(a) || !VERSION.test(b)) return false
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  const i = x.findIndex((n, at) => n !== y[at])
  return i >= 0 && x[i] > y[i]
}

/** Addresses built from the version, never taken from the answer. */
export const releaseLinks = (version: string) => ({
  notes: `${RELEASES}/tag/v${version}`,
  zip: `${RELEASES}/download/v${version}/OhmSweetOhm-v${version}.zip`,
})

/** The version of a release from GitHub's answer; null if it isn't one of ours. */
export function releaseVersion(answer: unknown): string | null {
  const tag = (answer as { tag_name?: unknown } | null)?.tag_name
  if (typeof tag !== 'string' || !tag.startsWith('v')) return null
  return VERSION.test(tag.slice(1)) ? tag.slice(1) : null
}

function read(): Updates {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Updates> | null
    const version = (v: unknown) => (typeof v === 'string' && VERSION.test(v) ? v : null)
    return {
      enabled: s?.enabled !== false,
      checkedAt: typeof s?.checkedAt === 'number' ? s.checkedAt : null,
      latest: version(s?.latest),
      hidden: version(s?.hidden),
    }
  } catch {
    return START
  }
}

const listeners = new Set<() => void>()
let current = read()

function change(next: Partial<Updates>) {
  current = { ...current, ...next }
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    // Without storage it lasts until the page is reloaded.
  }
  listeners.forEach((listener) => listener())
}

export const setUpdatesEnabled = (enabled: boolean) => change({ enabled })
export const hideUpdate = (version: string) => change({ hidden: version })

/** Asks GitHub for the latest release, unless switched off or asked within a day. */
export async function checkForUpdate(now = Date.now()): Promise<void> {
  current = read() // Another tab may have asked, or switched it off.
  const { enabled, checkedAt } = current
  // A time in the future means the clock was changed: ask again.
  if (!enabled || (checkedAt !== null && checkedAt <= now && now - checkedAt < DAY_MS)) return
  change({ checkedAt: now })
  try {
    const answer = await fetch(LATEST, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(10_000),
    })
    const latest = answer.ok ? releaseVersion(await answer.json()) : null
    if (latest) change({ latest })
  } catch {
    // Offline or blocked: say nothing, and ask again tomorrow.
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useUpdates = () => useSyncExternalStore(subscribe, () => current)
