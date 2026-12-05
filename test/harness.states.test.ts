// States: each screen runs empty, normal and too full, in each theme and width, and every line names its run.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { harness } from '../src/harness/index.ts'
import { loadSettings } from '../src/harness/settings.ts'

const root = join(import.meta.dirname, 'fixtures', 'harness')
const tmp = mkdtempSync(join(tmpdir(), 'harness-states-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

// The page lists the items /api/items gives; more than three items adds a button with no name (a planted fail).
const PAGE = `<!doctype html><html lang="en"><head><title>t</title></head><body><main><h1>Home</h1><ul id="l"></ul></main><script>
fetch('/api/items').then((r) => r.json()).then((d) => {
  const l = document.getElementById('l')
  for (const t of d.items) l.append(Object.assign(document.createElement('li'), { textContent: t }))
  if (d.items.length > 3) l.after(document.createElement('button'))
})</script></body></html>`

const SAMPLES = { empty: { items: [] }, normal: { items: ['one', 'two'] }, tooMuch: { items: ['a', 'b', 'c', 'd', 'e', 'f'] } }

let n = 0
// An app folder whose answer serves the state's sample and records each call on globalThis.__seen[<app>].
function app(o: { samples?: Record<string, unknown> | false; themes?: string; widths?: string; known?: string; answer?: string } = {}) {
  const dir = join(tmp, `a${n}`)
  const key = `a${n++}`
  mkdirSync(join(dir, 'dist'), { recursive: true })
  writeFileSync(join(dir, 'dist', 'index.html'), PAGE)
  const samples = o.samples === false ? undefined : (o.samples ?? SAMPLES)
  const files: Record<string, string> = {}
  for (const [state, data] of Object.entries(samples ?? {})) {
    writeFileSync(join(dir, `${state}.json`), JSON.stringify(data))
    files[state] = `./${state}.json`
  }
  const answer = o.answer ?? `(request, sample, theme) => { ((globalThis.__seen ??= {})['${key}'] ??= []).push({ request, sample, theme }); return request.path === '/api/items' ? { status: 200, json: sample ?? { items: [] } } : undefined }`
  writeFileSync(join(dir, 'x.harness.ts'), `export default { build: './dist', base: 'http://app.harness', answer: ${answer}, screens: [{ name: 'home', path: '/', match: {} }], widths: ${o.widths ?? '[390]'}, themes: ${o.themes ?? '[]'}${samples ? `, samples: ${JSON.stringify(files)}` : ''} }\n`)
  if (o.known !== undefined) {
    writeFileSync(join(dir, 'known-fails.txt'), o.known)
    writeFileSync(join(dir, 'x.ratchet.json'), JSON.stringify({ judging: [], knownFails: 'known-fails.txt' }))
  }
  return { file: join(dir, 'x.harness.ts'), dir, seen: () => ((globalThis as { __seen?: Record<string, { request: object; sample: unknown; theme: unknown }[]> }).__seen ?? {})[key] ?? [] }
}

const ids = (r: Awaited<ReturnType<typeof harness>>) => r.results.map((x) => [x.id, x.result])

describe('EN4A-1 samples per state', () => {
  it('DRT1-2: existing one- and two-argument answers still work', async () => {
    const one = await harness(app({ samples: false, answer: "(request) => request.path === '/api/items' ? { status: 200, json: { items: [] } } : undefined" }).file)
    expect(one.exitCode).toBe(0)
    const two = await harness(app({ answer: "(request, sample) => request.path === '/api/items' ? { status: 200, json: sample } : undefined" }).file)
    expect(two.results.every((x) => x.result !== 'broke')).toBe(true)
  }, 60_000)

  it('EN4A-1: a settings file with three states runs each state, and answer gets that state\'s sample', async () => {
    const a = app()
    const r = await harness(a.file)
    expect(r.notes.filter((l) => !l.startsWith('no known fails'))).toEqual([])
    expect(r.results.map((x) => x.id)).toEqual(['home [empty, default, 390]', 'home [normal, default, 390]', 'home [tooMuch, default, 390]'])
    const samples = a.seen().map((s) => s.sample)
    for (const s of Object.values(SAMPLES)) expect(samples).toContainEqual(s)
  }, 60_000)

  it('EN4A-1: answer gets the request and the sample only; the state name reaches no app code', async () => {
    const a = app()
    await harness(a.file)
    expect(a.seen().length).toBeGreaterThan(0)
    for (const { request } of a.seen()) {
      expect(Object.keys(request).every((k) => ['method', 'path', 'query', 'accept', 'body'].includes(k))).toBe(true)
      expect(JSON.stringify(request)).not.toMatch(/tooMuch|empty|normal/)
    }
  }, 60_000)

  it('EN4A-1: with no samples a settings file runs once, in normal, with no sample', async () => {
    const today = join(tmp, 'today.harness.ts')
    copyFileSync(join(root, 'today.settings.txt'), today)
    const s = await loadSettings(today)
    expect(s.states).toEqual([{ state: 'normal', sample: undefined }])
    const r = await harness(app({ samples: false }).file)
    expect(r.results.map((x) => x.id)).toEqual(['home [normal, default, 390]'])
  }, 60_000)

  it('EN4A-1: a missing state, an unknown state, a missing file or a file that is not JSON stops the run with the reason', async () => {
    const missing = await harness(app({ samples: { empty: {}, normal: {} } }).file)
    expect(missing.exitCode).toBe(2)
    expect(missing.notes[0]).toMatch(/samples\.tooMuch is missing/)
    const extra = await harness(app({ samples: { ...SAMPLES, loading: {} } }).file)
    expect(extra.notes[0]).toMatch(/samples\.loading is not a state/)
    const gone = app()
    rmSync(join(gone.dir, 'normal.json'))
    expect((await harness(gone.file)).notes[0]).toMatch(/samples\.normal: cannot read .*normal\.json/)
    const junk = app()
    writeFileSync(join(junk.dir, 'empty.json'), '{ not json')
    expect((await harness(junk.file)).notes[0]).toMatch(/samples\.empty: .*empty\.json is not JSON/)
  })

  it('EN4A-1: the samples shape is read in one place: no tracked source file but samples.ts names a state', () => {
    const repo = join(import.meta.dirname, '..')
    const files = execFileSync('git', ['ls-files', 'src'], { cwd: repo, encoding: 'utf8' }).split('\n').filter((f) => f !== '' && f !== 'src/harness/samples.ts')
    expect(files.length).toBeGreaterThan(5)
    const naming = files.filter((f) => /\btooMuch\b|['"`](empty|normal)['"`]/.test(readFileSync(join(repo, f), 'utf8')))
    expect(naming).toEqual([])
  })
})

describe('EN4A-2 state × theme × width', () => {
  it('DRT1-1: answer gets the running theme on every /api call', async () => {
    const a = app({ samples: false, themes: "[{ name: 'light' }, { name: 'dark', query: 'palette=dark', globals: { contrast: 'high' } }]" })
    await harness(a.file)
    expect(a.seen().map((x) => x.theme)).toEqual([
      { name: 'light' },
      { name: 'dark', query: 'palette=dark', globals: { contrast: 'high' } },
    ])
  }, 60_000)

  it('EN4A-2: two themes and two widths give twelve results for one screen, one per run', async () => {
    const r = await harness(app({ themes: "[{ name: 'light' }, { name: 'dark', query: { theme: 'dark' } }]", widths: '[390, 1280]' }).file)
    const want = ['empty', 'normal', 'tooMuch'].flatMap((s) => ['light', 'dark'].flatMap((t) => [390, 1280].map((w) => `home [${s}, ${t}, ${w}]`)))
    expect(r.results.map((x) => x.id)).toEqual(want)
  }, 120_000)
})

describe('EN4A-3 lines name the run', () => {
  it('EN4A-3: a fail planted in tooMuch only is named [tooMuch, default, 390]; the other states pass', async () => {
    const r = await harness(app().file)
    expect(ids(r)).toEqual([['home [empty, default, 390]', 'pass'], ['home [normal, default, 390]', 'pass'], ['home [tooMuch, default, 390]', 'fail']])
    const lines = r.results[2].lines
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.every((l) => l.startsWith('home FAIL ') && l.endsWith(' [tooMuch, default, 390]') && !/https?:/.test(l))).toBe(true)
    expect(r.exitCode).toBe(1)
  }, 60_000)

  it('EN4A-3: a known line passes only its own run; a known line of another run that no longer fails is a note', async () => {
    const first = await harness(app().file)
    const line = first.results[2].lines[0]
    const other = line.replace('[tooMuch, default, 390]', '[normal, default, 390]')
    const r = await harness(app({ known: [...first.results[2].lines, other, ''].join('\n') }).file)
    expect(r.results.map((x) => x.result)).toEqual(['pass', 'pass', 'pass'])
    expect(r.exitCode).toBe(0)
    expect(r.notes).toContain(`fixed: ${other}`)
  }, 120_000)

  it('EN4A-3: a known-fails line with no [state, theme, width] is refused with exit 2 and named', async () => {
    const old = 'home FAIL axe button-name: x [default]'
    const r = await harness(app({ known: `${old}\n` }).file)
    expect(r.exitCode).toBe(2)
    expect(r.results).toEqual([])
    expect(r.notes).toContain(`known fail has no [state, theme, width]: ${old}`)
  })
})
