import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { execFileSync } from 'node:child_process'

export const HUB_REACH_SKIPS = ['test/noHubImport.rule.test.ts', 'test/fixtures/noHubImport/']

const codeExtensions = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs'])
const hubPath = /(?:code\/hub(?:\/|\b)|\/hub(?:\/|(?=['"])))/
const hubRootUse = /\b(?:resolve|join)\s*\(\s*hub\b/

export function hubReaches(root: string): { file: string; line: number; text: string }[] {
  const files = execFileSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean)
  const findings: { file: string; line: number; text: string }[] = []

  for (const file of files) {
    if (!codeExtensions.has(extname(file))) continue
    if (HUB_REACH_SKIPS.some((skip) => file === skip || (skip.endsWith('/') && file.startsWith(skip)))) continue

    readFileSync(join(root, file), 'utf8').split('\n').forEach((text, index) => {
      if (/\bHUB_DIR\b/.test(text) || hubPath.test(text) || hubRootUse.test(text)) {
        findings.push({ file, line: index + 1, text })
      }
    })
  }

  return findings
}

const fixtureFindings = [
  'absolute-hub.ts:1',
  'bare-hub.js:1',
  'dynamic-import.js:1',
  'env-bracket.ts:1',
  'env-destructure.ts:1',
  'env-dot.ts:1',
  'join-root.js:1',
  'require.cjs:1',
  'resolve-root.js:1',
  'static-export.js:1',
  'static-import.js:1',
  'today-shape.js:1',
  'today-shape.js:2',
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
