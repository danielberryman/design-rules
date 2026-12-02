// Screen rules measure a whole screen in Chromium: focus, landmarks, the nested gap chain, section headings, the screen
// title, line length, heading sizes and levels, left edges and the count of primary buttons.
// Source: hub docs/research/reports/Page layout rules and patterns.md, "A starter set of 16 screen rules".
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { checkScreen, collectScreen, type ScreenRoles } from '../src/screen.ts'

let browser: Browser
beforeAll(async () => {
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
})

const style = `<style>
  body { margin: 0; font: 16px/1.4 Arial, sans-serif; }
  main { padding: 16px; }
  h1, h2, h3, h4, p { margin: 0; }
  h1 { font-size: 32px; font-weight: 700; }
  h2 { font-size: 24px; font-weight: 700; }
  h3 { font-size: 18px; font-weight: 700; }
  h4 { font-size: 16px; font-weight: 700; }
  .stack { display: flex; flex-direction: column; }
  button { font: inherit; padding: 8px 12px; }
</style>`

const LONG = 'Pack the books into the small boxes first, then tape each box shut and write the room name on its side. '.repeat(4)

async function findings(body: string, roles: ScreenRoles = {}, width = 360) {
  const p = await browser.newPage({ viewport: { width, height: 640 } })
  await p.setContent(`<!doctype html><html lang="en">${style}<body>${body}</body></html>`)
  const m = await p.evaluate(collectScreen, roles)
  await p.close()
  return checkScreen(m)
}
const rule = async (body: string, id: string, roles: ScreenRoles = {}, width = 360) => (await findings(body, roles, width)).find((f) => f.id === id)

describe('focus-hidden: a fixed or sticky part never fully hides the focused control (WCAG 2.4.11)', () => {
  it('passes a page with a sticky top bar whose controls stay in view', async () => {
    const f = await rule(
      `<header style="position:sticky;top:0;height:48px;background:#eee"><button>Menu</button></header>
       <main><h1>Move</h1><button>Pack</button><div style="height:1200px"></div><button>Done</button></main>`,
      'focus-hidden',
    )
    expect(f?.ok).toBe(true)
  })
  it('fails a control that a fixed bottom bar covers, and names both', async () => {
    const f = await rule(
      `<main><h1>Move</h1><div style="height:540px"></div><button class="pack">Pack</button></main>
       <div class="cookie" style="position:fixed;left:0;right:0;bottom:0;height:120px;background:#eee">Cookies</div>`,
      'focus-hidden',
    )
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('button.pack')
    expect(f?.got).toContain('div.cookie')
  })
  it('passes a control that the fixed bar covers only in part', async () => {
    const f = await rule(
      `<main><h1>Move</h1><div style="height:400px"></div><button style="height:80px">Pack</button></main>
       <div style="position:fixed;left:0;right:0;bottom:0;height:120px;background:#eee">Cookies</div>`,
      'focus-hidden',
    )
    expect(f?.ok).toBe(true)
  })
  it('passes a control inside the fixed bar itself', async () => {
    const f = await rule(
      `<main><h1>Move</h1></main><div style="position:fixed;left:0;right:0;bottom:0;height:120px;background:#eee"><button>Accept</button></div>`,
      'focus-hidden',
    )
    expect(f?.ok).toBe(true)
  })
})

describe('landmarks: one main; top-level landmarks not nested; a repeated landmark has a unique name', () => {
  it('passes header, main, footer and two named navs', async () => {
    const f = await rule(
      `<header><nav aria-label="Main">a</nav></header><main><h1>Move</h1></main><nav aria-label="Pages">b</nav><footer>c</footer>`,
      'landmarks',
    )
    expect(f?.ok).toBe(true)
  })
  it('fails two mains', async () => {
    const f = await rule('<main><h1>Move</h1></main><main>Again</main>', 'landmarks')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('2 main')
  })
  it('fails a screen with no main', async () => {
    const f = await rule('<div><h1>Move</h1></div>', 'landmarks')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('0 main')
  })
  it('fails a contentinfo inside main', async () => {
    const f = await rule('<main><h1>Move</h1><div role="contentinfo">c</div></main>', 'landmarks')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('contentinfo in main')
  })
  it('fails two navs with no names', async () => {
    const f = await rule('<nav>a</nav><main><h1>Move</h1></main><nav>b</nav>', 'landmarks')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('navigation')
  })
  it('uses the project main selector', async () => {
    const f = await rule('<div class="screen" role="main"><h1>Move</h1></div>', 'landmarks', { main: '.screen' })
    expect(f?.ok).toBe(true)
  })
  it('does not let the project main selector stand in for a missing main landmark, but measures inside it', async () => {
    const fs = await findings('<div class="screen"><p class="lead">Step 2</p><h1>Move</h1></div>', { main: '.screen' })
    expect(fs.find((f) => f.id === 'landmarks')?.got).toContain('0 main')
    expect(fs.find((f) => f.id === 'screen-title')?.got).toContain('p.lead')
  })
})

const sec = (gapInside: number) =>
  `<div class="stack" style="gap:${gapInside}px"><h2>Boxes</h2><p>Pack the books.</p><p>Tape the box.</p></div>`

describe('gap-chain: sibling sections sit at least 1.33x further apart than the parts inside them', () => {
  it('passes sections 48 apart with 16 inside', async () => {
    const f = await rule(`<main class="stack" style="gap:48px"><section>${sec(16)}</section><section>${sec(16)}</section></main>`, 'gap-chain')
    expect(f?.ok).toBe(true)
  })
  it('fails sections as close as the parts inside them', async () => {
    const f = await rule(`<main class="stack" style="gap:16px"><section>${sec(16)}</section><section>${sec(16)}</section></main>`, 'gap-chain')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('16')
  })
  it('fails a gap of 1.25x (under the 1.33x margin)', async () => {
    const f = await rule(`<main class="stack" style="gap:20px"><section>${sec(16)}</section><section>${sec(16)}</section></main>`, 'gap-chain')
    expect(f?.ok).toBe(false)
  })
  it('uses the project section selector', async () => {
    const f = await rule(
      `<main class="stack" style="gap:16px"><div class="sec">${sec(16)}</div><div class="sec">${sec(16)}</div></main>`,
      'gap-chain',
      { section: '.sec' },
    )
    expect(f?.ok).toBe(false)
  })
})

describe('section-heading: a section heading is closer to its own content than to the section above', () => {
  it('passes a heading 8 above its content, 48 below the section above', async () => {
    const f = await rule(
      `<main class="stack" style="gap:48px"><section>${sec(8)}</section><section>${sec(8)}</section></main>`,
      'section-heading',
    )
    expect(f?.ok).toBe(true)
  })
  it('fails a heading that floats nearer the section above', async () => {
    const f = await rule(
      `<main class="stack" style="gap:12px"><section>${sec(8)}</section><section><h2 class="far" style="margin-bottom:40px">Tape</h2><p>Tape the box.</p></section></main>`,
      'section-heading',
    )
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('h2.far')
  })
})

// section-heading, widened (owner 2026-12-01): a card held a meta row ("Open · Opened Jan 1"), then an h3 "Promises
// brought in", then content; the rule looked only at the section above, so it never compared the h3 to the meta row.
describe('section-heading: a heading is closer to what follows it than to the block directly above it', () => {
  const cardWith = (above: number, below: number) =>
    `<main><h1>Goal</h1><div class="card stack" style="border:1px solid #888;padding:12px">` +
    `<div class="meta" style="margin-bottom:${above}px">Open · Opened Jan 1</div>` +
    `<h3 class="promises" style="margin-bottom:${below}px">Promises brought in</h3><p>Keep the books dry.</p></div></main>`
  it('passes a heading 24 below a meta row and 8 above its content', async () => {
    expect((await rule(cardWith(24, 8), 'section-heading'))?.ok).toBe(true)
  })
  it('fails a heading 4 below a meta row and 16 above its content, and names both', async () => {
    const f = await rule(cardWith(4, 16), 'section-heading')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('h3.promises')
    expect(f?.got).toContain('div.meta')
  })
})

describe('screen-title: one h1, at the top and leading edge of main', () => {
  it('passes one h1 first in main', async () => {
    expect((await rule('<main><h1>Move</h1><p>Pack the books.</p></main>', 'screen-title'))?.ok).toBe(true)
  })
  it('fails two h1s', async () => {
    const f = await rule('<main><h1>Move</h1><h1>Again</h1></main>', 'screen-title')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('2 h1')
  })
  it('fails a screen with no h1', async () => {
    const f = await rule('<main><h2>Move</h2></main>', 'screen-title')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('0 h1')
  })
  it('fails text above the h1', async () => {
    const f = await rule('<main><p class="lead">Step 2</p><h1>Move</h1></main>', 'screen-title')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('p.lead')
  })
  it('fails an h1 set in from the edge of the text below it', async () => {
    const f = await rule('<main><h1 style="margin-left:24px">Move</h1><p>Pack the books.</p></main>', 'screen-title')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('left')
  })
  const backRow = (inset: string) =>
    `<main><div style="display:flex;gap:12px;align-items:center;margin-left:${inset}"><a href="/">Back</a><h1>Move</h1></div><p>Pack the books.</p></main>`
  it('passes a back control before the h1 in its row; the row starts at the edge', async () => {
    const f = await rule(backRow('0'), 'screen-title')
    expect(f?.got).toBe('one h1, top left')
  })
  it('fails a back-control row set in from the edge of the text below it', async () => {
    const f = await rule(backRow('24px'), 'screen-title')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('left')
  })
})

describe('line-length: prose keeps 80 characters a line or fewer, and is not justified', () => {
  it('passes a 30em block', async () => {
    expect((await rule(`<main><h1>Move</h1><p style="width:30em">${LONG}</p></main>`, 'line-length', {}, 1280))?.ok).toBe(true)
  })
  it('fails a 1000px block', async () => {
    const f = await rule(`<main><h1>Move</h1><p class="wide" style="width:1000px">${LONG}</p></main>`, 'line-length', {}, 1280)
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('p.wide')
  })
  it('measures the font\'s own glyphs, not 1ch: a 70ch block of Arial text is over 80', async () => {
    const f = await rule(`<main><h1>Move</h1><p style="width:70ch">${LONG}</p></main>`, 'line-length', {}, 1280)
    expect(f?.ok).toBe(false)
  })
  it('fails justified prose', async () => {
    const f = await rule(`<main><h1>Move</h1><p class="just" style="width:20em;text-align:justify">${LONG}</p></main>`, 'line-length', {}, 1280)
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('justif')
  })
  it('uses the project prose selector', async () => {
    const f = await rule(`<main><h1>Move</h1><div class="prose" style="width:1000px">${LONG}</div></main>`, 'line-length', { prose: '.prose' }, 1280)
    expect(f?.ok).toBe(false)
  })
})

describe('heading-steps: heading size never grows deeper; each step is 1.08x or bolder', () => {
  it('passes 32, 24, 18', async () => {
    expect((await rule('<main><h1>Move</h1><h2>Boxes</h2><h3>Books</h3></main>', 'heading-steps'))?.ok).toBe(true)
  })
  it('fails an h3 larger than the h2', async () => {
    const f = await rule('<main><h1>Move</h1><h2 style="font-size:18px">Boxes</h2><h3 style="font-size:22px">Books</h3></main>', 'heading-steps')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('h3')
  })
  it('fails a step under 1.08x with the same weight', async () => {
    const f = await rule('<main><h1>Move</h1><h2 style="font-size:19px">Boxes</h2><h3 style="font-size:18px">Books</h3></main>', 'heading-steps')
    expect(f?.ok).toBe(false)
  })
  it('passes a same-size step that is bolder', async () => {
    const f = await rule('<main><h1>Move</h1><h2>Boxes</h2><h3 style="font-size:16px">Books</h3><h4 style="font-weight:400">Shelf</h4></main>', 'heading-steps')
    expect(f?.ok).toBe(true)
  })
})

describe('left-edges-screen: content in one column shares one left edge', () => {
  it('passes a column on one edge', async () => {
    expect((await rule(`<main><h1>Move</h1><p>Pack.</p><section>${sec(8)}</section></main>`, 'left-edges-screen'))?.ok).toBe(true)
  })
  it('fails a block 3px off the edge', async () => {
    const f = await rule(`<main><h1>Move</h1><p class="off" style="margin-left:3px">Pack.</p><p>Tape.</p></main>`, 'left-edges-screen')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('p.off')
  })
  it('measures a boxed block (border or fill) by its box edge, not by the text inside its padding', async () => {
    const f = await rule(
      `<main><h1>Move</h1><div class="card" style="border:1px solid #ccc;padding:16px">Pack the books.</div><div style="background:#eee;padding:12px">Tape.</div></main>`,
      'left-edges-screen',
    )
    expect(f?.ok).toBe(true)
  })
  // rules-3: StationFrame's focus head (frame.css) is a flex row with justify-content: flex-end. Its button sits at the
  // end on purpose, so its left edge is where its words end, not an edge of the column.
  it('skips a row pushed to the end (justify-content: flex-end)', async () => {
    const f = await rule(
      `<main><div class="head" style="display:flex;justify-content:flex-end"><a href="/x">Open as page</a></div><h1>Move</h1><p>Pack.</p></main>`,
      'left-edges-screen',
    )
    expect(f?.ok).toBe(true)
  })
  it('passes two columns side by side, each on its own edge', async () => {
    const f = await rule(
      `<main><h1>Move</h1><div style="display:grid;grid-template-columns:1fr 1fr;gap:24px"><section>${sec(8)}</section><section>${sec(8)}</section></div></main>`,
      'left-edges-screen',
      {},
      1024,
    )
    expect(f?.ok).toBe(true)
  })
})

describe('one-primary: at most one primary button in main, outside dialogs', () => {
  const roles = { primary: '.primary' }
  it('passes one primary in main and one in a dialog', async () => {
    const f = await rule(
      '<main><h1>Move</h1><button class="primary">Save</button><div role="dialog"><button class="primary">Yes</button></div></main>',
      'one-primary',
      roles,
    )
    expect(f?.ok).toBe(true)
  })
  it('fails two primaries in main', async () => {
    const f = await rule('<main><h1>Move</h1><button class="primary">Save</button><button class="primary">Send</button></main>', 'one-primary', roles)
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('2 primary')
  })
  it('does not count a primary in the app header', async () => {
    const f = await rule('<header><button class="primary">New</button></header><main><h1>Move</h1><button class="primary">Save</button></main>', 'one-primary', roles)
    expect(f?.ok).toBe(true)
  })
})

describe('heading-skip (warning): no heading level is skipped', () => {
  it('passes h1, h2, h3, h2', async () => {
    expect((await rule('<main><h1>Move</h1><h2>A</h2><h3>B</h3><h2>C</h2></main>', 'heading-skip'))?.ok).toBe(true)
  })
  it('warns on h2 then h4, as a warning', async () => {
    const f = await rule('<main><h1>Move</h1><h2>A</h2><h4>B</h4></main>', 'heading-skip')
    expect(f?.ok).toBe(false)
    expect(f?.level).toBe('warn')
    expect(f?.got).toContain('h2 then h4')
  })
})
