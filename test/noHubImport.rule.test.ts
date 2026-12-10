import { describe, expect, it } from 'vitest'

const fixtureFindings = [
  'absolute-hub.ts:1',
  'bare-hub.ts:1',
  'dynamic-import.ts:1',
  'env-bracket.ts:1',
  'env-destructure.ts:1',
  'env-dot.ts:1',
  'join-root.ts:1',
  'require.cjs:1',
  'resolve-root.ts:1',
  'static-export.ts:1',
  'static-import.ts:1',
  'today-shape.ts:1',
  'today-shape.ts:2',
]

describe('no hub import rule', () => {
  it('DRHP-1: finds every hub reach in tracked code and names its file and line', () => {
    const root = new URL('fixtures/noHubImport/', import.meta.url).pathname
    expect(hubReaches(root).map(({ file, line }) => `${file}:${line}`).sort()).toEqual(fixtureFindings)
  })

  it('DRHP-2: skips only the rule and its fixtures', () => {
    expect(HUB_REACH_SKIPS).toEqual(['test/noHubImport.rule.test.ts', 'test/fixtures/noHubImport/'])
  })

  it('DRHP-2: design-rules tracked code has no reach into hub', () => {
    expect(hubReaches(new URL('../', import.meta.url).pathname)).toEqual([])
  })
})
