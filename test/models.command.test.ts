import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readModels } from '../src/models.ts'

const cli = (...args: string[]) => spawnSync('node', [join(import.meta.dirname, '../src/cli.ts'), ...args], { encoding: 'utf8' })
const config = resolve(import.meta.dirname, '../examples/models.config.ts')

describe('design-rules models', { timeout: 60_000 }, () => {
  it('writes the measured models in stable sorted bytes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'design-rules-models-'))
    const a = join(dir, 'a.json')
    const b = join(dir, 'b.json')
    const first = cli('models', config, '--out', a)
    expect(first.stderr).toBe('')
    expect(first.status).toBe(0)
    expect(cli('models', config, '--out', b).status).toBe(0)
    expect(readFileSync(b, 'utf8')).toBe(readFileSync(a, 'utf8'))

    const file = readModels(readFileSync(a, 'utf8'))
    expect(file.format).toBe('design-rules.models/1.0')
    expect(file.models).toHaveLength(4)
    expect(file.models.map((m: { story: string; variant: string; where: string }) => [m.story, m.variant, m.where])).toEqual(
      [...file.models]
        .sort((x, y) => x.story.localeCompare(y.story) || x.variant.localeCompare(y.variant) || x.where.localeCompare(y.where))
        .map((m) => [m.story, m.variant, m.where]),
    )
    expect(readFileSync(a, 'utf8')).not.toContain(process.cwd())
  })

  it('writes what was measured and exits non-zero when another page does not open', () => {
    const dir = mkdtempSync(join(tmpdir(), 'design-rules-models-'))
    const cfg = join(dir, 'broken.config.ts')
    const out = join(dir, 'models.json')
    const source = `const page = 'data:text/html,' + encodeURIComponent('<!doctype html><body><article class="part" style="padding:8px;border:1px solid;border-radius:6px"><h2>Measured</h2></article>')\nexport default { pages: { urls: [page, 'http://127.0.0.1:9/never'] }, components: [{ name: 'Part', box: '.part', heading: 'h2' }], rules: { page: 'off', screen: 'off', axe: 'off', words: 'off', match: 'off' }, concurrency: 1 }\n`
    writeFileSync(cfg, source)
    const r = cli('models', cfg, '--out', out)
    expect(r.status).toBe(1)
    expect(JSON.parse(readFileSync(out, 'utf8')).models).toHaveLength(1)
  }, 30_000)
})
