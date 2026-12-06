// The tiny example app runs the harness end to end, and the README's Harness section copies it.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { harness } from '../src/harness/index.ts'
import { STATES } from '../src/harness/samples.ts'

const repo = join(import.meta.dirname, '..')
const tiny = join(repo, 'examples', 'harness-tiny')
const work = mkdtempSync(join(tmpdir(), 'harness-example-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))

let n = 0
// A copy of the example, so a run never touches the checked-in files. Unpinned, it runs at any design-rules commit
// (test/harness.pin.test.ts checks the pin).
const copy = (o: { pinned?: boolean } = {}) => {
  const dir = join(work, `c${n++}`)
  cpSync(tiny, dir, { recursive: true })
  if (!o.pinned) {
    const f = join(dir, 'tiny.ratchet.json')
    const { pin: _, ...rest } = JSON.parse(readFileSync(f, 'utf8'))
    writeFileSync(f, JSON.stringify(rest))
  }
  return dir
}
const unpinned = () => join(copy(), 'tiny.harness.ts')
const withoutBroke = (dir: string) => {
  const f = join(dir, 'tiny.harness.ts')
  writeFileSync(f, readFileSync(f, 'utf8').split('\n').filter((l) => !l.includes("name: 'download'")).join('\n'))
}
const cli = (cwd: string, ...args: string[]) => spawnSync('node', [join(repo, 'src', 'cli.ts'), ...args], { cwd, encoding: 'utf8' })

describe('examples/harness-tiny', () => {
  it('DRT1-3: the planted wrong colour fails in its theme only', async () => {
    const r = await harness(unpinned())
    const home = r.results.filter((x) => x.id.startsWith('home [normal,'))
    expect(home.map((x) => [x.id, x.result])).toEqual([
      ['home [normal, light, 1440]', 'pass'],
      ['home [normal, dark, 1440]', 'fail'],
    ])
    expect(home[0].lines).toEqual([])
    expect(home[1].lines.some((line) => line.includes('color-contrast'))).toBe(true)
  }, 120_000)

  it('EN1A-2: harness() gives pass, fail and broke on the three screens, exit 2', async () => {
    const r = await harness(unpinned())
    const want = { home: { light: 'pass', dark: 'fail' }, planted: { light: 'fail', dark: 'fail' }, download: { light: 'broke', dark: 'broke' } }
    expect(r.results.map((x) => [x.id, x.result])).toEqual(
      Object.entries(want).flatMap(([name, results]) => STATES.flatMap((s) => Object.entries(results).map(([theme, result]) => [`${name} [${s}, ${theme}, 1440]`, result]))),
    )
    expect(r.exitCode).toBe(2)
  }, 120_000)

  it('EN4A-4: one planted fail per state is caught, and each line names its state', async () => {
    const r = await harness(unpinned())
    const planted = r.results.filter((x) => x.id.startsWith('planted '))
    expect(planted.map((x) => x.result)).toEqual(Array(6).fill('fail'))
    // Each state's planted button has its own class, so a fail that leaked into another state is seen.
    const marker = { empty: 'button.add', normal: 'button.item', tooMuch: 'button.more' }
    for (const [i, s] of STATES.entries()) {
      for (const result of planted.slice(i * 2, i * 2 + 2)) {
        const lines = result.lines
        expect(lines.every((l) => l.startsWith('planted FAIL ') && l.endsWith(` [${s}, ${result.id.includes(', light,') ? 'light' : 'dark'}, 1440]`)), lines.join('\n')).toBe(true)
        const named = lines.filter((l) => /button-name/.test(l))
        expect(named, lines.join('\n')).toHaveLength(1)
        expect(named[0], lines.join('\n')).toContain(`axe/button-name: ${marker[s]} [`)
      }
    }
  }, 120_000)

  it('EN4A-4: the README Harness section says how states, themes and widths combine', () => {
    const readme = readFileSync(join(repo, 'README.md'), 'utf8')
    const section = readme.slice(readme.indexOf('\n## Harness'), readme.indexOf('\n## Develop'))
    expect(section).toContain('### States, themes and widths')
    expect(section).toContain('[tooMuch, dark, 390]')
    expect(section).toMatch(/\| `samples` \|/)
  })

  it('EN1A-2: ratchet with this tree as main exits 0; with the broke screen left out, exit 1', () => {
    const here = copy({ pinned: true })
    expect(cli(here, 'ratchet', '--main', tiny).status).toBe(0)
    withoutBroke(here)
    expect(cli(here, 'ratchet', '--main', tiny).status).toBe(1)
  }, 60_000)

  it('EN1A-2: with the broke screen left out the harness exits 1; the planted fail in known-fails.txt makes it 0', async () => {
    const dir = copy()
    withoutBroke(dir)
    const first = await harness(join(dir, 'tiny.harness.ts'))
    expect(first.exitCode).toBe(1)
    writeFileSync(join(dir, 'known-fails.txt'), first.results.flatMap((x) => x.lines).join('\n') + '\n')
    const second = await harness(join(dir, 'tiny.harness.ts'))
    expect(second.results.map((x) => x.result)).toEqual(Array(12).fill('pass'))
    expect(second.exitCode).toBe(0)
  }, 120_000)

  it('EN1A-3: the README Harness section holds the example files word for word', () => {
    const readme = readFileSync(join(repo, 'README.md'), 'utf8')
    const section = readme.slice(readme.indexOf('\n## Harness'))
    expect(section.length).toBeGreaterThan(0)
    for (const f of ['tiny.harness.ts', 'tiny.ratchet.json', 'samples/normal.json']) expect(section).toContain(readFileSync(join(tiny, f), 'utf8').trimEnd())
  })
})
