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
