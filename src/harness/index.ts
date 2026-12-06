// The harness command: one call checks every screen of an app, with no server to start, and answers pass, fail, broke or not-built.
// Each screen runs once per state × theme × width; that run is one result. The line format
// (`<screen> FAIL|WARN|ERROR <finding, URL cut> [<state>, <theme>, <width>]`) is public: known-fails files hold FAIL lines.
import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { run, type Config, type Report, type Variant } from '../run.ts'
import { here, pinProblem, type Here } from './pin.ts'
import { compareFails } from './ratchet.ts'
import { readRatchetSettings } from './ratchetSettings.ts'
import { startRefuser, type Refuser } from './refuser.ts'
import { STATES } from './samples.ts'
import { harnessPrepare } from './serve.ts'
import { loadSettings, type LoadedSettings } from './settings.ts'

export type HarnessResult = { id: string; result: 'pass' | 'fail' | 'broke' | 'not-built'; lines: string[] }
/** The verdict's own proof, taken during the run: the design-rules commit and tree state, and each outside host refused. */
export type HarnessReceipt = Here & { refused: string[] }
export type HarnessOutcome = { exitCode: 0 | 1 | 2; results: HarnessResult[]; notes: string[]; receipt: HarnessReceipt }

const cut = (s: string) => s.replace(/\s*https?:\/\/\S+/g, '').trim()
const RUN_TAG = new RegExp(` \\[(${STATES.join('|')}), [^,\\]]+, \\d+\\]$`)

// The screen a fail line belongs to: the longest name it starts with, then a space and FAIL or ERROR.
const owner = (names: string[], line: string) =>
  names.filter((n) => line.startsWith(`${n} FAIL `) || line.startsWith(`${n} ERROR `)).sort((a, b) => b.length - a.length)[0]

export const NO_PIN = 'no pin set in the .ratchet.json: the backup pin check did not run'
const isDir =(p: string) => { try { return statSync(p).isDirectory() } catch { return false } }

type Verdict = Omit<HarnessOutcome, 'receipt'>

export async function harness(file: string): Promise<HarnessOutcome> {
  const at = here()
  const refused: string[] = []
  const verdict = await judge(file, at, refused)
  return { ...verdict, receipt: { ...at, refused } }
}

async function judge(file: string, at: Here, refused: string[]): Promise<Verdict> {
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
  const pinned = rs.ok && rs.pin ? pinProblem(resolve(rs.pin), at) : null
  if (pinned) return { exitCode: 2, results: [], notes: [pinned] }
  if (!(rs.ok && rs.pin)) notes.push(NO_PIN)
  const read = rs.ok ? rs.known() : null
  if (read === null) notes.push(`no known fails read from ${rs.ok ? rs.knownFails : rs.json}`)
  const known = read ?? []
  // Refused, not guessed: a line from before states cannot say which runs it covers.
  const old = known.filter((l) => !RUN_TAG.test(l))
  if (old.length) return { exitCode: 2, results: [], notes: [...notes, ...old.map((l) => `known fail has no [state, theme, width]: ${l}`)] }
  let refuser: Refuser
  try {
    refuser = await startRefuser(settings.base)
  } catch (e) {
    return { exitCode: 2, results: [], notes: [...notes, `the refuser did not start: ${e instanceof Error ? e.message : String(e)}`] }
  }
  try {
    return await screens(settings, known, notes, refuser, refused)
  } finally {
    await refuser.close()
  }
}

async function screens(settings: LoadedSettings, known: string[], notes: string[], refuser: Refuser, refused: string[]): Promise<Verdict> {
  const unknown = new Set<string>()
  const results: HarnessResult[] = []
  const broke: [string, string][] = []
  const seen: string[] = []
  const themes: Variant[] = settings.themes.length ? settings.themes : [{ name: 'default' }]
  for (const screen of settings.screens) {
    if (screen.path === null) {
      results.push({ id: screen.name, result: 'not-built', lines: [screen.why] })
      continue
    }
    for (const { state, sample } of settings.states) {
      for (const theme of themes) {
        const cfg: Config = {
          pages: { urls: [settings.base.replace(/\/+$/, '') + screen.path] },
          widths: settings.widths,
          variants: [theme],
          match: screen.match,
          rules: settings.rules,
          prepare: harnessPrepare({ build: settings.build, base: settings.base, answer: settings.answer, sample, theme, onUnknown: (l) => unknown.add(l) }),
          launch: refuser.launch,
        }
        let report: Report | undefined
        let thrown: string | undefined
        try {
          report = await run(cfg)
        } catch (e) {
          thrown = e instanceof Error ? e.message : String(e)
        }
        const out = await refuser.take()
        for (const h of out) if (!refused.includes(h)) refused.push(h)
        // run names a variant `<theme> @<width>` when there are several widths; a name it did not make counts at every width.
        const at = (w: number) => (settings.widths.length > 1 ? `${theme.name} @${w}` : theme.name)
        const made = settings.widths.map(at)
        for (const w of settings.widths) {
          const tag = `[${state}, ${theme.name}, ${w}]`
          const id = `${screen.name} ${tag}`
          let lines: string[]
          if (!report || report.errors.length || out.length) {
            const why = [...(report ? report.errors.map((e) => e.replace(/^\S+ \[[^\]]*\]: /, '')) : [thrown!]), ...out.map((h) => `blocked outside host: ${h}`)]
            lines = why.map((e) => `${screen.name} ERROR ${cut(e)} ${tag}`)
            broke.push([screen.name, tag])
            results.push({ id, result: 'broke', lines })
            continue
          }
          const mine = report.failures.filter((f) => f.variant === at(w) || !made.includes(f.variant))
          const failures = mine.map((f) => `${screen.name} FAIL ${cut(`${f.page} ${f.where} ${f.finding.id}: ${f.finding.got}`)} ${tag}`)
          const warnings = report.warnings.filter((f) => f.variant === at(w) || !made.includes(f.variant)).map((f) => `${screen.name} WARN ${cut(`${f.page} ${f.where} ${f.finding.id}: ${f.finding.got}`)} ${tag}`)
          lines = [...new Set([...failures, ...warnings])]
          seen.push(...failures)
          results.push({ id, result: compareFails(failures, known).added.length ? 'fail' : 'pass', lines })
        }
      }
    }
  }
  // A known line of a run that broke or was not built is not "fixed": that run was not checked.
  const names = settings.screens.map((x) => x.name)
  const live = known.filter((l) => !settings.screens.some((s) => s.path === null && owner(names, l) === s.name) && !broke.some(([n, tag]) => owner(names, l) === n && l.endsWith(` ${tag}`)))
  for (const l of compareFails(seen, live).fixed) notes.push(`fixed: ${l}`)
  for (const l of unknown) notes.push(`unknown: ${l}`)
  const exitCode = results.some((r) => r.result === 'broke') ? 2 : results.some((r) => r.result === 'fail') ? 1 : 0
  return { exitCode, results, notes }
}
