// The ratchet as a rule of this repo: the judging files here match the main tree's. No main tree is a failure, never a skip.
import { describe, expect, it } from 'vitest'
import { ratchet } from '../src/harness/ratchet.ts'

describe('ratchet rule', () => {
  it('EN1A4-6: the judging files match the main tree (RULE_MAIN_TREE must be set)', () => {
    const mainRoot = process.env.RULE_MAIN_TREE
    expect(mainRoot, 'RULE_MAIN_TREE is not set').toBeTruthy()
    expect(ratchet({ hereRoot: process.cwd(), mainRoot: mainRoot! })).toEqual([])
  })
})
