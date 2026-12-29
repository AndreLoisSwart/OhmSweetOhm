import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The module reads the device's setting and storage as it loads, so each test gets its own.
let deviceDark = false
const stored = new Map<string, string>()
const classes = new Set<string>()
const root = {
  dataset: {} as Record<string, string>,
  classList: {
    toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
  },
}

beforeEach(() => {
  vi.resetModules()
  stored.clear()
  classes.clear()
  const matchMedia = () => ({ matches: deviceDark, addEventListener: () => {} })
  vi.stubGlobal('window', { matchMedia, addEventListener: () => {} })
  vi.stubGlobal('document', { documentElement: root })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('theme', () => {
  it('follows the device until a theme is picked', async () => {
    for (deviceDark of [true, false]) {
      vi.resetModules()
      const { startTheme } = await import('./theme')
      startTheme()
      expect(classes.has('dark')).toBe(deviceDark)
      expect(root.dataset.theme).toBe('auto')
    }
  })

  it('is dark with a named theme on a light device, and remembers it', async () => {
    deviceDark = false
    const { setTheme } = await import('./theme')
    setTheme('gold')
    expect(classes.has('dark')).toBe(true)
    expect(root.dataset.theme).toBe('gold')
    expect(stored.get('ohm.theme')).toBe('gold')
    setTheme('auto')
    expect(classes.has('dark')).toBe(false)
  })

  it('falls back to automatic for a theme it does not know', async () => {
    const { parseTheme } = await import('./theme')
    expect(parseTheme('neon')).toBe('auto')
    expect(parseTheme(null)).toBe('auto')
    expect(parseTheme('mask')).toBe('mask')
  })
})
