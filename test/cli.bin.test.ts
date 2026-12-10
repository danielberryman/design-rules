import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '..')
const bin = join(root, 'src/cli.ts')
const tmp = mkdtempSync(join(tmpdir(), 'design-rules-bin-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

describe('the committed CLI bin', () => {
  it('runs on Node 22.18 or later, which strips TypeScript types', () => {
    const [major, minor] = process.versions.node.split('.').map(Number)
    expect(major > 22 || (major === 22 && minor >= 18), `Node ${process.versions.node}`).toBe(true)
  })

  it('is committed with executable mode 100755', () => {
    const indexed = spawnSync('git', ['ls-files', '-s', 'src/cli.ts'], { cwd: root, encoding: 'utf8' })
    expect(indexed.status, indexed.stderr).toBe(0)
    expect(indexed.stdout).toMatch(/^100755 /)
  })

  it('runs the real bin end to end and distinguishes end from start rows', () => {
    const run = (justify: 'flex-end' | 'flex-start') => {
      const page = join(tmp, `${justify}.html`)
      const config = join(tmp, `${justify}.config.ts`)
      writeFileSync(page, `<!doctype html><html lang="en"><style>
        body{margin:0;font:16px/1.4 sans-serif} main{margin:16px;border:1px solid #888;padding:16px;width:200px}
        h1,p{margin:0}.row{display:flex;justify-content:${justify};margin-left:${justify === 'flex-start' ? 2 : 0}px}
      </style><main class="card"><div class="row"><button style="display:block;width:196px">Open as page</button></div>
      <h1>Move</h1><p>Pack the books</p><p>Plan the move</p></main></html>`)
      writeFileSync(config, `export default {
        pages: { urls: [${JSON.stringify(pathToFileURL(page).href)}] },
        components: [{ name: 'Card', box: '.card' }],
        rules: { components: 'off', page: 'off', screen: 'off', axe: 'off', words: 'off', match: 'off',
          'left-edges': 'fail', 'left-edges-screen': 'fail' }
      }\n`)
      return spawnSync(bin, [config], { cwd: root, encoding: 'utf8' })
    }

    const end = run('flex-end')
    expect(end.error, `Chromium launch or bin execution: ${end.error?.message ?? 'ok'}\n${end.stderr}`).toBeUndefined()
    expect(end.status, `${end.stdout}\n${end.stderr}`).toBe(0)

    const start = run('flex-start')
    expect(start.error, `Chromium launch or bin execution: ${start.error?.message ?? 'ok'}\n${start.stderr}`).toBeUndefined()
    expect(start.status, `${start.stdout}\n${start.stderr}`).toBe(1)
    expect(start.stdout).toContain('left-edges')
  }, 30000)
})
