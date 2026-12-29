import { appendFileSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

/** Where the licences of other people's code in the build go, inside dist. */
export const LICENSES_FILE = 'third-party-licenses.md'

// Vite lists the packages whose scripts it bundles. These come in through
// src/index.css, which it doesn't look at.
const STYLES = ['@fontsource-variable/geist', 'shadcn', 'tailwindcss', 'tw-animate-css']

/** Adds the packages Vite leaves out to its own list (build.license). */
export function licensesOfStyles(): Plugin {
  let out = ''
  return {
    name: 'licenses-of-styles',
    apply: 'build',
    configResolved(config) {
      out = path.resolve(config.root, config.build.outDir, LICENSES_FILE)
    },
    closeBundle: {
      order: 'post',
      handler() {
        const sections = STYLES.map((name) => {
          const folder = path.join(import.meta.dirname, 'node_modules', name)
          const info = JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8'))
          const file = readdirSync(folder).find((f) => /^licen[sc]e/i.test(f))
          if (!file) throw new Error(`${name} has no licence file`)
          const text = readFileSync(path.join(folder, file), 'utf8').trim()
          return `\n## ${name} - ${info.version} (${info.license})\n\n${text}\n`
        })
        appendFileSync(out, sections.join(''))
      },
    },
  }
}
