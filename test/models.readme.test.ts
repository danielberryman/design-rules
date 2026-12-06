import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('README models file', () => {
  it('says what it holds, how to make it, and who reads it', () => {
    const readme = readFileSync(resolve(import.meta.dirname, '../README.md'), 'utf8')
    expect(readme).toContain('design-rules.models/1.0')
    expect(readme).toContain('design-rules models <config> --out <file>')
    expect(readme).toMatch(/Matcher reads/i)
  })
})
