import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readModels } from '../src/models.ts'

describe('design-rules.models/1.0 schema', () => {
  it('describes a file and every field inside its measured Model', () => {
    const schema = JSON.parse(readFileSync(resolve(import.meta.dirname, '../schema/models/1.0/models.schema.json'), 'utf8'))
    expect(schema.properties.format.const).toBe('design-rules.models/1.0')
    expect(schema.$defs.entry.required).toEqual(['story', 'variant', 'where', 'model'])
    expect(schema.$defs.model.required).toEqual(['box', 'heading', 'rows', 'texts', 'rounded'])
    expect(schema.$defs.model.properties.box.$ref).toBe('#/$defs/box')
  })

  it('accepts a complete Model and refuses another format or a missing Model', () => {
    const rect = { top: 0, left: 0, bottom: 10, right: 10 }
    const model = {
      box: { outer: rect, inner: rect, radius: 0, padLeft: 0, padRight: 0 },
      heading: null,
      rows: [],
      texts: [],
      rounded: [],
    }
    const file = { format: 'design-rules.models/1.0', models: [{ story: 'part--plain', variant: 'light', where: 'Part #1', model }] }
    expect(readModels(JSON.stringify(file))).toEqual(file)
    expect(() => readModels(JSON.stringify({ ...file, format: 'design-rules.models/2.0' }))).toThrow(/design-rules\.models\/1\.0/)
    expect(() => readModels(JSON.stringify({ ...file, models: [{ story: 'part--plain', variant: 'light', where: 'Part #1' }] }))).toThrow(/needs model/)
  })
})
