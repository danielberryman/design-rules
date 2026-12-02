// Each relation rule passes a balanced box and fails the one fault it names. Models are built by hand, so no browser.
import { describe, expect, it } from 'vitest'
import { check, type Model, type Rect, type Row } from '../src/relations.ts'

const rect = (top: number, left: number, bottom: number, right: number): Rect => ({ top, left, bottom, right })
const row = (top: number, h = 20, left = 16, textPad = 0, lines = 1): Row => ({
  rect: rect(top, 16, top + h, 284),
  text: rect(top + textPad, left, top + h - textPad, 200),
  lines,
})

/** A 300-wide box with a border of 1 and 16 of space on every side: heading text 17-31, gap 8, rows 20 high, gap 4. */
function box(over: Partial<Model> = {}): Model {
  const rows = over.rows ?? [row(39), row(63), row(87)]
  const last = rows[rows.length - 1].text.bottom
  const m: Model = {
    box: { outer: rect(0, 0, last + 16 + 1, 300), inner: rect(1, 1, last + 16, 299), radius: 12, padLeft: 16, padRight: 16 },
    heading: rect(17, 16, 31, 120),
    rows,
    texts: [],
    rounded: [],
    ...over,
  }
  if (!over.texts) m.texts = [...(m.heading ? [m.heading] : []), ...m.rows.map((r) => r.text)]
  return m
}

const result = (m: Model, id: string) => check(m).find((f) => f.id === id)

describe('relation rules', () => {
  it('a balanced box passes every rule that applies', () => {
    expect(check(box()).filter((f) => !f.ok)).toEqual([])
  })

  it('heading-close fails when the heading sits nearer the box top than its rows', () => {
    const m = box()
    m.heading = { ...m.heading!, top: m.box.inner.top + 4, bottom: m.box.inner.top + 18 }
    m.texts[0] = m.heading
    expect(result(m, 'heading-close')?.ok).toBe(false)
  })

  it('gap-order fails when rows sit further apart than the heading sits from them', () => {
    const m = box({ rows: [row(39), row(79), row(119)] })
    expect(result(m, 'gap-order')?.ok).toBe(false)
  })

  it('balanced fails when the bottom space differs from the top, and when left padding differs from right', () => {
    const tall = box()
    tall.box.inner.bottom += 6
    expect(result(tall, 'balanced')?.ok).toBe(false)
    expect(result(box({ box: { ...box().box, padLeft: 16, padRight: 12 } }), 'balanced')?.ok).toBe(false)
  })

  // balanced, owner 2026-12-01: every box on a real screen is now checked. Top = bottom holds only for a box whose
  // height comes from its content; a box that runs past its own edge (a negative space) is inside-parent's fault.
  it('balanced compares top and bottom only when the height comes from the content; left = right always', () => {
    const tall = box()
    tall.box.inner.bottom += 200
    tall.box.heightFrom = 'layout'
    expect(result(tall, 'balanced')?.ok).toBe(true)
    expect(result(tall, 'balanced')?.got).toContain('height set by layout')
    const page = box()
    page.box.inner.bottom += 200
    page.box.heightFrom = 'page'
    expect(result(page, 'balanced')?.ok).toBe(true)
    const sides = box({ box: { ...box().box, padLeft: 16, padRight: 12, heightFrom: 'layout' } })
    expect(result(sides, 'balanced')?.ok).toBe(false)
  })

  it('balanced does not fault a negative space: the text runs past the box', () => {
    const over = box()
    over.box.inner.bottom = over.texts[over.texts.length - 1].bottom - 15
    expect(result(over, 'balanced')?.ok).toBe(true)
    expect(result(over, 'balanced')?.got).toContain('past the box')
  })

  it('concentric passes a corner part of radius box − inset and fails one larger than that', () => {
    const near = (radius: number) => box({ rounded: [{ name: 'fill', rect: rect(4, 4, 40, 296), radius }] })
    expect(result(near(8), 'concentric')?.ok).toBe(true)
    expect(result(near(12), 'concentric')?.ok).toBe(false)
    // A fully round part (a pill or a circle: corner ≥ half its short side) has no corner to nest, so it is skipped.
    expect(result(box({ rounded: [{ name: 'pill', rect: rect(4, 200, 40, 296), radius: 999 }] }), 'concentric')).toBeUndefined()
    // A part far from every corner is not this rule's business.
    expect(result(box({ rounded: [{ name: 'chip', rect: rect(40, 40, 60, 80), radius: 99 }] }), 'concentric')).toBeUndefined()
  })

  it('left-edges fails when the heading does not line up with the row text, or two edges miss by 2px', () => {
    expect(result(box({ rows: [row(39, 20, 24), row(63, 20, 24)] }), 'left-edges')?.ok).toBe(false)
    const m = box()
    m.texts = [...m.texts, rect(100, 18, 114, 90)]
    expect(result(m, 'left-edges')?.ok).toBe(false)
  })

  it('rows-same fails when one-line rows differ in height or text start', () => {
    expect(result(box({ rows: [row(39), row(63, 26)] }), 'rows-same')?.ok).toBe(false)
    expect(result(box({ rows: [row(39), row(63, 20, 20)] }), 'rows-same')?.ok).toBe(false)
    // A row whose edge words are trimmed (CSS text-box-trim) is shorter on purpose: its height is not compared.
    expect(result(box({ rows: [row(39), row(63), { ...row(87, 15), trimmed: true }] }), 'rows-same')?.ok).toBe(true)
    // Rows with different line counts are not compared.
    expect(result(box({ rows: [row(39), row(63, 40, 16, 0, 2)] }), 'rows-same')?.ok).toBe(true)
  })
})
