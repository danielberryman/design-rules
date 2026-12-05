// The harness command: one call checks every screen of an app, with no server to start, and answers pass, fail or broke.
// The fail line format (`<screen> <FAIL line, URL cut> [<variant>]`) is public: known-fails files hold these lines.
import { statSync } from 'node:fs'
import { format, run, type Config } from '../run.ts'
import { compareFails } from './ratchet.ts'
import { readRatchetSettings } from './ratchetSettings.ts'
import { harnessPrepare } from './serve.ts'
import { loadSettings } from './settings.ts'

export type HarnessResult = { id: string; result: 'pass' | 'fail' | 'broke'; lines: string[] }
export type HarnessOutcome = { exitCode: 0 | 1 | 2; results: HarnessResult[]; notes: string[] }

const failLines = (name: string, report: string): string[] =>
  report.split('\n').filter((l) => /^(FAIL|ERROR) /.test(l)).map((l) => `${name} ${l.replace(/\s*https?:\/\/\S+/g, '').trim()}`)

// The screen a fail line belongs to: the longest name it starts with, then a space and FAIL or ERROR.
const owner = (names: string[], line: string) =>
  names.filter((n) => line.startsWith(`${n} FAIL `) || line.startsWith(`${n} ERROR `)).sort((a, b) => b.length - a.length)[0]

const isDir = (p: string) => { try { return statSync(p).isDirectory() } catch { return false } }

export async function harness(file: string): Promise<HarnessOutcome> {
  const notes: string[] = []
  let settings
  try {
    settings = await loadSettings(file)
  } catch (e) {
    return { exitCode: 2, results: [], notes: [e instanceof Error ? e.message : String(e)] }
  }
  if (!isDir(settings.build)) return { exitCode: 2, results: [], notes: [`build folder not found: ${settings.build}`] }

  // A missing .ratchet.json means no known fails; one with a bad shape stops the run, as it stops the ratchet.
  const rs = readRatchetSettings(file)
  if (!rs.ok && !rs.missing) return { exitCode: 2, results: [], notes: [rs.problem] }
  const read = rs.ok ? rs.known() : null
  if (read === null) notes.push(`no known fails read from ${rs.ok ? rs.knownFails : rs.json}`)
  const known = read ?? []
  const unknown = new Set<string>()
  const blocked = new Set<string>()
  const results: HarnessResult[] = []
  const brokeNames = new Set<string>()
  const seen: string[] = []
  for (const screen of settings.screens) {
    const cfg: Config = {
      pages: { urls: [settings.base.replace(/\/+$/, '') + screen.path] },
      widths: settings.widths,
      variants: settings.themes,
      match: screen.match,
      prepare: harnessPrepare({ build: settings.build, base: settings.base, answer: settings.answer, onUnknown: (l) => unknown.add(l), onBlocked: (u) => blocked.add(u) }),
    }
    let lines: string[]
    let broke: boolean
    try {
      const report = await run(cfg)
      lines = failLines(screen.name, format(report))
      broke = report.errors.length > 0
    } catch (e) {
      lines = [`${screen.name} ERROR ${e instanceof Error ? e.message : String(e)}`]
      broke = true
    }
    if (broke) brokeNames.add(screen.name)
    else seen.push(...lines)
    const added = compareFails(lines, known).added
    results.push({ id: screen.name, result: broke ? 'broke' : added.length ? 'fail' : 'pass', lines })
  }
  // A known line of a screen that broke is not "fixed": the screen was not checked.
  const live = known.filter((l) => { const o = owner(settings.screens.map((x) => x.name), l); return o === undefined || !brokeNames.has(o) })
  for (const l of compareFails(seen, live).fixed) notes.push(`fixed: ${l}`)
  for (const l of unknown) notes.push(`unknown: ${l}`)
  for (const u of blocked) notes.push(`blocked: ${u}`)
  const exitCode = results.some((r) => r.result === 'broke') ? 2 : results.some((r) => r.result === 'fail') ? 1 : 0
  return { exitCode, results, notes }
}
