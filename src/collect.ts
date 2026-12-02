// collect: measures a drawn page into Models for relations.ts. It runs inside the page (the runner sends it with
// Playwright's page.evaluate), so it imports nothing and every helper sits inside the one function.
import { check, RULES, type Model } from './relations.ts'
import type { Family } from './family.ts'

/** Where a project's component is on a page: CSS selectors. heading and row are found inside the box. */
export interface ComponentRoles {
  name: string
  box: string
  heading?: string
  row?: string
}

export interface Measured {
  /** "<component name> #<n>": the nth box of this component on the page, from 1. */
  where: string
  model: Model
}

export function collect(roles: ComponentRoles): Measured[] {
  type R = { top: number; left: number; bottom: number; right: number }
  const rect = (d: DOMRect): R => ({ top: d.top, left: d.left, bottom: d.bottom, right: d.right })
  const px = (v: string) => parseFloat(v) || 0
  /** Clipped to nothing, as a screen-reader-only part is: clip-path inset(50%), clip rect(0 0 0 0), or 1px with overflow hidden. */
  const clippedAway = (s: CSSStyleDeclaration, el: Element) => {
    if (/inset\(\s*50%/.test(s.clipPath) || /rect\(\s*0(px)?[ ,]+0(px)?[ ,]+0(px)?[ ,]+0(px)?\s*\)/.test(s.clip)) return true
    const r = el.getBoundingClientRect()
    return s.overflow !== 'visible' && (r.width <= 1 || r.height <= 1)
  }
  const shown = (el: Element) => {
    for (let e: Element | null = el; e; e = e.parentElement) {
      const s = getComputedStyle(e)
      if (e === el && (s.visibility === 'hidden' || Number(s.opacity) <= 0)) return false
      if (s.display === 'none' || clippedAway(s, e)) return false
    }
    return true
  }

  // A text box runs from the top of a capital to the baseline, as `text-box: trim-both cap alphabetic` draws it:
  // no half-leading and no font padding above the caps, so sizes compare the same in any font.
  const ctx = document.createElement('canvas').getContext('2d')!
  const metrics = new Map<string, { ascent: number; cap: number }>()
  function fontMetrics(s: CSSStyleDeclaration) {
    const font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
    let m = metrics.get(font)
    if (!m) {
      ctx.font = font
      const t = ctx.measureText('H')
      m = { ascent: t.fontBoundingBoxAscent, cap: t.actualBoundingBoxAscent }
      metrics.set(font, m)
    }
    return m
  }

  /** One rect per line of text under el, from cap top to baseline. */
  function textRects(el: Element): R[] {
    const out: R[] = []
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.textContent?.trim() || !n.parentElement || !shown(n.parentElement)) continue
      const { ascent, cap } = fontMetrics(getComputedStyle(n.parentElement))
      const range = document.createRange()
      range.selectNodeContents(n)
      for (const d of range.getClientRects()) {
        if (d.width <= 0 || d.height <= 0) continue
        const baseline = d.top + ascent
        out.push({ top: baseline - cap, left: d.left, bottom: baseline, right: d.right })
      }
    }
    // Rects on one line (spans side by side) join into one line rect.
    const lines: R[] = []
    for (const r of out.sort((a, b) => a.top - b.top || a.left - b.left)) {
      const same = lines.find((l) => Math.abs(l.top - r.top) < 2 || (r.top < l.bottom - 2 && r.bottom > l.top + 2))
      if (same) {
        same.top = Math.min(same.top, r.top)
        same.bottom = Math.max(same.bottom, r.bottom)
        same.left = Math.min(same.left, r.left)
        same.right = Math.max(same.right, r.right)
      } else lines.push({ ...r })
    }
    return lines
  }
  const union = (rs: R[]): R | null =>
    rs.length === 0
      ? null
      : {
          top: Math.min(...rs.map((r) => r.top)),
          left: Math.min(...rs.map((r) => r.left)),
          bottom: Math.max(...rs.map((r) => r.bottom)),
          right: Math.max(...rs.map((r) => r.right)),
        }
  const visibleFill = (s: CSSStyleDeclaration) => {
    const bg = s.backgroundColor
    const clear = bg === 'transparent' || /rgba?\(.*,\s*0\)$/.test(bg) || /\/\s*0\)$/.test(bg)
    const edge = ['Top', 'Right', 'Bottom', 'Left'].some((k) => px(s.getPropertyValue(`border-${k.toLowerCase()}-width`)) > 0 && s.getPropertyValue(`border-${k.toLowerCase()}-style`) !== 'none')
    return !clear || edge || s.backgroundImage !== 'none'
  }

  /** The nearest part between el and box that draws its own surface (a button, a chip), or null. */
  function surfacedPart(el: Element, box: Element): Element | null {
    let found: Element | null = null
    for (let e: Element | null = el; e && e !== box; e = e.parentElement) if (visibleFill(getComputedStyle(e))) found = e
    return found
  }
  /** The Box's content edges: lines of loose text, and the outer edge of each surfaced part that holds text. */
  function contentRects(box: Element): R[] {
    const loose: R[] = []
    const parts = new Set<Element>()
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.textContent?.trim() || !n.parentElement || !shown(n.parentElement)) continue
      const part = surfacedPart(n.parentElement, box)
      if (part) parts.add(part)
    }
    for (const r of textRects(box)) loose.push(r)
    const partRects = [...parts].map((p) => rect(p.getBoundingClientRect()))
    // A text line inside a part is covered by that part's rect.
    const inside = (r: R, p: R) => r.top >= p.top - 1 && r.bottom <= p.bottom + 1 && r.left >= p.left - 1 && r.right <= p.right + 1
    return [...loose.filter((r) => !partRects.some((p) => inside(r, p))), ...partRects]
  }

  // A Box is a drawn surface: one with no fill, border or image has no edges to balance.
  const boxes = [...document.querySelectorAll<HTMLElement>(roles.box)].filter((b) => shown(b) && visibleFill(getComputedStyle(b)))
  return boxes.map((box, i) => {
    const s = getComputedStyle(box)
    const outer = rect(box.getBoundingClientRect())
    const inner = {
      top: outer.top + px(s.borderTopWidth),
      left: outer.left + px(s.borderLeftWidth),
      bottom: outer.bottom - px(s.borderBottomWidth),
      right: outer.right - px(s.borderRightWidth),
    }
    const headingEl = roles.heading ? box.querySelector(roles.heading) : null
    const heading = headingEl && shown(headingEl) ? union(textRects(headingEl)) : null
    const rows = roles.row
      ? [...box.querySelectorAll(roles.row)].filter(shown).flatMap((el) => {
          const lines = textRects(el)
          const text = union(lines)
          const trimmed = getComputedStyle(el).getPropertyValue('text-box-trim') || 'none'
          return text ? [{ rect: rect(el.getBoundingClientRect()), text, lines: lines.length, trimmed: trimmed !== 'none' }] : []
        })
      : []
    const rounded = [...box.querySelectorAll<HTMLElement>('*')].flatMap((el) => {
      const es = getComputedStyle(el)
      const radius = px(es.borderTopLeftRadius)
      if (radius <= 0 || !shown(el) || !visibleFill(es)) return []
      const cls = typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/)[0]}` : ''
      return [{ name: `${el.tagName.toLowerCase()}${cls}`, rect: rect(el.getBoundingClientRect()), radius }]
    })
    const model: Model = {
      box: { outer, inner, radius: px(s.borderTopLeftRadius), padLeft: px(s.paddingLeft), padRight: px(s.paddingRight) },
      heading,
      rows,
      texts: contentRects(box),
      rounded,
    }
    return { where: `${roles.name} #${i + 1}`, model }
  })
}

/** The component rules: each box the roles find, measured in the page and checked against the relation rules. */
export const componentRules: Family<ComponentRoles[]> = {
  key: 'components',
  ids: RULES.map((r) => r.id),
  async check(page, list) {
    const out = []
    for (const roles of list) for (const m of await page.evaluate(collect, roles)) out.push({ where: m.where, box: true, findings: check(m.model) })
    return out
  },
}
