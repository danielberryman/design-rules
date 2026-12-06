// The refuser below the page, driven straight from a browser started with its launch options.
import { join } from 'node:path'
import { chromium } from 'playwright'
import { describe, expect, it } from 'vitest'
import { startRefuser } from '../src/harness/refuser.ts'
import { harnessPrepare } from '../src/harness/serve.ts'

const build = join(import.meta.dirname, '..', 'examples', 'harness-tiny', 'app')
async function visit(base: string, path: string, inPage: string) {
  const refuser = await startRefuser(base)
  const browser = await chromium.launch(refuser.launch)
  try {
    const context = await browser.newContext()
    await harnessPrepare({ build, base, answer: () => undefined, theme: { name: 't' }, onUnknown: () => {} })(context)
    const page = await context.newPage()
    await page.goto(`${base}${path}`)
    const seen = await page.evaluate(inPage)
    await page.waitForTimeout(1500)
    await browser.close()
    return { seen, refused: await refuser.take() }
  } finally {
    await browser.close().catch(() => {})
    await refuser.close()
  }
}

describe('EN1C-1 the refuser', () => {
  it('EN1C-1: on an https base a service worker runs, and its outside fetch is refused and logged', async () => {
    const r = await visit('https://tiny.harness', '/outside/service-worker.html', `(async () => ({ secure: isSecureContext, reg: await Promise.race([navigator.serviceWorker.ready.then(() => 'ready', (e) => String(e)), new Promise((ok) => setTimeout(() => ok('timeout'), 3000))]) }))()`)
    expect(r).toEqual({ seen: { secure: true, reg: 'ready' }, refused: ['127.0.0.1'] })
  }, 30000)

  it('EN1C-1: on an http base there is no service worker, so that way out does not exist', async () => {
    const r = await visit('http://tiny.harness', '/outside/service-worker.html', `typeof navigator.serviceWorker`)
    expect(r).toEqual({ seen: 'undefined', refused: [] })
  }, 30000)
})
