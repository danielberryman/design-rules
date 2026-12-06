// The ratchet reads what judges a build from main's copy. Two fixture trees (main, here); a test that needs a broken branch
// copies `here` to a temp folder and breaks it there. Red first: ../src/harness/ratchet.ts does not exist, so every test
// fails at the import ("Failed to load url ../src/harness/ratchet.ts"), before any rule runs.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { compareFails, ratchet } from '../src/harness/ratchet.ts'
import { readRatchetSettings } from '../src/harness/ratchetSettings.ts'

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

describe('EN1C-3 the pin file is judged', () => {
  const pinned = () => {
    const dir = branch()
    writeFileSync(join(dir, 'app.ratchet.json'), JSON.stringify({ judging: ['judged'], knownFails: 'known-fails.txt', pin: 'design-rules.pin' }))
    writeFileSync(join(dir, 'design-rules.pin'), `${'a'.repeat(40)}\n`)
    return dir
  }
  it('EN1C-3: a branch that edits the pin file is refused, though judging leaves it out', () => {
    const main = pinned(), here = pinned()
    expect(ratchet({ hereRoot: here, mainRoot: main })).toEqual([])
    writeFileSync(join(here, 'design-rules.pin'), `${'b'.repeat(40)}\n`)
    expect(ratchet({ hereRoot: here, mainRoot: main })).toEqual(['judging file changed: design-rules.pin'])
  })
  it('EN1C-3: the reader adds the pin to judging once, and a pin that is not a string is a bad ratchet json', () => {
    const dir = pinned()
    const rs = readRatchetSettings('app.harness.ts', dir)
    expect(rs.ok && rs.judging).toEqual(['judged', 'design-rules.pin'])
    writeFileSync(join(dir, 'app.ratchet.json'), JSON.stringify({ judging: ['design-rules.pin'], knownFails: 'known-fails.txt', pin: 'design-rules.pin' }))
    const again = readRatchetSettings('app.harness.ts', dir)
    expect(again.ok && again.judging).toEqual(['design-rules.pin'])
    writeFileSync(join(dir, 'app.ratchet.json'), JSON.stringify({ judging: [], knownFails: 'known-fails.txt', pin: 7 }))
    expect(readRatchetSettings('app.harness.ts', dir).ok).toBe(false)
  })
  it('DRF4-3: a missing ratchet json has its own message and kind, apart from a bad one', () => {
    const dir = pinned()
    rmSync(join(dir, 'app.ratchet.json'))
    const missing = readRatchetSettings('app.harness.ts', dir)
    expect(!missing.ok && missing.problem).toBe('no ratchet json: app.ratchet.json')
    expect(missing).toMatchObject({ ok: false, kind: 'missing' })
    writeFileSync(join(dir, 'app.ratchet.json'), '{ nope')
    expect(readRatchetSettings('app.harness.ts', dir)).toMatchObject({ ok: false, kind: 'bad', problem: 'bad ratchet json: app.ratchet.json' })
  })
})

describe('EN1A3-5 compareFails', () => {
  it('names fail lines not known (added) and known lines that no longer fail (fixed), by exact match', () => {
    expect(compareFails(['a', 'b ', 'c'], ['a', 'b', 'd'])).toEqual({ added: ['b ', 'c'], fixed: ['b', 'd'] })
    expect(compareFails([], [])).toEqual({ added: [], fixed: [] })
  })
})

describe('DRF3 the walk skips nested git checkouts', () => {
  const plant = (root: string, dir: string, git: 'file' | 'folder', files: string[]) => {
    mkdirSync(join(root, dir), { recursive: true })
    if (git === 'file') writeFileSync(join(root, dir, '.git'), 'gitdir: /elsewhere/.git/worktrees/x\n')
    else mkdirSync(join(root, dir, '.git'))
    for (const f of files) writeFileSync(join(root, dir, f), 'export {}\n')
  }
  it('DRF3-1: skips a folder below the root that holds its own .git file or folder, whatever its name', () => {
    const here = branch()
    plant(here, 'nested', 'file', ['x.harness.ts'])
    plant(here, '.claude/worktrees/lane-a', 'file', ['station.harness.ts'])
    plant(here, 'deep/er/repo', 'folder', ['y.harness.ts'])
    plant(here, 'sub', 'file', [])
    plant(here, 'sub/inner', 'folder', ['z.harness.ts'])
    expect(ratchet({ hereRoot: here, mainRoot })).toEqual([])
    const main = branch()
    plant(main, 'nested', 'file', ['x.harness.ts'])
    expect(ratchet({ hereRoot: branch(), mainRoot: main })).toEqual([])
  })
  it('DRF3-1: never skips the root, which holds its own .git', () => {
    const here = branch()
    mkdirSync(join(here, '.git'))
    writeFileSync(join(here, 'other.harness.ts'), 'export {}\n')
    expect(ratchet({ hereRoot: here, mainRoot })).toEqual(['new harness file: other.harness.ts'])
  })
  it('DRF3-1: a judged folder or judged file inside a nested checkout is left out on both sides', () => {
    const main = branch(), here = branch()
    for (const t of [main, here]) writeFileSync(join(t, 'app.ratchet.json'), '{ "judging": [".", "judged", "wt/b.txt", "judged/wt2"], "knownFails": "known-fails.txt" }\n')
    plant(here, 'wt', 'file', ['b.txt'])
    plant(main, 'wt', 'folder', [])
    writeFileSync(join(main, 'wt/b.txt'), 'main\n')
    plant(here, 'judged/wt2', 'folder', ['c.txt'])
    plant(main, 'judged/wt2', 'file', ['e.txt'])
    plant(main, 'judged/wt3', 'file', ['d.txt'])
    expect(ratchet({ hereRoot: here, mainRoot: main })).toEqual([])
  })
  it('DRF3-2: a harness file in a normal, fixture or worktrees folder with no .git entry is still found', () => {
    const here = branch()
    for (const d of ['plain', 'test/fixtures/z', '.claude/worktrees/lane-b', 'worktrees']) {
      mkdirSync(join(here, d), { recursive: true })
      writeFileSync(join(here, d, 'x.harness.ts'), 'export {}\n')
    }
    expect(ratchet({ hereRoot: here, mainRoot }).sort()).toEqual([
      'new harness file: .claude/worktrees/lane-b/x.harness.ts',
      'new harness file: plain/x.harness.ts',
      'new harness file: test/fixtures/z/x.harness.ts',
      'new harness file: worktrees/x.harness.ts',
    ])
  })
  it('DRF3-2: an initialized submodule (its .git file) is skipped, so it judges the same as a clone without --recurse-submodules', () => {
    const inited = branch(), bare = branch()
    plant(inited, 'vendor/lib', 'file', ['lib.harness.ts'])
    mkdirSync(join(bare, 'vendor/lib'), { recursive: true })
    expect(ratchet({ hereRoot: inited, mainRoot })).toEqual(ratchet({ hereRoot: bare, mainRoot }))
    expect(ratchet({ hereRoot: inited, mainRoot })).toEqual([])
  })
  it('DRF3-3: a main checkout with a real git worktree judges the same as a clean clone', () => {
    const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, stdio: 'pipe' })
    const top = mkdtempSync(join(tmpdir(), 'ratchet-git-'))
    made.push(top)
    const repo = join(top, 'repo'), clone = join(top, 'clone')
    cpSync(join(fx, 'main'), repo, { recursive: true })
    git(repo, 'init', '-q', '-b', 'main')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'x')
    git(repo, 'worktree', 'add', '-q', '-b', 'worktree-x', '.claude/worktrees/x')
    writeFileSync(join(repo, '.claude/worktrees/x/station.harness.ts'), 'export {}\n')
    git(top, 'clone', '-q', repo, clone)
    expect(ratchet({ hereRoot: repo, mainRoot: clone })).toEqual([])
    expect(ratchet({ hereRoot: clone, mainRoot: repo })).toEqual([])
  })
})
