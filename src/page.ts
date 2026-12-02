// page rules (owner 2026-12-01): rules that hold for the whole drawn page at a given width, not for one Box.
// Sources: docs/research/reports/Mobile widths and button labels.md (hub), rules B1, B2 and B5.
// collectPage runs inside the page (Playwright's page.evaluate), so it imports nothing and keeps every helper inside.
import { TOL, type Finding, type Rect } from './relations.ts'
import type { Family } from './family.ts'

/** Where a project's buttons are on a page: CSS selectors. */
export interface PageRoles {
  buttons: string
  /** The main button of a group; it goes on top when the group stacks. */
  primary?: string
  /** Text-only buttons (ghost, link): a column may keep them narrow. */
  quiet?: string
}

/** Every button, when the config gives no page roles. No primary and no quiet buttons: a project names those. */
export const PAGE_DEFAULTS: PageRoles = { buttons: 'button, [role=button], input[type=button], input[type=submit], input[type=reset]' }

export interface PageButton {
  name: string
  rect: Rect
  /** Lines of words the button draws (0 for an icon-only button). */
  lines: number
  primary: boolean
  quiet: boolean
}

export interface PageModel {
  /** The page's CSS width. */
  width: number
  /** The deepest parts drawn past the right edge of the page, with no part between them and the page to clip them. */
  past: { name: string; right: number }[]
  /** Buttons whose words a part (the button or one around it) cuts off, and by how much. */
  cuts: { name: string; by: number }[]
  /** Groups of two or more buttons with one parent; inner is the parent's content box. nav: the group is a nav, tab
   *  list, menu or toolbar, so only its words are checked (each button one line), not its shape. */
  groups: { name: string; inner: Rect; nav: boolean; buttons: PageButton[] }[]
}

export function collectPage(roles: PageRoles): PageModel {
  type R = { top: number; left: number; bottom: number; right: number }
  const px = (v: string) => parseFloat(v) || 0
  const nameOf = (el: Element) => {
    const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''
    return `${el.tagName.toLowerCase()}${cls}`
  }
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
  /** A part that clips or scrolls what is inside it (the page itself does not count). */
  const clips = (s: CSSStyleDeclaration) => s.overflowX !== 'visible' || s.overflowY !== 'visible'
  const root = document.documentElement
  const isPage = (e: Element) => e === root || e === document.body
  /** The padding box: where a part with overflow clips its content. */
  const clipBox = (el: Element): R => {
    const s = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    return { top: r.top + px(s.borderTopWidth), left: r.left + px(s.borderLeftWidth), bottom: r.bottom - px(s.borderBottomWidth), right: r.right - px(s.borderRightWidth) }
  }
  /** The text rects of the words under el; an ellipsis keeps the full words' width in Chromium, so a cut shows. */
  const wordRects = (el: Element): R[] => {
    const out: R[] = []
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.textContent?.trim() || !n.parentElement || !shown(n.parentElement)) continue
      const range = document.createRange()
      range.selectNodeContents(n)
      for (const d of range.getClientRects()) if (d.width > 0 && d.height > 0) out.push({ top: d.top, left: d.left, bottom: d.bottom, right: d.right })
    }
    return out
  }
  /** Lines: text rects that overlap in height share a line. */
  const lineCount = (rs: R[]) => {
    const lines: R[] = []
    for (const r of [...rs].sort((a, b) => a.top - b.top)) {
      const same = lines.find((l) => r.top < l.bottom - 2 && r.bottom > l.top + 2)
      if (same) {
        same.top = Math.min(same.top, r.top)
        same.bottom = Math.max(same.bottom, r.bottom)
      } else lines.push({ ...r })
    }
    return lines.length
  }

  const width = root.clientWidth

  // Past the page edge: shown parts whose right edge passes the page, with no clipping part on the way up.
  const pastEls = [...document.body.querySelectorAll('*')].filter((el) => {
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0 || r.right <= width + 1 || !shown(el)) return false
    for (let e = el.parentElement; e && !isPage(e); e = e.parentElement) if (clips(getComputedStyle(e))) return false
    return true
  })
  const pastSet = new Set(pastEls)
  const past = pastEls
    .filter((el) => ![...el.children].some((c) => pastSet.has(c)))
    .map((el) => ({ name: nameOf(el), right: el.getBoundingClientRect().right }))

  const buttons = [...document.querySelectorAll(roles.buttons)].filter(shown)
  const isPrimary = (el: Element) => !!roles.primary && el.matches(roles.primary)
  const isQuiet = (el: Element) => !!roles.quiet && el.matches(roles.quiet)
  // Buttons in a nav, tab list, menu or toolbar move around the page; they are not a group of actions, so their shape
  // is free (a row may wrap whole buttons). Their words still keep one line each.
  const NOT_GROUP = 'nav, [role=navigation], [role=tablist], [role=menu], [role=menubar], [role=toolbar], [role=listbox]'

  // Cut words: a clipping part, from the button up to the page, ends before the words do.
  const cuts: PageModel['cuts'] = []
  for (const b of buttons) {
    const words = wordRects(b)
    if (words.length === 0) continue
    let by = 0
    for (let e: Element | null = b; e && !isPage(e); e = e.parentElement) {
      if (!clips(getComputedStyle(e))) continue
      const c = clipBox(e)
      for (const w of words) by = Math.max(by, c.left - w.left, w.right - c.right, c.top - w.top, w.bottom - c.bottom)
    }
    if (by > 1) cuts.push({ name: nameOf(b), by })
  }

  // Groups: a parent with two or more buttons as its own children.
  const byParent = new Map<Element, Element[]>()
  for (const b of buttons) if (b.parentElement) byParent.set(b.parentElement, [...(byParent.get(b.parentElement) ?? []), b])
  const groups: PageModel['groups'] = []
  for (const [parent, bs] of byParent) {
    if (bs.length < 2) continue
    const s = getComputedStyle(parent)
    const c = clipBox(parent)
    const inner = { top: c.top + px(s.paddingTop), left: c.left + px(s.paddingLeft), bottom: c.bottom - px(s.paddingBottom), right: c.right - px(s.paddingRight) }
    groups.push({
      name: nameOf(parent),
      inner,
      nav: !!parent.closest(NOT_GROUP),
      buttons: bs.map((b) => {
        const r = b.getBoundingClientRect()
        return { name: nameOf(b), rect: { top: r.top, left: r.left, bottom: r.bottom, right: r.right }, lines: lineCount(wordRects(b)), primary: isPrimary(b), quiet: isQuiet(b) }
      }),
    })
  }

  return { width, past, cuts, groups }
}

const r1 = (n: number) => Math.round(n * 10) / 10

interface PageRule {
  id: string
  /** The rule's name in the research report. */
  n: string
  says: string
  test: (m: PageModel) => { ok: boolean; got: string } | null
}

/** How a group of buttons is laid out: one row, one column, or a row that wrapped part of the way. */
function shape(bs: readonly PageButton[]): 'row' | 'column' | 'part' {
  const lines: PageButton[][] = []
  for (const b of [...bs].sort((a, c) => a.rect.top - c.rect.top)) {
    const same = lines.find((l) => l.some((o) => b.rect.top < o.rect.bottom - TOL && b.rect.bottom > o.rect.top + TOL))
    if (same) same.push(b)
    else lines.push([b])
  }
  if (lines.length === 1) return 'row'
  if (lines.length === bs.length) return 'column'
  return 'part'
}

export const PAGE_RULES: readonly PageRule[] = [
  {
    id: 'page-edge',
    n: 'B1',
    says: 'Nothing is drawn past the right edge of the page, so it never scrolls sideways (WCAG 1.4.10).',
    test: (m) => ({
      ok: m.past.length === 0,
      got: m.past.length ? m.past.slice(0, 3).map((p) => `${p.name} to ${r1(p.right)} (page ${m.width})`).join('; ') : `fits ${m.width}`,
    }),
  },
  {
    id: 'label-cut',
    n: 'B2',
    says: "No button's words are cut off: a long label wraps, never cut (WCAG 1.4.10; Carbon).",
    test: (m) => ({
      ok: m.cuts.length === 0,
      got: m.cuts.length ? m.cuts.slice(0, 3).map((c) => `${c.name} cut by ${r1(c.by)}`).join('; ') : 'no words cut',
    }),
  },
  {
    id: 'button-group',
    n: 'B5',
    says: 'A group of buttons is one row of one-line buttons, or one full-width column with the main button on top; in a nav, each button keeps one line (Carbon, Apple, Fluent, GOV.UK).',
    test: (m) => {
      if (m.groups.length === 0) return null
      const bad: string[] = []
      for (const g of m.groups) {
        if (g.nav) {
          for (const b of g.buttons) if (b.lines > 1) bad.push(`${g.name}: ${b.name} has ${b.lines} lines in a nav`)
          continue
        }
        const s = shape(g.buttons)
        if (s === 'part') {
          bad.push(`${g.name}: wraps part of the way`)
          continue
        }
        if (s === 'row') {
          for (const b of g.buttons) if (b.lines > 1) bad.push(`${g.name}: ${b.name} has ${b.lines} lines in a row`)
          continue
        }
        const full = g.inner.right - g.inner.left
        const narrow = g.buttons.filter((b) => !b.quiet && Math.abs(b.rect.right - b.rect.left - full) > TOL)
        if (narrow.length) bad.push(`${g.name}: column width ${narrow.map((b) => r1(b.rect.right - b.rect.left)).join('/')} of ${r1(full)}`)
        const top = [...g.buttons].sort((a, b) => a.rect.top - b.rect.top)[0]
        if (g.buttons.some((b) => b.primary) && !top.primary) bad.push(`${g.name}: main button not on top`)
      }
      return { ok: bad.length === 0, got: bad.length ? bad.slice(0, 3).join('; ') : `${m.groups.length} group(s) fit` }
    },
  },
]

/** Every page rule that applies, in order. */
export function checkPage(m: PageModel): Finding[] {
  const out: Finding[] = []
  for (const r of PAGE_RULES) {
    const res = r.test(m)
    if (res) out.push({ id: r.id, n: r.n, says: r.says, ...res })
  }
  return out
}

/** The page rules: the whole page measured once per width. */
export const pageRules: Family<PageRoles> = {
  key: 'page',
  ids: PAGE_RULES.map((r) => r.id),
  defaults: PAGE_DEFAULTS,
  check: async (page, roles) => [{ where: 'page', findings: checkPage(await page.evaluate(collectPage, roles)) }],
}
