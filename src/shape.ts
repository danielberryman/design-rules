// shape: the measured boxes of a page's named parts, and the geometry both sides of match read them with. Kept apart
// from match.ts so derive (and its entry) loads no Playwright.
import { TOL, type Rect } from './relations.ts'
import type { Measurement } from './styles/index.ts'

/** Each part's shown boxes in page order (document coordinates), and how many of its elements are not shown. With
 *  styles asked for, every style value the shown elements use, from the same measuring pass. */
export interface Shape {
  parts: Record<string, { boxes: Rect[]; hidden: number }>
  styles?: Omit<Measurement, 'drawing'>[]
}

export type Place = 'inside' | 'around' | 'same' | 'above' | 'below' | 'left of' | 'right of' | 'overlaps'
export type Cmp = '<' | '=' | '>'

export const cmp = (a: number, b: number): Cmp => (Math.abs(a - b) <= TOL ? '=' : a < b ? '<' : '>')
export const within = (a: Rect, b: Rect) =>
  a.left >= b.left - TOL && a.right <= b.right + TOL && a.top >= b.top - TOL && a.bottom <= b.bottom + TOL
export const width = (r: Rect) => r.right - r.left

/** Where a sits against b. Inside before stacked, stacked before side by side. */
export function placeOf(a: Rect, b: Rect): Place {
  const ab = within(a, b)
  const ba = within(b, a)
  if (ab && ba) return 'same'
  if (ab) return 'inside'
  if (ba) return 'around'
  if (a.bottom <= b.top + TOL) return 'above'
  if (a.top >= b.bottom - TOL) return 'below'
  if (a.right <= b.left + TOL) return 'left of'
  if (a.left >= b.right - TOL) return 'right of'
  return 'overlaps'
}

export const sideWord = (c: Cmp) => (c === '=' ? 'middle' : c === '<' ? 'left' : 'right')

/** A holder's paddings: from its own box to the union of the boxes of the parts it holds. */
export function pads(holder: Rect, kids: readonly Rect[]) {
  const top = Math.min(...kids.map((k) => k.top)) - holder.top
  const left = Math.min(...kids.map((k) => k.left)) - holder.left
  const right = holder.right - Math.max(...kids.map((k) => k.right))
  const bottom = holder.bottom - Math.max(...kids.map((k) => k.bottom))
  return { top, left, right, bottom }
}
