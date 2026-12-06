// The ModelEgress rule over design-rules, as hub's scripts/checkModelEgress.test.ts runs it over hub:
// code/scripts/check-model-egress.sh owns the rules and the baseline; this runs it over THIS checkout.
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

const run = promisify(execFile)
const SCRIPT = path.join(os.homedir(), 'CodeNext', 'code', 'scripts', 'check-model-egress.sh')
const ROOT = path.resolve(import.meta.dirname, '..')

async function check(repo: string): Promise<{ code: number; stderr: string }> {
  try {
    await run('bash', [SCRIPT, '--repo', repo, '--as', 'design-rules'], { maxBuffer: 10 * 1024 * 1024 })
    return { code: 0, stderr: '' }
  } catch (err) {
    const e = err as { code?: number; stderr?: string }
    return { code: e.code ?? -1, stderr: e.stderr ?? '' }
  }
}

describe('check-model-egress.sh over design-rules', () => {
  it('EN13A-6: a lane-loop check runs the egress script over this checkout', () => {
    const loop = JSON.parse(readFileSync(path.join(ROOT, 'lane-loop.json'), 'utf8'))
    const argvs = Object.values(loop.steps as Record<string, { argv: string[] }>).map((s) => s.argv.join(' '))
    const step = Object.keys(loop.steps).find((k, i) => argvs[i].includes('check-model-egress.sh'))
    expect(step).toBeDefined()
    expect(Object.values(loop.checks as Record<string, unknown>)).toContainEqual({ steps: [step] })
  })

  it('finds no outside-model call site in design-rules beyond the baseline', async () => {
    const { code, stderr } = await check(ROOT)
    expect(stderr).toBe('')
    expect(code).toBe(0)
  }, 120_000)

  it('fails on a new direct Anthropic SDK import', async () => {
    const repo = mkdtempSync(path.join(os.tmpdir(), 'egress-check-'))
    mkdirSync(path.join(repo, 'src'))
    writeFileSync(path.join(repo, 'src', 'sneaky.ts'), "import Anthropic from '@anthropic-ai/sdk'\nexport const c = new Anthropic()\n")
    const { code, stderr } = await check(repo)
    expect(code).toBe(1)
    expect(stderr).toContain('design-rules/src/sneaky.ts\tanthropic-sdk')
  }, 120_000)
})
