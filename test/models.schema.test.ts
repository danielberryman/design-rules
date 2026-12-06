import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('design-rules.models/1.0 schema', () => {
  it('describes a file and every field inside its measured Model', () => {
    const schema = JSON.parse(readFileSync(resolve(import.meta.dirname, '../schema/models/1.0/models.schema.json'), 'utf8'))
    expect(schema.properties.format.const).toBe('design-rules.models/1.0')
    expect(schema.$defs.entry.required).toEqual(['story', 'variant', 'where', 'model'])
    expect(schema.$defs.model.required).toEqual(['box', 'heading', 'rows', 'texts', 'rounded'])
    expect(schema.$defs.model.properties.box.$ref).toBe('#/$defs/box')
  })
})
