// The pin editor's working copy: plain data, so the rules can be tested without React.
import type { PinFlag, PinIn, PinKind, PinOut, PinSide } from '@/api/generated/model'
import { PIN_SIDES } from '@/features/parts/labels'

export interface DraftPin {
  /** Stable React key; new pins have no id until saved. */
  key: string
  id?: number
  name: string
  kind: PinKind
  functions: PinKind[]
  voltage: number | null
  flags: PinFlag[]
  side: PinSide
  /** Order within its side; kept current by withPositions. */
  position: number
  wokwi_name: string | null
  /** Pins of the part with the same tie are joined inside it. */
  tie: string | null
  /** What firmware calls the pin, where defaultCodeName gets it wrong. */
  code_name: string | null
}

let counter = 0
const newKey = () => `new-${++counter}`

/** Pins grouped by side (left, right, top, bottom), each in header order. */
export function sortBySide<P extends { side: PinSide; position: number }>(pins: P[]): P[] {
  return [...pins].sort(
    (a, b) => PIN_SIDES.indexOf(a.side) - PIN_SIDES.indexOf(b.side) || a.position - b.position,
  )
}

/** Renumbers positions per side from the list order, and groups the list by side. */
export function withPositions(pins: DraftPin[]): DraftPin[] {
  const next: Partial<Record<PinSide, number>> = {}
  const ordered = [...pins].sort((a, b) => PIN_SIDES.indexOf(a.side) - PIN_SIDES.indexOf(b.side))
  return ordered.map((p) => {
    const position = next[p.side] ?? 0
    next[p.side] = position + 1
    return p.position === position ? p : { ...p, position }
  })
}

export function fromPins(pins: PinOut[]): DraftPin[] {
  return sortBySide(pins).map((p) => ({
    key: `pin-${p.id}`,
    id: p.id,
    name: p.name,
    kind: p.kind,
    functions: [...p.functions],
    voltage: p.voltage,
    flags: [...p.flags],
    side: p.side,
    position: p.position,
    wokwi_name: p.wokwi_name,
    tie: p.tie,
    code_name: p.code_name,
  }))
}

/** What the API takes: the whole list, each side in order. */
export function toPinsIn(pins: DraftPin[]): PinIn[] {
  return sortBySide(pins).map(
    ({ id, name, kind, functions, voltage, flags, side, wokwi_name, tie, code_name }) => ({
      ...(id !== undefined && { id }),
      name: name.trim(),
      kind,
      functions,
      voltage,
      flags,
      side,
      wokwi_name: wokwi_name?.trim() || null,
      tie: tie?.trim() || null,
      code_name: code_name?.trim() || null,
    }),
  )
}

const REPEAT = 'Name used twice: number repeats, e.g. GND2'

export interface PinError {
  /** The field to mark. */
  field: 'name' | 'voltage' | 'code_name'
  message: string
}

export const MAX_DC_V = 60
export const MAX_AC_V = 250

function voltageError({ kind, voltage }: DraftPin): string | null {
  if (voltage === null) return null
  if (!(voltage > 0)) return 'Voltage must be above 0'
  if (kind === 'ac') return voltage > MAX_AC_V ? `AC voltage: at most ${MAX_AC_V} V` : null
  return voltage > MAX_DC_V
    ? `At most ${MAX_DC_V} V. For mains or a transformer, choose the kind AC`
    : null
}

/** Problems that would make the server refuse the list, by pin key. */
export function pinErrors(pins: DraftPin[]): Map<string, PinError> {
  const errors = new Map<string, PinError>()
  const badName = (key: string, message: string) => errors.set(key, { field: 'name', message })
  const seen = new Map<string, string>()
  for (const pin of pins) {
    const name = pin.name.trim()
    const lower = name.toLowerCase()
    if (!name) badName(pin.key, 'Needs a name')
    else if (/[\s.]/.test(name)) badName(pin.key, 'No spaces or dots')
    else if (name.length > 40) badName(pin.key, 'At most 40 characters')
    else if (seen.has(lower)) {
      badName(pin.key, REPEAT)
      badName(seen.get(lower)!, REPEAT)
    } else seen.set(lower, pin.key)
    const voltage = voltageError(pin)
    if (voltage && !errors.has(pin.key)) errors.set(pin.key, { field: 'voltage', message: voltage })
    const code = pin.code_name?.trim()
    if (code && !/^[A-Za-z0-9_]{1,20}$/.test(code) && !errors.has(pin.key))
      errors.set(pin.key, {
        field: 'code_name',
        message: 'Code name: letters, digits or _ (up to 20)',
      })
  }
  return errors
}

const RULES: [RegExp, PinKind][] = [
  [/^(GND|VSS|AGND|DGND)\d*$/, 'ground'],
  [/^(3V3|3\.3V|5V|VCC|VDD|VIN|V\+|VBAT|VBUS)\d*$/, 'power_in'],
  [/^(AC\d*|AC_?[LN]|[LN]_?AC|LIVE|NEUTRAL)$/, 'ac'],
  [/^SDA\d*$/, 'i2c_sda'],
  [/^SCL\d*$/, 'i2c_scl'],
  [/^(MOSI|SDI|DIN|COPI)\d*$/, 'spi_mosi'],
  [/^(MISO|SDO|DOUT|CIPO)\d*$/, 'spi_miso'],
  [/^(SCK|SCLK|CLK)\d*$/, 'spi_sck'],
  [/^(CS|SS|CE|NSS)\d*$/, 'spi_cs'],
  [/^(TX|TXD)\d*$/, 'uart_tx'],
  [/^(RX|RXD)\d*$/, 'uart_rx'],
  [/^(EN|CHIP_EN|ENABLE)$/, 'enable'],
  [/^(RST|RESET|NRST)$/, 'reset'],
  [/^NC\d*$/, 'nc'],
  [/^(A|ADC)\d+$/, 'analog'],
]

/** A first guess at a pin's kind from its name, for pins added in bulk. GPIO otherwise. */
export function guessKind(name: string): PinKind {
  const upper = name.trim().toUpperCase()
  return RULES.find(([pattern]) => pattern.test(upper))?.[1] ?? 'gpio'
}

/** Names from pasted text: one per line, or separated by commas or tabs. */
export function parseNames(text: string): string[] {
  return text
    .split(/[\n,\t]+/)
    .map((s) => s.trim().replace(/\s+/g, '_'))
    .filter(Boolean)
}

export function newPin(name: string, side: PinSide): DraftPin {
  return {
    key: newKey(),
    name,
    kind: guessKind(name),
    functions: [],
    voltage: null,
    flags: [],
    side,
    position: 0,
    wokwi_name: null,
    tie: null,
    code_name: null,
  }
}

/** What firmware calls a pin when its code name is empty: GPIO21 → 21, D2 → 2, A0 → A0.
 * The same rule as the server's (parts/models.py, default_code_name). */
export function defaultCodeName(name: string): string | null {
  const match = /^(GPIO|D|A)(\d+)$/i.exec(name.trim())
  if (!match) return null
  const n = String(Number(match[2]))
  return match[1].toUpperCase() === 'A' ? `A${n}` : n
}
