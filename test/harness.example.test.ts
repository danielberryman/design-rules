// The tiny example app runs the harness end to end, and the README's Harness section copies it.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { harness } from '../src/harness/index.ts'

const repo = join(import.meta.dirname, '..')
const tiny = join(repo, 'examples', 'harness-tiny')
const work = mkdtempSync(join(tmpdir(), 'harness-example-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))

let n = 0
// A copy of the example, so a run never touches the checked-in files.
const copy = () => {
  const dir = join(work, `c${n++}`)
  cpSync(tiny, dir, { recursive: true })
  return dir
}
const withoutBroke = (dir: string) => {
  const f = join(dir, 'tiny.harness.ts')
  writeFileSync(f, readFileSync(f, 'utf8').split('\n').filter((l) => !l.includes("name: 'download'")).join('\n'))
}
const cli = (cwd: string, ...args: string[]) => spawnSync('node', [join(repo, 'src', 'cli.ts'), ...args], { cwd, encoding: 'utf8' })

describe('examples/harness-tiny', () => {
  it('EN1A-2: harness() gives pass, fail and broke on the three screens, exit 2', async () => {
    const r = await harness(join(tiny, 'tiny.harness.ts'))
    expect(r.results.map((x) => [x.id, x.result])).toEqual([['home', 'pass'], ['planted', 'fail'], ['download', 'broke']])
    expect(r.exitCode).toBe(2)
  }, 60_000)

  it('EN1A-2: ratchet with this tree as main exits 0; with the broke screen left out, exit 1', () => {
    const here = copy()
    expect(cli(here, 'ratchet', '--main', tiny).status).toBe(0)
    withoutBroke(here)
    expect(cli(here, 'ratchet', '--main', tiny).status).toBe(1)
  }, 60_000)

  it('EN1A-2: with the broke screen left out the harness exits 1; the planted fail in known-fails.txt makes it 0', async () => {
    const dir = copy()
    withoutBroke(dir)
    const first = await harness(join(dir, 'tiny.harness.ts'))
    expect(first.exitCode).toBe(1)
    writeFileSync(join(dir, 'known-fails.txt'), first.results[1].lines.join('\n') + '\n')
    const second = await harness(join(dir, 'tiny.harness.ts'))
    expect(second.results.map((x) => x.result)).toEqual(['pass', 'pass'])
    expect(second.exitCode).toBe(0)
  }, 60_000)

  it('EN1A-3: the README Harness section holds the example files word for word', () => {
    const readme = readFileSync(join(repo, 'README.md'), 'utf8')
    const section = readme.slice(readme.indexOf('\n## Harness'))
    expect(section.length).toBeGreaterThan(0)
    for (const f of ['tiny.harness.ts', 'tiny.ratchet.json']) expect(section).toContain(readFileSync(join(tiny, f), 'utf8').trimEnd())
  })
})
