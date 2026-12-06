// Temporary probe; removed before the merge request.
import { createServer, type Socket } from 'node:net'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { describe, expect, it } from 'vitest'
import { startRefuser } from '../src/harness/refuser.ts'
import { harnessPrepare } from '../src/harness/serve.ts'

const build = join(import.meta.dirname, '..', 'examples', 'harness-tiny', 'app')

describe('probe', () => {
  it('probe: sw on https base, behind the refuser', async () => {
    const base = 'https://tiny.harness'
    const refuser = await startRefuser(base, build)
    const browser = await chromium.launch(refuser.launch)
    const log: string[] = []
    const context = await browser.newContext()
    context.on('request', (r) => log.push(`req ${r.url()}`))
    context.on('requestfailed', (r) => log.push(`failed ${r.url()} ${r.failure()?.errorText}`))
    await harnessPrepare({ build, base, answer: () => undefined, theme: { name: 't' }, onUnknown: () => {} })(context)
    const page = await context.newPage()
    await page.goto(`${base}/outside/service-worker.html`)
    const seen = await page.evaluate(`(async () => ({ secure: isSecureContext, reg: await Promise.race([navigator.serviceWorker?.ready.then(() => 'ready', (e) => String(e)), navigator.serviceWorker?.register('/outside/sw.js').then(() => 'registered', (e) => String(e)).then((x) => new Promise((ok) => setTimeout(() => ok(x), 2500))), new Promise((ok) => setTimeout(() => ok('timeout'), 3000))]) }))()`)
    await page.waitForTimeout(1500)
    await browser.close()
    const refused = await refuser.take()
    await refuser.close()
    expect({ seen, refused, log }).toEqual({})
  }, 30000)

  it('probe: preconnect with no block reaches a listener', async () => {
    const heard: string[] = []
    const tcp = createServer((s: Socket) => { heard.push('tcp'); s.destroy() })
    await new Promise<void>((ok) => tcp.listen(47391, '127.0.0.1', ok))
    const browser = await chromium.launch()
    const page = await browser.newPage()
    await page.setContent('<link rel="preconnect" href="https://127.0.0.1:47391"><link rel="preconnect" href="http://127.0.0.1:47391"><p>x</p>')
    await page.waitForTimeout(2000)
    await browser.close()
    await new Promise((ok) => tcp.close(ok))
    expect(heard).toEqual(['never'])
  }, 30000)
})
