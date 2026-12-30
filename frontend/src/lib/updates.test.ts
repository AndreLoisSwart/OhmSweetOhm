import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The module reads storage as it loads, so each test gets its own.
const stored = new Map<string, string>()
const ask = vi.fn()
const DAY = 24 * 60 * 60 * 1000
const NOW = 1_800_000_000_000
const saved = () => JSON.parse(stored.get('ohm.updates') ?? '{}')

beforeEach(() => {
  vi.resetModules()
  stored.clear()
  ask.mockReset()
  ask.mockResolvedValue({ ok: true, json: async () => ({ tag_name: 'v0.7.0' }) })
  vi.stubGlobal('fetch', ask)
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('updates', () => {
  it('compares versions by number', async () => {
    const { isNewer } = await import('./updates')
    expect(isNewer('0.10.0', '0.9.9')).toBe(true)
    expect(isNewer('1.0.0', '0.9.9')).toBe(true)
    expect(isNewer('0.6.1', '0.6.1')).toBe(false)
    expect(isNewer('0.5.9', '0.6.0')).toBe(false)
    expect(isNewer('0.7.0', 'unknown')).toBe(false)
  })

  it('takes only plain version tags', async () => {
    const { releaseVersion } = await import('./updates')
    expect(releaseVersion({ tag_name: 'v0.7.0' })).toBe('0.7.0')
    for (const answer of [null, {}, { tag_name: '0.7.0' }, { tag_name: 'v1/../../evil' }])
      expect(releaseVersion(answer)).toBeNull()
  })

  it('asks at most once a day', async () => {
    const { checkForUpdate } = await import('./updates')
    await checkForUpdate(NOW)
    expect(saved()).toMatchObject({ checkedAt: NOW, latest: '0.7.0' })
    await checkForUpdate(NOW + DAY - 1)
    expect(ask).toHaveBeenCalledTimes(1)
    await checkForUpdate(NOW + DAY)
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('stays quiet when offline, keeps what it knew and waits a day', async () => {
    const { checkForUpdate } = await import('./updates')
    await checkForUpdate(NOW)
    ask.mockRejectedValue(new TypeError('Failed to fetch'))
    await checkForUpdate(NOW + DAY)
    await checkForUpdate(NOW + DAY + 1)
    expect(ask).toHaveBeenCalledTimes(2)
    expect(saved().latest).toBe('0.7.0')
  })

  it('asks nothing when switched off', async () => {
    const { checkForUpdate, setUpdatesEnabled } = await import('./updates')
    setUpdatesEnabled(false)
    await checkForUpdate(NOW)
    expect(ask).not.toHaveBeenCalled()
  })

  it('sends no cookies and no page address', async () => {
    const { checkForUpdate } = await import('./updates')
    await checkForUpdate(NOW)
    expect(ask.mock.calls[0][1]).toMatchObject({
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
  })

  it('survives damaged storage', async () => {
    stored.set('ohm.updates', '{oops')
    const { checkForUpdate } = await import('./updates')
    await checkForUpdate(NOW)
    expect(saved().latest).toBe('0.7.0')
  })
})
