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

// balanced on every box (owner 2026-12-01): measured on hub's real screens. A full-height rail (natural 284 of 800),
// a frame held to min-height 100vh, a grid cell stretched to its row, a tab with a set height: none has its height
// from its content, so top = bottom is not its fault. A panel sized by its content still fails 17 vs 12.
describe('balanced: top = bottom only for a box whose height comes from its content', () => {
  const balanced = async (html: string, roles: { name: string; box?: string } = { name: 'Card', box: '.card' }, width = 390) =>
    (await measure(`<!doctype html><style>body{margin:0;font:16px/1.4 sans-serif} p{margin:0}
      .card{border:1px solid #888;background:#fff;padding:17px 12px 12px}</style>${html}`, roles, width)).map((m) => check(m.model).find((f) => f.id === 'balanced'))

  it('fails a content-sized panel with top 17, bottom 12 (a column, as hub stacks its panels)', async () => {
    const [f] = await balanced('<div style="display:flex;flex-direction:column;padding:16px"><section class="card"><p>Share</p></section></div>')
    expect(f?.ok).toBe(false)
  })
  it('fails it too when the panel grows in a row (flex: 1) but its height still comes from its content', async () => {
    const [f] = await balanced('<div style="display:flex;align-items:flex-start;gap:8px;padding:16px"><section class="card" style="flex:1"><p>Share this page with the people who need it</p></section><div style="width:200px;height:40px"></div></div>')
    expect(f?.ok).toBe(false)
  })
  it('skips top = bottom in a grid cell stretched to a taller neighbour', async () => {
    const [f] = await balanced('<div style="display:grid;grid-template-columns:1fr 1fr;padding:16px"><section class="card" style="padding:16px"><p>Short</p></section><div style="height:300px"></div></div>')
    expect(f?.ok).toBe(true)
    expect(f?.got).toContain('height set by layout')
  })
  it('skips top = bottom in a full-height rail (set height) and a frame held to min-height', async () => {
    const [rail] = await balanced('<nav class="card" style="height:600px;padding:16px"><p>Talk</p></nav>')
    const [frame] = await balanced('<div class="card" style="min-height:640px;padding:16px"><p>Page</p></div>')
    expect([rail?.ok, frame?.ok]).toEqual([true, true])
  })
  it('still fails left ≠ right in a stretched box', async () => {
    const [f] = await balanced('<nav class="card" style="height:600px;padding:16px 20px 16px 8px"><p>Talk</p></nav>')
    expect(f?.ok).toBe(false)
  })
  it('skips top = bottom in a default box as wide as the page (a frame, a top bar), not in a named one', async () => {
    const bar = '<header class="card" style="background:#eee;padding:17px 12px 40px"><p>Station</p><span>Menu</span></header>'
    const [dflt] = await balanced(bar, { name: 'Box' })
    expect(dflt?.ok).toBe(true)
    expect(dflt?.got).toContain('page-wide')
    const [named] = await balanced(bar)
    expect(named?.ok).toBe(false)
  })
})

// rules-3 (2026-12-02): content is what a person sees, not only words. On /replay each FormCard ends in two screenshots
// (img), so "bottom 1282" was the pictures, not a stretched panel. On /station-kit-preview a Panel ends in an icon-only
// outline button: a drawn part with no words, so the rule missed it and read bottom 20 for 14.
describe('balanced: pictures and drawn parts with no words are content', () => {
  const balancedOf = async (inner: string) =>
    check((await measure(`<!doctype html><style>body{margin:0;font:16px/1.4 sans-serif} p{margin:0}
      .card{border:1px solid #888;background:#fff;padding:16px}</style><div class="card">${inner}</div>`, { name: 'Card', box: '.card' }))[0].model).find((f) => f.id === 'balanced')

  it('ends at a picture under the words, not at the words', async () => {
    const pic = '<img alt="" style="display:block;width:100%;height:200px;background:#ccc" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">'
    const f = await balancedOf(`<p style="line-height:1;text-box:trim-both cap alphabetic">Step one</p>${pic}`)
    expect(f?.got).toContain('bottom 16,')
  })
  it('ends at an icon-only button with a fill, as at a button with words', async () => {
    const icon = '<button aria-label="Add" style="display:block;margin:0;padding:0;width:40px;height:40px;border:1px solid #888;background:#fff"><svg width="16" height="16"><rect width="16" height="16"/></svg></button>'
    const f = await balancedOf(`<p style="line-height:1;text-box:trim-both cap alphabetic">Buttons</p>${icon}`)
    expect(f?.got).toContain('bottom 16,')
  })
})

// rules-3: a row pushed to the end (justify-content: flex-end, StationFrame's focus head) has no left edge of its
// own: its left edge is wherever the words end, so it never lines up with anything on purpose.
describe('left-edges: a row pushed to the end has no left edge', () => {
  it('skips a button in a flex-end row that lands 2px off a text edge', async () => {
    const html = `<!doctype html><style>body{margin:0;font:16px/1.4 sans-serif} p{margin:0}
      .card{border:1px solid #888;background:#fff;padding:16px;width:200px}</style>
      <div class="card"><div style="display:flex;justify-content:flex-end"><a style="display:block;width:196px;border:1px solid #888;background:#eee">Open as page</a></div>
      <p>Pack the books</p><p>Plan the move</p></div>`
    const [m] = await measure(html, { name: 'Card', box: '.card' })
    // The link is 198 wide in a 200 row, so its left edge sits 2px right of the words' edge.
    expect(m.model.texts.some((t) => Math.abs(t.left - m.model.texts[m.model.texts.length - 1].left) > 1)).toBe(true)
    expect(check(m.model).find((f) => f.id === 'left-edges')?.ok).toBe(true)
  })
})

// rules-3: on /channel a ListCard's rows are ghost buttons and its last row holds a Badge. balanced read the ghost
// button by its words (top 27.5) and the Badge by its fill (bottom 8.5), so no CSS could make them equal. A control is
// measured by its box, as a filled part is: its box is its target, and it shows on hover and focus.
describe('balanced: a control counts by its box, with or without a fill', () => {
  it('passes a card whose first row is a ghost button and whose last row is a badge, each 16 from the edge', async () => {
    const html = `<!doctype html><style>body{margin:0;font:16px/1.5 sans-serif}
      .card{border:1px solid #888;background:#fff;padding:16px;width:300px;display:flex;flex-direction:column;align-items:flex-start;gap:8px}
      button{all:unset;display:block;padding:4px 8px;line-height:24px} .badge{display:block;padding:4px 8px;line-height:24px;background:#ddd}</style>
      <div class="card"><button>Conversation</button><span class="badge">Closed</span></div>`
    const [m] = await measure(html, { name: 'Card', box: '.card' })
    const f = check(m.model).find((x) => x.id === 'balanced')
    expect(f?.got).toContain('top 16, bottom 16,')
  })
})
