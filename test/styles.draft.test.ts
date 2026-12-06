// draftStyles: drawn values become steps (snap rule), steps get slot names, and the diff lists only what is new.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { draftStyles, type ColourUse, type Group, type Measurement } from '../src/styles/index.ts'

const m = (group: Group, value: number | string, n = 1, use?: ColourUse, drawing = 'a.html'): Measurement[] =>
  Array.from({ length: n }, () => ({ group, value, drawing, ...(use ? { use } : {}) }))
const dragonCounty = JSON.parse(
  readFileSync(resolve(import.meta.dirname, 'fixtures', 'styles', 'dragon-county', 'src', 'kit', 'styles.tokens.json'), 'utf8'),
)

describe('draftStyles: snap rule', () => {
  it('EN13A-2: 16 px and 15 px for one gap give one step at the most-used value; 16 px and 20 px give two steps', () => {
    const one = draftStyles([...m('space', 15), ...m('space', 16, 2)]).rows
    expect(one).toEqual([{ action: 'add', step: 'space.1', value: 16, also: [15], drawings: ['a.html'], uses: 3 }])
    const two = draftStyles([...m('space', 20), ...m('space', 16)]).rows
    expect(two.map((r) => [r.step, r.value])).toEqual([['space.1', 16], ['space.2', 20]])
    expect(draftStyles([...m('size', 100), ...m('size', 105)]).rows).toHaveLength(1)
    const values = [...m('space', 9), ...m('space', 10, 2), ...m('space', 11), ...m('space', 12, 2), ...m('space', 30)]
    expect(draftStyles([...values].reverse())).toEqual(draftStyles(values))
  })
})

describe('draftStyles: slot names', () => {
  it('EN13A-3: steps are numbered by value, fonts by family, and a colour in a drawing becomes a slot, never a value', () => {
    const rows = draftStyles([
      ...m('size', 32), ...m('size', 13), ...m('radius', 6), ...m('line', 24), ...m('font', 'Iowan Old Style'),
      ...m('color', '#f7f3ea', 1, 'page'), ...m('color', '#222222', 3, 'text'), ...m('color', '#ffffff', 2, 'fill'),
      ...m('color', '#d0c8b8', 4, 'border'), ...m('color', '#6b6b6b', 1, 'text'), ...m('color', '#c62828', 1, 'text'),
      ...m('color', '#2e7d32', 1, 'text'), ...m('color', '#2f6fd6', 1, 'fill'), ...m('color', '#8a5cf5', 1, 'text'),
    ]).rows
    expect(rows.map((r) => [r.step, r.value])).toEqual([
      ['size.1', 13], ['size.2', 32], ['radius.1', 6], ['line.1', 24], ['font.iowan-old-style', 'Iowan Old Style'],
      ['color.bg', '#f7f3ea'], ['color.surface', '#ffffff'], ['color.text', '#222222'], ['color.text-muted', '#6b6b6b'],
      ['color.accent', '#2f6fd6'], ['color.border', '#d0c8b8'], ['color.danger', '#c62828'], ['color.success', '#2e7d32'],
      ['color.extra-1', '#8a5cf5'],
    ])
    expect(rows.filter((r) => r.step.startsWith('color.')).every((r) => !r.step.includes('#'))).toBe(true)
  })
})

describe('draftStyles: the diff', () => {
  it('EN13A-4: an app with no styles file gets only add rows; an app with a styles file gets only its new values', () => {
    const drawn = [
      ...m('space', 16, 3), ...m('space', 16.4, 1, undefined, 'b.html'), ...m('space', 300), ...m('font', 'Fraunces Variable'),
      ...m('font', 'Georgia'), ...m('color', dragonCounty.surface.parchment.$value.hex, 1, 'page'), ...m('color', '#123456', 1, 'text'),
    ]
    const fresh = draftStyles(drawn).rows
    expect(fresh.length).toBeGreaterThan(0)
    expect(fresh.every((r) => r.action === 'add')).toBe(true)
    expect(draftStyles(drawn, dragonCounty).rows).toEqual([
      { action: 'snap', step: 'size.space', value: 16.4, drawings: ['b.html'], uses: 1 },
      { action: 'add', step: 'space.1', value: 300, drawings: ['a.html'], uses: 1 },
      { action: 'add', step: 'font.georgia', value: 'Georgia', drawings: ['a.html'], uses: 1 },
      { action: 'add', step: 'color.text', value: '#123456', drawings: ['a.html'], uses: 1 },
    ])
  })
})
