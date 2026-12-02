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

/** Each part's shown boxes in page order (document coordinates), and how many of its elements are not shown. */
export interface Shape {
  parts: Record<string, { boxes: Rect[]; hidden: number }>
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

/** Every fact the drawing holds, each checked on the page. Facts that follow from a broken fact are not checked again:
 *  a part that moved is one failure, not one per part inside it. */
export function compare(drawing: Shape, page: Shape, opts: { band?: number } = {}): Finding[] {
  const band = opts.band ?? BAND
  const out: Finding[] = []
  const add = (id: (typeof IDS)[number], ok: boolean, got: string) => out.push({ id, n: 'match', says: SAYS[id], ok, got })
  const count = (s: Shape, n: string) => s.parts[n]?.boxes.length ?? 0
  const first = (s: Shape, n: string) => s.parts[n]?.boxes[0]
  const many = (k: number) => (k === 0 ? 'none' : k === 1 ? 'one' : 'many')

  // Names in the drawing's reading order (top, then left); a part the drawing does not show goes last.
  const names = Object.keys(drawing.parts).sort((a, b) => {
    const ra = first(drawing, a)
    const rb = first(drawing, b)
    if (!ra || !rb) return ra ? -1 : rb ? 1 : a.localeCompare(b)
    return ra.top - rb.top || ra.left - rb.left || a.localeCompare(b)
  })

  // Shown and count. A part on neither side's list (no element at all) reads "not there".
  const live = new Set<string>()
  for (const n of names) {
    const d = count(drawing, n)
    const p = count(page, n)
    const none = (s: Shape) => (s.parts[n]?.boxes.length ?? 0) + (s.parts[n]?.hidden ?? 0) === 0
    // A name with no element on either side (a tag outside the measured part) says nothing.
    if (none(drawing) && none(page)) continue
    const where = (s: Shape, k: number) => (k > 0 ? 'shown' : (s.parts[n]?.hidden ?? 0) > 0 ? 'hidden' : 'not there')
    const shownOk = d > 0 === p > 0
    add('match/shown', shownOk, `${n} ${where(drawing, d)} in drawing, ${where(page, p)} on page`)
    if (d > 0 && p > 0) {
      live.add(n)
      add('match/count', many(d) === many(p), `${n} ${many(d)} (${d}) in drawing, ${many(p)} (${p}) on page`)
    }
  }

  // Place: each part against its holder, outer parts first, then against each part with the same holder (its
  // neighbours). A part that left its holder has moved: the parts it holds move with it, and none of them is checked
  // against a neighbour, so one move is one line.
  const shownNames = names.filter((n) => count(drawing, n) > 0)
  const held = holders(drawing, shownNames)
  const moved = new Set<string>()
  const say = (p: Place, o: string) => (p === 'same' ? `the same box as ${o}` : p === 'around' ? `around ${o}` : `${p} ${o}`)
  const sideSay = (x: string) => (x === 'middle' ? 'in the middle of' : `on the ${x} of`)
  /** The place fact of sub against obj; true when it holds (or the drawing gives no place). */
  const place = (sub: string, obj: string): { ok: boolean; want: Place; da: Rect; db: Rect; pa: Rect; pb: Rect } | null => {
    const da = first(drawing, sub)!
    const db = first(drawing, obj)!
    const pa = first(page, sub)!
    const pb = first(page, obj)!
    const want = placeOf(da, db)
    if (want === 'overlaps') return null
    const got = placeOf(pa, pb)
    add('match/place', got === want, `${sub} ${say(want, obj)} in drawing, ${say(got, 'it')} on page`)
    return { ok: got === want, want, da, db, pa, pb }
  }
  // Depth first: a holder comes before the parts it holds.
  const depth = (n: string): number => (held.get(n) ? 1 + depth(held.get(n)!) : 0)
  for (const sub of [...shownNames].sort((x, y) => depth(x) - depth(y))) {
    const obj = held.get(sub)
    if (!obj || !live.has(sub) || !live.has(obj)) continue
    if (moved.has(obj)) {
      moved.add(sub)
      continue
    }
    const p = place(sub, obj)
    if (!p) continue
    if (!p.ok) {
      moved.add(sub)
      continue
    }
    if (p.want === 'inside') {
      const ds = drawnSide(p.da, p.db, band)
      const ps = sideOf(p.pa, p.pb)
      if (ds) add('match/side', ds === ps, `${sub} sits ${sideSay(ds)} ${obj} in drawing, ${sideSay(ps)} it on page`)
    }
  }
  for (let i = 0; i < shownNames.length; i++) {
    for (let j = 0; j < i; j++) {
      const sub = shownNames[i]
      const obj = shownNames[j]
      if (held.get(sub) !== held.get(obj) || !live.has(sub) || !live.has(obj) || moved.has(sub) || moved.has(obj)) continue
      const p = place(sub, obj)
      if (!p?.ok) continue
      if ((p.want === 'above' || p.want === 'below') && cmp(p.da.left, p.db.left) === '=') {
        const c = cmp(p.pa.left, p.pb.left)
        add('match/edge', c === '=', `${sub} shares its left edge with ${obj} in drawing; on page it starts ${c === '<' ? 'left of' : 'right of'} it`)
      }
      if (p.want === 'left of' || p.want === 'right of') {
        const word = (c: Cmp) => (c === '=' ? 'as wide as' : c === '<' ? 'narrower than' : 'wider than')
        const dw = clear(width(p.da), width(p.db), band)
        const pw = cmp(width(p.pa), width(p.pb))
        if (dw) add('match/width', dw === pw, `${sub} ${word(dw)} ${obj} in drawing, ${word(pw)} it on page`)
      }
    }
  }

  // Pad: each holder against the parts it holds, on both sides, when the holder kept them inside.
  for (const h of shownNames) {
    if (!live.has(h) || moved.has(h)) continue
    const kids = shownNames.filter((n) => held.get(n) === h && live.has(n) && !moved.has(n))
    if (kids.length === 0) continue
    const dh = first(drawing, h)!
    const ph = first(page, h)!
    const inDrawing = kids.flatMap((k) => drawing.parts[k].boxes.filter((r) => within(r, dh)))
    const onPage = kids.flatMap((k) => page.parts[k].boxes.filter((r) => within(r, ph)))
    if (inDrawing.length === 0 || onPage.length === 0) continue
    const dp = pads(dh, inDrawing)
    const pp = pads(ph, onPage)
    for (const [x, y] of PAD_PAIRS) {
      const dc = clear(dp[x], dp[y], band)
      const pc = cmp(pp[x], pp[y])
      if (dc) add('match/pad', dc === pc, `${h} pads ${x} ${dc} ${y} in drawing, ${x} ${pc} ${y} on page`)
    }
  }
  return out
}

// ---- Measuring (runs in the browser) ------------------------------------------------------------------------------

interface Ask {
  parts: { name: string; sel: string }[]
  /** Measure inside the first shown element of this selector only. */
  scope: string | null
}

/** Each named part's shown boxes, in document coordinates. Runs inside the page: it imports nothing. */
function measure(ask: Ask): Shape {
  const shown = (el: Element) => {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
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
  return { parts }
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
    const drawing = await openDrawing(page, url, roles.part ? (roles.drawingWidth ?? pageWidth) : pageWidth, roles.offline ?? true)
    try {
      // The parts: the config's map, then every data-part name the drawing carries.
      const given = roles.parts ?? {}
      const tagged = await drawing.evaluate(() => [...new Set([...document.querySelectorAll('[data-part]')].map((e) => e.getAttribute('data-part')!))])
      const names = [...new Set([...Object.keys(given), ...tagged, ...(roles.part ? [roles.part] : [])])]
      const sel = (n: string, side: 'drawing' | 'page') => given[n]?.[side] ?? dataPart(n)
      const ask = (side: 'drawing' | 'page'): Ask => ({
        parts: names.map((name) => ({ name, sel: sel(name, side) })),
        scope: roles.part ? sel(roles.part, side) : null,
      })
      const shape = await drawing.evaluate(measure, ask('drawing'))

      // Part level: resize the built page until its part is as wide as the drawn part (the page's own margins kept).
      let built: Shape
      if (roles.part) {
        const want = shape.parts[roles.part]?.boxes[0]
        const before = page.viewportSize() ?? { width: pageWidth, height: 800 }
        try {
          if (want) {
            let w = Math.round(width(want))
            for (let i = 0; i < 3; i++) {
              await page.setViewportSize({ width: w, height: before.height })
              await settle(page)
              const got = (await page.evaluate(measure, ask('page'))).parts[roles.part]?.boxes[0]
              if (!got || Math.abs(width(got) - width(want)) <= TOL) break
              w = Math.round(w + width(want) - width(got))
            }
          }
          built = await page.evaluate(measure, ask('page'))
        } finally {
          await page.setViewportSize(before)
          await settle(page)
        }
      } else built = await page.evaluate(measure, ask('page'))
      return [{ where: label, findings: compare(shape, built, { band: roles.band }) }]
    } finally {
      await drawing.close()
    }
  },
}
