// match: the built page keeps the relations of its drawing, the way a design tool links a drawn component to its code
// component. A drawing is any HTML page (a file path or a URL): this module assumes nothing about the tool that made
// it. Each side names its parts by `data-part="<Name>"` attributes or by a selector map in the config, so a drawing
// that cannot be edited, and a built page that is not hub, still work.
//
// The family measures the same named parts on both pages at the same width, reads facts from the drawing (relations,
// never sizes), and checks that each fact holds on the built page. Two levels:
// - screen level (no `part`): relations between parts across the whole page;
// - part level (`part: 'ListCard'`): relations inside one part only, with the built page resized so that the part is
//   as wide as the drawn part.
// A fact is the same kind of inequality the other families use, with relations.ts's tolerance: no fixed pixel value.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Page } from 'playwright'
import type { Family, Checked } from './family.ts'
import { TOL, type Finding, type Rect } from './relations.ts'
import { claimId, markOf, type Claim, type ClaimsFile, type Mark } from './claims.ts'
import type { Measurement } from './styles/index.ts'

export interface MatchPart {
  /** CSS selector in the drawing. Left out: `[data-part="<name>"]`. */
  drawing?: string
  /** CSS selector on the built page. Left out: `[data-part="<name>"]`. */
  page?: string
}

export interface MatchRoles {
  /** The drawing: a file path or a URL of any HTML page. Left out: nothing to match, no facts. */
  drawing?: string
  /** Part name (a kit part's name, or `<Part>.<sub-part>`) to its selectors. Every `data-part` name the drawing
   *  carries is a part too, with the default selectors. */
  parts?: Record<string, MatchPart>
  /** Part level: measure inside the first shown box of this part only, on both sides. */
  part?: string
  /** Part level: the page width the drawing opens at. Left out: the built page's width. */
  drawingWidth?: number
  /** The page widths the drawing was drawn for. At any other width the family checks nothing and the report says so
   *  once (SKIP), never as a failure. Left out: [1440], the drawing's own width when it is loaded at 1440 (desktop). */
  widths?: number[]
  /** How clear a difference in the drawing must be before it is a fact: the larger value at least this much larger
   *  than the smaller (0.25 = 25%), and more than TOL apart. A smaller difference is "no fact" and is not checked: a
   *  drawing is rough. Default 0.25. */
  band?: number
  /** Load the drawing's requests to its own origin only (no web fonts or outside scripts), so every run measures the
   *  same page. Default true. */
  offline?: boolean
}

/** Each part's shown boxes in page order (document coordinates), and how many of its elements are not shown. With
 *  styles asked for, every style value the shown elements use, from the same measuring pass. */
export interface Shape {
  parts: Record<string, { boxes: Rect[]; hidden: number }>
  styles?: Omit<Measurement, 'drawing'>[]
}

type Place = 'inside' | 'around' | 'same' | 'above' | 'below' | 'left of' | 'right of' | 'overlaps'
type Cmp = '<' | '=' | '>'

const IDS = ['match/shown', 'match/count', 'match/place', 'match/edge', 'match/width', 'match/side', 'match/pad'] as const
const SAYS: Record<(typeof IDS)[number], string> = {
  'match/shown': 'A part the drawing shows is shown on the page, and a part it does not show is not.',
  'match/count': 'A part drawn once is shown once; a part drawn many times is shown many times.',
  'match/place': 'Two neighbour parts keep their place: inside, above, below, left of or right of each other.',
  'match/edge': 'Two stacked parts that share a left edge in the drawing share it on the page.',
  'match/width': 'Of two parts side by side, the wider one in the drawing is the wider one on the page.',
  'match/side': 'A part keeps its side inside its holder: left, right, or the middle.',
  'match/pad': 'A holder keeps the order of its paddings: top against left, left against right, top against bottom.',
}

const cmp = (a: number, b: number): Cmp => (Math.abs(a - b) <= TOL ? '=' : a < b ? '<' : '>')
export const BAND = 0.25
/** The drawing's side of an order fact: '=' when drawn equal (within TOL), '<' or '>' only when the difference is
 *  clear, else null (no fact). A drawn equal is on purpose; a small difference is the roughness of a drawing. */
const clear = (a: number, b: number, band: number): Cmp | null => {
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  if (hi - lo <= TOL) return '='
  return hi >= lo * (1 + band) ? (a < b ? '<' : '>') : null
}
const within = (a: Rect, b: Rect) =>
  a.left >= b.left - TOL && a.right <= b.right + TOL && a.top >= b.top - TOL && a.bottom <= b.bottom + TOL
const area = (r: Rect) => (r.right - r.left) * (r.bottom - r.top)
const width = (r: Rect) => r.right - r.left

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

const sideWord = (c: Cmp) => (c === '=' ? 'middle' : c === '<' ? 'left' : 'right')
/** The page's side: left, right or the middle (gaps within TOL). */
const sideOf = (a: Rect, b: Rect) => sideWord(cmp(a.left - b.left, b.right - a.right))
/** The drawing's side: left or right only when the part's middle is clearly nearer one edge of its holder (its
 *  distances to the two edges differ clearly); else no fact. Measured from the middle, not the gaps, so a wide part with
 *  a small margin on one side (8 px against 0) says nothing. On the page the same distances differ by the gaps. */
const drawnSide = (a: Rect, b: Rect, band: number) => {
  const mid = (a.left + a.right) / 2
  const c = clear(mid - b.left, b.right - mid, band)
  return c && sideWord(c)
}

/** A holder's paddings: from its own box to the union of the boxes of the parts it holds. */
function pads(holder: Rect, kids: readonly Rect[]) {
  const top = Math.min(...kids.map((k) => k.top)) - holder.top
  const left = Math.min(...kids.map((k) => k.left)) - holder.left
  const right = holder.right - Math.max(...kids.map((k) => k.right))
  const bottom = holder.bottom - Math.max(...kids.map((k) => k.bottom))
  return { top, left, right, bottom }
}
const PAD_PAIRS = [
  ['top', 'left'],
  ['left', 'right'],
  ['top', 'bottom'],
] as const

const SOURCE = { reader: 'design-rules read', by: 'code' } as const
const many = (k: number) => (k === 0 ? 'none' : k === 1 ? 'one' : 'many')
const say = (p: Place, o: string) => (p === 'same' ? `the same box as ${o}` : p === 'around' ? `around ${o}` : `${p} ${o}`)
const sideSay = (x: string) => (x === 'middle' ? 'in the middle of' : `on the ${x} of`)
const widthWord = (c: Cmp) => (c === '=' ? 'as wide as' : c === '<' ? 'narrower than' : 'wider than')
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

/** One judged claim, in the F1 shape. A claim can give more than one line (a pad claim gives one per pair). */
export interface Line {
  /** The claim's id (claimId). */
  claim: string
  kind: Claim['kind']
  parts: string[]
  mark: Mark
  ok: boolean
  expected: string
  measured: string
  /** Every field filled: 'any' where the claim leaves it open. */
  where: { screen: string; part: string; state: string; theme: string }
  /** The kit part to change. */
  fix: string
  /** The one sentence the one-step report prints. */
  text: string
  /** A broken soft claim's reason, word for word as the caller gave it. */
  reason?: string
}

const PAD_SIDE = /^(top|left|right|bottom) ([<=>]) (top|left|right|bottom)$/

/** Each claim checked on the page. A claim's mark is the marks table, then the file's marks. A part that left its
 *  holder has moved: the claims on the parts it holds are not checked again, so one move is one line. `reasons` maps a
 *  claim id to the one-line reason for a broken soft claim; `said` names where the claims came from in the text. */
export function judge(file: ClaimsFile, page: Shape, opts: { reasons?: Record<string, string>; said?: string } = {}): Line[] {
  const said = opts.said ?? 'plan'
  const out: Line[] = []
  const count = (n: string) => page.parts[n]?.boxes.length ?? 0
  const first = (n: string) => page.parts[n]?.boxes[0]
  const live = (n: string) => count(n) > 0
  const moved = new Set<string>()
  const placed = new Map<string, boolean>()
  for (const c of file.claims) {
    const id = claimId(c)
    const mark = markOf(c, file)
    const [a, b] = c.parts
    const push = (ok: boolean, expected: string, measured: string, text: string) => {
      const given = opts.reasons?.[id]?.trim()
      const reason = !ok && mark === 'soft' && given && !given.includes('\n') ? opts.reasons![id] : undefined
      const w = c.where
      out.push({
        claim: id,
        kind: c.kind,
        parts: c.parts,
        mark,
        ok,
        expected,
        measured,
        where: { screen: w.screen, part: w.part ?? 'any', state: w.state ?? 'any', theme: w.theme ?? 'any' },
        fix: c.kind === 'pad' ? `${a} padding` : a,
        text,
        ...(reason === undefined ? {} : { reason }),
      })
    }
    const pair = b !== undefined && live(a) && live(b)
    const free = (...ns: string[]) => ns.every((n) => !moved.has(n))
    switch (c.kind) {
      case 'shown': {
        const want = c.value === undefined || c.value === true || c.value === 'shown'
        const word = typeof c.value === 'string' ? c.value : want ? 'shown' : 'not shown'
        const p = count(a)
        const hidden = page.parts[a]?.hidden ?? 0
        if (!want && p + hidden === 0 && c.value === 'not there') break
        const got = p > 0 ? 'shown' : hidden > 0 ? 'hidden' : 'not there'
        push(want === p > 0, word, got, `${a} ${word} in ${said}, ${got} on page`)
        break
      }
      case 'count': {
        const p = count(a)
        const word = typeof c.value === 'number' ? many(c.value) : String(c.value ?? '')
        if (!word || (p === 0 && word !== 'none')) break
        const exp = typeof c.value === 'number' ? `${word} (${c.value})` : word
        const got = `${many(p)} (${p})`
        push(word === many(p), exp, got, `${a} ${exp} in ${said}, ${got} on page`)
        break
      }
      case 'order': {
        if (!c.parts.every(live)) break
        const got = [...c.parts].sort((x, y) => first(x)!.top - first(y)!.top || first(x)!.left - first(y)!.left)
        const ok = got.every((n, i) => n === c.parts[i])
        push(ok, c.parts.join(' then '), got.join(' then '), `${c.parts.join(', ')} in this order in ${said}; on page ${got.join(', ')}`)
        break
      }
      case 'place': {
        if (!pair) break
        const want = c.value as Place
        const holder = want === 'inside'
        if (holder && moved.has(b)) {
          moved.add(a)
          break
        }
        if (!holder && !free(a, b)) break
        const got = placeOf(first(a)!, first(b)!)
        placed.set(`${a}\n${b}`, got === want)
        if (holder && got !== want) moved.add(a)
        push(got === want, say(want, b), say(got, b), `${a} ${say(want, b)} in ${said}, ${say(got, 'it')} on page`)
        break
      }
      case 'side': {
        if (!pair || !free(a, b) || placed.get(`${a}\n${b}`) === false) break
        const want = String(c.value)
        const got = sideOf(first(a)!, first(b)!)
        push(got === want, `${sideSay(want)} ${b}`, `${sideSay(got)} ${b}`, `${a} sits ${sideSay(want)} ${b} in ${said}, ${sideSay(got)} it on page`)
        break
      }
      case 'edge': {
        if (!pair || !free(a, b) || placed.get(`${a}\n${b}`) === false) break
        const got = cmp(first(a)!.left, first(b)!.left)
        const starts = `starts ${got === '<' ? 'left of' : 'right of'}`
        push(got === '=', `left edge shared with ${b}`, got === '=' ? `left edge shared with ${b}` : `${starts} ${b}`, `${a} shares its left edge with ${b} in ${said}; on page it ${starts} it`)
        break
      }
      case 'width': {
        // One part and a number: the drawn width a part check sizes the page by; nothing to judge.
        if (!pair || !free(a, b) || placed.get(`${a}\n${b}`) === false) break
        const want = c.value as Cmp
        const got = cmp(width(first(a)!), width(first(b)!))
        push(got === want, `${widthWord(want)} ${b}`, `${widthWord(got)} ${b}`, `${a} ${widthWord(want)} ${b} in ${said}, ${widthWord(got)} it on page`)
        break
      }
      case 'pad': {
        if (!live(a) || moved.has(a)) break
        const ph = first(a)!
        const kids = (c.parts.length > 1 ? c.parts.slice(1) : Object.keys(page.parts).filter((n) => n !== a)).filter((n) => live(n) && !moved.has(n))
        const inside = kids.flatMap((k) => page.parts[k].boxes.filter((r) => within(r, ph)))
        if (inside.length === 0) break
        const pp = pads(ph, inside)
        for (const one of String(c.value ?? '').split(',')) {
          const m = PAD_SIDE.exec(one.trim())
          if (!m) continue
          const [, x, want, y] = m as unknown as [string, keyof typeof pp, Cmp, keyof typeof pp]
          const got = cmp(pp[x], pp[y])
          push(got === want, `${x} ${want} ${y}`, `${x} ${got} ${y}`, `${a} pads ${x} ${want} ${y} in ${said}, ${x} ${got} ${y} on page`)
        }
        break
      }
    }
  }
  return out
}

/** The lines that fail the run: a broken hard claim, and a broken soft claim with no reason. A free claim never fails. */
export function failing(lines: readonly Line[]): Line[] {
  return lines.filter((l) => !l.ok && (l.mark === 'hard' || (l.mark === 'soft' && l.reason === undefined)))
}

/** The broken lines to print, free ones left out: FAIL for a failing line, SOFT for a soft one with its reason. */
export function formatLines(lines: readonly Line[]): string[] {
  return lines
    .filter((l) => !l.ok && l.mark !== 'free')
    .map((l) => {
      const w = l.where
      const body = `${l.claim} (${l.parts.join(', ')}): expected ${l.expected}; measured ${l.measured}; where screen ${w.screen}, part ${w.part}, state ${w.state}, theme ${w.theme}; fix ${l.fix}`
      if (l.mark === 'hard') return `FAIL hard ${body}`
      return l.reason === undefined ? `FAIL soft ${body}; no reason` : `SOFT ${body}; reason: ${l.reason}`
    })
}

/** The one-step check: judge the page on the claims derive reads from the drawing, as rule findings. */
export function compare(drawing: Shape, page: Shape, opts: { band?: number } = {}): Finding[] {
  return findings(judge(derive(drawing, { where: { screen: 'drawing' }, band: opts.band }), page, { said: 'drawing' }))
}

const findings = (lines: readonly Line[]): Finding[] =>
  lines.map((l) => {
    const id = `match/${l.kind}` as (typeof IDS)[number]
    return { id, n: 'match', says: SAYS[id] ?? '', ok: l.ok, got: l.text }
  })

// ---- Measuring (runs in the browser) ------------------------------------------------------------------------------

interface Ask {
  parts: { name: string; sel: string }[]
  /** Measure inside the first shown element of this selector only. */
  scope: string | null
  /** Also give every style value the shown elements (inside the scope) use. */
  styles?: boolean
}

/** Each named part's shown boxes, in document coordinates. Runs inside the page: it imports nothing. Shown means in
 *  view (on the page, not cut away by clip-path or a holder that hides its overflow), painted (not hidden, not
 *  opacity 0) and on top (some of it not covered by a part that is not its own). The only "shown" check uses. */
function measure(ask: Ask): Shape {
  const root = document.documentElement
  const start = { x: scrollX, y: scrollY }
  const cut = (s: CSSStyleDeclaration) =>
    /inset\(\s*50%/.test(s.clipPath) || /rect\(\s*0(px)?[ ,]+0(px)?[ ,]+0(px)?[ ,]+0(px)?\s*\)/.test(s.clip)
  /** The part of el that is in view, in document coordinates; null when none is. */
  const inView = (el: Element) => {
    const r = el.getBoundingClientRect()
    let v = { top: r.top + scrollY, left: r.left + scrollX, bottom: r.bottom + scrollY, right: r.right + scrollX }
    for (let e: Element | null = el; e && e !== root && e !== document.body; e = e.parentElement) {
      const s = getComputedStyle(e)
      if (cut(s)) return null
      if (e !== el && (/hidden|clip/.test(s.overflowX) || /hidden|clip/.test(s.overflowY))) {
        const c = e.getBoundingClientRect()
        const top = c.top + scrollY + e.clientTop
        const left = c.left + scrollX + e.clientLeft
        v = { top: Math.max(v.top, top), left: Math.max(v.left, left), bottom: Math.min(v.bottom, top + e.clientHeight), right: Math.min(v.right, left + e.clientWidth) }
      }
    }
    v = { top: Math.max(v.top, 0), left: Math.max(v.left, 0), bottom: Math.min(v.bottom, root.scrollHeight), right: Math.min(v.right, root.scrollWidth) }
    return v.bottom - v.top > 0 && v.right - v.left > 0 ? v : null
  }
  /** On top: at one of five points of its visible part, the top element is el, inside el, or holds el. */
  const onTop = (el: Element, v: { top: number; left: number; bottom: number; right: number }) => {
    const xs = [0.5, 0.25, 0.75, 0.25, 0.75].map((f) => v.left + (v.right - v.left) * f)
    const ys = [0.5, 0.25, 0.25, 0.75, 0.75].map((f) => v.top + (v.bottom - v.top) * f)
    return xs.some((x, i) => {
      const y = ys[i]
      if (x < scrollX || x >= scrollX + innerWidth || y < scrollY || y >= scrollY + innerHeight) scrollTo(x - innerWidth / 2, y - innerHeight / 2)
      const hit = document.elementFromPoint(x - scrollX, y - scrollY)
      return !hit || el.contains(hit) || hit.contains(el)
    })
  }
  const shown = (el: Element) => {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
    const r = el.getBoundingClientRect()
    if (!(r.width > 0 && r.height > 0)) return false
    const v = inView(el)
    return v !== null && onTop(el, v)
  }
  const box = (el: Element) => {
    const r = el.getBoundingClientRect()
    return { top: r.top + scrollY, left: r.left + scrollX, bottom: r.bottom + scrollY, right: r.right + scrollX }
  }
  const scope = ask.scope ? [...document.querySelectorAll(ask.scope)].find(shown) ?? null : null
  const parts: Shape['parts'] = {}
  for (const { name, sel } of ask.parts) {
    let els = [...document.querySelectorAll(sel)]
    if (ask.scope) els = scope ? els.filter((e) => scope.contains(e)) : []
    const seen = els.filter(shown)
    parts[name] = { boxes: seen.map(box), hidden: els.length - seen.length }
  }
  scrollTo(start.x, start.y)
  if (!ask.styles) return { parts }
  // Style values: font size, line height and first font family where an element has its own text; paddings, margins
  // and gaps; corner radii; and the colours of text, backgrounds and drawn borders. Numbers in px, colours in hex.
  const px = (v: string) => (/^-?[\d.]+px$/.test(v) ? Math.round(parseFloat(v) * 100) / 100 : null)
  const hex = (c: string) => {
    const m = /^rgba?\(([^)]+)\)$/.exec(c)
    if (!m) return null
    const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number)
    const byte = (x: number) => Math.round(x).toString(16).padStart(2, '0')
    return a > 0 ? `#${byte(r)}${byte(g)}${byte(b)}${a < 1 ? byte(a * 255) : ''}` : null
  }
  const styles: NonNullable<Shape['styles']> = []
  const within = ask.scope ? scope : root
  const sides = ['Top', 'Right', 'Bottom', 'Left'] as const
  for (const el of within ? [within, ...within.querySelectorAll('*')] : []) {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue
    const s = getComputedStyle(el)
    const num = (group: 'size' | 'space' | 'radius' | 'line', v: string) => {
      const n = px(v)
      if (n !== null && n > 0) styles.push({ group, value: n })
    }
    const colour = (v: string, use: 'page' | 'fill' | 'text' | 'border') => {
      const c = hex(v)
      if (c) styles.push({ group: 'color', value: c, use })
    }
    if ([...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim())) {
      num('size', s.fontSize)
      num('line', s.lineHeight)
      styles.push({ group: 'font', value: s.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '') })
      colour(s.color, 'text')
    }
    for (const side of sides) {
      num('space', s[`padding${side}`])
      num('space', s[`margin${side}`])
      if (px(s[`border${side}Width`]) && !/none|hidden/.test(s[`border${side}Style`])) colour(s[`border${side}Color`], 'border')
    }
    num('space', s.rowGap)
    num('space', s.columnGap)
    for (const corner of ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'] as const) num('radius', s[`border${corner}Radius`])
    colour(s.backgroundColor, el === root || el === document.body ? 'page' : 'fill')
  }
  return { parts, styles }
}

const dataPart = (name: string) => `[data-part="${name.replaceAll('"', '\\"')}"]`

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
}

function drawingUrl(d: string): string {
  return /^[a-z][a-z0-9+.-]*:/i.test(d) ? d : pathToFileURL(resolve(d)).href
}

async function openDrawing(page: Page, url: string, width: number, offline: boolean): Promise<Page> {
  const d = await page.context().newPage()
  await d.setViewportSize({ width, height: page.viewportSize()?.height ?? 800 })
  if (offline) {
    const origin = new URL(url).origin
    await d.route('**/*', (r) => {
      const u = r.request().url()
      const own = u.startsWith('file:') || u.startsWith('data:') || (origin !== 'null' && new URL(u).origin === origin)
      return own ? r.continue() : r.abort()
    })
  }
  await d.goto(url, { waitUntil: 'load' })
  await settle(d)
  return d
}

const askFor = (names: string[], given: Record<string, MatchPart>, side: 'drawing' | 'page', part?: string): Ask => {
  const sel = (n: string) => given[n]?.[side] ?? dataPart(n)
  return { parts: names.map((name) => ({ name, sel: sel(name) })), scope: part ? sel(part) : null }
}

/** The claims a drawing holds (derive), read in a new tab beside `page` at `width`. Parts: the `parts` map, then
 *  every data-part name the drawing carries. With `part`, only inside the first shown box of that part. */
export async function readDrawing(page: Page, drawing: string, opts: ReadOptions): Promise<ClaimsFile> {
  return (await readDrawingWithStyles(page, drawing, opts, false)).claims
}

type ReadOptions = { width: number; where: Claim['where']; part?: string; parts?: Record<string, MatchPart>; band?: number; offline?: boolean }

/** readDrawing, and from the same measuring pass every style value the drawing uses, each named by the drawing's file
 *  name (src/styles' draftStyles turns them into the styles diff). */
export async function readDrawingWithStyles(
  page: Page,
  drawing: string,
  opts: ReadOptions,
  styles = true,
): Promise<{ claims: ClaimsFile; measured: Measurement[] }> {
  const url = drawingUrl(drawing)
  const d = await openDrawing(page, url, opts.width, opts.offline ?? true)
  try {
    const given = opts.parts ?? {}
    const tagged = await d.evaluate(() => [...new Set([...document.querySelectorAll('[data-part]')].map((e) => e.getAttribute('data-part')!))])
    const names = [...new Set([...Object.keys(given), ...tagged, ...(opts.part ? [opts.part] : [])])]
    const shape = await d.evaluate(measure, { ...askFor(names, given, 'drawing', opts.part), styles })
    const label = (url.split('/').pop() ?? url).split('?')[0]
    return {
      claims: derive(shape, { where: opts.part ? { ...opts.where, part: opts.part } : opts.where, band: opts.band }),
      measured: (shape.styles ?? []).map((s) => ({ ...s, drawing: label })),
    }
  } finally {
    await d.close()
  }
}

/** Every claim judged on `page` as it is now. Parts are found by the `parts` map, else by data-part. When every claim
 *  is about one part (where.part), only that part is measured, with the page first resized until the part is as
 *  wide as its drawn width (its one-part width claim); the page's size is put back after. */
export async function checkPage(
  page: Page,
  file: ClaimsFile,
  opts: { parts?: Record<string, MatchPart>; reasons?: Record<string, string>; said?: string } = {},
): Promise<Line[]> {
  const names = [...new Set(file.claims.flatMap((c) => c.parts))]
  const part = file.claims[0]?.where.part
  const scoped = part !== undefined && file.claims.every((c) => c.where.part === part) ? part : undefined
  const ask = askFor(names, opts.parts ?? {}, 'page', scoped)
  if (!scoped) return judge(file, await page.evaluate(measure, ask), opts)
  const drawn = file.claims.find((c) => c.kind === 'width' && c.parts.length === 1 && c.parts[0] === scoped && typeof c.value === 'number')
  const want = drawn?.value as number | undefined
  const before = page.viewportSize() ?? { width: 1024, height: 800 }
  try {
    if (want) {
      let w = Math.round(want)
      for (let i = 0; i < 3; i++) {
        await page.setViewportSize({ width: w, height: before.height })
        await settle(page)
        const got = (await page.evaluate(measure, ask)).parts[scoped]?.boxes[0]
        if (!got || Math.abs(width(got) - want) <= TOL) break
        w = Math.round(w + want - width(got))
      }
    }
    return judge(file, await page.evaluate(measure, ask), opts)
  } finally {
    await page.setViewportSize(before)
    await settle(page)
  }
}

export const matchRules: Family<MatchRoles> = {
  key: 'match',
  defaults: {},
  ids: IDS,
  async check(page: Page, roles: MatchRoles): Promise<Checked[]> {
    if (!roles.drawing) return []
    const url = drawingUrl(roles.drawing)
    const label = (url.split('/').pop() ?? url).split('?')[0] + (roles.part ? ` ${roles.part}` : '')
    const pageWidth = page.viewportSize()?.width ?? 1024
    const drawn = roles.widths?.length ? roles.widths : [1440]
    if (!drawn.includes(pageWidth)) return [{ where: label, findings: [], skipped: `not drawn at ${pageWidth} (drawn at ${drawn.join(', ')})` }]
    // One step: read the drawing into claims, then check the page against them.
    const file = await readDrawing(page, roles.drawing, {
      width: roles.part ? (roles.drawingWidth ?? pageWidth) : pageWidth,
      where: { screen: label },
      part: roles.part,
      parts: roles.parts,
      band: roles.band,
      offline: roles.offline,
    })
    return [{ where: label, findings: findings(await checkPage(page, file, { parts: roles.parts, said: 'drawing' })) }]
  },
}
