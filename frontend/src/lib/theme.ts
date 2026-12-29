// The app's look, chosen per browser: Automatic follows the device's light or dark
// setting (Graphite when dark), a named theme is always dark. The colours are in
// index.css, picked by the `dark` class and data-theme on <html>. index.html sets both
// before the first paint, so the page never flashes the wrong one.
import { useSyncExternalStore } from 'react'

export type Theme = 'auto' | 'graphite' | 'mask' | 'blueprint' | 'gold'

export const THEMES: { theme: Theme; label: string; hint: string }[] = [
  { theme: 'auto', label: 'Automatic', hint: 'Light or Graphite, as your device is set' },
  { theme: 'graphite', label: 'Graphite and copper', hint: 'Warm greys, copper accent' },
  { theme: 'mask', label: 'Solder mask', hint: 'Board green, brass accent' },
  { theme: 'blueprint', label: 'Blueprint', hint: 'Navy, light blue accent' },
  { theme: 'gold', label: 'Black and gold', hint: 'Near black, gold accent' },
]

/** Also read by index.html. */
const KEY = 'ohm.theme'

export const parseTheme = (stored: string | null): Theme =>
  THEMES.find((t) => t.theme === stored)?.theme ?? 'auto'

export const isDark = (theme: Theme, deviceDark: boolean) => theme !== 'auto' || deviceDark

function read(): Theme {
  try {
    return parseTheme(localStorage.getItem(KEY))
  } catch {
    return 'auto'
  }
}

const device = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()
let current = read()

function apply() {
  const root = document.documentElement
  root.classList.toggle('dark', isDark(current, device.matches))
  root.dataset.theme = current
  listeners.forEach((listener) => listener())
}

export function setTheme(theme: Theme) {
  current = theme
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    // Without storage it lasts until the page is reloaded.
  }
  apply()
}

/** Keeps <html> right as the device's setting, or the choice in another tab, changes. */
export function startTheme() {
  apply()
  device.addEventListener('change', apply)
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY && event.key !== null) return
    current = read()
    apply()
  })
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useTheme = () => useSyncExternalStore(subscribe, () => current)

/** 'dark' or 'light', for components that theme themselves (React Flow, toasts). */
export const useColorMode = () =>
  useSyncExternalStore(subscribe, () => (isDark(current, device.matches) ? 'dark' : 'light'))
