// run: a page that shows Storybook's error display (the story did not draw) is a page that did not open, never a pass.
// 2026-12-01: hub's StationFrame story showed "Cannot read properties of null" and design-rules gave it 0 fails.
import { describe, expect, it } from 'vitest'
import { run } from '../src/run.ts'

const page = (body: string) => `data:text/html,${encodeURIComponent(`<!doctype html><body>${body}</body>`)}`

describe('run', () => {
  it('reports a story that shows Storybook\'s error display as not opened', async () => {
    const r = await run({
      pages: { urls: [page('<div class="sb-errordisplay"><h1>Cannot read properties of null</h1></div>')] },
      components: [],
    })
    expect(r.errors).toHaveLength(1)
    expect(r.errors[0]).toContain('Cannot read properties of null')
  })
  it('keeps a hidden error display (a story that drew) as a page that opened', async () => {
    const r = await run({
      pages: { urls: [page('<div class="sb-errordisplay" style="display:none"><h1>x</h1></div><p>Plan the move</p>')] },
      components: [],
    })
    expect(r.errors).toHaveLength(0)
  })
  it('reports a page that cannot be measured, and goes on with the next page', async () => {
    const r = await run({
      pages: { urls: [page('<p>Plan the move</p>'), page('<p>Pack the books</p>')] },
      components: [{ name: 'Bad', box: '[[bad' }],
      concurrency: 1,
    })
    expect(r.errors).toHaveLength(2)
    expect(r.pages).toBe(2)
  })
})

// Screen rules through run: a warning prints WARN and is not a failure; a login hook opens pages behind a password.
import { createServer } from 'node:http'
import { format } from '../src/run.ts'

describe('run: screen rules', () => {
  it('keeps a warning apart from failures and prints it as WARN', async () => {
    const r = await run({
      pages: { urls: [page('<main><h1>Move</h1><h2>A</h2><h4>B</h4></main>')] },
      components: [],
      screen: {},
    })
    expect(r.failures.map((f) => f.finding.id)).not.toContain('heading-skip')
    expect(r.warnings.map((f) => f.finding.id)).toContain('heading-skip')
    const out = format(r)
    expect(out).toMatch(/^WARN .*heading-skip: h2 then h4/m)
    expect(out).toContain('1 warn')
  })

  it('logs in with the login hook before pages load, and never prints the password', async () => {
    const secret = 'pw-test-7'
    const server = createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/api/auth/login') {
        let body = ''
        req.on('data', (c) => (body += c))
        req.on('end', () => {
          const ok = JSON.parse(body || '{}').password === secret
          res.writeHead(ok ? 200 : 401, ok ? { 'set-cookie': 'sid=1; Path=/; HttpOnly' } : {})
          res.end()
        })
        return
      }
      const inside = (req.headers.cookie ?? '').includes('sid=1')
      res.writeHead(200, { 'content-type': 'text/html' })
      res.end(inside ? '<main><h1>Move</h1></main>' : '<main><h1>Sign in</h1><h1>Password</h1></main>')
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    try {
      const r = await run({ pages: { urls: [`${base}/station`] }, components: [], screen: {}, login: { url: `${base}/api/auth/login`, password: secret } })
      expect(r.errors).toEqual([])
      expect(r.failures.filter((f) => f.finding.id === 'screen-title')).toEqual([])
      const bad = await run({ pages: { urls: [`${base}/station`] }, components: [], screen: {}, login: { url: `${base}/api/auth/login`, password: 'wrong' } })
      expect(bad.errors.join('\n')).toContain('login')
      expect(format(bad)).not.toContain('wrong')
    } finally {
      server.close()
    }
  })
})

describe('run: axe rules', () => {
  it('runs axe once per variant, at the first width only, when the config asks for it', async () => {
    const r = await run({
      pages: { urls: [page('<main><button class="icon"></button></main>')] },
      components: [],
      axe: { rules: ['button-name'] },
      variants: [{ name: 'a' }, { name: 'b' }],
      widths: [320, 1024],
    })
    const fails = r.failures.filter((f) => f.finding.id === 'axe/button-name')
    expect(fails.map((f) => f.variant)).toEqual(['a @320', 'b @320'])
    expect(fails[0].finding.got).toContain('button.icon')
  })
  it('does not run axe without the axe key', async () => {
    const r = await run({ pages: { urls: [page('<main><button class="icon"></button></main>')] }, components: [] })
    expect(r.failures).toEqual([])
  })
})

// Deep-module check (owner 2026-12-01): the package's interface is run and format; each rule family hides its own
// collect-then-check steps behind one check(page, roles), and run only loops over the families.
import { FAMILIES } from '../src/run.ts'

describe('the interface', () => {
  it('exports only run and format (and types)', async () => {
    expect(Object.keys(await import('../src/index.ts')).sort()).toEqual(['format', 'run'])
  })
  it('runs one family per config key, each named by its key', () => {
    expect(FAMILIES.map((f) => f.key)).toEqual(['components', 'page', 'screen', 'axe'])
  })
})
