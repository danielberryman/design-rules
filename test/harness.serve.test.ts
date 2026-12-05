// harnessPrepare answers a page with no server: /api to the app's answer, files from the build, other hosts aborted.
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type BrowserContext, type Route } from 'playwright'
import { harnessPrepare, type Answer } from '../src/harness/serve.ts'

const build = resolve(import.meta.dirname, 'fixtures/harness-build')
const base = 'http://harness.test'

let browser: Browser
beforeAll(async () => {
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
})

async function open(answer: Answer, sample?: unknown) {
  const unknown: string[] = []
  const blocked: string[] = []
  const context = await browser.newContext()
  await harnessPrepare({ build, base, answer, sample, theme: { name: 'test' }, onUnknown: (l) => unknown.push(l), onBlocked: (u) => blocked.push(u) })(context)
  const page = await context.newPage()
  await page.goto(`${base}/`)
  // The reply of a fetch in the page: status, content type and text.
  const get = (path: string, init?: RequestInit & { headers?: Record<string, string> }) =>
    page.evaluate(async ([p, i]) => {
      const r = await fetch(p as string, i as RequestInit)
      return { status: r.status, type: r.headers.get('content-type'), text: await r.text() }
    }, [path, init] as const)
  return { page, context, get, unknown, blocked }
}

describe('harnessPrepare', () => {
  it('DRT1-2: existing one- and two-argument answers still work', async () => {
    const one = await open(() => ({ status: 200, json: 'one' }))
    expect(JSON.parse((await one.get('/api/x')).text)).toBe('one')
    await one.page.close()
    const two = await open((_request, sample) => ({ status: 200, json: sample }), 'two')
    expect(JSON.parse((await two.get('/api/x')).text)).toBe('two')
    await two.page.close()
  })

  it('EN1A2-1: harnessPrepare gives a prepare hook that serves the page', async () => {
    const { page } = await open(() => undefined)
    expect(await page.textContent('#root')).toBe('index')
    expect(await page.title()).toBe('app')
    await page.close()
  })

  it('EN1A2-2: an /api path goes to answer; json is sent as JSON; the request is passed whole', async () => {
    const seen: unknown[] = []
    const { page, get } = await open((r) => { seen.push(r); return { status: 201, json: { a: 1 } } })
    const reply = await get('/api/x?q=1&r=two', { method: 'POST', body: 'hi' })
    expect(reply.status).toBe(201)
    expect(reply.type).toContain('application/json')
    expect(JSON.parse(reply.text)).toEqual({ a: 1 })
    expect(seen).toMatchObject([{ method: 'POST', path: '/api/x', query: { q: '1', r: 'two' }, body: 'hi' }])
    await page.close()
  })

  it('EN1A2-2: undefined from answer is a 404 and onUnknown gets "<METHOD> <path>"', async () => {
    const { page, get, unknown } = await open(() => undefined)
    expect((await get('/api/nope', { method: 'PUT' })).status).toBe(404)
    expect(unknown).toEqual(['PUT /api/nope'])
    await page.close()
  })

  it('EN1A2-2: a reply with body and contentType is sent as given; json wins over body; a throw is a 500', async () => {
    const { page, get } = await open((r) =>
      r.path === '/api/t' ? { status: 200, body: 'plain', contentType: 'text/plain' }
        : r.path === '/api/both' ? { status: 200, json: { j: 1 }, body: 'ignored' }
          : (() => { throw new Error('boom') })())
    expect(await get('/api/t')).toMatchObject({ status: 200, type: 'text/plain', text: 'plain' })
    expect(JSON.parse((await get('/api/both')).text)).toEqual({ j: 1 })
    expect((await get('/api/boom')).status).toBe(500)
    await page.close()
  })

  it('EN1A2-2: an event-stream request gets an empty stream unless answer replies', async () => {
    const { page, get, unknown } = await open((r) => r.path === '/api/says' ? { status: 200, body: 'data: 1\n\n', contentType: 'text/event-stream' } : undefined)
    const empty = await get('/api/stream', { headers: { accept: 'text/event-stream' } })
    expect(empty).toMatchObject({ status: 200, type: 'text/event-stream', text: '' })
    expect((await get('/api/says', { headers: { accept: 'text/event-stream' } })).text).toBe('data: 1\n\n')
    expect(unknown).toEqual([])
    await page.close()
  })

  it('EN1A2-2: other paths are files from build, or index.html when there is no such file', async () => {
    const { page, get } = await open(() => undefined)
    expect((await get('/hello.txt')).text).toBe('plain file\n')
    expect((await get('/assets/app.js')).type).toContain('javascript')
    expect((await get('/no/such/page')).text).toContain('id="root"')
    await page.close()
  })

  it('EN1A2-2: a path that leaves build gets index.html, in encoded forms too', async () => {
    const { page, get } = await open(() => undefined)
    for (const p of ['/../harness-secret.txt', '/%2e%2e/harness-secret.txt', '/..%2Fharness-secret.txt', '/%2e%2e%2fharness-secret.txt', '/assets/..%2F..%2Fharness-secret.txt', '/%']) {
      const reply = await get(p)
      expect(reply.text, p).not.toContain('SECRET')
      expect(reply.text, p).toContain('id="root"')
    }
    await page.close()
  })

  it('EN1A2-2: the route itself, given a literal /../ path the browser would have cleaned, never reads outside build', async () => {
    let handler: ((route: Route) => Promise<void>) | undefined
    const context = { addInitScript: async () => {}, route: async (url: string, h: (route: Route) => Promise<void>) => { if (url.startsWith(base)) handler = h } } as unknown as BrowserContext
    await harnessPrepare({ build, base, answer: () => undefined, theme: { name: 'test' }, onUnknown: () => {}, onBlocked: () => {} })(context)
    let sent: { path?: string } | undefined
    const route = {
      request: () => ({ url: () => `${base}/../harness-secret.txt`, method: () => 'GET', headers: () => ({}), postData: () => null }),
      fulfill: async (a: { path?: string }) => { sent = a },
    } as unknown as Route
    await handler!(route)
    expect(sent?.path).toBe(resolve(build, 'index.html'))
  })

  it('EN1A2-3: the keep-names helper is there before any page script runs', async () => {
    const { page } = await open(() => undefined)
    expect(await page.evaluate(() => typeof (globalThis as { __name?: unknown }).__name)).toBe('function')
    await page.close()
  })

  it('EN1A2-4: a request to another origin is aborted and onBlocked gets its URL', async () => {
    const { page, blocked } = await open(() => undefined)
    const failed = await page.evaluate(() => fetch('http://example.com/').then(() => false, () => true))
    expect(failed).toBe(true)
    expect(blocked).toEqual(['http://example.com/'])
    await page.close()
  })
})
