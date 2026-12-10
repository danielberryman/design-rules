import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { collect } from '../src/collect.ts'
import { check } from '../src/relations.ts'
import { checkScreen, collectScreen } from '../src/screen.ts'

let browser: Browser
beforeAll(async () => {
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
}, 30000)

describe('end rows', () => {
  it('runs in Chromium 159, where flex-end computes to flow-end', async () => {
    expect(chromium.executablePath()).not.toBe('')
    const version = browser.version()
    expect(version, 'launched Chromium version').toMatch(/^159\./)
    const page = await browser.newPage()
    await page.setContent('<div style="display:flex;justify-content:flex-end"></div>')
    const computed = await page.locator('div').evaluate((el) => getComputedStyle(el).justifyContent)
    await page.close()
    expect(computed, 'computed justify-content for flex-end').toBe('flow-end')
  })

  const cases = [
    ['flex-end', true],
    ['flow-end', true],
    ['end', true],
    ['right', true],
    ['safe flex-end', true],
    ['safe flow-end', true],
    ['safe end', true],
    ['safe right', true],
    ['unsafe flex-end', true],
    ['unsafe flow-end', true],
    ['unsafe end', true],
    ['unsafe right', true],
    ['flex-start', false],
    ['start', false],
    ['left', false],
    ['space-between', false],
    ['normal', false],
  ] as const

  it.each(cases)('treats justify-content: %s as end row: %s in both readers', async (justify, skipped) => {
    const html = `<!doctype html><style>
      body{margin:0;font:16px/1.4 sans-serif} p,h1{margin:0}
      main{padding:16px}.card{border:1px solid #888;background:#fff;padding:16px;width:200px}
    </style><main><div class="card"><div class="row" style="display:flex;justify-content:${justify};margin-left:${skipped ? 0 : 2}px">
      <a style="display:block;width:196px;border:1px solid #888;background:#eee">Open as page</a>
    </div><p>Pack the books</p><p>Plan the move</p></div></main>`
    const page = await browser.newPage({ viewport: { width: 390, height: 640 } })
    await page.setContent(html)
    const [measured] = await page.evaluate(collect, { name: 'Card', box: '.card' })
    const component = check(measured.model).find((finding) => finding.id === 'left-edges')
    const screen = checkScreen(await page.evaluate(collectScreen, {})).find((finding) => finding.id === 'left-edges-screen')
    await page.close()
    expect(component?.ok, `collect for ${justify}`).toBe(skipped)
    expect(screen?.ok, `collectScreen for ${justify}`).toBe(skipped)
  })

  it('pins Playwright and its browser package to 1.65.2', () => {
    const root = join(import.meta.dirname, '..')
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
    expect(pkg.dependencies.playwright).toBe('1.65.2')
    expect(lock.packages['node_modules/playwright'].version).toBe('1.65.2')
    expect(lock.packages['node_modules/playwright-core'].version).toBe('1.65.2')
  })
})
