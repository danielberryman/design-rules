// Words rules read the text a screen shows. Real cases from one hub screen on a phone (2026-12-01): a raw kind:uuid id
// in a sentence, a raw slug after "Due", a breadcrumb "Share proof › Share proof", and "Test · — · No check yet".
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { checkWords, collectWords, type WordsRoles } from '../src/words.ts'

let browser: Browser
beforeAll(async () => {
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
})

async function findings(body: string, roles: WordsRoles = {}) {
  const p = await browser.newPage({ viewport: { width: 360, height: 640 } })
  await p.setContent(`<!doctype html><html lang="en"><body>${body}</body></html>`)
  const m = await p.evaluate(collectWords, roles)
  await p.close()
  return checkWords(m, roles)
}
const rule = async (body: string, id: string, roles: WordsRoles = {}) => (await findings(body, roles)).find((f) => f.id === id)

describe('raw-id: shown text holds no UUID, long hex id or kind:uuid token', () => {
  it('fails a kind:uuid token in a sentence, and names the element and the text', async () => {
    const f = await rule(
      `<p class="due">share-piece:4cf1848f-45d0-4729-aaff-d44254d53eae in Every piece is shared in time.</p>`,
      'raw-id',
    )
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('p.due')
    expect(f?.got).toContain('share-piece:4cf1848f-45d0-4729-aaff-d44254d53eae')
  })
  it('fails a bare UUID and a hex id of 12 or more characters', async () => {
    expect((await rule(`<span>4cf1848f-45d0-4729-aaff-d44254d53eae</span>`, 'raw-id'))?.ok).toBe(false)
    expect((await rule(`<span>Commit 9f3a2b1c0d4e</span>`, 'raw-id'))?.ok).toBe(false)
  })
  it('passes plain words, numbers and short hex such as a colour', async () => {
    const f = await rule(`<p>Pack 12 boxes by 2026-12-01, colour #a1b2c3, phone 555123456789.</p>`, 'raw-id')
    expect(f?.ok).toBe(true)
  })
  it('skips code, hidden text, aria-hidden text and data-words-skip', async () => {
    const id = '4cf1848f-45d0-4729-aaff-d44254d53eae'
    const f = await rule(
      `<code>${id}</code><pre>${id}</pre><kbd>${id}</kbd><samp>${id}</samp><textarea>${id}</textarea>
       <input value="${id}"><span style="display:none">${id}</span><span aria-hidden="true">${id}</span>
       <span data-words-skip><b>${id}</b></span>`,
      'raw-id',
    )
    expect(f?.ok).toBe(true)
  })
})

describe('raw-slug: shown text holds no lowercase-hyphen token', () => {
  it('fails a raw slug in a sentence', async () => {
    const f = await rule(`<p class="due">Due share-proof in 3 days</p>`, 'raw-slug')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('p.due')
    expect(f?.got).toContain('share-proof')
  })
  it('passes a slug inside code, a URL, or text marked as code', async () => {
    const f = await rule(
      `<p>Run <code>share-proof</code> now.</p><p>See https://example.com/share-proof/next-step today.</p>
       <span role="code">share-proof</span><span data-code>share-proof</span>`,
      'raw-slug',
    )
    expect(f?.ok).toBe(true)
  })
  it('passes common short-prefix words such as e-mail and x-ray, and capitalised words', async () => {
    const f = await rule(`<p>Send an e-mail and a co-op x-ray. Follow-Up on Monday.</p>`, 'raw-slug')
    expect(f?.ok).toBe(true)
  })
})

describe('repeat-neighbour: neighbour items of a breadcrumb or nav never show the same text', () => {
  it('fails two neighbour crumbs with the same name', async () => {
    const f = await rule(
      `<nav aria-label="Breadcrumb" class="crumbs"><ol><li><a href="#">Projects</a></li><li><a href="#">Share proof</a></li><li>Share proof</li></ol></nav>`,
      'repeat-neighbour',
    )
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('nav.crumbs')
    expect(f?.got).toContain('Share proof')
  })
  it('fails the same crumb twice with a separator between and no list', async () => {
    const f = await rule(`<div aria-label="breadcrumb"><a href="#">Share proof</a> <span>›</span> <span>Share proof</span></div>`, 'repeat-neighbour')
    expect(f?.ok).toBe(false)
  })
  it('passes a nav whose same names are not neighbours', async () => {
    const f = await rule(`<nav><ul><li>Home</li><li>Talk</li><li>Home</li></ul></nav>`, 'repeat-neighbour')
    expect(f?.ok).toBe(true)
  })
})

describe('empty-mark: no placeholder mark stands for a value', () => {
  it('fails a dash between separators, and names the element and the text', async () => {
    const f = await rule(`<p class="meta">Test · — · No check yet</p>`, 'empty-mark')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('p.meta')
    expect(f?.got).toContain('Test · — · No check yet')
  })
  it('fails a cell that shows only a mark such as null, NaN or Invalid Date', async () => {
    for (const mark of ['—', '–', '-', 'n/a', 'N/A', 'null', 'undefined', 'NaN', 'Invalid Date']) {
      expect((await rule(`<table><tr><td>Due</td><td>${mark}</td></tr></table>`, 'empty-mark'))?.ok, mark).toBe(false)
    }
  })
  it('fails a label followed by a mark', async () => {
    expect((await rule(`<p>Due: n/a</p>`, 'empty-mark'))?.ok).toBe(false)
  })
  it('passes dashes inside text, a range, and the word null in a sentence', async () => {
    const f = await rule(`<p>Pages 1–3 — then rest. A null result is fine. Up-to-date.</p>`, 'empty-mark')
    expect(f?.ok).toBe(true)
  })
})

describe('avoid-word: a shown word on the avoid list fails, case-insensitive, whole word', () => {
  const roles: WordsRoles = { avoid: [{ word: 'inbox', use: 'Waits on me' }, { word: 'check item' }] }
  it('fails a word on the list, and names the element, the text and the word to use', async () => {
    const f = await rule(`<h2 class="title">Your Inbox</h2>`, 'avoid-word', roles)
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('h2.title')
    expect(f?.got).toContain('Your Inbox')
    expect(f?.got).toContain('Waits on me')
  })
  it('fails a phrase on the list', async () => {
    expect((await rule(`<p>Add a Check Item.</p>`, 'avoid-word', roles))?.ok).toBe(false)
  })
  it('passes a word that only holds a listed word', async () => {
    expect((await rule(`<p>Inboxes and checks.</p>`, 'avoid-word', roles))?.ok).toBe(true)
  })
  it('passes every page when the list is empty', async () => {
    expect((await rule(`<p>Inbox</p>`, 'avoid-word'))?.ok).toBe(true)
  })
})

describe('words rules', () => {
  it('give one finding per rule, with raw-slug at warn', async () => {
    const fs = await findings('<p>Plan the move</p>')
    expect(fs.map((f) => f.id)).toEqual(['raw-id', 'raw-slug', 'repeat-neighbour', 'empty-mark', 'avoid-word'])
    expect(fs.every((f) => f.ok)).toBe(true)
    expect(fs.find((f) => f.id === 'raw-slug')?.level).toBe('warn')
  })
})
