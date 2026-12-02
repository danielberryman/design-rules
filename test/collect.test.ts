// collect measures a real page in Chromium: what it counts as drawn words is what the rules balance.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { collect } from '../src/collect.ts'

let browser: Browser
beforeAll(async () => {
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
})

const page = (body: string) => `<!doctype html><style>
  body { margin: 0; font: 16px/1.4 sans-serif; }
  .box { position: relative; width: 300px; padding: 16px; border: 1px solid #999; background: #fff; }
  .sr { position: absolute; width: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .old-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
</style>${body}`

async function texts(html: string) {
  const p = await browser.newPage()
  await p.setContent(html)
  const [m] = await p.evaluate(collect, { name: 'Box', box: '.box' })
  await p.close()
  return m.model.texts
}

describe('collect', () => {
  it('counts the words a reader sees', async () => {
    expect(await texts(page('<div class="box"><p style="margin:0">Pack the books</p></div>'))).toHaveLength(1)
  })

  it('skips words only a screen reader gets (clipped to nothing)', async () => {
    const seen = '<p style="margin:0">Pack the books</p>'
    const hidden = '<div class="sr" style="top:24px">Parts</div><div class="old-sr" style="top:30px">More</div>'
    expect(await texts(page(`<div class="box">${hidden}${seen}</div>`))).toEqual(await texts(page(`<div class="box">${seen}</div>`)))
  })
})

// The default box (owner 2026-12-01): with no box selector, the component family measures every box a person sees.
// Measured on the kit's stories at 390px: each card and panel has an edge on all four sides; the tab strip has a fill
// and a shadow; the frame's top bar has a fill unlike what is behind it. A text-only button, a tag, an input and a
// divider have no child element; the theme root is the first painted layer, so it is the page, not a box on it.
import { check } from '../src/relations.ts'

async function measure(html: string, roles: { name: string; box?: string } = { name: 'Box' }, width = 390) {
  const p = await browser.newPage({ viewport: { width, height: 640 } })
  await p.setContent(html)
  const ms = await p.evaluate(collect, roles)
  await p.close()
  return ms
}

describe('collect: the default box', () => {
  it('finds each part drawn as a surface that holds other parts, and skips the page surface', async () => {
    const ms = await measure(`<!doctype html><style>body{margin:0;font:16px/1.4 sans-serif} p{margin:0}</style>
      <div class="theme" style="background:#123;padding:16px">
        <div class="card" style="border:1px solid #888;padding:8px"><p>Pack</p></div>
        <div class="strip" style="background:#234;box-shadow:0 1px 2px #000"><button>One</button><button>Two</button></div>
        <header class="bar" style="background:#345;border-bottom:1px solid #888"><span>Station</span></header>
        <div class="row" style="border-bottom:1px solid #888"><span>Plain row</span></div>
        <button class="text" style="border:1px solid #888">Only words</button>
      </div>`)
    expect(ms.map((m) => m.where)).toEqual(['div.card #1', 'div.strip #1', 'header.bar #1'])
  })
})

// inside-parent (owner 2026-12-01): on a 390px phone a tab strip (button.stationkit-segmented-toggle-btn) ran to 398px,
// out of its card, and no rule saw it.
describe('inside-parent: a part does not stick out past the box that holds it', () => {
  const card = (strip: string, cardStyle = '') => `<!doctype html><style>body{margin:0;padding:8px;font:16px/1.4 sans-serif}
    .card{border:1px solid #888;padding:8px;width:340px;${cardStyle}} .tabs{display:flex;gap:4px} .tab{flex:none;width:90px}</style>
    <div class="card"><div class="tabs">${strip}</div></div>`
  const four = '<button class="tab">Talk</button><button class="tab">Waits</button><button class="tab">Forms</button><button class="tab">More</button>'
  const rule = async (html: string) => check((await measure(html, { name: 'Card', box: '.card' }))[0].model).find((f) => f.id === 'inside-parent')

  it('passes parts that fit', async () => {
    expect((await rule(card('<button class="tab">Talk</button><button class="tab">Waits</button>')))?.ok).toBe(true)
  })
  it('fails a tab strip that runs out of its card, and names the part and the holder', async () => {
    const f = await rule(card(four))
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('button.tab')
    expect(f?.got).toContain('div.card')
  })
  it('passes when the holder scrolls', async () => {
    expect((await rule(card(four, 'overflow-x:auto')))?.ok).toBe(true)
  })
  it('passes when a part between them clips by design', async () => {
    expect((await rule(card(four).replace('.tabs{display:flex', '.tabs{overflow:hidden;display:flex')))?.ok).toBe(true)
  })
})
