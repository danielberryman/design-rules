// run: a page that shows Storybook's error display (the story did not draw) is a page that did not open, never a pass.
// 2026-12-01: hub's StationFrame story showed "Cannot read properties of null" and design-rules gave it 0 fails.
import { describe, expect, it } from 'vitest'
import { run, type Config } from '../src/run.ts'

const page = (body: string) => `data:text/html,${encodeURIComponent(`<!doctype html><body>${body}</body>`)}`

describe('run', () => {
  it('returns each measured Model only when models are requested', async () => {
    const url = page('<div class="part" style="box-sizing:border-box;width:120px;padding:10px;border:2px solid;border-radius:8px">Pack</div>')
    const cfg: Config = {
      pages: { urls: [url] },
      variants: [{ name: 'dark' }],
      components: [{ name: 'Part', box: '.part' }],
      rules: { page: 'off', screen: 'off', axe: 'off', words: 'off', match: 'off' },
    }
    const plain = await run(cfg)
    expect(plain).not.toHaveProperty('models')

    const measured = await run({ ...cfg, models: true })
    expect(measured.models).toHaveLength(1)
    expect(measured.models?.[0]).toMatchObject({ story: url, variant: 'dark', where: 'Part #1' })
    expect(measured.models?.[0].model.box).toMatchObject({ radius: 8, padLeft: 10, padRight: 10 })
    const { models: _models, ...same } = measured
    expect(same).toEqual(plain)
  })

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
  it('does not run axe when the rules table turns the family off', async () => {
    const r = await run({ pages: { urls: [page('<main><button class="icon"></button></main>')] }, rules: { axe: 'off' } })
    expect(r.failures.filter((f) => f.finding.id.startsWith('axe/'))).toEqual([])
  })
})

// Every family on by default (owner 2026-12-01): hub's real-screen config set no components, page or axe key, so those
// rules never ran and nothing said so. Each family now has default roles; only the rules table turns rules off.
describe('run: every family on by default', () => {
  const all = page(
    '<div class="card" style="border:1px solid #888;padding:4px 4px 4px 40px;width:200px"><p style="margin:0">Pack</p></div>' +
      '<button class="icon"></button><div style="width:3000px;height:4px;background:#ccc"></div>',
  )
  const ids = (fs: { finding: { id: string } }[]) => new Set(fs.map((f) => f.finding.id))

  it('runs the component, page, screen and axe rules with no family key in the config', async () => {
    const r = await run({ pages: { urls: [all] } })
    expect(r.errors).toEqual([])
    const got = ids(r.failures)
    for (const id of ['balanced', 'page-edge', 'landmarks', 'axe/button-name']) expect(got).toContain(id)
  })
  it('measures the default boxes when components is an empty list', async () => {
    const r = await run({ pages: { urls: [all] }, components: [] })
    expect(ids(r.failures)).toContain('balanced')
  })
  it('turns a whole family off with its config key in the rules table, and does not measure it', async () => {
    const on = await run({ pages: { urls: [all] } })
    const r = await run({ pages: { urls: [all] }, rules: { axe: 'off' } })
    expect([...ids(r.failures), ...ids(r.warnings)].filter((id) => id.startsWith('axe/'))).toEqual([])
    expect(r.checks).toBeLessThan(on.checks)
  })
  it('sets the level of each rule in a family with its key; a rule\'s own id wins', async () => {
    const r = await run({ pages: { urls: [all] }, rules: { page: 'warn', axe: 'off', 'axe/button-name': 'fail' } })
    expect(ids(r.warnings)).toContain('page-edge')
    expect(ids(r.failures)).not.toContain('page-edge')
    expect(ids(r.failures)).toContain('axe/button-name')
    expect([...ids(r.failures)].filter((id) => id.startsWith('axe/'))).toEqual(['axe/button-name'])
  })
})

// Deep-module check (owner 2026-12-01): the package's interface is run and format; each rule family hides its own
// collect-then-check steps behind one check(page, roles), and run only loops over the families.
import { FAMILIES } from '../src/run.ts'

describe('the interface', () => {
  it('exports only run, format, harness and ratchet (and types)', async () => {
    expect(Object.keys(await import('../src/index.ts')).sort()).toEqual(['ModelsError', 'format', 'formatModels', 'harness', 'ratchet', 'readModels', 'run'])
  })
  it('runs one family per config key, each named by its key', () => {
    expect(FAMILIES.map((f) => f.key)).toEqual(['components', 'page', 'screen', 'axe', 'words', 'match'])
  })
  it('gives each family default roles, so no family needs its key to run', () => {
    for (const f of FAMILIES) expect(f.defaults, f.key).toBeDefined()
  })
})

// The rules table (owner 2026-12-01): one config is one rule set. It sets each rule by id to fail, warn or off, and
// run applies it in its one findings path. An id that no family has stops the run before any page opens.
describe('run: the rules table', () => {
  const skip = page('<main><h1>Move</h1><h2>A</h2><h4>B</h4></main>')
  const ids = (fs: { finding: { id: string } }[]) => fs.map((f) => f.finding.id)

  it('turns a warning rule into a failure with fail', async () => {
    const r = await run({ pages: { urls: [skip] }, components: [], screen: {}, rules: { 'heading-skip': 'fail' } })
    expect(ids(r.failures)).toContain('heading-skip')
    expect(ids(r.warnings)).not.toContain('heading-skip')
  })

  it('turns a failing rule into a warning with warn', async () => {
    const plain = await run({ pages: { urls: [page('<div><h1>Move</h1></div>')] }, components: [], screen: {} })
    const broken = ids(plain.failures)
    expect(broken.length).toBeGreaterThan(0)
    const id = broken[0]
    const r = await run({ pages: { urls: [page('<div><h1>Move</h1></div>')] }, components: [], screen: {}, rules: { [id]: 'warn' } })
    expect(ids(r.failures)).not.toContain(id)
    expect(ids(r.warnings)).toContain(id)
  })

  it('drops a rule set to off: no finding and no check', async () => {
    const plain = await run({ pages: { urls: [skip] }, components: [], screen: {} })
    const r = await run({ pages: { urls: [skip] }, components: [], screen: {}, rules: { 'heading-skip': 'off' } })
    expect([...ids(r.failures), ...ids(r.warnings)]).not.toContain('heading-skip')
    expect(r.checks).toBe(plain.checks - 1)
  })

  it('stops before any page opens when the table names an id that no family has', async () => {
    const r = await run({ pages: { urls: [skip] }, components: [], screen: {}, rules: { 'heading-skp': 'off' } })
    expect(r.errors).toEqual(['rules: no rule has the id heading-skp'])
    expect(r.checks).toBe(0)
  })

  it('knows the ids of every family, axe included', async () => {
    const r = await run({ pages: { urls: [] }, components: [], rules: { 'axe/color-contrast': 'warn', concentric: 'off', 'page-edge': 'warn' } })
    expect(r.errors).toEqual([])
  })
  it('takes a family key as a rule set entry', async () => {
    const r = await run({ pages: { urls: [] }, rules: { components: 'off', page: 'warn', screen: 'fail', axe: 'off' } })
    expect(r.errors).toEqual([])
  })
})

// Words rules through run: they run by default; the words key carries the avoid list; the rules table knows their ids.
describe('run: words rules', () => {
  const raw = page('<main><h1>Move</h1><p class="due">share-piece:4cf1848f-45d0-4729-aaff-d44254d53eae is due</p><p>Open the Inbox</p></main>')
  it('runs the words rules with the words key and reports the raw id and the avoided word', async () => {
    const others = { components: 'off', page: 'off', screen: 'off', axe: 'off' } as const
    const r = await run({ pages: { urls: [raw] }, words: { avoid: [{ word: 'inbox', use: 'Waits on me' }] }, rules: others })
    expect(r.failures.map((f) => f.finding.id).sort()).toEqual(['avoid-word', 'raw-id'])
    expect(r.failures.every((f) => f.where === 'words')).toBe(true)
  })
  it('runs the words rules with no words key, and not when the rules table turns them off', async () => {
    const on = await run({ pages: { urls: [raw] } })
    expect(on.failures.map((f) => f.finding.id)).toContain('raw-id')
    const off = await run({ pages: { urls: [raw] }, rules: { words: 'off' } })
    expect(off.failures.filter((f) => f.where === 'words')).toEqual([])
  })
  it('knows the words ids in the rules table', async () => {
    const r = await run({ pages: { urls: [] }, components: [], rules: { 'raw-slug': 'fail', 'empty-mark': 'off' } })
    expect(r.errors).toEqual([])
  })
})

// prepare: a lane checks its own branch with no server. The hook gets the browser context before any page loads, so
// routes it adds answer the pages (hub's match:branch answers from dist/ and the sample book).
describe('run: prepare hook', () => {
  it('runs prepare before the first page load, and its routes answer the page', { timeout: 60_000 }, async () => {
    const seen: string[] = []
    const r = await run({
      pages: { urls: ['http://127.0.0.1:59999/page/one'] },
      prepare: async (context) => {
        seen.push('prepare')
        await context.route('http://127.0.0.1:59999/**', (route) => {
          seen.push(`route ${new URL(route.request().url()).pathname}`)
          return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body><main><h1>Plan the move</h1></main></body>' })
        })
      },
      components: [],
      rules: { axe: 'off' },
    })
    expect(r.errors).toEqual([])
    expect(seen[0]).toBe('prepare')
    expect(seen).toContain('route /page/one')
  })
})

// 2026-12-02: a page whose load failed (Chromium shows chrome-error://) hung the run for good: page.close() never returned.
describe('run: a page that never opens', () => {
  it('ends the run with the page named as not opened', { timeout: 15_000 }, async () => {
    const r = await run({ pages: { urls: ['http://127.0.0.1:9/never'] }, components: [], rules: { axe: 'off' } })
    expect(r.errors).toHaveLength(1)
    expect(r.errors[0]).toContain('http://127.0.0.1:9/never')
  })
})
