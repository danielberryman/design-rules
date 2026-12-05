// The harness command: one call checks every screen of an app, with no server to start, and answers pass, fail or broke.
// Each screen runs once per state × theme × width; that run is one result. The line format
// (`<screen> FAIL|ERROR <finding, URL cut> [<state>, <theme>, <width>]`) is public: known-fails files hold these lines.
import { readFileSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { run, type Config, type Report, type Variant } from '../run.ts'
import { compareFails } from './ratchet.ts'
import { STATES } from './samples.ts'
import { harnessPrepare } from './serve.ts'
import { loadSettings } from './settings.ts'

export type HarnessResult = { id: string; result: 'pass' | 'fail' | 'broke'; lines: string[] }
export type HarnessOutcome = { exitCode: 0 | 1 | 2; results: HarnessResult[]; notes: string[] }

const cut = (s: string) => s.replace(/\s*https?:\/\/\S+/g, '').trim()
const RUN_TAG = new RegExp(` \\[(${STATES.join('|')}), [^,\\]]+, \\d+\\]$`)

const isDir = (p: string) => { try { return statSync(p).isDirectory() } catch { return false } }

// The known-fails file named by the .ratchet.json beside the settings file; none known when it cannot be read.
function knownFails(file: string, notes: string[]): string[] {
  const json = join(dirname(file), basename(file).replace(/\.harness\.ts$/, '.ratchet.json'))
  try {
    const { knownFails } = JSON.parse(readFileSync(json, 'utf8')) as { knownFails: string }
    return readFileSync(join(dirname(file), knownFails), 'utf8').split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l !== '' && !l.startsWith('#'))
  } catch {
    notes.push(`no known fails read from ${json}`)
    return []
  }
}

export async function harness(file: string): Promise<HarnessOutcome> {
  const notes: string[] = []
  let settings
  try {
    settings = await loadSettings(file)
  } catch (e) {
    return { exitCode: 2, results: [], notes: [e instanceof Error ? e.message : String(e)] }
  }
  if (!isDir(settings.build)) return { exitCode: 2, results: [], notes: [`build folder not found: ${settings.build}`] }

  const known = knownFails(file, notes)
  // Refused, not guessed: a line from before states cannot say which runs it covers.
  const old = known.filter((l) => !RUN_TAG.test(l))
  if (old.length) return { exitCode: 2, results: [], notes: [...notes, ...old.map((l) => `known fail has no [state, theme, width]: ${l}`)] }
  const unknown = new Set<string>()
  const blocked = new Set<string>()
  const results: HarnessResult[] = []
  const broke: [string, string][] = []
  const seen: string[] = []
  const themes: Variant[] = settings.themes.length ? settings.themes : [{ name: 'default' }]
  for (const screen of settings.screens) {
    for (const { state, sample } of settings.states) {
      for (const theme of themes) {
        const cfg: Config = {
          pages: { urls: [settings.base.replace(/\/+$/, '') + screen.path] },
          widths: settings.widths,
          variants: [theme],
          match: screen.match,
          prepare: harnessPrepare({ build: settings.build, base: settings.base, answer: settings.answer, sample, onUnknown: (l) => unknown.add(l), onBlocked: (u) => blocked.add(u) }),
        }
        let report: Report | undefined
        let thrown: string | undefined
        try {
          report = await run(cfg)
        } catch (e) {
          thrown = e instanceof Error ? e.message : String(e)
        }
        // run names a variant `<theme> @<width>` when there are several widths; a name it did not make counts at every width.
        const at = (w: number) => (settings.widths.length > 1 ? `${theme.name} @${w}` : theme.name)
        const made = settings.widths.map(at)
        for (const w of settings.widths) {
          const tag = `[${state}, ${theme.name}, ${w}]`
          const id = `${screen.name} ${tag}`
          let lines: string[]
          if (!report || report.errors.length) {
            const why = report ? report.errors.map((e) => e.replace(/^\S+ \[[^\]]*\]: /, '')) : [thrown!]
            lines = why.map((e) => `${screen.name} ERROR ${cut(e)} ${tag}`)
            broke.push([screen.name, tag])
            results.push({ id, result: 'broke', lines })
            continue
          }
          const mine = report.failures.filter((f) => f.variant === at(w) || !made.includes(f.variant))
          lines = [...new Set(mine.map((f) => `${screen.name} FAIL ${cut(`${f.page} ${f.where} ${f.finding.id}: ${f.finding.got}`)} ${tag}`))]
          seen.push(...lines)
          results.push({ id, result: compareFails(lines, known).added.length ? 'fail' : 'pass', lines })
        }
      }
    }
  }
  // A known line of a run that broke is not "fixed": that run was not checked.
  const live = known.filter((l) => !broke.some(([n, tag]) => l.startsWith(`${n} `) && l.endsWith(` ${tag}`)))
  for (const l of compareFails(seen, live).fixed) notes.push(`fixed: ${l}`)
  for (const l of unknown) notes.push(`unknown: ${l}`)
  for (const u of blocked) notes.push(`blocked: ${u}`)
  const exitCode = results.some((r) => r.result === 'broke') ? 2 : results.some((r) => r.result === 'fail') ? 1 : 0
  return { exitCode, results, notes }
}
