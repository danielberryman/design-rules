// styles: the draft of an app's styles file, from the values its drawings use. The read pass (match.ts) measures each
// drawing once and hands over plain measurements; this module turns them into steps, names the steps, and lists what
// the app's styles file (W3C design tokens) does not have yet. One call: draftStyles.
export type Group = 'size' | 'space' | 'radius' | 'line' | 'font' | 'color'
/** Where a colour was drawn: the page's own background, another element's background, text, or a border. */
export type ColourUse = 'page' | 'fill' | 'text' | 'border'

/** One use of one value in one drawing. Numbers are px; a font is its first family; a colour is #rrggbb[aa]. */
export interface Measurement {
  group: Group
  value: number | string
  use?: ColourUse
  drawing: string
}

/** add: a new step, at `value`, with the other drawn values that snap to it in `also`. snap: a drawn value that is
 *  not in the styles file and snaps to the file's step `step`. */
export interface Row {
  action: 'add' | 'snap'
  step: string
  value: number | string
  also?: number[]
  drawings: string[]
  uses: number
}

export const DIFF_FORMAT = 'design-rules/styles-diff@1'

export interface StylesDiff {
  format: typeof DIFF_FORMAT
  rows: Row[]
}

const NUMERIC = ['size', 'space', 'radius', 'line'] as const
const SLOTS = ['bg', 'surface', 'text', 'text-muted', 'accent', 'border', 'danger', 'success'] as const

/** The styles diff for these measurements against the app's styles file (a W3C tokens object), or against nothing. A
 *  value the file already has gives no row. The same measurements in any order give the same diff. */
export function draftStyles(measured: readonly Measurement[], existing?: unknown): StylesDiff {
  const have = known(existing)
  const rows: Row[] = []
  for (const group of NUMERIC) rows.push(...steps(group, tally(measured, group), have.numbers))
  rows.push(...fonts(tally(measured, 'font'), have.fonts))
  rows.push(...colours(measured, have.colours))
  return { format: DIFF_FORMAT, rows }
}

interface Tally {
  uses: number
  drawings: Set<string>
  by: Partial<Record<ColourUse, number>>
}

function tally(measured: readonly Measurement[], group: Group): Map<number | string, Tally> {
  const out = new Map<number | string, Tally>()
  for (const m of measured) {
    if (m.group !== group) continue
    const v = typeof m.value === 'number' ? Math.round(m.value * 100) / 100 : group === 'color' ? m.value.toLowerCase() : m.value
    const t = out.get(v) ?? { uses: 0, drawings: new Set(), by: {} }
    t.uses++
    t.drawings.add(m.drawing)
    if (m.use) t.by[m.use] = (t.by[m.use] ?? 0) + 1
    out.set(v, t)
  }
  return out
}

const sorted = (s: Set<string>) => [...s].sort()
const tol = (step: number) => Math.max(1, 0.06 * Math.abs(step))

// Values go most-used first (then smallest), so a new step is always at the most-used value of its group and never moves.
function steps(group: Group, seen: Map<number | string, Tally>, have: readonly { step: string; value: number }[]): Row[] {
  const order = ([...seen] as [number, Tally][]).sort((a, b) => b[1].uses - a[1].uses || a[0] - b[0])
  const fresh: { value: number; members: [number, Tally][] }[] = []
  const rows: Row[] = []
  for (const [v, t] of order) {
    const near = [
      ...have.map((h) => ({ value: h.value, known: h.step, at: undefined as (typeof fresh)[number] | undefined })),
      ...fresh.map((f) => ({ value: f.value, known: undefined, at: f })),
    ]
      .filter((c) => Math.abs(v - c.value) <= tol(c.value))
      .sort((a, b) => Math.abs(v - a.value) - Math.abs(v - b.value) || (a.known ? 0 : 1) - (b.known ? 0 : 1) || a.value - b.value)[0]
    if (!near) fresh.push({ value: v, members: [[v, t]] })
    else if (near.at) near.at.members.push([v, t])
    else if (Math.abs(v - near.value) >= 0.005) rows.push({ action: 'snap', step: near.known!, value: v, drawings: sorted(t.drawings), uses: t.uses })
  }
  fresh.sort((a, b) => a.value - b.value)
  fresh.forEach((f, i) => {
    const also = f.members.map(([v]) => v).filter((v) => v !== f.value).sort((a, b) => a - b)
    const drawings = new Set(f.members.flatMap(([, t]) => [...t.drawings]))
    const uses = f.members.reduce((n, [, t]) => n + t.uses, 0)
    rows.push({ action: 'add', step: `${group}.${i + 1}`, value: f.value, ...(also.length ? { also } : {}), drawings: sorted(drawings), uses })
  })
  return rows.sort((a, b) => (a.value as number) - (b.value as number) || (a.action === 'snap' ? -1 : 1))
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

function fonts(seen: Map<number | string, Tally>, have: Set<string>): Row[] {
  return [...seen]
    .filter(([f]) => !have.has(String(f).toLowerCase()))
    .map(([f, t]): Row => ({ action: 'add', step: `font.${slug(String(f))}`, value: f, drawings: sorted(t.drawings), uses: t.uses }))
    .sort((a, b) => a.step.localeCompare(b.step))
}

/** Hue in degrees, and HSL saturation and lightness in 0..1, of #rrggbb[aa]. */
function hsl(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  const h = d === 0 ? 0 : max === r ? (((g - b) / d) % 6) * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60
  return { h: (h + 360) % 360, s, l }
}

// Slots are filled in this order, each by the most-used colour (then the lowest hex) that fits and has no slot yet:
// bg the page's background; text the text; surface a fill, greys first; border a border; text-muted a grey text;
// danger a red, success a green; accent any other strong colour. Every other colour is extra-<n>, most-used first.
function colours(measured: readonly Measurement[], have: Set<string>): Row[] {
  const seen = tally(measured, 'color')
  const all = ([...seen] as [string, Tally][]).sort((a, b) => b[1].uses - a[1].uses || a[0].localeCompare(b[0]))
  const slot = new Map<string, string>()
  const strong = (c: string) => {
    const { s, l } = hsl(c)
    return s >= 0.3 && l >= 0.15 && l <= 0.85
  }
  const hue = (c: string, from: number, to: number) => strong(c) && (from < to ? hsl(c).h >= from && hsl(c).h < to : hsl(c).h >= from || hsl(c).h < to)
  const pick = (name: string, fits: (c: string, t: Tally) => boolean) => {
    const free = all.filter(([c]) => ![...slot.values()].includes(c))
    const found = free.filter(([c, t]) => fits(c, t)).sort((a, b) => b[1].uses - a[1].uses || a[0].localeCompare(b[0]))[0]
    if (found) slot.set(name, found[0])
  }
  const by = (use: ColourUse) => (_c: string, t: Tally) => (t.by[use] ?? 0) > 0
  pick('bg', by('page'))
  pick('text', by('text'))
  pick('surface', (c, t) => by('fill')(c, t) && hsl(c).s < 0.3)
  if (!slot.has('surface')) pick('surface', by('fill'))
  pick('border', by('border'))
  pick('text-muted', (c, t) => by('text')(c, t) && hsl(c).s < 0.3)
  pick('danger', (c) => hue(c, 340, 20))
  pick('success', (c) => hue(c, 80, 170))
  pick('accent', strong)
  let n = 0
  for (const [c] of all) if (![...slot.values()].includes(c)) slot.set(`extra-${++n}`, c)
  const rank = (s: string) => (SLOTS as readonly string[]).indexOf(s) + 1 || SLOTS.length + Number(s.slice(6))
  return [...slot]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .filter(([, c]) => !have.has(c))
    .map(([name, c]) => ({ action: 'add', step: `color.${name}`, value: c, drawings: sorted(seen.get(c)!.drawings), uses: seen.get(c)!.uses }))
}

interface Known {
  numbers: { step: string; value: number }[]
  fonts: Set<string>
  colours: Set<string>
}

const byte = (x: number) => Math.round(x).toString(16).padStart(2, '0')

// Reads every token of a W3C styles file (2025.10): px and rem dimensions (1 rem = 16 px), first font families, colours.
function known(file: unknown): Known {
  const out: Known = { numbers: [], fonts: new Set(), colours: new Set() }
  const walk = (node: Record<string, any>, at: string[], type?: string) => {
    for (const [k, v] of Object.entries(node)) {
      if (k.startsWith('$') || typeof v !== 'object' || v === null) continue
      const t = v.$type ?? type
      if (!('$value' in v)) {
        walk(v, [...at, k], t)
        continue
      }
      const x = v.$value
      const step = [...at, k].join('.')
      if (t === 'dimension' && typeof x === 'object' && (x.unit === 'px' || x.unit === 'rem'))
        out.numbers.push({ step, value: x.unit === 'rem' ? x.value * 16 : x.value })
      if (t === 'fontFamily') out.fonts.add(String(Array.isArray(x) ? x[0] : x).toLowerCase())
      if (t === 'color' && typeof x === 'object') {
        const hex = (x.hex ?? `#${x.components.map((c: number) => byte(c * 255)).join('')}`).toLowerCase()
        out.colours.add(x.alpha === undefined || x.alpha === 1 ? hex : hex + byte(x.alpha * 255))
      }
      if (t === 'color' && typeof x === 'string' && x.startsWith('#')) out.colours.add(x.toLowerCase())
    }
  }
  if (file && typeof file === 'object') walk(file as Record<string, any>, [])
  return out
}
