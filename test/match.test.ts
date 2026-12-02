// match: a built page keeps the relations of its drawing. A part that sits below another in the drawing and beside it
// on the page is one failure line; a page with other sizes, fonts and row counts that keeps every relation passes.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { format, run, type Config } from '../src/run.ts'
import { compare } from '../src/match.ts'

const fixture = (name: string) => resolve(import.meta.dirname, 'fixtures', name)
const url = (name: string) => pathToFileURL(fixture(name)).href

// The drawing names its parts with data-part; the built page is found by the selector map, as a hub screen is.
const config = (page: string): Config => ({
  pages: { urls: [url(page)] },
  width: 800,
  rules: { components: 'off', page: 'off', screen: 'off', axe: 'off', words: 'off' },
  match: {
    drawing: fixture('match-drawing.html'),
    widths: [800],
    parts: { PageHead: { page: '.kit-head' }, ListCard: { page: '.kit-list' }, PromiseLine: { page: '.kit-line' } },
  },
})

describe('match', () => {
  it('fails a part that moved from below another to beside it, in one line', async () => {
    const r = await run(config('match-beside.html'))
    expect(r.errors).toEqual([])
    const out = format(r)
    expect(out).toMatch(/^FAIL .*match\/place: ListCard below PageHead in drawing, right of it on page/m)
    // The move is one failure: the rows inside the list follow it and do not fail again.
    expect(r.failures).toHaveLength(1)
  })

  it('passes a page with other sizes, words and row counts that keeps every relation', async () => {
    const r = await run(config('match-same.html'))
    expect(r.errors).toEqual([])
    expect(format(r)).not.toContain('FAIL')
    expect(r.checks).toBeGreaterThan(0)
  })
})

// The other naming way: the drawing is found by the selector map (it carries no data-part) and the page by data-part.
describe('match: parts named by a selector map in the drawing', () => {
  it('finds the same move with the sides swapped', async () => {
    const page = `data:text/html,${encodeURIComponent(
      '<!doctype html><body style="margin:0"><h1 data-part="PageHead" style="margin:0">Scan</h1><div data-part="ListCard" style="padding:8px"><p data-part="PromiseLine">One</p></div></body>',
    )}`
    const r = await run({
      pages: { urls: [page] },
      width: 800,
      rules: { components: 'off', page: 'off', screen: 'off', axe: 'off', words: 'off' },
      match: {
        drawing: fixture('match-beside.html'),
        widths: [800],
        parts: { PageHead: { drawing: '.kit-head' }, ListCard: { drawing: '.kit-list' }, PromiseLine: { drawing: '.kit-line' } },
      },
    })
    expect(r.errors).toEqual([])
    const out = format(r)
    expect(out).toMatch(/match\/place: ListCard right of PageHead in drawing, below it on page/)
    expect(out).toMatch(/match\/count: PromiseLine many \(2\) in drawing, one \(1\) on page/)
  })
})

describe('match: compare', () => {
  const box = (top: number, left: number, bottom: number, right: number) => ({ top, left, bottom, right })
  it('reports a part the drawing shows and the page hides', () => {
    const fs = compare(
      { parts: { Where: { boxes: [box(0, 0, 100, 200)], hidden: 0 } } },
      { parts: { Where: { boxes: [], hidden: 1 } } },
    )
    expect(fs.filter((f) => !f.ok).map((f) => f.got)).toEqual(['Where shown in drawing, hidden on page'])
  })
  it('reads paddings as an order, never a size', () => {
    const drawn = { parts: { Card: { boxes: [box(0, 0, 100, 200)], hidden: 0 }, Row: { boxes: [box(8, 12, 92, 188)], hidden: 0 } } }
    const same = { parts: { Card: { boxes: [box(0, 0, 300, 900)], hidden: 0 }, Row: { boxes: [box(4, 30, 296, 870)], hidden: 0 } } }
    const flipped = { parts: { Card: { boxes: [box(0, 0, 300, 900)], hidden: 0 }, Row: { boxes: [box(30, 4, 270, 896)], hidden: 0 } } }
    expect(compare(drawn, same).filter((f) => !f.ok)).toEqual([])
    expect(compare(drawn, flipped).filter((f) => !f.ok).map((f) => f.got)).toEqual(['Card pads top < left in drawing, top > left on page'])
  })
})

// A drawing is rough: a comparison fact is read from it only when its difference is clear (the larger value at least
// 25% larger, and more than TOL apart). A small difference says "no fact", so the page may go either way.
describe('match: clear facts only', () => {
  const rough = (band?: number): Config => ({
    pages: { urls: [url('match-rough-page.html')] },
    width: 800,
    rules: { components: 'off', page: 'off', screen: 'off', axe: 'off', words: 'off' },
    match: {
      drawing: fixture('match-rough-drawing.html'),
      widths: [800],
      ...(band === undefined ? {} : { band }),
      parts: { ListCard: { page: '.kit-list' }, PromiseLine: { page: '.kit-line' } },
    },
  })
  it('does not fail a page that flips a pad order the drawing drew by a little (14 against 16)', async () => {
    const r = await run(rough())
    expect(r.errors).toEqual([])
    expect(format(r)).not.toContain('FAIL')
    expect(r.checks).toBeGreaterThan(0)
  })
  it('reads every difference as a fact with band 0', async () => {
    const r = await run(rough(0))
    expect(format(r)).toMatch(/match\/pad: ListCard pads top < left in drawing, top > left on page/)
  })
  const box = (top: number, left: number, bottom: number, right: number) => ({ top, left, bottom, right })
  it('reads no side from a part 8 px off the middle of a wide holder', () => {
    const drawn = { parts: { Screen: { boxes: [box(0, 0, 500, 1000)], hidden: 0 }, Head: { boxes: [box(10, 8, 50, 1000)], hidden: 0 } } }
    const page = { parts: { Screen: { boxes: [box(0, 0, 500, 1000)], hidden: 0 }, Head: { boxes: [box(10, 0, 50, 600)], hidden: 0 } } }
    expect(compare(drawn, page).filter((f) => f.id === 'match/side')).toEqual([])
  })
  it('still reads a side from a small part near one edge', () => {
    const drawn = { parts: { Screen: { boxes: [box(0, 0, 500, 1000)], hidden: 0 }, Tag: { boxes: [box(10, 8, 50, 108)], hidden: 0 } } }
    const page = { parts: { Screen: { boxes: [box(0, 0, 500, 1000)], hidden: 0 }, Tag: { boxes: [box(10, 892, 50, 992)], hidden: 0 } } }
    expect(compare(drawn, page).filter((f) => !f.ok && f.id === 'match/side').map((f) => f.got)).toEqual(['Tag sits on the left of Screen in drawing, on the right of it on page'])
  })
  it('keeps an equal the drawing drew exactly (within TOL) as a fact', () => {
    const drawn = { parts: { Card: { boxes: [box(0, 0, 100, 200)], hidden: 0 }, Row: { boxes: [box(8, 12, 92, 188)], hidden: 0 } } }
    const lopsided = { parts: { Card: { boxes: [box(0, 0, 300, 900)], hidden: 0 }, Row: { boxes: [box(8, 12, 292, 860)], hidden: 0 } } }
    expect(compare(drawn, lopsided).filter((f) => !f.ok).map((f) => f.got)).toEqual([
      'Row sits in the middle of Card in drawing, on the left of it on page',
      'Card pads left = right in drawing, left < right on page',
    ])
  })
  it('reads no width order from two parts side by side that differ by a little', () => {
    const drawn = { parts: { A: { boxes: [box(0, 0, 50, 100)], hidden: 0 }, B: { boxes: [box(0, 110, 50, 220)], hidden: 0 } } }
    const page = { parts: { A: { boxes: [box(0, 0, 50, 300)], hidden: 0 }, B: { boxes: [box(0, 310, 50, 400)], hidden: 0 } } }
    expect(compare(drawn, page).filter((f) => f.id === 'match/width')).toEqual([])
  })
})

// A drawing is checked only at the widths it was drawn for; another width skips the family and says so once.
describe('match: drawn widths', () => {
  const at = (widths: number[], drawn?: number[]): Config => ({
    pages: { urls: [url('match-beside.html')] },
    widths,
    rules: { components: 'off', page: 'off', screen: 'off', axe: 'off', words: 'off' },
    match: {
      drawing: fixture('match-drawing.html'),
      ...(drawn ? { widths: drawn } : {}),
      parts: { PageHead: { page: '.kit-head' }, ListCard: { page: '.kit-list' }, PromiseLine: { page: '.kit-line' } },
    },
  })
  it('skips a width the drawing was not drawn for, with one line and no FAIL', async () => {
    const r = await run(at([390], [800]))
    expect(r.errors).toEqual([])
    const out = format(r)
    expect(out).not.toContain('FAIL')
    expect(out.match(/^SKIP .*match-drawing\.html.*not drawn at 390/gm)).toHaveLength(1)
  })
  it('checks only 1440 when the config names no widths', async () => {
    const r = await run(at([1440, 800]))
    const out = format(r)
    expect(out).toMatch(/^FAIL .*match\/place: .*\[default @1440\]$/m)
    expect(out).not.toMatch(/@800\]/)
    expect(out).toMatch(/^SKIP .*not drawn at 800/m)
  })
})
