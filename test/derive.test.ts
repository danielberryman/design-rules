// derive entry: another process imports `design-rules/derive` by package name (the package resolves itself; the entry
// is source, as `./claims` is) and gets derive without Playwright or the runner.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { derive as fromMatch, type Shape } from '../src/match.ts'

const root = join(import.meta.dirname, '..')
const box = (top: number, left: number, bottom: number, right: number) => ({ top, left, bottom, right })
const drawn: Shape = {
  parts: {
    Card: { boxes: [box(0, 0, 100, 200)], hidden: 0 },
    Row: { boxes: [box(8, 12, 40, 120), box(48, 12, 80, 120)], hidden: 0 },
    Save: { boxes: [box(8, 140, 40, 188)], hidden: 0 },
    Gone: { boxes: [], hidden: 1 },
  },
}
const opts = { where: { screen: 'items' } }

/** Runs `body` as an ES module in a new node process at the package root; every module URL it loads is recorded. */
function child(body: string) {
  const src = `
import { registerHooks } from 'node:module'
const loaded = []
registerHooks({ resolve(s, c, next) { const r = next(s, c); loaded.push(r.url); return r } })
${body}`
  const r = spawnSync('node', ['--input-type=module', '-e', src], { cwd: root, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(r.stderr)
  return JSON.parse(r.stdout)
}

// The only package files the entry may load; any other src file (match.ts, run.ts, harness/, cli.ts…) is runner code.
const ALLOWED = ['src/derive.ts', 'src/shape.ts', 'src/relations.ts', 'src/claims.ts']

describe('design-rules/derive', () => {
  it('DRD1-1: the entry gives derive and loads no Playwright module and no runner code', () => {
    const out = child(`
const m = await import('design-rules/derive')
console.log(JSON.stringify({ type: typeof m.derive, loaded }))`)
    expect(out.type).toBe('function')
    const urls: string[] = out.loaded
    expect(urls.filter((u) => /playwright|axe-core/.test(u))).toEqual([])
    const own = urls.filter((u) => u.startsWith('file:') && !u.includes('/node_modules/'))
    const rel = own.map((u) => u.slice(u.indexOf('/src/') + 1))
    expect(rel.filter((p) => !ALLOWED.includes(p))).toEqual([])
    expect(rel).toContain('src/derive.ts')
  })

  it("DRD1-2: design-rules/derive's derive is the one '.' and match.ts export, with the same output", () => {
    const out = child(`
const a = await import('design-rules/derive')
const b = await import('design-rules')
const shape = ${JSON.stringify(drawn)}
const opts = ${JSON.stringify(opts)}
console.log(JSON.stringify({ same: a.derive === b.derive, a: a.derive(shape, opts), b: b.derive(shape, opts) }))`)
    expect(out.same).toBe(true)
    const want = fromMatch(drawn, opts)
    expect(want.claims.length).toBeGreaterThan(5)
    expect(out.a).toEqual(want)
    expect(out.b).toEqual(want)
  })
})
