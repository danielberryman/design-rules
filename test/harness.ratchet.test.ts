// The ratchet reads what judges a build from main's copy. Two fixture trees (main, here); a test that needs a broken branch
// copies `here` to a temp folder and breaks it there. Red first: ../src/harness/ratchet.ts does not exist, so every test
// fails at the import ("Failed to load url ../src/harness/ratchet.ts"), before any rule runs.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { compareFails, ratchet } from '../src/harness/ratchet.ts'

const fx = resolve(import.meta.dirname, 'fixtures/ratchet')
const mainRoot = join(fx, 'main')
const made: string[] = []
const branch = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ratchet-'))
  made.push(dir)
  cpSync(join(fx, 'here'), dir, { recursive: true })
  return dir
}
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }) })

describe('EN1A3-1 ratchet returns one line per broken rule', () => {
  it('returns an empty list when the branch equals main', () => {
    expect(ratchet({ hereRoot: join(fx, 'here'), mainRoot })).toEqual([])
  })
  it('imports only node: built-ins (the door runs it where there is no node_modules)', () => {
    // ratchet.ts may import the shared reader and nothing else that is not node:; the reader imports only node:.
    for (const [file, allowed] of [['ratchet.ts', ['./ratchetSettings.ts']], ['ratchetSettings.ts', []]] as const) {
      const src = readFileSync(resolve(import.meta.dirname, '../src/harness', file), 'utf8')
      const specs = [...src.matchAll(/^\s*(?:import|export)\b[^'"\n]*from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1])
      expect(specs.filter((s) => !s.startsWith('node:'))).toEqual(allowed)
      expect(/\bimport\s*\(|\brequire\s*\(/.test(src)).toBe(false)
    }
  })
})

describe('EN1A3-2 settings files and their ratchet json come from main', () => {
  it('names a harness file that is only on the branch', () => {
    const here = branch()
    writeFileSync(join(here, 'other.harness.ts'), 'export {}\n')
    expect(ratchet({ hereRoot: here, mainRoot })).toEqual(['new harness file: other.harness.ts'])
  })
  it('skips node_modules and .git in the scan', () => {
    const here = branch()
    for (const d of ['node_modules/x', '.git/x', 'a/node_modules', 'b/.git']) {
      mkdirSync(join(here, d), { recursive: true })
      writeFileSync(join(here, d, 'z.harness.ts'), 'export {}\n')
    }
    expect(ratchet({ hereRoot: here, mainRoot })).toEqual([])
  })
  it('DRF1-1: names a new harness file under test/fixtures or any other folder (no path rule skips it)', () => {
    const here = branch()
    for (const d of ['test/fixtures', 'test/fixtures/y', 'fixtures', 'x/test/fixtures']) {
      mkdirSync(join(here, d), { recursive: true })
      writeFileSync(join(here, d, 'x.harness.ts'), 'export {}\n')
    }
    expect(ratchet({ hereRoot: here, mainRoot }).sort()).toEqual([
      'new harness file: fixtures/x.harness.ts',
      'new harness file: test/fixtures/x.harness.ts',
      'new harness file: test/fixtures/y/x.harness.ts',
      'new harness file: x/test/fixtures/x.harness.ts',
    ])
  })
  it('DRF1-1: this repo has no *.harness.ts that is not listed with a ratchet json', () => {
    const repo = resolve(import.meta.dirname, '..')
    const here = mkdtempSync(join(tmpdir(), 'ratchet-repo-'))
    made.push(here)
    expect(ratchet({ hereRoot: here, mainRoot: repo }).filter((p) => p.startsWith('bad ratchet json'))).toEqual([])
  })
  it('names a main harness file with no ratchet json', () => {
    const main = branch(), here = branch()
    rmSync(join(main, 'app.ratchet.json'))
    expect(ratchet({ hereRoot: here, mainRoot: main })).toEqual(['bad ratchet json: app.ratchet.json'])
  })
  it('names a main ratchet json that is broken', () => {
    const main = branch(), here = branch()
    writeFileSync(join(main, 'app.ratchet.json'), '{ nope')
    expect(ratchet({ hereRoot: here, mainRoot: main })).toEqual(['bad ratchet json: app.ratchet.json'])
  })
})

describe('EN1A3-3 judging files equal main', () => {
  it('names a changed file under a judged folder', () => {
    const here = branch()
    writeFileSync(join(here, 'judged/a.txt'), 'two\n')
    expect(ratchet({ hereRoot: here, mainRoot })).toEqual(['judging file changed: judged/a.txt'])
  })
  it('names a file that is on the branch only, or on main only', () => {
    const here = branch()
    writeFileSync(join(here, 'judged/b.txt'), 'x\n')
    rmSync(join(here, 'judged/a.txt'))
    expect(ratchet({ hereRoot: here, mainRoot })).toEqual(['judging file changed: judged/a.txt', 'judging file changed: judged/b.txt'])
  })
  it('always judges the settings file and its ratchet json, even when the json leaves them out', () => {
    const here = branch()
    writeFileSync(join(here, 'app.harness.ts'), 'export const x = 1\n')
    expect(ratchet({ hereRoot: here, mainRoot })).toEqual(['judging file changed: app.harness.ts'])
    const again = branch()
    writeFileSync(join(again, 'app.ratchet.json'), '{ "judging": [], "knownFails": "known-fails.txt" }\n')
    expect(ratchet({ hereRoot: again, mainRoot })).toEqual(['judging file changed: app.ratchet.json'])
  })
  it('still catches a branch that drops a path from its own judging list', () => {
    const here = branch()
    writeFileSync(join(here, 'app.ratchet.json'), '{ "judging": [], "knownFails": "known-fails.txt" }\n')
    writeFileSync(join(here, 'judged/a.txt'), 'two\n')
    expect(ratchet({ hereRoot: here, mainRoot })).toEqual(['judging file changed: app.ratchet.json', 'judging file changed: judged/a.txt'])
  })
  it('leaves the known-fails file out, so a fixed line may be removed even inside a judged folder', () => {
    const main = branch(), here = branch()
    writeFileSync(join(main, 'app.ratchet.json'), '{ "judging": ["."], "knownFails": "known-fails.txt" }\n')
    writeFileSync(join(here, 'app.ratchet.json'), '{ "judging": ["."], "knownFails": "known-fails.txt" }\n')
    writeFileSync(join(here, 'known-fails.txt'), '# header\nA fail one\n')
    expect(ratchet({ hereRoot: here, mainRoot: main })).toEqual([])
  })
  it('names a judged path that leaves the tree, and a judged symlink', () => {
    const main = branch(), here = branch()
    writeFileSync(join(main, 'app.ratchet.json'), '{ "judging": ["../x"], "knownFails": "known-fails.txt" }\n')
    expect(ratchet({ hereRoot: here, mainRoot: main })).toContain('judging path leaves the tree: ../x')
    const linked = branch()
    rmSync(join(linked, 'judged/a.txt'))
    symlinkSync(join(fx, 'main/judged/a.txt'), join(linked, 'judged/a.txt'))
    expect(ratchet({ hereRoot: linked, mainRoot })).toEqual(['judging path is a symlink: judged/a.txt'])
  })
})

describe('EN1A3-4 known fails only shrink; no main tree is a problem', () => {
  it('names a known-fails line the branch added', () => {
    const here = branch()
    writeFileSync(join(here, 'known-fails.txt'), '# header\n\nA fail one\nB fail two\nC fail three\n')
    expect(ratchet({ hereRoot: here, mainRoot })).toEqual(['known fail added: C fail three'])
  })
  it('lets a branch remove lines, and ignores comments and empty lines', () => {
    const here = branch()
    writeFileSync(join(here, 'known-fails.txt'), '# other header\n\nA fail one\n')
    expect(ratchet({ hereRoot: here, mainRoot })).toEqual([])
  })
  it('fails closed when a known-fails file is missing on either side', () => {
    const here = branch(), main = branch()
    rmSync(join(here, 'known-fails.txt'))
    expect(ratchet({ hereRoot: here, mainRoot })).toEqual(['known fails missing here: known-fails.txt'])
    rmSync(join(main, 'known-fails.txt'))
    expect(ratchet({ hereRoot: branch(), mainRoot: main })).toEqual(['known fails missing on main: known-fails.txt'])
  })
  it('is a problem when the main tree is empty or does not exist', () => {
    expect(ratchet({ hereRoot: join(fx, 'here'), mainRoot: '' })).toEqual(['no main tree: '])
    expect(ratchet({ hereRoot: join(fx, 'here'), mainRoot: join(fx, 'nope') })).toEqual([`no main tree: ${join(fx, 'nope')}`])
  })
  it('is a problem when the here tree is missing or is the main tree', () => {
    expect(ratchet({ hereRoot: '', mainRoot })).toEqual(['no here tree: '])
    expect(ratchet({ hereRoot: mainRoot, mainRoot })).toEqual([`here tree is the main tree: ${mainRoot}`])
  })
})

describe('DRF1-2 one reader for ratchet settings', () => {
  const src = (f: string) => readFileSync(resolve(import.meta.dirname, '../src/harness', f), 'utf8')
  it('the reader imports only node: built-ins; ratchet.ts and index.ts keep no parsing of their own', () => {
    const specs = [...src('ratchetSettings.ts').matchAll(/^\s*(?:import|export)\b[^'"\n]*from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1])
    expect(specs.filter((s) => !s.startsWith('node:'))).toEqual([])
    for (const f of ['ratchet.ts', 'index.ts']) {
      expect(src(f)).toMatch(/from '\.\/ratchetSettings\.ts'/)
      expect(src(f)).not.toMatch(/JSON\.parse|knownFails\b.*split/)
    }
  })
  it('a .ratchet.json with the wrong shape is a bad ratchet json to the ratchet', () => {
    const main = branch(), here = branch()
    writeFileSync(join(main, 'app.ratchet.json'), '{ "knownFails": "known-fails.txt" }\n')
    expect(ratchet({ hereRoot: here, mainRoot: main })).toEqual(['bad ratchet json: app.ratchet.json'])
  })
})

describe('EN1A3-5 compareFails', () => {
  it('names fail lines not known (added) and known lines that no longer fail (fixed), by exact match', () => {
    expect(compareFails(['a', 'b ', 'c'], ['a', 'b', 'd'])).toEqual({ added: ['b ', 'c'], fixed: ['b', 'd'] })
    expect(compareFails([], [])).toEqual({ added: [], fixed: [] })
  })
})
