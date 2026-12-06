// The styles diff, applied to a copy of Dragon County's styles file, still builds with its Style Dictionary config.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { draftStyles, type Measurement } from '../src/styles/index.ts'
import { applyDiff } from './stylesApply.ts'

const app = resolve(import.meta.dirname, 'fixtures', 'styles', 'dragon-county')
const tokens = () => JSON.parse(readFileSync(resolve(app, 'src', 'kit', 'styles.tokens.json'), 'utf8'))
const drawn: Measurement[] = [
  { group: 'size', value: 15.5, drawing: 'a.html' },
  { group: 'space', value: 300, drawing: 'a.html' },
  { group: 'radius', value: 2000, drawing: 'a.html' },
  { group: 'line', value: 23, drawing: 'a.html' },
  { group: 'font', value: 'Iowan Old Style', drawing: 'a.html' },
  { group: 'color', value: '#123456', use: 'text', drawing: 'a.html' },
  { group: 'color', value: '#abcdef', use: 'fill', drawing: 'a.html' },
]

describe('styles diff applied to Dragon County', { timeout: 60_000 }, () => {
  it("EN13A-5: the diff, applied to a copy of Dragon County's styles file, still builds with en-3a's Style Dictionary config", async () => {
    const file = tokens()
    const diff = draftStyles(drawn, file)
    const { buildStyles } = await import(pathToFileURL(resolve(app, 'styles.config.mjs')).href)
    const css: string = await buildStyles(applyDiff(file, diff))
    expect(css).toContain('--dc-space-1: 300px;')
    expect(css).toContain('--dc-radius-1: 2000px;')
    expect(css).toContain('--dc-line-1: 23px;')
    expect(css).toContain("--dc-font-iowan-old-style: 'Iowan Old Style';")
    expect(css).toContain('--dc-color-text: #123456;')
    expect(css).toContain('--dc-color-surface: #abcdef;')
    expect(css).toContain('--dc-px-16: 16px;')
  })
})
