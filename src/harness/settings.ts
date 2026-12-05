// harness settings: what to serve and which screens to check. One typed schema; a bad file fails with the field and the file.
import { resolve, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Level, Variant } from '../run.ts'
import type { MatchRoles } from '../match.ts'

import type { Answer } from './serve.ts'
import { loadSamples, type SampleFiles, type StateSample } from './samples.ts'

export type HarnessScreen = { name: string; match: MatchRoles } & ({ path: string; why?: never } | { path: null; why: string })

// RULE: every field a later goal adds (states and samples in G4, the pin in en-1c) must be optional with a default,
// so a settings file written today still loads (test/fixtures/harness/today.settings.txt, copied to a .harness.ts name, must keep loading).
// Add each new field to KNOWN below; do not loosen the unknown-field check (a newer file fails on an older build, by design).
// Only `build` is a folder path, resolved against the settings file's folder; `screens[].path` is a URL path on `base`.
export interface HarnessSettings {
  build: string
  base: string
  answer: Answer
  screens: HarnessScreen[]
  widths: number[]
  themes: Variant[]
  samples?: SampleFiles
  rules?: Record<string, Level>
}

/** The settings as loaded: each state to run, with its sample read. */
export type LoadedSettings = HarnessSettings & { states: StateSample[]; rules: Record<string, Level> }

export class SettingsError extends Error {
  constructor(file: string, message: string) {
    super(`harness settings ${file}: ${message}`)
    this.name = 'SettingsError'
  }
}

const REQUIRED = ['build', 'base', 'answer', 'screens', 'widths', 'themes']
const KNOWN = [...REQUIRED, 'samples', 'rules']

// Node strips types from a .ts file on import, so callers need no loader.
export async function loadSettings(file: string): Promise<LoadedSettings> {
  if (!file.endsWith('.harness.ts')) throw new SettingsError(file, 'the file name must end in .harness.ts')
  const abs = resolve(file)
  const mod: { default?: unknown } = await import(pathToFileURL(abs).href)
  const raw = mod.default
  const bad = (m: string) => new SettingsError(file, m)
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw bad('the default export must be an object')
  const o = raw as Record<string, unknown>
  for (const k of Object.keys(o)) if (!KNOWN.includes(k)) throw bad(`${k} is not a known field`)
  for (const k of REQUIRED) if (o[k] === undefined) throw bad(`${k} is missing`)
  if (typeof o.build !== 'string') throw bad('build must be a string')
  if (typeof o.base !== 'string') throw bad('base must be a string')
  if (typeof o.answer !== 'function') throw bad('answer must be a function')
  if (!Array.isArray(o.screens)) throw bad('screens must be an array')
  if (o.screens.length === 0) throw bad('screens must have at least one screen')
  const names = new Set<string>()
  for (const [i, s] of o.screens.entries()) {
    const common = typeof s === 'object' && s !== null && typeof s.name === 'string' && typeof s.match === 'object' && s.match !== null
    const route = common && ((typeof s.path === 'string' && s.why === undefined) || (s.path === null && typeof s.why === 'string'))
    if (!route) {
      throw bad(`screens[${i}] must be a routed screen or { name: string, path: null, why: string, match: object }`)
    }
    const screen = s as HarnessScreen
    if (names.has(screen.name)) throw bad(`screens has a duplicate name ${screen.name}`)
    names.add(screen.name)
  }
  if (!Array.isArray(o.widths)) throw bad('widths must be an array')
  if (o.widths.length === 0) throw bad('widths must have at least one width')
  if (!o.widths.every((w) => typeof w === 'number')) throw bad('widths must be numbers')
  if (!Array.isArray(o.themes)) throw bad('themes must be an array')
  if (o.rules !== undefined && (typeof o.rules !== 'object' || o.rules === null || Array.isArray(o.rules) || !Object.values(o.rules).every((level) => level === 'fail' || level === 'warn' || level === 'off'))) {
    throw bad('rules must be an object of fail, warn or off levels')
  }
  let states: StateSample[]
  try {
    states = loadSamples(o.samples, dirname(abs))
  } catch (e) {
    throw bad(e instanceof Error ? e.message : String(e))
  }
  return { ...(o as unknown as HarnessSettings), build: resolve(dirname(abs), o.build), states, rules: (o.rules ?? {}) as Record<string, Level> }
}
