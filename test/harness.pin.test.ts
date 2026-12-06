// The backup pin check: design-rules runs only at the hash the app's pin file names, from a clean tree.
// Each test runs the cli of a scratch copy of design-rules (src, schema and package.json, committed in its own git repo).
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { harness, NO_PIN } from '../src/harness/index.ts'

const repo = resolve(import.meta.dirname, '..')
const tmp = mkdtempSync(join(tmpdir(), 'harness-pin-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8' }).trim()

let n = 0
// A committed copy of design-rules; returns its folder and HEAD.
function scratch() {
  const dir = join(tmp, `dr${n++}`)
  mkdirSync(dir)
  cpSync(join(repo, 'src'), join(dir, 'src'), { recursive: true })
  cpSync(join(repo, 'schema'), join(dir, 'schema'), { recursive: true })
  cpSync(join(repo, 'package.json'), join(dir, 'package.json'))
  symlinkSync(join(repo, 'node_modules'), join(dir, 'node_modules'))
  writeFileSync(join(dir, '.gitignore'), 'node_modules\n')
  git(dir, 'init', '-q')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'scratch')
  return { dir, head: git(dir, 'rev-parse', 'HEAD') }
}

const OK = '<!doctype html><html lang="en"><head><title>t</title></head><body><main><h1>Home</h1></main></body></html>'
// An app whose .ratchet.json names a pin file holding the given hash.
function app(hash: string) {
  const dir = join(tmp, `a${n++}`)
  mkdirSync(join(dir, 'dist'), { recursive: true })
  writeFileSync(join(dir, 'dist', 'index.html'), OK)
  writeFileSync(join(dir, 'x.harness.ts'), `export default { build: './dist', base: 'http://app.harness', answer: () => undefined, screens: [{ name: 'home', path: '/', match: {} }], widths: [390], themes: [] }\n`)
  writeFileSync(join(dir, 'known-fails.txt'), '')
  writeFileSync(join(dir, 'x.ratchet.json'), JSON.stringify({ judging: [], knownFails: 'known-fails.txt', pin: 'design-rules.pin' }))
  writeFileSync(join(dir, 'design-rules.pin'), `${hash}\n`)
  return join(dir, 'x.harness.ts')
}

const cli = (dr: string, settings: string) => spawnSync('node', [join(dr, 'src/cli.ts'), 'harness', settings], { encoding: 'utf8', cwd: tmp })

describe('EN1C-2 the backup pin check', () => {
  it('EN1C-2: an uncommitted edit in a scratch copy of design-rules fails the run', () => {
    const { dir, head } = scratch()
    appendFileSync(join(dir, 'src/words.ts'), '\n// an uncommitted edit\n')
    const r = cli(dir, app(head))
    expect(r.status).toBe(2)
    expect(r.stdout).toContain('design-rules tree is not clean')
  }, 60000)

  it('EN1C-2: a hash other than the pin fails the run and names both', () => {
    const { dir, head } = scratch()
    const other = '0'.repeat(40)
    const r = cli(dir, app(other))
    expect(r.status).toBe(2)
    expect(r.stdout).toContain(`design-rules is at ${head}, the pin names ${other}`)
  }, 60000)

  it('EN1C-2: a .ratchet.json with no pin says the backup check did not run', async () => {
    const file = app('0'.repeat(40))
    writeFileSync(file.replace(/\.harness\.ts$/, '.ratchet.json'), JSON.stringify({ judging: [], knownFails: 'known-fails.txt' }))
    const r = await harness(file)
    expect(r.notes).toContain(NO_PIN)
  }, 30000)

  it('EN1C-2: a clean copy at the pin runs', () => {
    const { dir, head } = scratch()
    const r = cli(dir, app(head))
    expect(r.stdout).toContain('PASS home')
    expect(r.status).toBe(0)
  }, 60000)
})

describe('EN1C-2b every result carries its receipt', () => {
  it('EN1C-2b: the outcome holds one receipt with the design-rules hash and whether its tree was clean', async () => {
    const r = await harness(app('0'.repeat(40)))
    expect(Object.keys(r.receipt).sort()).toEqual(['clean', 'designRules', 'refused'])
    expect(r.receipt.designRules).toBe(git(repo, 'rev-parse', 'HEAD'))
    expect(r.receipt.clean).toBe(git(repo, 'status', '--porcelain') === '')
  }, 30000)

  it('EN1C-2b: the cli prints the receipt', () => {
    const { dir, head } = scratch()
    const r = cli(dir, app(head))
    expect(r.stdout).toContain(`RECEIPT design-rules ${head} clean`)
  }, 60000)
})
