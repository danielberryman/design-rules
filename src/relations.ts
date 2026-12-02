// kit rules (owner 2026-12-01): relation rules for the kit, as data. Each rule states a relation between sizes the
// page draws (not a fixed number), so one rule holds in every theme, every scale and a theme inside a theme.
// Sources: docs/research/reports/Measurable visual design rules.md, starter rules 4-9. collect.ts measures a story
// into a Model; a rule reads only the Model, so this file runs with no browser.

export interface Rect {
  top: number
  left: number
  bottom: number
  right: number
}

export interface Row {
  rect: Rect
  /** The union of the row's text boxes, each from cap top to baseline. */
  text: Rect
  lines: number
  /** CSS text-box-trim cuts this row's edge words to cap or baseline, so it is shorter on purpose. */
  trimmed?: boolean
}

/** A content edge. end: it sits in a row pushed to the end (justify-content: flex-end), so its left edge is where its
 *  words end, never an edge it lines up on. */
export interface Edge extends Rect {
  end?: boolean
}

export interface Rounded {
  /** What the part is, for the report line. */
  name: string
  rect: Rect
  radius: number
}

export interface Model {
  box: {
    outer: Rect
    /** The border box minus the border. */
    inner: Rect
    radius: number
    padLeft: number
    padRight: number
    /** Where the box's height comes from. content: its own content and padding. layout: a set height or min-height,
     *  or a flex or grid parent stretches or shrinks it. page: a default box as wide as the page (a frame, a top bar).
     *  Left out: content. */
    heightFrom?: 'content' | 'layout' | 'page'
  }
  /** The heading's text box, or null when the story draws no heading. */
  heading: Rect | null
  rows: Row[]
  /** Content edges: lines of loose text, pictures (img, video, canvas), and the outer edge of each filled part (a button,
   *  a chip) that holds text or a picture. */
  texts: Edge[]
  /** Every part inside the box with a corner and a fill or an edge. */
  rounded: Rounded[]
  /** Parts drawn past the box's edge, by how much, and the box that holds them. Left out: not measured. */
  outside?: { part: string; holder: string; by: number }[]
}

export interface Result {
  ok: boolean
  /** The measured numbers, short: what a fix needs to know. */
  got: string
}

export interface Rule {
  id: string
  /** The rule's number in the research report's starter set, or where it came from. */
  n: number | string
  says: string
  /** null when the story has nothing this rule checks. */
  test: (m: Model) => Result | null
}

/** Half a pixel each side, rounded: two sizes within this are equal. */
export const TOL = 1
/** The smallest corner a nested part keeps, whatever the concentric sum gives. */
export const MIN_RADIUS = 4
const NEAR_MISS = 3

const r1 = (n: number) => Math.round(n * 10) / 10
const union = (rs: readonly Rect[]): Rect | null =>
  rs.length === 0
    ? null
    : {
        top: Math.min(...rs.map((r) => r.top)),
        left: Math.min(...rs.map((r) => r.left)),
        bottom: Math.max(...rs.map((r) => r.bottom)),
        right: Math.max(...rs.map((r) => r.right)),
      }

/** Space from the box's inner top to the first text, and from the last text to the inner bottom. */
function ends(m: Model): { top: number; bottom: number } | null {
  const all = union(m.texts)
  if (!all) return null
  return { top: all.top - m.box.inner.top, bottom: m.box.inner.bottom - all.bottom }
}

function rowGaps(m: Model): number[] {
  return m.rows.slice(1).map((r, i) => r.text.top - m.rows[i].text.bottom)
}

export const RULES: readonly Rule[] = [
  {
    id: 'heading-close',
    n: 4,
    says: 'The heading sits closer to its rows than to the top of the box.',
    test: (m) => {
      if (!m.heading || m.rows.length === 0) return null
      const above = m.heading.top - m.box.inner.top
      const below = m.rows[0].text.top - m.heading.bottom
      return { ok: below < above, got: `heading to row ${r1(below)}, box top to heading ${r1(above)}` }
    },
  },
  {
    id: 'gap-order',
    n: 5,
    says: 'Row gap ≤ heading gap ≤ box padding.',
    test: (m) => {
      const e = ends(m)
      if (!e || !m.heading || m.rows.length === 0) return null
      const pad = Math.min(e.top, e.bottom)
      const head = m.rows[0].text.top - m.heading.bottom
      const gaps = rowGaps(m)
      const row = gaps.length ? Math.max(...gaps) : -Infinity
      const ok = row <= head + TOL && head <= pad + TOL
      return { ok, got: `row ${gaps.length ? r1(row) : '—'}, heading ${r1(head)}, padding ${r1(pad)}` }
    },
  },
  {
    id: 'balanced',
    n: 6,
    says: 'Opposite space is equal: top = bottom to the text, left = right padding.',
    // Top = bottom holds only for a box whose height comes from its content: a stretched box, a set height or a
    // page-wide band places its content on purpose. Text that runs past the box (a negative space) is inside-parent's
    // fault, not this rule's. Left = right padding holds for every box.
    test: (m) => {
      const e = ends(m)
      if (!e) return null
      const from = m.box.heightFrom ?? 'content'
      const why =
        from === 'layout' ? 'height set by layout' : from === 'page' ? 'page-wide box' : e.top < -TOL || e.bottom < -TOL ? 'text runs past the box' : null
      const sides = Math.abs(m.box.padLeft - m.box.padRight) <= TOL
      const ok = sides && (why !== null || Math.abs(e.top - e.bottom) <= TOL)
      const got = `top ${r1(e.top)}, bottom ${r1(e.bottom)}, left ${r1(m.box.padLeft)}, right ${r1(m.box.padRight)}`
      return { ok, got: why ? `${got} (top/bottom not compared: ${why})` : got }
    },
  },
  {
    id: 'concentric',
    n: 7,
    says: 'A part near a corner of the box has corner = max(4, box corner − inset), never more than the box corner. Pills and circles are skipped.',
    test: (m) => {
      const R = m.box.radius
      const o = m.box.outer
      const bad: string[] = []
      let near = 0
      for (const p of m.rounded) {
        // A pill or a circle has no corner to nest.
        if (p.radius >= Math.min(p.rect.bottom - p.rect.top, p.rect.right - p.rect.left) / 2 - TOL) continue
        const dx = Math.min(p.rect.left - o.left, o.right - p.rect.right)
        const dy = Math.min(p.rect.top - o.top, o.bottom - p.rect.bottom)
        const d = Math.max(dx, dy)
        if (d >= R) continue
        near++
        const want = Math.max(MIN_RADIUS, R - d)
        if (p.radius > R + TOL || Math.abs(p.radius - want) > TOL) bad.push(`${p.name} ${r1(p.radius)} (want ${r1(want)})`)
      }
      if (near === 0) return null
      return { ok: bad.length === 0, got: bad.length ? bad.join('; ') : `${near} part(s) concentric` }
    },
  },
  {
    id: 'left-edges',
    n: 8,
    says: 'The heading lines up with the row text, and no two text edges miss by 1-3px.',
    test: (m) => {
      const starts = m.texts.filter((t) => !t.end)
      if (starts.length < 2) return null
      const bad: string[] = []
      if (m.heading && m.rows.length > 0 && Math.abs(m.heading.left - m.rows[0].text.left) > TOL) {
        bad.push(`heading ${r1(m.heading.left - m.box.outer.left)} vs row ${r1(m.rows[0].text.left - m.box.outer.left)}`)
      }
      const lefts = [...new Set(starts.map((t) => r1(t.left)))].sort((a, b) => a - b)
      for (let i = 1; i < lefts.length; i++) {
        const d = lefts[i] - lefts[i - 1]
        if (d > TOL && d <= NEAR_MISS) bad.push(`edges ${r1(lefts[i - 1] - m.box.outer.left)} and ${r1(lefts[i] - m.box.outer.left)} miss by ${r1(d)}`)
      }
      return { ok: bad.length === 0, got: bad.length ? bad.join('; ') : 'edges line up' }
    },
  },
  {
    id: 'rows-same',
    n: 9,
    says: 'Rows with the same line count have the same height and the same text start.',
    test: (m) => {
      if (m.rows.length < 2) return null
      const bad: string[] = []
      const byLines = new Map<number, Row[]>()
      for (const r of m.rows) byLines.set(r.lines, [...(byLines.get(r.lines) ?? []), r])
      for (const [lines, rows] of byLines) {
        if (rows.length < 2) continue
        const hs = rows.filter((r) => !r.trimmed).map((r) => r.rect.bottom - r.rect.top)
        const xs = rows.map((r) => r.text.left)
        if (hs.length > 1 && Math.max(...hs) - Math.min(...hs) > TOL) bad.push(`${lines}-line heights ${hs.map(r1).join('/')}`)
        if (Math.max(...xs) - Math.min(...xs) > TOL) bad.push(`${lines}-line text starts differ by ${r1(Math.max(...xs) - Math.min(...xs))}`)
      }
      return { ok: bad.length === 0, got: bad.length ? bad.join('; ') : `${m.rows.length} rows match` }
    },
  },
  {
    // Owner 2026-12-01: on a 390px phone a tab strip ran to 398px, out of its card.
    id: 'inside-parent',
    n: 'owner 2026-12-01',
    says: 'No part sticks out past the box that holds it, unless the box or a part between scrolls or clips.',
    test: (m) => {
      if (!m.outside) return null
      const bad = m.outside.filter((o) => o.by > TOL)
      const list = bad.slice(0, 3).map((o) => `${o.part} ${r1(o.by)}px past ${o.holder}`).join('; ')
      return { ok: bad.length === 0, got: bad.length ? `${list}${bad.length > 3 ? `; +${bad.length - 3} more` : ''}` : 'every part inside' }
    },
  },
]

export interface Finding {
  id: string
  /** The rule's number or name in its research report. */
  n: number | string
  says: string
  /** 'warn': a broken rule prints WARN and does not fail the run. Left out: a broken rule fails. */
  level?: 'warn'
  ok: boolean
  got: string
}

/** Every rule that applies to the model, in order. */
export function check(m: Model): Finding[] {
  const out: Finding[] = []
  for (const r of RULES) {
    const res = r.test(m)
    if (res) out.push({ id: r.id, n: r.n, says: r.says, ...res })
  }
  return out
}
