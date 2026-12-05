// claims: the claims file format (design-rules/claims@1.0). The JSON Schemas in schema/claims/1.0 are the only
// definition of the format; this module reads them, so a caller never repeats a kind list or a rule of its own.
// Another file (a godwit Screen plan, say) can carry a claims list by naming `design-rules/claims@1.0`; design-rules
// never reads that file's own format.
import { readFileSync } from 'node:fs'

const load = (name: string) => JSON.parse(readFileSync(new URL(`../schema/claims/1.0/${name}`, import.meta.url), 'utf8'))
const CLAIMS_SCHEMA = load('claims.schema.json')
const MARKS_SCHEMA = load('marks.schema.json')

export const CLAIM_KINDS = ['shown', 'count', 'order', 'place', 'edge', 'width', 'side', 'pad'] as const
export type ClaimKind = (typeof CLAIM_KINDS)[number]
export type Mark = 'hard' | 'soft' | 'free'
export type MarksTable = Record<ClaimKind, Mark>

export interface Claim {
  kind: ClaimKind
  /** The parts the claim names. Their order counts. */
  parts: string[]
  /** What the claim says of its parts ('below', 'many'). Not part of the id. */
  value?: string | number | boolean
  where: { screen: string; part?: string; state?: string; theme?: string }
  /** As the file reports it: a record of who read the claim, not a proof. */
  source: { reader: string; by: 'code' | 'model' }
}

export interface ClaimsFile {
  claims: Claim[]
  marks?: Partial<MarksTable>
}

type Schema = Record<string, any>
const TYPES: Record<string, (v: unknown) => boolean> = {
  object: (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
  array: Array.isArray,
  string: (v) => typeof v === 'string',
  number: (v) => typeof v === 'number',
  boolean: (v) => typeof v === 'boolean',
}

// The subset of JSON Schema the files in schema/claims/1.0 use; a keyword outside it is a bug in this module.
function check(s: Schema, v: any, path: string, root: Schema, out: string[]): void {
  if (s.$ref) return check(root.$defs[s.$ref.replace('#/$defs/', '')], v, path, root, out)
  const at = path || '/'
  if (s.enum && !s.enum.includes(v)) return void out.push(`${at}: ${JSON.stringify(v)} is not one of ${s.enum.join(', ')}`)
  if (s.type) {
    const types: string[] = [s.type].flat()
    if (!types.some((t) => TYPES[t](v))) return void out.push(`${at}: must be ${types.join(' or ')}`)
  }
  if (typeof v === 'string' && s.minLength && v.length < s.minLength) out.push(`${at}: must not be empty`)
  if (Array.isArray(v)) {
    if (s.minItems && v.length < s.minItems) out.push(`${at}: needs at least ${s.minItems} item`)
    if (s.items) v.forEach((x, i) => check(s.items, x, `${path}/${i}`, root, out))
  }
  if (!TYPES.object(v)) return
  for (const key of s.required ?? []) if (!(key in v)) out.push(`${at}: needs ${key}`)
  for (const [key, x] of Object.entries(v)) {
    if (s.propertyNames) {
      const before = out.length
      check(s.propertyNames, key, `${path}/${key}`, root, out)
      if (out.length > before) continue
    }
    const sub = s.properties?.[key] ?? s.additionalProperties
    if (sub === false) out.push(`${at}: unknown key ${JSON.stringify(key)}`)
    else if (sub) check(sub, x, `${path}/${key}`, root, out)
  }
}

const problems = (schema: Schema, v: unknown) => {
  const out: string[] = []
  check(schema, v, '', schema, out)
  return out
}

/** The problems with a claims file, each as `<json pointer>: <reason>`; [] when it is a valid claims@1.0 file. */
export function validate(file: unknown): string[] {
  return problems(CLAIMS_SCHEMA, file)
}

/** The problems with a marks table, as validate gives them. */
export function validateMarks(table: unknown): string[] {
  return problems(MARKS_SCHEMA, table)
}
