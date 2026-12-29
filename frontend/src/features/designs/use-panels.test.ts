import { expect, it } from 'vitest'
import { clampWidth } from './use-panels'

it('keeps each panel between its own narrowest and widest', () => {
  expect(clampWidth('library', 50)).toBe(200)
  expect(clampWidth('library', 900)).toBe(440)
  expect(clampWidth('inspector', 50)).toBe(240)
  expect(clampWidth('inspector', 900)).toBe(560)
  expect(clampWidth('inspector', 300.4)).toBe(300)
})
