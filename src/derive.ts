// derive: the facts a drawing holds, as claims. The `./derive` entry: pure, so another process can call it without
// loading Playwright or the runner.
import { TOL, type Rect } from './relations.ts'
import type { Claim, ClaimsFile } from './claims.ts'
import { cmp, pads, placeOf, sideWord, width, within, type Cmp, type Shape } from './shape.ts'

export type { Shape } from './shape.ts'

export const BAND = 0.25
/** The drawing's side of an order fact: '=' when drawn equal (within TOL), '<' or '>' only when the difference is
 *  clear, else null (no fact). A drawn equal is on purpose; a small difference is the roughness of a drawing. */
const clear = (a: number, b: number, band: number): Cmp | null => {
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  if (hi - lo <= TOL) return '='
  return hi >= lo * (1 + band) ? (a < b ? '<' : '>') : null
}
const area = (r: Rect) => (r.right - r.left) * (r.bottom - r.top)

/** The part whose first box is the smallest that holds this part's first box: its holder. */
function holders(s: Shape, names: readonly string[]): Map<string, string | null> {
  const out = new Map<string, string | null>()
  for (const n of names) {
    const a = s.parts[n]?.boxes[0]
    let best: string | null = null
    if (a)
      for (const m of names) {
        const b = s.parts[m]?.boxes[0]
        if (m === n || !b || !within(a, b) || within(b, a)) continue
        if (best === null || area(b) < area(s.parts[best].boxes[0])) best = m
      }
    out.set(n, best)
  }
  return out
}

/** The drawing's side: left or right only when the part's middle is clearly nearer one edge of its holder (its
 *  distances to the two edges differ clearly); else no fact. Measured from the middle, not the gaps, so a wide part with
 *  a small margin on one side (8 px against 0) says nothing. On the page the same distances differ by the gaps. */
const drawnSide = (a: Rect, b: Rect, band: number) => {
  const mid = (a.left + a.right) / 2
  const c = clear(mid - b.left, b.right - mid, band)
  return c && sideWord(c)
}

const PAD_PAIRS = [
  ['top', 'left'],
  ['left', 'right'],
  ['top', 'bottom'],
] as const

const SOURCE = { reader: 'design-rules read', by: 'code' } as const
const round = (x: number) => Math.round(x * 100) / 100

/** Every fact the drawing holds, as claims (design-rules/claims@1.0), in the order judge checks them: a holder's place
 *  before the parts it holds. Each shown part's drawn width is a one-part width claim with a number; judge never
 *  checks it, a part check sizes the page by it. No marks: the table decides. */
export function derive(drawing: Shape, opts: { where: Claim['where']; band?: number }): ClaimsFile {
  const band = opts.band ?? BAND
  const claims: Claim[] = []
  const add = (kind: Claim['kind'], parts: string[], value: Claim['value']) =>
    claims.push({ kind, parts, value, where: { ...opts.where }, source: { ...SOURCE } })
  const count = (n: string) => drawing.parts[n]?.boxes.length ?? 0
  const first = (n: string) => drawing.parts[n]?.boxes[0]

  // Names in the drawing's reading order (top, then left); a part the drawing does not show goes last.
  const names = Object.keys(drawing.parts).sort((a, b) => {
    const ra = first(a)
    const rb = first(b)
    if (!ra || !rb) return ra ? -1 : rb ? 1 : a.localeCompare(b)
    return ra.top - rb.top || ra.left - rb.left || a.localeCompare(b)
  })
  for (const n of names) {
    const d = count(n)
    add('shown', [n], d > 0 ? 'shown' : (drawing.parts[n]?.hidden ?? 0) > 0 ? 'hidden' : 'not there')
    if (d > 0) add('count', [n], d)
  }

  const shownNames = names.filter((n) => count(n) > 0)
  const held = holders(drawing, shownNames)
  const depth = (n: string): number => (held.get(n) ? 1 + depth(held.get(n)!) : 0)
  for (const sub of [...shownNames].sort((x, y) => depth(x) - depth(y))) {
    const obj = held.get(sub)
    if (!obj) continue
    const want = placeOf(first(sub)!, first(obj)!)
    if (want === 'overlaps') continue
    add('place', [sub, obj], want)
    const ds = want === 'inside' && drawnSide(first(sub)!, first(obj)!, band)
    if (ds) add('side', [sub, obj], ds)
  }
  for (let i = 0; i < shownNames.length; i++) {
    for (let j = 0; j < i; j++) {
      const sub = shownNames[i]
      const obj = shownNames[j]
      if (held.get(sub) !== held.get(obj)) continue
      const da = first(sub)!
      const db = first(obj)!
      const want = placeOf(da, db)
      if (want === 'overlaps') continue
      add('place', [sub, obj], want)
      if ((want === 'above' || want === 'below') && cmp(da.left, db.left) === '=') add('edge', [sub, obj], 'left')
      const dw = (want === 'left of' || want === 'right of') && clear(width(da), width(db), band)
      if (dw) add('width', [sub, obj], dw)
    }
  }
  for (const h of shownNames) {
    const kids = shownNames.filter((n) => held.get(n) === h)
    const dh = first(h)!
    const inside = kids.flatMap((k) => drawing.parts[k].boxes.filter((r) => within(r, dh)))
    if (inside.length === 0) continue
    const dp = pads(dh, inside)
    const pairs = PAD_PAIRS.flatMap(([x, y]) => {
      const c = clear(dp[x], dp[y], band)
      return c ? [`${x} ${c} ${y}`] : []
    })
    if (pairs.length) add('pad', [h, ...kids], pairs.join(', '))
  }
  for (const n of shownNames) add('width', [n], round(width(first(n)!)))
  return { claims }
}
