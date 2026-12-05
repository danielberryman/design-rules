// The ratchet: what judges a build comes from main's copy, never the branch's. Reads files only; imports only node: built-ins,
// because the merge door runs it from main's checkout, which may have no node_modules. It records no receipt: the verdict is
// kept by the ratchet command (en-1a4) and the merge door. The known-fails file is left out of the judging check, so it may shrink.
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

const SKIP = new Set(['node_modules', '.git'])
// Fixture trees hold stand-in settings files; they are not apps.
const isSkipped = (rel: string) => rel.split('/').some((p) => SKIP.has(p)) || rel.startsWith('test/fixtures/')

const isDir = (p: string) => { try { return lstatSync(p).isDirectory() } catch { return false } }
const isLink = (p: string) => { try { return lstatSync(p).isSymbolicLink() } catch { return false } }
const read = (p: string): Buffer | null => { try { return readFileSync(p) } catch { return null } }

// Every *.harness.ts under root, as root-relative paths.
function harnessFiles(root: string): string[] {
  const out: string[] = []
  const walk = (rel: string) => {
    for (const e of readdirSync(join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (isSkipped(r)) continue
      if (e.isDirectory()) walk(r)
      else if (e.name.endsWith('.harness.ts')) out.push(r)
    }
  }
  walk('')
  return out
}

// Files under a path (itself when a file or missing), root-relative; a path that leaves the root gives null.
function filesAt(root: string, rel: string): string[] | null {
  const abs = resolve(root, rel)
  const back = relative(root, abs)
  if (isAbsolute(rel) || back === '..' || back.startsWith('../') || isAbsolute(back)) return null
  if (!isDir(abs)) return [back]
  return readdirSync(abs, { recursive: true, encoding: 'utf8' }).map((f) => join(back, f)).filter((f) => !isDir(join(root, f)))
}

const lines = (b: Buffer) => b.toString('utf8').split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l !== '' && !l.startsWith('#'))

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
    const jsonRel = app.replace(/\.harness\.ts$/, '.ratchet.json')
    const local = (p: string) => (dir === '.' ? p : p.slice(dir.length + 1))
    let cfg: { judging: string[]; knownFails: string }
    try {
      const raw = JSON.parse(readFileSync(join(mainRoot, jsonRel), 'utf8'))
      if (!Array.isArray(raw.judging) || !raw.judging.every((x: unknown) => typeof x === 'string') || typeof raw.knownFails !== 'string') throw new Error('shape')
      cfg = raw
    } catch { problems.push(`bad ratchet json: ${jsonRel}`); continue }
    const knownRel = join(dir, cfg.knownFails)
    const judged = new Set<string>()
    for (const entry of [local(app), local(jsonRel), ...cfg.judging]) {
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
    const km = read(join(mainRoot, knownRel)), kh = read(join(hereRoot, knownRel))
    if (km === null) problems.push(`known fails missing on main: ${knownRel}`)
    else if (kh === null) problems.push(`known fails missing here: ${knownRel}`)
    else {
      const mainLines = new Set(lines(km))
      for (const l of lines(kh)) if (!mainLines.has(l)) problems.push(`known fail added: ${l}`)
    }
  }
  return problems
}

export function compareFails(failLines: string[], knownLines: string[]): { added: string[]; fixed: string[] } {
  const fails = new Set(failLines), known = new Set(knownLines)
  return { added: failLines.filter((l) => !known.has(l)), fixed: knownLines.filter((l) => !fails.has(l)) }
}
