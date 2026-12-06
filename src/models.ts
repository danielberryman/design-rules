// models: the portable, versioned output made from Models retained by run. Formatting owns every stability choice so
// the CLI and other callers cannot accidentally make different files.
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ModelEntry, Report } from './run.ts'

export const MODELS_FORMAT = 'design-rules.models/1.0'

export interface ModelsFile {
  format: typeof MODELS_FORMAT
  models: ModelEntry[]
}

type Schema = Record<string, unknown>
const schema = JSON.parse(readFileSync(new URL('../schema/models/1.0/models.schema.json', import.meta.url), 'utf8')) as Schema
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const typeOf = (v: unknown, type: string) =>
  type === 'null' ? v === null : type === 'object' ? object(v) : type === 'array' ? Array.isArray(v) : type === 'number' ? typeof v === 'number' && Number.isFinite(v) : typeof v === type

function check(node: Schema, value: unknown, path: string, out: string[]): void {
  if (Array.isArray(node.anyOf)) {
    const choices = node.anyOf as Schema[]
    if (choices.some((choice) => {
      const problems: string[] = []
      check(choice, value, path, problems)
      return problems.length === 0
    })) return
    return void out.push(`${path || '/'}: does not match any allowed shape`)
  }
  if (typeof node.$ref === 'string') {
    const name = node.$ref.replace('#/$defs/', '')
    return check((schema.$defs as Record<string, Schema>)[name], value, path, out)
  }
  const at = path || '/'
  if ('const' in node && value !== node.const) return void out.push(`${at}: must be ${JSON.stringify(node.const)}`)
  if (Array.isArray(node.enum) && !node.enum.includes(value)) return void out.push(`${at}: is not one of ${node.enum.join(', ')}`)
  if (node.type) {
    const types = Array.isArray(node.type) ? (node.type as string[]) : [node.type as string]
    if (!types.some((type) => typeOf(value, type))) return void out.push(`${at}: must be ${types.join(' or ')}`)
  }
  if (typeof value === 'string' && typeof node.minLength === 'number' && value.length < node.minLength) out.push(`${at}: must not be empty`)
  if (Array.isArray(value)) {
    if (node.items) value.forEach((item, i) => check(node.items as Schema, item, `${path}/${i}`, out))
    return
  }
  if (!object(value)) return
  for (const key of (node.required as string[] | undefined) ?? []) if (!(key in value)) out.push(`${at}: needs ${key}`)
  const properties = node.properties as Record<string, Schema> | undefined
  for (const [key, item] of Object.entries(value)) {
    const child = properties?.[key]
    if (child) check(child, item, `${path}/${key}`, out)
    else if (node.additionalProperties === false) out.push(`${at}: unknown key ${JSON.stringify(key)}`)
  }
}

export function validateModels(file: unknown): string[] {
  const out: string[] = []
  check(schema, file, '', out)
  return out
}

export class ModelsError extends Error {
  readonly problems: string[]
  constructor(problems: string[]) {
    super(problems.join('\n'))
    this.problems = problems
  }
}

export function readModels(text: string): ModelsFile {
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch (error) {
    throw new ModelsError([`/: not JSON (${(error as Error).message})`])
  }
  const problems = validateModels(file)
  if (problems.length) throw new ModelsError(problems)
  return file as ModelsFile
}

const rounded = (value: unknown): unknown => {
  if (typeof value === 'number') {
    const n = Math.round(value * 10) / 10
    return Object.is(n, -0) ? 0 : n
  }
  if (Array.isArray(value)) return value.map(rounded)
  if (object(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rounded(item)]))
  return value
}

const portableStory = (story: string) => {
  if (!story.startsWith('file:')) return story
  try {
    return basename(fileURLToPath(story))
  } catch {
    return basename(story)
  }
}
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** Make stable JSON bytes: measurements are rounded to the rules' tenth-pixel precision and ties use the Model bytes. */
export function formatModels(report: Pick<Report, 'models'>): string {
  if (!report.models) throw new ModelsError(['/: report did not retain models'])
  const models = report.models.map((entry) => rounded({ ...entry, story: portableStory(entry.story) }) as unknown as ModelEntry)
  models.sort((a, b) => compare(a.story, b.story) || compare(a.variant, b.variant) || compare(a.where, b.where) || compare(JSON.stringify(a.model), JSON.stringify(b.model)))
  return `${JSON.stringify({ format: MODELS_FORMAT, models }, null, 2)}\n`
}
