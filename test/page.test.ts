// Page rules measure a real page in Chromium at a phone width: nothing past the page edge, no button words cut off,
// and a group of buttons is either one row of one-line buttons or one full-width column with the main button on top.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { checkPage, collectPage } from '../src/page.ts'

let browser: Browser
beforeAll(async () => {
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
})

const style = `<style>
  body { margin: 0; font: 16px/1.4 sans-serif; }
  .card { width: 288px; padding: 16px; box-sizing: border-box; }
  .row { display: flex; gap: 8px; }
  .stack { display: flex; flex-direction: column; gap: 8px; }
  .stack > button { width: 100%; }
  button { font: inherit; padding: 8px 12px; }
</style>`

async function findings(body: string, width = 320) {
  const p = await browser.newPage({ viewport: { width, height: 640 } })
  await p.setContent(`<!doctype html>${style}${body}`)
  const m = await p.evaluate(collectPage, { buttons: 'button', primary: '.primary', quiet: '.quiet' })
  await p.close()
  return checkPage(m)
}
const rule = async (body: string, id: string) => (await findings(body)).find((f) => f.id === id)

describe('page-edge: nothing is drawn past the page edge (WCAG 1.4.10 at 320)', () => {
  it('passes a page that fits', async () => {
    expect((await rule('<div class="card">Pack the books</div>', 'page-edge'))?.ok).toBe(true)
  })
  it('fails a part wider than the page, and names it', async () => {
    const f = await rule('<div class="card"><div class="wide" style="width:400px">Pack</div></div>', 'page-edge')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('div.wide')
  })
  it('passes a wide part inside a part that scrolls', async () => {
    expect((await rule('<div style="overflow-x:auto"><div style="width:400px">Pack</div></div>', 'page-edge'))?.ok).toBe(true)
  })
})

describe('label-cut: no button words are cut off', () => {
  it('passes a button whose words wrap', async () => {
    expect((await rule('<div class="card"><button>Break it down now and pack the books</button></div>', 'label-cut'))?.ok).toBe(true)
  })
  it('fails a button cut to one line with an ellipsis', async () => {
    const f = await rule(
      '<div class="card"><button class="cut" style="width:120px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Break it down now</button></div>',
      'label-cut',
    )
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('button.cut')
  })
  it('fails a button whose words a part around it cuts off', async () => {
    const f = await rule(
      '<div class="card"><div style="width:80px;overflow:hidden"><button style="white-space:nowrap">Break it down now</button></div></div>',
      'label-cut',
    )
    expect(f?.ok).toBe(false)
  })
})

describe('button-group: one row of one-line buttons, or one full-width column with the main button on top', () => {
  it('passes a row whose buttons each keep one line', async () => {
    expect((await rule('<div class="card row"><button class="primary">Save</button><button>Cancel</button></div>', 'button-group'))?.ok).toBe(true)
  })
  it('fails a row where a long label wraps', async () => {
    const f = await rule(
      '<div class="card row"><button class="primary">Break it down now</button><button>Not now, maybe later</button></div>',
      'button-group',
    )
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('2 lines')
  })
  it('passes a full-width column with the main button on top', async () => {
    const f = await rule('<div class="card stack"><button class="primary">Break it down now</button><button>Not now, maybe later</button></div>', 'button-group')
    expect(f?.ok).toBe(true)
  })
  it('fails a column with the main button at the bottom', async () => {
    const f = await rule('<div class="card stack"><button>Not now, maybe later</button><button class="primary">Break it down now</button></div>', 'button-group')
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('main button')
  })
  it('fails a column whose buttons are not full width', async () => {
    const f = await rule(
      '<div class="card" style="display:flex;flex-direction:column;align-items:flex-start;gap:8px"><button class="primary">Break it down now</button><button>Not now</button></div>',
      'button-group',
    )
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('width')
  })
  it('fails a row that wraps part of the way (two buttons on one line, one below)', async () => {
    const f = await rule(
      '<div class="card row" style="flex-wrap:wrap"><button>Save</button><button>Copy</button><button>Move it to the archive</button></div>',
      'button-group',
    )
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('part')
  })
  it('passes a nav list of links drawn as buttons, which is not a button group', async () => {
    const f = await rule(
      '<nav class="card" style="display:flex;flex-direction:column;align-items:flex-end;gap:8px"><button>Layers</button><button>Front</button></nav>',
      'button-group',
    )
    expect(f?.ok ?? true).toBe(true)
  })
  it('fails a nav whose button words take two lines (a top bar squeezed on a phone)', async () => {
    const f = await rule(
      '<nav class="card row"><button style="width:70px">Waits on me</button><button style="width:70px">New channel</button></nav>',
      'button-group',
    )
    expect(f?.ok).toBe(false)
    expect(f?.got).toContain('2 lines in a nav')
  })
  it('passes a nav that wraps whole buttons, each on one line', async () => {
    const f = await rule(
      '<nav class="card row" style="flex-wrap:wrap"><button style="flex:none">Waits on me</button><button style="flex:none">Talk</button><button style="flex:none">New channel</button></nav>',
      'button-group',
    )
    expect(f?.ok ?? true).toBe(true)
  })
  it('passes a narrow quiet (text-only) button under full-width buttons in a column', async () => {
    const f = await rule('<div class="card stack"><button class="primary">Plan the move</button><button class="quiet" style="width:auto;align-self:flex-start">Search all</button></div>', 'button-group')
    expect(f?.ok).toBe(true)
  })
  it('still fails a narrow button that is not quiet', async () => {
    const f = await rule('<div class="card stack"><button class="primary">Plan the move</button><button style="width:auto;align-self:flex-start">Search all</button></div>', 'button-group')
    expect(f?.ok).toBe(false)
  })
})
