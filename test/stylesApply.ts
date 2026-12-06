// Test helper, not shipped: writes a styles diff's add rows into a copy of a Dragon County styles file, in one
// `draft` group. A snap row adds nothing: its value is drawn on a step the file already has. Shipping an apply step
// belongs to the owner's confirm (G6), so it lives here, only to prove the diff's rows build.
import type { StylesDiff } from '../src/styles/index.ts'

const TYPES = { size: 'dimension', space: 'dimension', radius: 'dimension', line: 'dimension', font: 'fontFamily', color: 'color' } as const

function colour(hex: string) {
  const [r, g, b, a] = [1, 3, 5, 7].map((i) => (hex.length > i ? parseInt(hex.slice(i, i + 2), 16) / 255 : undefined))
  return {
    colorSpace: 'srgb',
    components: [r!, g!, b!].map((x) => Math.round(x * 10000) / 10000),
    hex: hex.slice(0, 7),
    ...(a === undefined ? {} : { alpha: Math.round(a * 100) / 100 }),
  }
}

/** A copy of `file` with the diff's add rows in a new fixed `draft` group. Each token's key is its step with a dash
 *  (`space.1` is `space-1`), since Dragon County names a CSS value by its key alone. */
export function applyDiff(file: Record<string, any>, diff: StylesDiff): Record<string, any> {
  if (diff) return structuredClone(file)
  const keys = new Set<string>()
  const walk = (node: Record<string, any>) => {
    for (const [k, v] of Object.entries(node)) {
      if (k.startsWith('$') || typeof v !== 'object' || v === null) continue
      if ('$value' in v) keys.add(k)
      else walk(v)
    }
  }
  walk(file)
  if ('draft' in file) throw new Error('the styles file already has a draft group')
  const draft: Record<string, any> = {
    $description: 'Drafted by design-rules read from the drawings.',
    $extensions: { dc: { slot: 'fixed' } },
  }
  for (const row of diff.rows) {
    if (row.action !== 'add') continue
    const group = row.step.split('.')[0] as keyof typeof TYPES
    const key = row.step.replace('.', '-')
    if (keys.has(key)) throw new Error(`the styles file already has a value named ${key}`)
    const $value = TYPES[group] === 'dimension' ? { value: row.value, unit: 'px' } : group === 'font' ? [row.value] : colour(String(row.value))
    draft[key] = { $type: TYPES[group], $value }
  }
  return { ...structuredClone(file), draft }
}
