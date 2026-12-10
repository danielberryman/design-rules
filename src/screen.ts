// screen rules (owner 2026-12-01): rules that hold for a whole screen, not for one Box or one group of buttons.
// Source: hub docs/research/reports/Page layout rules and patterns.md, "A starter set of 16 screen rules" (ranks 1, 2,
// 5-11 fail; rank 13 warns). Each rule compares sizes the screen draws with each other (relations and the report's
// ratios 1.33, 1.08 and 80 characters), never with a fixed pixel size, so it holds in every theme.
// collectScreen runs inside the page (Playwright's page.evaluate), so it imports nothing and keeps every helper inside.
// It moves focus to check focus-hidden, then puts the scroll back at the top.
import { TOL, type Finding } from './relations.ts'
import type { Family } from './family.ts'

/** Where a project's screen parts are: CSS selectors. Each one left out takes the generic default. */
export interface ScreenRoles {
  /** Default `main, [role=main]`. */
  main?: string
  /** Default `section, [role=region]`. */
  section?: string
  /** Section and screen headings. Default h1-h6 and `[role=heading]`. */
  heading?: string
  /** Blocks of running text. Default `p`. */
  prose?: string
  /** Primary buttons. Default `.primary, [data-primary], [data-variant=primary]`. */
  primary?: string
  /** Default `dialog, [role=dialog], [role=alertdialog]`. */
  dialog?: string
}

export const SCREEN_DEFAULTS: Required<ScreenRoles> = {
  main: 'main, [role=main]',
  section: 'section, [role=region]',
  heading: 'h1, h2, h3, h4, h5, h6, [role=heading]',
  prose: 'p',
  primary: '.primary, [data-primary], [data-variant=primary]',
  dialog: 'dialog, [role=dialog], [role=alertdialog]',
}

export interface ScreenModel {
  width: number
  /** Focused controls that a fixed or sticky part covers in full, and the part that covers each. */
  hidden: { name: string; by: string }[]
  /** Every shown landmark: its role, its accessible name, and the top-level landmark it sits inside (if any). */
  landmarks: { role: string; label: string; name: string; inside: string | null }[]
  /** Pairs of sibling sections stacked one above the other: the gap between them and the largest gap inside them. */
  gaps: { a: string; b: string; between: number; inner: number }[]
  /** Headings in main: the gap from the block directly above (prev), and the gap to the block that follows. */
  headed: { name: string; prev: string; above: number; below: number }[]
  /** h1 count in the document, how many sit in main, and where the one in main sits. */
  title: { count: number; inMain: number; above: string | null; left: number | null; edge: number | null }
  /** Prose blocks of three lines or more (characters per line), and justified prose of two lines or more. */
  prose: { name: string; lines: number; cpl: number; justify: boolean }[]
  /** Shown headings in document order. */
  headings: { name: string; level: number; size: number; weight: number }[]
  /** Per container and column, the left edge of each block's first text or control. */
  columns: { container: string; edges: { name: string; left: number }[] }[]
  /** Primary buttons in main, outside dialogs. */
  primaries: string[]
  /** main was found. */
  main: boolean
}

export function collectScreen(given: ScreenRoles): ScreenModel {
  const roles = {
    main: given.main || 'main, [role=main]',
    section: given.section || 'section, [role=region]',
    heading: given.heading || 'h1, h2, h3, h4, h5, h6, [role=heading]',
    prose: given.prose || 'p',
    primary: given.primary || '.primary, [data-primary], [data-variant=primary]',
    dialog: given.dialog || 'dialog, [role=dialog], [role=alertdialog]',
  }
  type R = { top: number; left: number; bottom: number; right: number }
  const nameOf = (el: Element) => {
    const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''
    return `${el.tagName.toLowerCase()}${cls}`
  }
  const shown = (el: Element) => {
    if (el.closest('[aria-hidden=true], [inert]')) return false
    for (let e: Element | null = el; e; e = e.parentElement) {
      const s = getComputedStyle(e)
      if (e === el && (s.visibility === 'hidden' || Number(s.opacity) <= 0)) return false
      if (s.display === 'none') return false
    }
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }
  const rectOf = (el: Element): R => {
    const r = el.getBoundingClientRect()
    return { top: r.top, left: r.left, bottom: r.bottom, right: r.right }
  }
  /** In normal flow: not absolute or fixed, so it takes space among its siblings. */
  const inFlow = (el: Element) => !/absolute|fixed/.test(getComputedStyle(el).position)
  const textRects = (el: Element): R[] => {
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
  const CONTROL = 'input, select, textarea, button, img, svg, [role=button], [role=img]'
  /** A part drawn as a box (an edge, a fill or a shadow): its own edge is the line it keeps, not the text inside. */
  const boxed = (e: Element) => {
    const s = getComputedStyle(e)
    const clear = (c: string) => c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c)
    const edge = (w: string, st: string, c: string) => parseFloat(w) > 0 && st !== 'none' && st !== 'hidden' && !clear(c)
    return (
      edge(s.borderLeftWidth, s.borderLeftStyle, s.borderLeftColor) ||
      edge(s.borderTopWidth, s.borderTopStyle, s.borderTopColor) ||
      !clear(s.backgroundColor) ||
      s.backgroundImage !== 'none' ||
      s.boxShadow !== 'none'
    )
  }
  /** The left of the first text, control or boxed part in el, in document order. */
  const firstLeft = (el: Element): number | null => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    for (let n: Node | null = el; n; n = walk.nextNode()) {
      if (n.nodeType === Node.ELEMENT_NODE) {
        const e = n as Element
        if ((e.matches(CONTROL) || boxed(e)) && shown(e)) return e.getBoundingClientRect().left
        continue
      }
      if (!n.textContent?.trim() || !n.parentElement || !shown(n.parentElement)) continue
      const range = document.createRange()
      range.selectNodeContents(n)
      const d = [...range.getClientRects()].find((x) => x.width > 0 && x.height > 0)
      if (d) return d.left
    }
    return null
  }

  const width = document.documentElement.clientWidth
  const mains = [...document.querySelectorAll(roles.main)].filter(shown)
  const main = mains[0] ?? null
  const isSection = (e: Element) => e.matches(roles.section)
  /** The section or main that holds el (not el itself). */
  const holder = (el: Element) => el.parentElement?.closest(`${roles.section}, ${roles.main}`) ?? null
  /** The blocks of a container: its shown in-flow children, going down through a wrapper that is its only child. */
  const blocks = (el: Element): Element[] => {
    let kids = [...el.children].filter((c) => shown(c) && inFlow(c))
    while (kids.length === 1 && !isSection(kids[0]) && kids[0].children.length > 0 && !kids[0].matches(roles.heading)) {
      kids = [...kids[0].children].filter((c) => shown(c) && inFlow(c))
    }
    return kids
  }
  const stackedGaps = (els: Element[]) => {
    const rs = els.map(rectOf).sort((a, b) => a.top - b.top)
    const out: number[] = []
    for (let i = 1; i < rs.length; i++) if (rs[i].top >= rs[i - 1].bottom - 1) out.push(rs[i].top - rs[i - 1].bottom)
    return out
  }

  // gap-chain and section-heading: sibling sections under each container.
  const containers = main ? [main, ...[...main.querySelectorAll(roles.section)].filter(shown)] : []
  const gaps: ScreenModel['gaps'] = []
  const headed: ScreenModel['headed'] = []
  const sectionsOf = new Map<Element, Element[]>()
  if (main) {
    for (const s of main.querySelectorAll(roles.section)) {
      if (!shown(s) || !inFlow(s)) continue
      const h = holder(s)
      if (h) sectionsOf.set(h, [...(sectionsOf.get(h) ?? []), s])
    }
  }
  const innerMax = (s: Element) => Math.max(0, ...stackedGaps(blocks(s)))
  for (const [, ss] of sectionsOf) {
    const sorted = [...ss].sort((a, b) => rectOf(a).top - rectOf(b).top)
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1]
      const b = sorted[i]
      const ra = rectOf(a)
      const rb = rectOf(b)
      if (rb.top < ra.bottom - 1 || rb.left >= ra.right || rb.right <= ra.left) continue
      const between = rb.top - ra.bottom
      gaps.push({ a: nameOf(a), b: nameOf(b), between, inner: Math.max(innerMax(a), innerMax(b)) })
    }
  }

  // section-heading: each heading in main, with the block directly above it and the block that follows it. A heading
  // first (or last) in its block takes the block's own neighbour, up to main or a part drawn as a box (its edge is
  // what sits above, and heading-close checks that). A neighbour beside the heading, not above or below, skips it.
  const across = (a: R, b: R) => a.left < b.right - 1 && a.right > b.left + 1
  const neighbour = (h: Element, dir: 'previousElementSibling' | 'nextElementSibling'): Element | null => {
    const rh = rectOf(h)
    for (let x: Element = h; ; ) {
      let s = x[dir]
      while (s && !(shown(s) && inFlow(s))) s = s[dir]
      if (s) {
        const rs = rectOf(s)
        const stacked = dir === 'previousElementSibling' ? rs.bottom <= rh.top + 1 : rs.top >= rh.bottom - 1
        return stacked && across(rs, rh) ? s : null
      }
      const up = x.parentElement
      if (!up || up === main || !main?.contains(up) || boxed(up)) return null
      x = up
    }
  }
  if (main) {
    for (const h of main.querySelectorAll(roles.heading)) {
      if (!shown(h) || !inFlow(h)) continue
      const above = neighbour(h, 'previousElementSibling')
      const below = above && neighbour(h, 'nextElementSibling')
      if (!above || !below) continue
      const rh = rectOf(h)
      headed.push({ name: nameOf(h), prev: nameOf(above), above: rh.top - rectOf(above).bottom, below: rectOf(below).top - rh.bottom })
    }
  }

  // Headings in document order.
  const levelOf = (h: Element) => {
    const m = /^h([1-6])$/i.exec(h.tagName)
    if (m) return Number(m[1])
    return Number(h.getAttribute('aria-level')) || 2
  }
  const headingEls = [...document.querySelectorAll(roles.heading)].filter(shown)
  const headings = headingEls.map((h) => {
    const s = getComputedStyle(h)
    return { name: nameOf(h), level: levelOf(h), size: parseFloat(s.fontSize), weight: parseInt(s.fontWeight, 10) || 400 }
  })

  // screen-title.
  const h1s = headingEls.filter((h) => levelOf(h) === 1)
  const inMain = main ? h1s.filter((h) => main.contains(h)) : []
  const title: ScreenModel['title'] = { count: h1s.length, inMain: inMain.length, above: null, left: null, edge: null }
  if (main && inMain.length === 1) {
    const h1 = inMain[0]
    const rh = rectOf(h1)
    const others = blocks(main).filter((b) => !b.contains(h1) && !b.matches('nav, [role=navigation]'))
    const higher = others.find((b) => rectOf(b).top < rh.top - 1)
    title.above = higher ? nameOf(higher) : null
    // A back control may lead the title's row (owner 2026-12-02): the row's start is the title's edge.
    const lead = Array.from(main.querySelectorAll('a[href], button, [role=button], [role=link]')).filter((c) => {
      if (!shown(c) || !(c.compareDocumentPosition(h1) & Node.DOCUMENT_POSITION_FOLLOWING)) return false
      const rc = rectOf(c)
      return rc.right <= rh.left + 1 && rc.bottom > rh.top && rc.top < rh.bottom
    })
    title.left = lead.length ? Math.min(...lead.map((c) => rectOf(c).left)) : firstLeft(h1)
    const lefts = others.filter((b) => !b.matches('ul, ol, dl, blockquote')).map(firstLeft).filter((x): x is number => x !== null)
    title.edge = lefts.length ? Math.min(...lefts) : null
  }

  // line-length: characters per line from the block's own font (canvas measureText), not 1ch.
  const ctx = document.createElement('canvas').getContext('2d')!
  const prose: ScreenModel['prose'] = []
  for (const p of document.querySelectorAll(roles.prose)) {
    if (!shown(p)) continue
    const text = (p.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (!text) continue
    const s = getComputedStyle(p)
    const lines = lineCount(textRects(p))
    ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
    const spacing = parseFloat(s.letterSpacing) || 0
    const advance = ctx.measureText(text).width / text.length + spacing
    const box = p.getBoundingClientRect()
    const content = box.width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - parseFloat(s.borderLeftWidth) - parseFloat(s.borderRightWidth)
    const justify = /justify/.test(s.textAlign)
    if (lines >= 3 || (justify && lines >= 2)) prose.push({ name: nameOf(p), lines, cpl: content / advance, justify })
  }

  // left-edges-screen: per container, blocks grouped into columns by horizontal overlap.
  const columns: ScreenModel['columns'] = []
  for (const c of containers) {
    // A centred block and a row pushed to the end (justify-content: flex-end) have no left edge of their own.
    const pushed = (s: CSSStyleDeclaration) => s.textAlign === 'center' || (/flex/.test(s.display) && /^row/.test(s.flexDirection) && /^(?:(?:safe|unsafe) )?(?:flex-end|flow-end|end|right)$/.test(s.justifyContent))
    const bs = blocks(c).filter((b) => !b.matches('ul, ol, dl, blockquote, nav, [role=navigation]') && !pushed(getComputedStyle(b)))
    const cols: Element[][] = []
    for (const b of bs) {
      const rb = rectOf(b)
      const touching = cols.filter((col) => col.some((o) => { const r = rectOf(o); return rb.left < r.right - 1 && rb.right > r.left + 1 }))
      const merged = touching.flat().concat(b)
      for (const t of touching) cols.splice(cols.indexOf(t), 1)
      cols.push(merged)
    }
    for (const col of cols) {
      const edges = col.map((b) => ({ name: nameOf(b), left: firstLeft(b) })).filter((e): e is { name: string; left: number } => e.left !== null)
      if (edges.length >= 2) columns.push({ container: nameOf(c), edges })
    }
  }

  // one-primary.
  const primaries = main
    ? [...main.querySelectorAll(roles.primary)].filter((b) => shown(b) && !b.closest(roles.dialog)).map(nameOf)
    : []

  // landmarks: explicit role, or the implicit role of the element (HTML-AAM). Only real roles count: the main role
  // selector picks the area the layout rules measure, and never stands in for a missing main landmark.
  const SECTIONING = 'article, aside, main, nav, section, [role=article], [role=complementary], [role=main], [role=navigation], [role=region]'
  const labelOf = (el: Element) => {
    const by = el.getAttribute('aria-labelledby')
    if (by) return by.split(/\s+/).map((id) => document.getElementById(id)?.textContent?.trim() ?? '').join(' ').trim()
    return (el.getAttribute('aria-label') ?? '').trim()
  }
  const roleOf = (el: Element): string | null => {
    const explicit = el.getAttribute('role')?.trim().split(/\s+/)[0]
    if (explicit) return /^(banner|main|complementary|contentinfo|navigation|region|search|form)$/.test(explicit) ? explicit : null
    const tag = el.tagName.toLowerCase()
    const scoped = !el.parentElement?.closest(SECTIONING)
    if (tag === 'header') return scoped ? 'banner' : null
    if (tag === 'footer') return scoped ? 'contentinfo' : null
    if (tag === 'main') return 'main'
    if (tag === 'nav') return 'navigation'
    if (tag === 'aside') return 'complementary'
    if (tag === 'search') return 'search'
    if ((tag === 'section' || tag === 'form') && labelOf(el)) return tag === 'section' ? 'region' : 'form'
    return null
  }
  const TOP = new Set(['banner', 'main', 'complementary', 'contentinfo'])
  const found: { el: Element; role: string }[] = []
  for (const el of document.body.querySelectorAll('*')) {
    const role = roleOf(el)
    if (role && shown(el)) found.push({ el, role })
  }
  const landmarks = found.map(({ el, role }) => {
    const outer = TOP.has(role) ? found.find((o) => o.el !== el && TOP.has(o.role) && o.el.contains(el)) : undefined
    return { role, label: labelOf(el), name: nameOf(el), inside: outer ? outer.role : null }
  })

  // focus-hidden: move focus to each control in tab order, forward then back, and look at what is drawn on top of it.
  const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable=true], iframe'
  const tabbable = [...document.querySelectorAll(FOCUSABLE)].filter((e) => {
    const t = (e as HTMLElement).tabIndex
    return t >= 0 && !(e as HTMLButtonElement).disabled && !(e instanceof HTMLInputElement && e.type === 'hidden') && shown(e)
  }) as HTMLElement[]
  const order = [...tabbable.filter((e) => e.tabIndex > 0).sort((a, b) => a.tabIndex - b.tabIndex), ...tabbable.filter((e) => e.tabIndex === 0)].slice(0, 300)
  const stuck = (e: Element | null): Element | null => {
    for (let x = e; x && x !== document.documentElement; x = x.parentElement) if (/fixed|sticky/.test(getComputedStyle(x).position)) return x
    return null
  }
  const vh = window.innerHeight
  const hidden: ScreenModel['hidden'] = []
  const seen = new Set<Element>()
  const look = (el: HTMLElement) => {
    el.focus()
    if (document.activeElement !== el || seen.has(el)) return
    const r = el.getBoundingClientRect()
    const top = Math.max(0, r.top) + 1
    const bottom = Math.min(vh, r.bottom) - 1
    const left = Math.max(0, r.left) + 1
    const right = Math.min(width, r.right) - 1
    if (bottom <= top || right <= left) return
    let by: Element | null = null
    for (const fy of [0, 0.5, 1]) {
      for (const fx of [0, 0.5, 1]) {
        const t = document.elementFromPoint(left + (right - left) * fx, top + (bottom - top) * fy)
        if (!t || t === el || el.contains(t)) return
        const f = stuck(t)
        if (!f || f.contains(el)) return
        by = f
      }
    }
    if (by) {
      seen.add(el)
      hidden.push({ name: nameOf(el), by: nameOf(by) })
    }
  }
  for (const el of order) look(el)
  for (const el of [...order].reverse()) look(el)
  ;(document.activeElement as HTMLElement | null)?.blur?.()
  window.scrollTo(0, 0)

  return { width, hidden, landmarks, gaps, headed, title, prose, headings, columns, primaries, main: main !== null }
}

const r1 = (n: number) => Math.round(n * 10) / 10
/** S1's margin between sections and the parts inside them (Atlassian's layout band over its middle band). */
export const SECTION_MARGIN = 1.33
/** T2's smallest step between heading levels (Material's smallest step is 1.09). */
export const HEADING_STEP = 1.08
/** W1: WCAG 1.4.8 and Primer. */
export const MAX_CPL = 80

interface ScreenRule {
  id: string
  /** The rule's rank in the research report's starter set. */
  n: number
  says: string
  level?: 'warn'
  test: (m: ScreenModel) => { ok: boolean; got: string } | null
}

const few = (bad: string[], fine: string) => ({ ok: bad.length === 0, got: bad.length ? bad.slice(0, 3).join('; ') + (bad.length > 3 ? `; +${bad.length - 3} more` : '') : fine })

export const SCREEN_RULES: readonly ScreenRule[] = [
  {
    id: 'focus-hidden',
    n: 1,
    says: 'No fixed or sticky part fully hides the focused control (WCAG 2.4.11).',
    test: (m) => few(m.hidden.map((h) => `${h.name} under ${h.by}`), 'no focused control hidden'),
  },
  {
    id: 'landmarks',
    n: 2,
    says: 'One main; banner, main, complementary and contentinfo are not inside each other; a repeated landmark has a unique name.',
    test: (m) => {
      const bad: string[] = []
      const mains = m.landmarks.filter((l) => l.role === 'main').length
      if (mains !== 1) bad.push(`${mains} main`)
      for (const l of m.landmarks) if (l.inside) bad.push(`${l.role} in ${l.inside} (${l.name})`)
      const byRole = new Map<string, string[]>()
      for (const l of m.landmarks) if (l.role !== 'main') byRole.set(l.role, [...(byRole.get(l.role) ?? []), l.label])
      for (const [role, labels] of byRole) {
        if (labels.length < 2) continue
        const unique = new Set(labels.filter(Boolean))
        if (unique.size !== labels.length) bad.push(`${labels.length} ${role} without unique names`)
      }
      return few(bad, `${m.landmarks.length} landmark(s) fit`)
    },
  },
  {
    id: 'gap-chain',
    n: 5,
    says: `The gap between sibling sections is at least ${SECTION_MARGIN}x the largest gap inside them (Carbon, Fluent; margin from Atlassian).`,
    test: (m) => {
      const pairs = m.gaps.filter((g) => g.inner > 0)
      if (pairs.length === 0) return null
      const bad = pairs.filter((g) => g.between < SECTION_MARGIN * g.inner - TOL).map((g) => `${g.a} to ${g.b} gap ${r1(g.between)} < ${SECTION_MARGIN}x inner ${r1(g.inner)}`)
      return few(bad, `${pairs.length} section gap(s) fit`)
    },
  },
  {
    id: 'section-heading',
    n: 6,
    says: 'A heading is closer to what follows it than to the block directly above it (a section, a meta row, any block).',
    test: (m) => {
      if (m.headed.length === 0) return null
      const bad = m.headed.filter((h) => !(h.below < h.above)).map((h) => `${h.name} to content ${r1(h.below)}, to ${h.prev} above ${r1(h.above)}`)
      return few(bad, `${m.headed.length} heading(s) fit`)
    },
  },
  {
    id: 'screen-title',
    n: 7,
    says: 'One screen title (h1), at the top and the leading edge of main. A back control may lead its row.',
    test: (m) => {
      if (!m.main) return null
      const t = m.title
      const bad: string[] = []
      if (t.count !== 1) bad.push(`${t.count} h1`)
      else if (t.inMain !== 1) bad.push('h1 not in main')
      if (t.above) bad.push(`${t.above} above the h1`)
      if (t.left !== null && t.edge !== null && t.left > t.edge + TOL) bad.push(`h1 left ${r1(t.left)}, content left ${r1(t.edge)}`)
      return few(bad, 'one h1, top left')
    },
  },
  {
    id: 'line-length',
    n: 8,
    says: `Prose keeps ${MAX_CPL} characters a line or fewer (from the font's own glyphs) and is not justified (WCAG 1.4.8, GOV.UK, Primer).`,
    test: (m) => {
      if (m.prose.length === 0) return null
      const bad: string[] = []
      for (const p of m.prose) {
        if (p.lines >= 3 && p.cpl > MAX_CPL) bad.push(`${p.name} ${Math.round(p.cpl)} chars a line`)
        if (p.justify) bad.push(`${p.name} justified`)
      }
      return few(bad, `${m.prose.length} block(s) fit`)
    },
  },
  {
    id: 'heading-steps',
    n: 9,
    says: `Heading size never grows at a deeper level; each step is ${HEADING_STEP}x or bolder (GOV.UK, Carbon, Material, Apple).`,
    test: (m) => {
      const levels = [...new Set(m.headings.map((h) => h.level))].sort((a, b) => a - b)
      if (levels.length < 2) return null
      const bad: string[] = []
      for (let i = 1; i < levels.length; i++) {
        const up = m.headings.filter((h) => h.level === levels[i - 1])
        const down = m.headings.filter((h) => h.level === levels[i])
        const upSize = Math.min(...up.map((h) => h.size))
        const upWeight = Math.min(...up.map((h) => h.weight))
        const downSize = Math.max(...down.map((h) => h.size))
        const downWeight = Math.max(...down.map((h) => h.weight))
        const a = `h${levels[i - 1]}`
        const b = `h${levels[i]}`
        if (downSize > upSize + 0.5) bad.push(`${b} ${r1(downSize)} larger than ${a} ${r1(upSize)}`)
        else if (upSize / downSize < HEADING_STEP && upWeight <= downWeight) bad.push(`${a} ${r1(upSize)}/${upWeight} to ${b} ${r1(downSize)}/${downWeight}: step ${(upSize / downSize).toFixed(2)}, not bolder`)
      }
      return few(bad, `${levels.length} level(s) step down`)
    },
  },
  {
    id: 'left-edges-screen',
    n: 10,
    says: 'Content in one column shares one left edge (Carbon key lines, Apple).',
    test: (m) => {
      if (m.columns.length === 0) return null
      const bad: string[] = []
      for (const c of m.columns) {
        const sorted = [...c.edges].sort((a, b) => a.left - b.left)
        const first = sorted[0]
        const off = sorted.filter((e) => e.left - first.left > TOL)
        if (off.length) bad.push(`${c.container}: ${off.slice(0, 2).map((e) => `${e.name} at +${r1(e.left - first.left)}`).join(', ')} from ${first.name}`)
      }
      return few(bad, `${m.columns.length} column(s) on one edge`)
    },
  },
  {
    id: 'one-primary',
    n: 11,
    says: 'At most one primary button in main, outside dialogs (Carbon, Atlassian, Primer, GOV.UK, Polaris).',
    test: (m) => (m.main ? { ok: m.primaries.length <= 1, got: `${m.primaries.length} primary${m.primaries.length > 1 ? `: ${m.primaries.slice(0, 3).join(', ')}` : ''}` } : null),
  },
  {
    id: 'heading-skip',
    n: 13,
    level: 'warn',
    says: 'No heading level is skipped (W3C headings tutorial).',
    test: (m) => {
      if (m.headings.length < 2) return null
      const bad: string[] = []
      for (let i = 1; i < m.headings.length; i++) {
        const a = m.headings[i - 1].level
        const b = m.headings[i].level
        if (b > a + 1) bad.push(`h${a} then h${b} (${m.headings[i].name})`)
      }
      return few(bad, 'no level skipped')
    },
  },
]

/** Every screen rule that applies, in order. */
export function checkScreen(m: ScreenModel): Finding[] {
  const out: Finding[] = []
  for (const r of SCREEN_RULES) {
    const res = r.test(m)
    if (res) out.push({ id: r.id, n: r.n, says: r.says, ...(r.level ? { level: r.level } : {}), ...res })
  }
  return out
}

/** The screen rules: the screen's landmarks, headings, gaps and edges, measured once per width. */
export const screenRules: Family<ScreenRoles> = {
  key: 'screen',
  ids: SCREEN_RULES.map((r) => r.id),
  defaults: {},
  check: async (page, roles) => [{ where: 'screen', findings: checkScreen(await page.evaluate(collectScreen, roles)) }],
}
