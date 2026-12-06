// The harness blocks every outside host at browser launch: a page that reaches out by any way is broke and names the host.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { harness } from '../src/harness/index.ts'

const tmp = mkdtempSync(join(tmpdir(), 'harness-block-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

const page = (script: string) => `<!doctype html><html lang="en"><head><title>t</title></head><body><main><h1>Home</h1></main><script>${script}</script></body></html>`

let n = 0
function app(index: string) {
  const dir = join(tmp, `a${n++}`)
  mkdirSync(join(dir, 'dist'), { recursive: true })
  writeFileSync(join(dir, 'dist', 'index.html'), index)
  writeFileSync(join(dir, 'x.harness.ts'), `export default { build: './dist', base: 'http://app.harness', answer: () => undefined, screens: [{ name: 'home', path: '/', match: {} }], widths: [390], themes: [] }\n`)
  return join(dir, 'x.harness.ts')
}

describe('EN1C-1 the block is at browser launch', () => {
  it('EN1C-1: a page that opens a WebSocket to an outside host is broke and names the host', async () => {
    const r = await harness(app(page(`new WebSocket('ws://outside.test/socket')`)))
    expect(r.exitCode).toBe(2)
    expect(r.results[0].result).toBe('broke')
    expect(r.results[0].lines.join('\n')).toContain('outside.test')
  }, 30000)

  it('EN1C-1: an image from another origin is refused, the screen is broke, and notes keep unknown lines', async () => {
    const r = await harness(app(page(`fetch('/api/ping')`).replace('</main>', '</main><img src="http://elsewhere.test/a.png" alt="">')))
    expect(r.notes).toContain('unknown: GET /api/ping')
    expect(r.exitCode).toBe(2)
    expect(r.results[0].lines.join('\n')).toContain('elsewhere.test')
  }, 30000)

  it('EN1C-1: a page that reaches no outside host still passes', async () => {
    const r = await harness(app(page(`fetch('/api/ping')`)))
    expect(r.exitCode).toBe(0)
  }, 30000)
})
