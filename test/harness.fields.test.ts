// The harness reads a finding's width and an error's message from run's fields, never from run's strings.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { Report } from '../src/run.ts'

const fake: { report: Report | null } = { report: null }
vi.mock('../src/run.ts', async (real) => ({ ...(await real<typeof import('../src/run.ts')>()), run: async () => fake.report! }))
const { harness } = await import('../src/harness/index.ts')

const tmp = mkdtempSync(join(tmpdir(), 'harness-fields-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

function app(widths: number[]) {
  const dir = mkdtempSync(join(tmp, 'a'))
  mkdirSync(join(dir, 'dist'))
  writeFileSync(join(dir, 'dist', 'index.html'), '<!doctype html><title>t</title>')
  writeFileSync(join(dir, 'x.harness.ts'), `export default { build: './dist', base: 'http://app.harness', answer: () => undefined, screens: [{ name: 'home', path: '/', match: {} }], widths: ${JSON.stringify(widths)}, themes: [] }\n`)
  return join(dir, 'x.harness.ts')
}
const empty = (): Report => ({ errors: [], problems: [], pages: 1, boxes: 0, checks: 0, failures: [], warnings: [], skipped: [] })
const finding = { id: 'gap', n: 1, says: 's', ok: false, got: 'tight' }

describe('harness() reads run fields', () => {
  it('DRF4-1: a failure goes to its width field, whatever run named its variant', async () => {
    const failure = { page: 'p', variant: 'not a theme-at-width name', where: 'w', width: 375, finding }
    fake.report = { ...empty(), failures: [failure], warnings: [{ ...failure, finding: { ...finding, id: 'warned' } }] }
    const r = await harness(app([375, 1024]))
    expect(r.results.filter((x) => x.id.includes('normal')).map((x) => [x.id, x.lines])).toEqual([
      ['home [normal, default, 375]', ['home FAIL p w gap: tight [normal, default, 375]', 'home WARN p w warned: tight [normal, default, 375]']],
      ['home [normal, default, 1024]', []],
    ])
  })

  // Lane watch, 2026-12-06: 'as today' wins. An axe finding has no width and counts once, at widths[0]; no new known-fails lines.
  it('DRF4-1: a finding with no width (axe) counts once, at the first width only, as today', async () => {
    fake.report = { ...empty(), failures: [{ page: 'p', variant: 'v', where: 'w', finding }] }
    const r = await harness(app([375, 1024]))
    expect(r.results.filter((x) => x.id.includes('normal')).map((x) => x.lines)).toEqual([['home FAIL p w gap: tight [normal, default, 375]'], []])
  })

  it('DRF4-2: an ERROR line has the message without run\'s prefix, even when the label has a space', async () => {
    fake.report = { ...empty(), errors: ['my page [default]: boom'], problems: [{ page: 'my page', variant: 'default', message: 'boom' }] }
    const r = await harness(app([390]))
    expect(r.results.find((x) => x.id.includes('normal'))).toMatchObject({ result: 'broke', lines: ['home ERROR boom [normal, default, 390]'] })
  })
})
