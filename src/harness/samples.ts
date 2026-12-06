// samples: the one place that reads and checks the samples shape (one JSON file per state). When godwit-spec core/0.3
// ships its `samples` schema (en-2), the check below moves to it here and nowhere else.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export const STATES = ['empty', 'normal', 'tooMuch'] as const
export type State = (typeof STATES)[number]
/** The settings field: one sample file per state, relative to the settings file. */
export type SampleFiles = Record<State, string>
/** One state the harness runs, with the data `answer` gets beside each request. The state name never reaches the app. */
export type StateSample = { state: State; sample: unknown }

// No samples: one run in `normal` with no sample, so a settings file written before states runs as it did.
export function loadSamples(raw: unknown, dir: string): StateSample[] {
  if (raw === undefined) return [{ state: 'normal', sample: undefined }]
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(`samples must be { ${STATES.join(', ')} }, one file each`)
  for (const k of Object.keys(raw)) if (!(STATES as readonly string[]).includes(k)) throw new Error(`samples.${k} is not a state (${STATES.join(', ')})`)
  return STATES.map((state) => {
    const f = (raw as Record<string, unknown>)[state]
    if (typeof f !== 'string') throw new Error(`samples.${state} is missing; give a JSON file path`)
    const path = resolve(dir, f)
    let text: string
    try {
      text = readFileSync(path, 'utf8')
    } catch {
      throw new Error(`samples.${state}: cannot read ${path}`)
    }
    try {
      return { state, sample: JSON.parse(text) as unknown }
    } catch {
      throw new Error(`samples.${state}: ${path} is not JSON`)
    }
  })
}
