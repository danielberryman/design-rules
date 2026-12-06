// claims: the claims file format (design-rules/claims@1.0) that check reads. A worked fixture passes; each broken copy
// fails for its own reason.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as claims from '../src/claims.ts'

// Read through the namespace so a missing export fails its own test, not the whole file.
const { validate, validateMarks, CLAIM_KINDS } = claims
const { claimId, markOf, severity, DEFAULT_MARKS } = claims as any
const root = resolve(import.meta.dirname, '..')
const schema = JSON.parse(readFileSync(resolve(root, 'schema/claims/1.0/claims.schema.json'), 'utf8'))
const fixture = () => JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/claims/list-save.claims.json'), 'utf8'))
const twoLists = () => JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/claims/two-lists.claims.json'), 'utf8'))

describe('claims format', () => {
  it('passes the worked list screen with a Save button', () => {
    expect(validate(fixture())).toEqual([])
  })

  it('fails a claim with no source', () => {
    const f = fixture()
    delete f.claims[1].source
    expect(validate(f)).toEqual(['/claims/1: needs source'])
  })

  it('fails a source whose by is not code or model', () => {
    const f = fixture()
    f.claims[0].source.by = 'human'
    expect(validate(f)).toEqual(['/claims/0/source/by: "human" is not one of code, model'])
  })

  it('fails a mark outside hard, soft and free', () => {
    const f = fixture()
    f.marks.place = 'strict'
    expect(validate(f)).toEqual(['/marks/place: "strict" is not one of hard, soft, free'])
  })

  it('fails an unknown kind', () => {
    const f = fixture()
    f.claims[2].kind = 'colour'
    expect(validate(f)).toEqual([
      '/claims/2/kind: "colour" is not one of shown, count, order, place, edge, width, side, pad',
    ])
  })

  it('fails a marks key that is not a kind', () => {
    const f = fixture()
    f.marks.colour = 'hard'
    expect(validate(f)).toEqual(['/marks/colour: "colour" is not one of shown, count, order, place, edge, width, side, pad'])
  })

  it('accepts part marks and reports their invalid kinds and marks at the nested path', () => {
    expect(validate(twoLists())).toEqual([])
    const badKind = twoLists()
    badKind.partMarks.pactList.colour = 'hard'
    expect(validate(badKind)).toEqual([
      '/partMarks/pactList/colour: "colour" is not one of shown, count, order, place, edge, width, side, pad',
    ])
    const badMark = twoLists()
    badMark.partMarks.pactList.count = 'strict'
    expect(validate(badMark)).toEqual(['/partMarks/pactList/count: "strict" is not one of hard, soft, free'])
  })

  it('keeps a 1.0 file without part marks valid', () => {
    expect(validate(fixture())).toEqual([])
  })
})

describe('claim ids', () => {
  it('gives the same claim the same id in any key order, and two claims two ids', () => {
    const a = fixture().claims[9]
    const b = { source: a.source, where: { theme: 'dark', screen: 'items' }, parts: ['ListCard'], kind: 'pad', value: 'x' }
    expect(claimId(b)).toBe(claimId(a))
    expect(claimId(a)).toMatch(/^pad-[0-9a-f]{12}$/)
    const ids = fixture().claims.map(claimId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('counts the order of parts', () => {
    const [a] = fixture().claims.filter((c: { kind: string }) => c.kind === 'order')
    expect(claimId({ ...a, parts: [...a.parts].reverse() })).not.toBe(claimId(a))
  })

  it('fails a file where two claims share an id, such as one read by code and by a model', () => {
    const f = fixture()
    f.claims.push({ ...f.claims[0], source: { reader: 'planner', by: 'model' } })
    expect(validate(f)).toEqual([`/claims/10: same claim as /claims/0 (${claimId(f.claims[0])})`])
  })
})

describe('marks', () => {
  it('ships a defaults table that names every kind and passes the marks schema', () => {
    expect(DEFAULT_MARKS).toEqual({
      shown: 'hard', count: 'hard', order: 'hard', width: 'soft', pad: 'soft', place: 'free', edge: 'free', side: 'free',
    })
    expect(validateMarks(DEFAULT_MARKS)).toEqual([])
    expect(validateMarks({ ...DEFAULT_MARKS, pad: 'loose' })).toEqual(['/pad: "loose" is not one of hard, soft, free'])
    const { pad: _, ...short } = DEFAULT_MARKS
    expect(validateMarks(short)).toEqual(['/: needs pad'])
  })

  it('takes a claim mark from the table, then the file marks, and maps it to a rule severity', () => {
    const f = fixture()
    const mark = (kind: string) => markOf(f.claims.find((c: { kind: string }) => c.kind === kind), f)
    expect(['shown', 'width', 'edge', 'place', 'side'].map(mark)).toEqual(['hard', 'soft', 'free', 'soft', 'hard'])
    expect(markOf(f.claims[0], f, { ...DEFAULT_MARKS, shown: 'free' })).toBe('free')
    expect((['hard', 'soft', 'free'] as const).map(severity)).toEqual(['on', 'warn', 'off'])
  })

  it('frees only the pact list count while its other claims and the other list count stay hard', () => {
    const f = twoLists()
    const marked = (kind: string, part: string) => markOf(
      f.claims.find((c: { kind: string; parts: string[] }) => c.kind === kind && c.parts.includes(part)),
      f,
    )
    expect(marked('count', 'pactList')).toBe('free')
    expect(marked('count', 'watchList')).toBe('hard')
    expect(marked('shown', 'pactList')).toBe('hard')
    expect(marked('order', 'pactList')).toBe('hard')
  })

  it('uses the strictest mark across every named part, including an unmarked part', () => {
    const f = twoLists()
    expect(markOf({ ...f.claims[0], parts: ['pactList', 'unmarkedHeading'] }, f)).toBe('hard')
    f.partMarks.unmarkedHeading = { count: 'soft' }
    expect(markOf({ ...f.claims[0], parts: ['pactList', 'unmarkedHeading'] }, f)).toBe('soft')
  })

  it('does not treat where.part or an unused part mark as a claim part', () => {
    const f = twoLists()
    f.partMarks.unusedContainer = { count: 'free' }
    const claim = { ...f.claims[1], where: { ...f.claims[1].where, part: 'unusedContainer' } }
    expect(validate(f)).toEqual([])
    expect(markOf(claim, f)).toBe('hard')
  })

  it('keeps the kind list in code the same as the schema', () => {
    expect(CLAIM_KINDS).toEqual(schema.$defs.kind.enum)
  })
})

describe('package', () => {
  it('exports the claims module and its schemas', () => {
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
    expect(pkg.exports['./claims']).toBe('./src/claims.ts')
    expect(pkg.exports['./schema/claims/1.0/*']).toBe('./schema/claims/1.0/*')
  })

  it('has a Claims format section in the README naming design-rules/claims@1.0', () => {
    const readme = readFileSync(resolve(root, 'README.md'), 'utf8')
    const section = readme.split(/^## /m).find((s) => s.startsWith('Claims format\n'))
    expect(section).toMatch(/design-rules\/claims@1\.0/)
    expect(section).toMatch(/`check` reads only/)
    expect(section).toMatch(/Use `partMarks` when a live list's\s+changing data makes one part's claim looser than the rest of the screen\./)
    expect(section).toContain('Only the owner sets it, on the judging list.')
  })
})
