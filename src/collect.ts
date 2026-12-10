// collect: measures a drawn page into Models for relations.ts. It runs inside the page (the runner sends it with
// Playwright's page.evaluate), so it imports nothing and every helper sits inside the one function.
import { check, RULES, type Model } from './relations.ts'
import type { Family } from './family.ts'

/** Where a project's component is on a page: CSS selectors. heading and row are found inside the box. */
export interface ComponentRoles {
  name: string
  /** Left out: every box a person sees (see collect), each named by its tag and first class. */
  box?: string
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

  /** A control's box is its edge, with or without a fill: it is the target, and it shows on hover and focus. So a ghost
   *  button counts by its box, as a Badge or an outline button does. */
  const CONTROL = 'button, [role=button], [role=tab], input[type=button], input[type=submit], input[type=reset]'
  /** The outermost part between el and box that draws its own surface (a button, a chip) or is a control, or null. */
  function surfacedPart(el: Element, box: Element): Element | null {
    let found: Element | null = null
    for (let e: Element | null = el; e && e !== box; e = e.parentElement) if (visibleFill(getComputedStyle(e)) || e.matches(CONTROL)) found = e
    return found
  }
  /** The Box's content edges: lines of loose text, loose pictures, and the outer edge of each surfaced part that holds
   *  text or a picture. A picture is content as words are: on /replay a card ends in two screenshots. An icon (svg) counts
   *  only through the part that draws it (an icon-only button); a loose icon sits on a line of words. */
  function contentRects(box: Element): (R & { end?: boolean })[] {
    const loose: R[] = []
    const parts = new Set<Element>()
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.textContent?.trim() || !n.parentElement || !shown(n.parentElement)) continue
      const part = surfacedPart(n.parentElement, box)
      if (part) parts.add(part)
    }
    for (const pic of box.querySelectorAll('img, video, canvas, iframe, svg')) {
      const r = pic.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0 || !shown(pic)) continue
      const part = surfacedPart(pic, box)
      if (part) parts.add(part)
      else if (pic.localName !== 'svg') loose.push(rect(r))
    }
    for (const r of textRects(box)) loose.push(r)
    const partRects = [...parts].map((p) => rect(p.getBoundingClientRect()))
    // A text line inside a part is covered by that part's rect.
    const inside = (r: R, p: R) => r.top >= p.top - 1 && r.bottom <= p.bottom + 1 && r.left >= p.left - 1 && r.right <= p.right + 1
    // A row pushed to the end: its content's left edge is where the words end, not an edge.
    const endRows = [...box.querySelectorAll('*')].flatMap((el) => {
      const s = getComputedStyle(el)
      return /flex/.test(s.display) && /^row/.test(s.flexDirection) && /^(?:(?:safe|unsafe) )?(?:flex-end|flow-end|end|right)$/.test(s.justifyContent) ? [rect(el.getBoundingClientRect())] : []
    })
    return [...loose.filter((r) => !partRects.some((p) => inside(r, p))), ...partRects].map((r) => (endRows.some((e) => inside(r, e)) ? { ...r, end: true } : r))
  }

  const nameOf = (el: Element) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''}`
  const clear = (c: string) => c === 'transparent' || /rgba?\(.*,\s*0\)$/.test(c) || /\/\s*0\)$/.test(c)
  /** The default box, measured on the kit's stories at 390px: a part that holds other parts (one child element or
   *  more) and draws its own surface. A surface is an edge on all four sides (a card, a panel), a shadow (a tab strip),
   *  or a fill unlike the nearest fill behind it (a top bar). The first painted layer is the page itself, not a box on
   *  it; a part with only words (a button, a tag, an input) and a one-sided rule (a divider row) are not boxes. */
  const surface = (el: Element) => {
    if (el.children.length === 0) return false
    const s = getComputedStyle(el)
    const edge = ['top', 'right', 'bottom', 'left'].every((k) => px(s.getPropertyValue(`border-${k}-width`)) > 0 && !/none|hidden/.test(s.getPropertyValue(`border-${k}-style`)) && !clear(s.getPropertyValue(`border-${k}-color`)))
    if (edge || s.boxShadow !== 'none') return true
    if (clear(s.backgroundColor)) return false
    for (let e = el.parentElement; e; e = e.parentElement) {
      const behind = getComputedStyle(e).backgroundColor
      if (!clear(behind)) return behind !== s.backgroundColor
    }
    return false
  }
  /** Parts drawn past the box's edge (beyond TOL, 1px), the outermost one on each path. A part out of flow (a menu,
   *  a badge) is placed on purpose; a box or a part between that scrolls or clips on that axis holds what it cuts. */
  const outsideOf = (box: Element) => {
    const o = box.getBoundingClientRect()
    const out: { part: string; holder: string; by: number }[] = []
    const clips = (s: CSSStyleDeclaration) => [s.overflowX !== 'visible', s.overflowY !== 'visible']
    const walk = (el: Element, cx: boolean, cy: boolean) => {
      for (const c of el.children) {
        const s = getComputedStyle(c)
        if (s.display === 'none' || /absolute|fixed/.test(s.position)) continue
        const r = c.getBoundingClientRect()
        if (r.width > 0 && r.height > 0 && s.visibility !== 'hidden') {
          const by = Math.max(cx ? 0 : Math.max(o.left - r.left, r.right - o.right), cy ? 0 : Math.max(o.top - r.top, r.bottom - o.bottom))
          if (by > 1) {
            out.push({ part: nameOf(c), holder: nameOf(box), by })
            continue
          }
        }
        const [x, y] = clips(s)
        walk(c, cx || x, cy || y)
      }
    }
    const [x, y] = clips(getComputedStyle(box))
    walk(box, x, y)
    return out
  }

  /** Where the box's height comes from (see Model.box.heightFrom). Measured on hub's real screens at 390 and 1024: the
   *  box is laid out again with its height free (height auto, no min or max, not stretched or shrunk by a flex or
   *  grid parent, its width kept) and the style put back at once. A rail drawn 800 high needs 284; a frame held to
   *  min-height 100vh needs 493 of 800; a panel sized by its content needs what it has. Not within TOL: layout. */
  const heightFrom = (box: HTMLElement, named: boolean): 'content' | 'layout' | 'page' => {
    const r = box.getBoundingClientRect()
    if (!named && r.left <= 1 && r.right >= document.documentElement.clientWidth - 1) return 'page'
    const old = box.getAttribute('style')
    const set = (k: string, v: string) => box.style.setProperty(k, v, 'important')
    set('box-sizing', 'border-box')
    set('width', `${r.width}px`)
    set('min-width', '0')
    set('max-width', 'none')
    set('height', 'auto')
    set('min-height', '0')
    set('max-height', 'none')
    set('flex', 'none')
    set('align-self', 'flex-start')
    const natural = box.getBoundingClientRect().height
    if (old === null) box.removeAttribute('style')
    else box.setAttribute('style', old)
    return Math.abs(natural - r.height) <= 1 ? 'content' : 'layout'
  }

  // A Box is a drawn surface: one with no fill, border or image has no edges to balance.
  const found = roles.box
    ? [...document.querySelectorAll<HTMLElement>(roles.box)].filter((b) => visibleFill(getComputedStyle(b)))
    : [...document.body.querySelectorAll<HTMLElement>('*')].filter(surface)
  const boxes = found.filter(shown)
  const count = new Map<string, number>()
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
      box: {
        outer,
        inner,
        radius: px(s.borderTopLeftRadius),
        padLeft: px(s.paddingLeft),
        padRight: px(s.paddingRight),
        heightFrom: heightFrom(box, !!roles.box),
      },
      heading,
      rows,
      texts: contentRects(box),
      rounded,
      outside: outsideOf(box),
    }
    const n = roles.box ? roles.name : nameOf(box)
    count.set(n, (count.get(n) ?? 0) + 1)
    return { where: `${n} #${roles.box ? i + 1 : count.get(n)}`, model }
  })
}

/** With no box selector, collect finds every box a person sees. */
const DEFAULT_BOXES: ComponentRoles[] = [{ name: 'Box' }]

/** The component rules: each box the roles find, measured in the page and checked against the relation rules. */
export const componentRules: Family<ComponentRoles[]> = {
  key: 'components',
  ids: RULES.map((r) => r.id),
  defaults: DEFAULT_BOXES,
  async check(page, given) {
    const out = []
    // An empty list is no roles: the default boxes, so the rules never sit unused.
    const list = given.length ? given : DEFAULT_BOXES
    for (const roles of list) for (const m of await page.evaluate(collect, roles)) out.push({ where: m.where, box: true, model: m.model, findings: check(m.model) })
    return out
  },
}
