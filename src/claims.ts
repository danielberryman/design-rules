// claims: the claims file format (design-rules/claims@1.0). The JSON Schemas in schema/claims/1.0 are the only
// definition of the format; this module reads them, so a caller never repeats a kind list or a rule of its own.
// Another file (a godwit Screen plan, say) can carry a claims list by naming `design-rules/claims@1.0`; design-rules
// never reads that file's own format.
import { createHash } from 'node:crypto'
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
  partMarks?: Record<string, Partial<MarksTable>>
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

/** The problems with a claims file, each as `<json pointer>: <reason>`; [] when it is a valid claims@1.0 file. Two
 *  claims with one id are a problem: the file must keep one of them, whoever read each. */
export function validate(file: unknown): string[] {
  const out = problems(CLAIMS_SCHEMA, file)
  if (out.length) return out
  const seen = new Map<string, number>()
  ;(file as ClaimsFile).claims.forEach((c, i) => {
    const id = claimId(c)
    const first = seen.get(id)
    if (first === undefined) seen.set(id, i)
    else out.push(`/claims/${i}: same claim as /claims/${first} (${id})`)
  })
  return out
}

/** A claim's id, `<kind>-<12 hex>`, made from its kind, parts (in their order) and where (in any key order). */
export function claimId(claim: Pick<Claim, 'kind' | 'parts' | 'where'>): string {
  const where = Object.entries(claim.where).sort(([a], [b]) => (a < b ? -1 : 1))
  const hash = createHash('sha256').update(JSON.stringify([claim.kind, claim.parts, where])).digest('hex')
  return `${claim.kind}-${hash.slice(0, 12)}`
}

/** The table that ships with the package: hard = shown, count, order; soft = width, pad; free = place, edge, side. */
export const DEFAULT_MARKS: MarksTable = load('marks.defaults.json')

/** A claim's strictest part mark, falling back for each part to the file's `marks`, then the table's. */
export function markOf(
  claim: Pick<Claim, 'kind' | 'parts'>,
  file: Pick<ClaimsFile, 'marks' | 'partMarks'>,
  table: MarksTable = DEFAULT_MARKS,
): Mark {
  const fallback = file.marks?.[claim.kind] ?? table[claim.kind]
  if (!claim.parts.length) return fallback
  const rank: Record<Mark, number> = { hard: 0, soft: 1, free: 2 }
  return claim.parts.reduce<Mark>((strictest, part) => {
    const mark = file.partMarks?.[part]?.[claim.kind] ?? fallback
    return rank[mark] < rank[strictest] ? mark : strictest
  }, 'free')
}

/** The rule severity a mark stands for. */
export function severity(mark: Mark): 'on' | 'warn' | 'off' {
  return ({ hard: 'on', soft: 'warn', free: 'off' } as const)[mark]
}

export const FORMAT = 'design-rules/claims@1.0'

/** A claims file that cannot be read: every problem, as validate gives them. */
export class ClaimsError extends Error {
  readonly problems: string[]
  constructor(problems: string[]) {
    super(problems.join('\n'))
    this.problems = problems
  }
}

/** The claims in a JSON text: a claims file as it is, or the `claims` slot of a file that carries one, such as a
 *  godwit Screen plan: `{ format, items, source }`, whose `items` are the claims. Nothing else of that file is read.
 *  Throws a ClaimsError when the slot names another format or the claims fail the schema. */
export function readClaims(text: string): ClaimsFile {
  let v: any
  try {
    v = JSON.parse(text)
  } catch (e) {
    throw new ClaimsError([`/: not JSON (${(e as Error).message})`])
  }
  let file = v
  const slot = v?.claims
  if (TYPES.object(slot)) {
    if (slot.format !== FORMAT) throw new ClaimsError([`/claims/format: ${JSON.stringify(slot.format)} is not ${FORMAT}`])
    file = { claims: slot.items }
  }
  const out = validate(file)
  if (out.length) throw new ClaimsError(out)
  return file as ClaimsFile
}

/** The problems with a marks table, as validate gives them. */
export function validateMarks(table: unknown): string[] {
  return problems(MARKS_SCHEMA, table)
}
