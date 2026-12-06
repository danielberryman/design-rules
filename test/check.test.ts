// check: a claims file and a built page give fail lines. Each line names its claim, mark, expected and measured
// value, where (screen, part, state, theme) and the part to fix. A broken soft claim with a reason does not fail the
// run and carries the reason word for word; one with no reason fails it.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { claimId, type Claim } from '../src/claims.ts'
import { compare, derive, failing, judge, type Shape } from '../src/match.ts'

const tmp = mkdtempSync(join(tmpdir(), 'check-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))
const cli = (...args: string[]) => spawnSync('node', [join(import.meta.dirname, '../src/cli.ts'), ...args], { encoding: 'utf8' })
let n = 0
const put = (body: string, ext = 'json') => {
  const f = join(tmp, `f${n++}.${ext}`)
  writeFileSync(f, body)
  return f
}

const box = (top: number, left: number, bottom: number, right: number) => ({ top, left, bottom, right })
const where = { screen: 'items', part: 'ListCard', state: 'normal', theme: 'dark' }
const claim = (kind: Claim['kind'], parts: string[], value?: Claim['value']): Claim => ({
  kind,
  parts,
  ...(value === undefined ? {} : { value }),
  where,
  source: { reader: 'test', by: 'code' },
})
// Two parts side by side; the page swaps which one is wider.
const page: Shape = { parts: { Head: { boxes: [box(0, 0, 40, 100)], hidden: 0 }, Save: { boxes: [box(0, 120, 40, 400)], hidden: 0 } } }

// The built page: the list sits beside the head, where the claims say below.
const beside = put(
  '<!doctype html><body style="margin:0;display:flex"><h1 data-part="PageHead" style="margin:0">Scan</h1><div data-part="ListCard" style="padding:8px">One</div></body>',
  'html',
)
const claims = (marks?: Record<string, string>) => ({
  claims: [
    { kind: 'shown', parts: ['ListCard'], value: 'shown', where: { screen: 'scan' }, source: { reader: 'test', by: 'code' } },
    { kind: 'place', parts: ['ListCard', 'PageHead'], value: 'below', where: { screen: 'scan' }, source: { reader: 'test', by: 'code' } },
  ],
  ...(marks ? { marks } : {}),
})

describe('judge', () => {
  it('EN5A-2: the one-step compare gives what judge gives on the claims derive reads', () => {
    const drawn: Shape = { parts: { Card: { boxes: [box(0, 0, 100, 200)], hidden: 0 }, Row: { boxes: [box(8, 12, 92, 188)], hidden: 0 } } }
    const flipped: Shape = { parts: { Card: { boxes: [box(0, 0, 300, 900)], hidden: 0 }, Row: { boxes: [box(30, 4, 270, 896)], hidden: 0 } } }
    const file = derive(drawn, { where: { screen: 'items' } })
    const lines = judge(file, flipped, { said: 'drawing' })
    expect(compare(drawn, flipped).map((f) => [f.id, f.ok, f.got])).toEqual(lines.map((l) => [`match/${l.kind}`, l.ok, l.text]))
  })

  it('EN5A-2: a mark comes from the marks table, then the file', () => {
    const c = claim('width', ['Head', 'Save'], '>')
    expect(judge({ claims: [c] }, page)[0].mark).toBe('soft')
    expect(judge({ claims: [c], marks: { width: 'hard' } }, page)[0].mark).toBe('hard')
  })

  it('EN5A-3: a broken hard claim gives a line with every F1 field', () => {
    const c = claim('width', ['Head', 'Save'], '>')
    const [line] = judge({ claims: [c], marks: { width: 'hard' } }, page)
    expect(line).toMatchObject({
      claim: claimId(c),
      kind: 'width',
      mark: 'hard',
      ok: false,
      expected: 'wider than Save',
      measured: 'narrower than Save',
      where: { screen: 'items', part: 'ListCard', state: 'normal', theme: 'dark' },
      fix: 'Head',
    })
    expect(failing([line])).toEqual([line])
  })

  it('EN5A-4: a broken soft claim with a reason keeps the reason word for word and passes; with none it fails', () => {
    const c = claim('width', ['Head', 'Save'], '>')
    const reason = 'The drawing is rough here: "Save" grew with its words.'
    const [kept] = judge({ claims: [c] }, page, { reasons: { [claimId(c)]: reason } })
    expect(kept).toMatchObject({ mark: 'soft', ok: false, reason })
    expect(failing([kept])).toEqual([])
    const [bare] = judge({ claims: [c] }, page)
    expect(bare.reason).toBeUndefined()
    expect(failing([bare])).toEqual([bare])
    const [blank] = judge({ claims: [c] }, page, { reasons: { [claimId(c)]: '  ' } })
    expect(failing([blank])).toEqual([blank])
  })
})

// Each case starts Chromium once or twice through the command.
describe('design-rules check', { timeout: 30_000 }, () => {
  it('EN5A-2: judges a claims file against a page, exit 1 on a broken hard claim', () => {
    const r = cli('check', put(JSON.stringify(claims({ place: 'hard' }))), beside, '--width', '800')
    expect(r.stderr).toBe('')
    expect(r.status).toBe(1)
    expect(r.stdout).toMatch(/^FAIL hard place-[0-9a-f]{12} \(ListCard, PageHead\): expected below PageHead; measured right of PageHead; where screen scan, part any, state any, theme any; fix ListCard$/m)
    // place is free in the table: the same file with no marks passes.
    expect(cli('check', put(JSON.stringify(claims())), beside, '--width', '800').status).toBe(0)
  })

  it('EN5A-2: reads only the design-rules/claims@1.0 slot of a carrier file', () => {
    const slot = { format: 'design-rules/claims@1.0', items: claims().claims, source: { by: 'planner' } }
    const carrier = { screen: 'scan', kit: { anything: true }, claims: slot }
    const r = cli('check', put(JSON.stringify(carrier)), beside, '--width', '800')
    expect(r.stderr).toBe('')
    expect(r.status).toBe(0)
    expect(r.stdout).toContain('design-rules check: 2 claims, 2 lines, 0 fail')
    // A broken shown claim is hard in the table: the slot's claims are judged.
    const hidden = { ...slot, items: [{ ...slot.items[0], parts: ['Missing'] }] }
    const bad = cli('check', put(JSON.stringify({ ...carrier, claims: hidden })), beside, '--width', '800')
    expect(bad.status).toBe(1)
    expect(bad.stdout).toMatch(/^FAIL hard shown-[0-9a-f]{12} \(Missing\): expected shown; measured not there;/m)
  })

  it('EN5A-2: refuses a file that fails the schema, or a slot with another format, with exit 2', () => {
    const bad = cli('check', put(JSON.stringify({ claims: [{ kind: 'colour', parts: ['A'], where: { screen: 's' }, source: { reader: 'x', by: 'code' } }] })), beside)
    expect(bad.status).toBe(2)
    expect(bad.stderr).toContain('/claims/0/kind')
    const other = cli('check', put(JSON.stringify({ claims: { format: 'design-rules/claims@2.0', items: [], source: {} } })), beside)
    expect(other.status).toBe(2)
    expect(other.stderr).toContain('design-rules/claims@2.0')
  })

  it('EN5A-4: a soft line prints its reason and passes; with no reason it fails the run', () => {
    const file = put(JSON.stringify(claims({ place: 'soft' })))
    const id = claimId({ kind: 'place', parts: ['ListCard', 'PageHead'], where: { screen: 'scan' } })
    const reasons = put(JSON.stringify({ [id]: 'The head and list sit in one row on a wide page by design.' }))
    const ok = cli('check', file, beside, '--width', '800', '--reasons', reasons)
    expect(ok.status).toBe(0)
    expect(ok.stdout).toMatch(/^SOFT place-[0-9a-f]{12} \(ListCard, PageHead\): .*; reason: The head and list sit in one row on a wide page by design\.$/m)
    const no = cli('check', file, beside, '--width', '800')
    expect(no.status).toBe(1)
    expect(no.stdout).toMatch(/^FAIL soft place-[0-9a-f]{12} \(ListCard, PageHead\): .*; no reason$/m)
  })
})

describe('README', () => {
  const readme = readFileSync(join(import.meta.dirname, '../README.md'), 'utf8')
  it('EN5A-6: says read and check, the fail line and the soft reason', () => {
    expect(readme).toContain('design-rules read <drawing>')
    expect(readme).toContain('design-rules check <claims> <page>')
    expect(readme).toMatch(/expected .*measured .*where .*fix/)
    expect(readme).toContain('--reasons')
  })
})
