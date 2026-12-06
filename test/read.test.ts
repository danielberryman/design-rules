// read: a drawing becomes a claims file (design-rules/claims@1.0). The same drawing read twice gives the same bytes,
// and each shown part's drawn width is in the file, because a part check sizes the page by it.
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validate, type ClaimsFile } from '../src/claims.ts'

const cli = (...args: string[]) => spawnSync('node', [join(import.meta.dirname, '../src/cli.ts'), ...args], { encoding: 'utf8' })
const drawing = resolve(import.meta.dirname, 'fixtures', 'match-drawing.html')

describe('design-rules read', { timeout: 30_000 }, () => {
  it('EN5A-1: reads a drawing into a valid claims file, the same bytes twice, with each drawn width', () => {
    const a = cli('read', drawing, '--width', '800', '--screen', 'scan')
    expect(a.stderr).toBe('')
    expect(a.status).toBe(0)
    const b = cli('read', drawing, '--width', '800', '--screen', 'scan')
    expect(b.stdout).toBe(a.stdout)
    const file = JSON.parse(a.stdout) as ClaimsFile
    expect(validate(file)).toEqual([])
    expect(file.marks).toBeUndefined()
    const has = (kind: string, parts: string[], value?: unknown) =>
      file.claims.some((c) => c.kind === kind && JSON.stringify(c.parts) === JSON.stringify(parts) && (value === undefined || c.value === value))
    expect(has('shown', ['ListCard'], 'shown')).toBe(true)
    expect(has('count', ['PromiseLine'], 2)).toBe(true)
    expect(has('place', ['ListCard', 'PageHead'], 'below')).toBe(true)
    const widths = file.claims.filter((c) => c.kind === 'width' && c.parts.length === 1)
    expect(widths.map((c) => c.parts[0]).sort()).toEqual(['ListCard', 'PageHead', 'PromiseLine'])
    expect(widths.every((c) => typeof c.value === 'number' && c.value > 0)).toBe(true)
    expect(file.claims.every((c) => c.where.screen === 'scan' && c.source.by === 'code')).toBe(true)
  })
})
