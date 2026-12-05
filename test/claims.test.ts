// claims: the claims file format (design-rules/claims@1.0) that check reads. A worked fixture passes; each broken copy
// fails for its own reason.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validate } from '../src/claims.ts'

const fixture = () => JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/claims/list-save.claims.json'), 'utf8'))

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
})
