import { describe, expect, it } from 'vitest'
import { formatModels, readModels } from '../src/models.ts'
import type { ModelEntry } from '../src/run.ts'

const entry = (story: string, radius: number): ModelEntry => {
  const rect = { top: 0.04, left: 0, bottom: 10, right: 10 }
  return {
    story,
    variant: 'light',
    where: 'Part #1',
    model: { box: { outer: rect, inner: rect, radius, padLeft: 0, padRight: 0 }, heading: null, rows: [], texts: [], rounded: [] },
  }
}

describe('formatModels', () => {
  it('normalises measurements, removes file paths, and breaks equal-key ties by Model bytes without mutating the report', () => {
    const models = [entry('file:///private/build/b.html', 2.26), entry('file:///private/build/a.html', 2.24), entry('same', 9), entry('same', 1)]
    const before = structuredClone(models)
    const file = readModels(formatModels({ models }))
    expect(models).toEqual(before)
    expect(file.models.map((m) => [m.story, m.model.box.radius])).toEqual([
      ['a.html', 2.2],
      ['b.html', 2.3],
      ['same', 1],
      ['same', 9],
    ])
    expect(file.models[0].model.box.outer.top).toBe(0)
  })
})
