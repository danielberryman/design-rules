// examples/harness-tiny/app/outside/ plants one page per way out to an outside host. The outside host is 127.0.0.1:47391:
// the refuser's log must name it for every page (the proof), and a listener there must see nothing (the second check).
import { createSocket } from 'node:dgram'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { harness } from '../src/harness/index.ts'

const repo = join(import.meta.dirname, '..')
const tiny = join(repo, 'examples', 'harness-tiny')
const work = mkdtempSync(join(tmpdir(), 'harness-outside-'))
const WAYS = ['fetch', 'websocket', 'service-worker', 'worker', 'shared-worker', 'beacon', 'preconnect', 'webrtc']
const PORT = 47391

const heard: string[] = []
const tcp = createServer((s: Socket) => { heard.push('tcp'); s.destroy() })
const udp = createSocket('udp4').on('message', () => heard.push('udp'))
beforeAll(async () => {
  await new Promise<void>((ok) => tcp.listen(PORT, '127.0.0.1', ok))
  await new Promise<void>((ok) => udp.bind(PORT, '127.0.0.1', ok))
})
afterAll(async () => {
  udp.close()
  await new Promise((ok) => tcp.close(ok))
  rmSync(work, { recursive: true, force: true })
})

describe('EN1C-4 every way out of examples/harness-tiny is blocked', () => {
  it('EN1C-4: each planted page is broke, the refuser names the outside host for each, and no request reaches it', async () => {
    const dir = join(work, 'tiny')
    cpSync(tiny, dir, { recursive: true })
    const screens = WAYS.map((w) => `{ name: '${w}', path: '/outside/${w}.html', match: {} }`).join(', ')
    writeFileSync(join(dir, 'outside.harness.ts'), `export default { build: './app', base: 'http://tiny.harness', answer: () => undefined, screens: [${screens}], widths: [390], themes: [] }\n`)
    const r = await harness(join(dir, 'outside.harness.ts'))
    const got = Object.fromEntries(WAYS.map((w) => { const x = r.results.find((y) => y.id.startsWith(`${w} `)); return [w, { result: x?.result, lines: x?.lines }] }))
    const want = { result: 'broke', lines: expect.arrayContaining([expect.stringContaining('blocked outside host: 127.0.0.1')]) }
    expect(got).toEqual(Object.fromEntries(WAYS.map((w) => [w, want])))
    expect(r.receipt.refused).toEqual(['127.0.0.1'])
    expect(r.exitCode).toBe(2)
    expect(heard).toEqual([])
  }, 120_000)

  it('EN1C-4: the pin file names one commit hash and tiny.ratchet.json names it', () => {
    expect(readFileSync(join(tiny, 'design-rules.pin'), 'utf8')).toMatch(/^[0-9a-f]{40}\n$/)
    expect(JSON.parse(readFileSync(join(tiny, 'tiny.ratchet.json'), 'utf8')).pin).toBe('design-rules.pin')
  })

  it('EN1C-4: the README Harness section says what is blocked and how the pin works', () => {
    const readme = readFileSync(join(repo, 'README.md'), 'utf8')
    const section = readme.slice(readme.indexOf('\n## Harness'), readme.indexOf('\n## Develop'))
    expect(section).toContain('### What is blocked')
    expect(section).toContain('### The pin')
    for (const w of ['WebSocket', 'service worker', 'sendBeacon', 'preconnect', 'WebRTC', '--force-webrtc-ip-handling-policy']) expect(section).toContain(w)
  })
})
