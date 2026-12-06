// read's styles section: the same pass over a drawing that gives its claims also gives styles.diff.json.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validate, type ClaimsFile } from '../src/claims.ts'
import type { StylesDiff } from '../src/styles/index.ts'

const cli = (...args: string[]) => spawnSync('node', [join(import.meta.dirname, '../src/cli.ts'), ...args], { encoding: 'utf8' })
const drawing = resolve(import.meta.dirname, 'fixtures', 'styles', 'drawing.html')

describe('design-rules read --styles-diff', { timeout: 30_000 }, () => {
  it('EN13A-1: read writes a styles section with every size, space, rounding, font and line height the drawing uses', () => {
    const out = join(mkdtempSync(join(tmpdir(), 'styles-read-')), 'styles.diff.json')
    const r = cli('read', drawing, '--width', '800', '--screen', 'lists', '--styles-diff', out)
    expect(r.stderr).toBe('')
    expect(r.status).toBe(0)
    expect(validate(JSON.parse(r.stdout) as ClaimsFile)).toEqual([])
    expect(r.stdout).toBe(cli('read', drawing, '--width', '800', '--screen', 'lists').stdout)
    expect(existsSync(out)).toBe(true)
    const diff = JSON.parse(readFileSync(out, 'utf8')) as StylesDiff
    const of = (group: string) =>
      diff.rows.filter((row) => row.step.startsWith(`${group}.`)).flatMap((row) => [row.value, ...(row.also ?? [])])
    expect(of('size').sort()).toEqual([13, 16, 32])
    expect(of('space').sort((a, b) => Number(a) - Number(b))).toEqual([8, 10, 16, 20, 24])
    expect(of('radius').sort()).toEqual([12, 6])
    expect(of('line').sort()).toEqual([18, 24, 40])
    expect(of('font')).toEqual(['Georgia'])
    expect(of('color')).toContain('#c62828')
    expect(diff.rows.every((row) => row.action === 'add' && JSON.stringify(row.drawings) === '["drawing.html"]')).toBe(true)
  })
})
