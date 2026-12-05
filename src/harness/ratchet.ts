// The ratchet: what judges a build comes from main's copy, never the branch's. Reads files only; imports only node: built-ins,
// because the merge door runs it from main's checkout, which may have no node_modules. It records no receipt: the verdict is
// kept by the ratchet command (en-1a4) and the merge door. The known-fails file is left out of the judging check, so it may shrink.
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { readRatchetSettings } from './ratchetSettings.ts'

const SKIP = new Set(['node_modules', '.git'])
// Under a folder below the root with its own .git (worktree, nested repo, initialized submodule): another checkout, not judged.
// Fair only on the door's clean tree (git commits no .git path); an untracked .git hides files locally, so a local run is no verdict.
const inOtherCheckout = (root: string, rel: string) => {
  const parts = rel.split('/').filter((p) => p && p !== '.')
  return parts.some((_, i) => existsSync(join(root, ...parts.slice(0, i + 1), '.git')))
}
// Only these folders are skipped; a fixture *.harness.ts is an app like any other.
const isSkipped = (root: string, rel: string) => rel.split('/').some((p) => SKIP.has(p)) || inOtherCheckout(root, rel)

const isDir = (p: string) => { try { return lstatSync(p).isDirectory() } catch { return false } }
const isLink = (p: string) => { try { return lstatSync(p).isSymbolicLink() } catch { return false } }
const read = (p: string): Buffer | null => { try { return readFileSync(p) } catch { return null } }

// Every *.harness.ts under root, as root-relative paths.
function harnessFiles(root: string): string[] {
  const out: string[] = []
  const walk = (rel: string) => {
    for (const e of readdirSync(join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (isSkipped(root, r)) continue
      if (e.isDirectory()) walk(r)
      else if (e.name.endsWith('.harness.ts')) out.push(r)
    }
  }
  walk('')
  return out
}

// Files under a path (itself when a file or missing), root-relative, none inside another checkout; leaving the root gives null.
function filesAt(root: string, rel: string): string[] | null {
  const abs = resolve(root, rel)
  const back = relative(root, abs)
  if (isAbsolute(rel) || back === '..' || back.startsWith('../') || isAbsolute(back)) return null
  if (inOtherCheckout(root, back)) return []
  if (!isDir(abs)) return [back]
  return readdirSync(abs, { recursive: true, encoding: 'utf8' }).map((f) => join(back, f))
    .filter((f) => !isDir(join(root, f)) && !inOtherCheckout(root, f))
}


export function ratchet(o: { hereRoot: string; mainRoot: string }): string[] {
  const { hereRoot, mainRoot } = o
  if (!mainRoot || !isDir(mainRoot)) return [`no main tree: ${mainRoot}`]
  if (!hereRoot || !isDir(hereRoot)) return [`no here tree: ${hereRoot}`]
  if (resolve(hereRoot) === resolve(mainRoot)) return [`here tree is the main tree: ${hereRoot}`]
  const problems: string[] = []
  const mainApps = new Set(harnessFiles(mainRoot))
  for (const app of harnessFiles(hereRoot)) if (!mainApps.has(app)) problems.push(`new harness file: ${app}`)
  for (const app of mainApps) {
    const dir = dirname(app)
    const local = (p: string) => (dir === '.' ? p : p.slice(dir.length + 1))
    const cfg = readRatchetSettings(app, mainRoot)
    if (!cfg.ok) { problems.push(cfg.problem); continue }
    const knownRel = cfg.knownFails
    const judged = new Set<string>()
    for (const entry of [local(app), local(cfg.json), ...cfg.judging]) {
      const rel = join(dir, entry)
      if (isLink(join(mainRoot, rel)) || isLink(join(hereRoot, rel))) { problems.push(`judging path is a symlink: ${rel}`); continue }
      const a = filesAt(mainRoot, rel), b = filesAt(hereRoot, rel)
      if (!a || !b) { problems.push(`judging path leaves the tree: ${rel}`); continue }
      for (const f of [...a, ...b]) judged.add(f)
    }
    judged.delete(knownRel)
    for (const f of [...judged].sort()) {
      const m = read(join(mainRoot, f)), h = read(join(hereRoot, f))
      if (isLink(join(mainRoot, f)) || isLink(join(hereRoot, f))) problems.push(`judging path is a symlink: ${f}`)
      else if (m === null || h === null || !m.equals(h)) problems.push(`judging file changed: ${f}`)
    }
    const km = cfg.known(mainRoot), kh = cfg.known(hereRoot)
    if (km === null) problems.push(`known fails missing on main: ${knownRel}`)
    else if (kh === null) problems.push(`known fails missing here: ${knownRel}`)
    else {
      const mainLines = new Set(km)
      for (const l of kh) if (!mainLines.has(l)) problems.push(`known fail added: ${l}`)
    }
  }
  return problems
}

export function compareFails(failLines: string[], knownLines: string[]): { added: string[]; fixed: string[] } {
  const fails = new Set(failLines), known = new Set(knownLines)
  return { added: failLines.filter((l) => !known.has(l)), fixed: knownLines.filter((l) => !fails.has(l)) }
}
