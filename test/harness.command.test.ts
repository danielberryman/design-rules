// The harness command: one call answers pass, fail or broke for each screen, and the exit code says the worst.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, expectTypeOf, it } from 'vitest'
import { harness } from '../src/harness/index.ts'
import type { HarnessSettings } from '../src/harness/settings.ts'
import type { Answer } from '../src/harness/serve.ts'

const tmp = mkdtempSync(join(tmpdir(), 'harness-cmd-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

const OK = '<!doctype html><html lang="en"><head><title>t</title></head><body><main><h1>Home</h1></main></body></html>'
const BAD = '<!doctype html><html lang="en"><head><title>t</title></head><body><main><h1>Home</h1><button></button></main></body></html>'

let n = 0
// An app folder: a build with the given index.html (none when null), settings with the given screens, optional known fails.
function app(o: { index: string | null; screens?: string[]; screenSource?: string; known?: string; extra?: string; ratchetJson?: boolean | string }) {
  const dir = join(tmp, `a${n++}`)
  mkdirSync(join(dir, 'dist'), { recursive: true })
  if (o.index !== null) writeFileSync(join(dir, 'dist', 'index.html'), o.index)
  // A screen is 'name' or 'name|path'.
  const screens = o.screenSource ?? (o.screens ?? ['home']).map((s) => `{ name: '${s.split('|')[0]}', path: '${s.split('|')[1] ?? '/'}', match: {} }`).join(', ')
  writeFileSync(join(dir, 'x.harness.ts'), `export default { build: './dist', base: 'http://app.harness', answer: () => undefined, screens: [${screens}], widths: [390], themes: [], ${o.extra ?? ''} }\n`)
  if (o.known !== undefined) {
    writeFileSync(join(dir, 'known-fails.txt'), o.known)
    const json = typeof o.ratchetJson === 'string' ? o.ratchetJson : JSON.stringify({ judging: [], knownFails: 'known-fails.txt' })
    if (o.ratchetJson !== false) writeFileSync(join(dir, 'x.ratchet.json'), json)
  }
  return join(dir, 'x.harness.ts')
}

describe('harness()', () => {
  it('EN1A4-1: a clean screen passes with exit 0', async () => {
    const r = await harness(app({ index: OK }))
    expect(r).toMatchObject({ exitCode: 0, results: [{ id: 'home [normal, default, 390]', result: 'pass', lines: [] }] })
  })

  it('EN1A4-2: a fail line that is not known fails the screen with exit 1', async () => {
    const r = await harness(app({ index: BAD }))
    expect(r.exitCode).toBe(1)
    expect(r.results[0].result).toBe('fail')
    expect(r.results[0].lines.length).toBeGreaterThan(0)
  })

  it('DRF2-1: passes the shared rule set unchanged to every screen', async () => {
    const r = await harness(app({ index: OK, screens: ['home', 'other'], extra: "rules: { 'not-a-rule': 'off' }," }))
    expect(r.results.map((x) => x.result)).toEqual(['broke', 'broke'])
    expect(r.results.every((x) => x.lines.some((line) => line.includes('rules: no rule has the id not-a-rule')))).toBe(true)
  })

  it('DRF2-2: off families do not report and a warned rule prints WARN without failing', async () => {
    const rules = "rules: { components: 'off', page: 'off', screen: 'off', axe: 'off', words: 'off', match: 'off', 'axe/button-name': 'warn' },"
    const r = await harness(app({ index: BAD, extra: rules }))
    expect(r).toMatchObject({ exitCode: 0, results: [{ result: 'pass' }] })
    expect(r.results[0].lines).toEqual([expect.stringMatching(/^home WARN .*axe\/button-name:/)])
  })

  it('DRF2-3: a screen with no route is not-built and does not fix its known failures', async () => {
    const screens = "{ name: 'settle', path: null, why: 'No route yet', match: {} }, { name: 'home', path: '/', match: {} }"
    const known = 'settle FAIL old [normal, default, 390]\n'
    const r = await harness(app({ index: OK, screenSource: screens, known }))
    expect(r).toMatchObject({ exitCode: 0, results: [{ id: 'settle', result: 'not-built', lines: ['No route yet'] }, { result: 'pass' }] })
    expect(r.notes).not.toContain(`fixed: ${known.trim()}`)
  })

  it('EN1A4-2/3: lines are "<screen> FAIL ..." with no URL; known lines pass; a known line that no longer fails is a note', async () => {
    const first = await harness(app({ index: BAD }))
    const lines = first.results[0].lines
    expect(lines.every((l) => l.startsWith('home FAIL ') && !/https?:/.test(l))).toBe(true)
    const stale = 'home FAIL gone [normal, default, 390]'
    const r = await harness(app({ index: BAD, known: [...lines, stale, ''].join('\n') }))
    expect(r.exitCode).toBe(0)
    expect(r.results[0].result).toBe('pass')
    expect(r.notes).toContain(`fixed: ${stale}`)
  })

  it('EN1A4-2: a screen whose page cannot open is broke with exit 2', async () => {
    const r = await harness(app({ index: null }))
    expect(r.exitCode).toBe(2)
    expect(r.results[0].result).toBe('broke')
    expect(r.results[0].lines.some((l) => l.startsWith('home ERROR '))).toBe(true)
  }, 30000)

  it('EN1A4-2: broke beside fail beside pass gives exit 2, each screen its own result', async () => {
    // A path that moves the host leaves the base origin, so that page is blocked and does not open.
    const r = await harness(app({ index: BAD, screens: ['bad', 'lost|.elsewhere.test/'] }))
    expect(r.results.map((x) => [x.id, x.result])).toEqual([['bad [normal, default, 390]', 'fail'], ['lost [normal, default, 390]', 'broke']])
    expect(r.exitCode).toBe(2)
  }, 30000)

  it('EN1A4-2: a settings file that does not load, or a missing build folder, is exit 2 with the reason', async () => {
    const bad = await harness(join(tmp, 'nope.harness.ts'))
    expect(bad).toMatchObject({ exitCode: 2, results: [] })
    expect(bad.notes[0]).toContain('nope.harness.ts')
    const file = app({ index: OK })
    rmSync(join(file, '..', 'dist'), { recursive: true })
    const missing = await harness(file)
    expect(missing).toMatchObject({ exitCode: 2, results: [] })
    expect(missing.notes[0]).toContain('build folder not found')
  })

  it('DRF1-2: a .ratchet.json with the wrong shape is exit 2 with the same answer the ratchet gives', async () => {
    const file = app({ index: OK, known: '', ratchetJson: '{ "knownFails": "known-fails.txt" }' })
    const r = await harness(file)
    expect(r).toMatchObject({ exitCode: 2, results: [] })
    expect(r.notes).toEqual([`bad ratchet json: ${file.replace(/\.harness\.ts$/, '.ratchet.json')}`])
  })

  it('DRF1-3: a broke screen hides only its own known lines, not those of a screen whose name it begins', async () => {
    const stale = 'home page FAIL gone [normal, default, 390]'
    const r = await harness(app({ index: OK, screens: ['home|.elsewhere.test/', 'home page'], known: `home FAIL x [normal, default, 390]\n${stale}\n` }))
    expect(r.results.map((x) => [x.id, x.result])).toEqual([['home [normal, default, 390]', 'broke'], ['home page [normal, default, 390]', 'pass']])
    expect(r.notes).toContain(`fixed: ${stale}`)
    expect(r.notes).not.toContain('fixed: home FAIL x [normal, default, 390]')
  }, 30000)

  it('DRF1-5: temp files live under the OS temp folder', () => {
    expect(tmp.startsWith(tmpdir())).toBe(true)
  })

  it('EN1A4-3: notes hold the server\'s unknown and blocked lines and never change the exit code', async () => {
    const page = OK.replace('</main>', '</main><img src="http://elsewhere.test/a.png" alt=""><script>fetch("/api/ping")</script>')
    const r = await harness(app({ index: page }))
    expect(r.notes).toContain('unknown: GET /api/ping')
    expect(r.notes.some((l) => l.startsWith('blocked: http://elsewhere.test/'))).toBe(true)
    expect(r.exitCode).toBe(0)
  })
})

describe('types', () => {
  it('EN1A4-4: the settings answer field is the server\'s Answer type', () => {
    expectTypeOf<HarnessSettings['answer']>().toEqualTypeOf<Answer>()
  })

  it('EN1A4-4: settings.ts imports Answer from serve.ts and keeps no inline copy', () => {
    const src = readFileSync(join(import.meta.dirname, '../src/harness/settings.ts'), 'utf8')
    expect(src).toMatch(/import type \{ Answer \} from '\.\/serve\.ts'/)
    expect(src).not.toMatch(/query: Record<string, string>/)
  })
})

const cli = (...args: string[]) => spawnSync('node', [join(import.meta.dirname, '../src/cli.ts'), ...args], { encoding: 'utf8', cwd: tmp })

describe('design-rules cli', () => {
  it('EN1A4-5: harness <file> prints each result and exits with its exitCode', () => {
    const ok = cli('harness', app({ index: OK }))
    expect(ok.status).toBe(0)
    expect(ok.stdout).toContain('PASS home')
    const bad = cli('harness', app({ index: BAD }))
    expect(bad.status).toBe(1)
    expect(bad.stdout).toContain('FAIL home')
    expect(cli('harness', join(tmp, 'nope.harness.ts')).status).toBe(2)
  }, 30000)

  it('EN1A4-5: ratchet --main exits 0 with no problem and 1 with one', () => {
    const a = join(tmp, 'ra'), b = join(tmp, 'rb')
    mkdirSync(a, { recursive: true })
    mkdirSync(b, { recursive: true })
    expect(spawnSync('node', [join(import.meta.dirname, '../src/cli.ts'), 'ratchet', '--main', b], { cwd: a, encoding: 'utf8' }).status).toBe(0)
    const gone = spawnSync('node', [join(import.meta.dirname, '../src/cli.ts'), 'ratchet', '--main', join(tmp, 'none')], { cwd: a, encoding: 'utf8', env: { ...process.env, RULE_MAIN_TREE: '' } })
    expect(gone.status).toBe(1)
    expect(gone.stdout).toContain('no main tree')
    const viaEnv = spawnSync('node', [join(import.meta.dirname, '../src/cli.ts'), 'ratchet'], { cwd: a, encoding: 'utf8', env: { ...process.env, RULE_MAIN_TREE: b } })
    expect(viaEnv.status).toBe(0)
  })

  it('EN1A4-5: the old form design-rules <config.ts> still runs', () => {
    expect(cli().status).toBe(2)
    writeFileSync(join(tmp, 'p.html'), OK)
    writeFileSync(join(tmp, 'old.config.ts'), `export default { pages: { urls: ['file://${join(tmp, 'p.html')}'] } }\n`)
    const r = cli('old.config.ts')
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('design-rules: 1 pages')
  }, 30000)
})
