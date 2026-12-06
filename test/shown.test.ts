// shown: a part counts as shown only when it is in view, painted and on top. Four planted boxes have a size but
// cannot be seen (off the page, opacity 0, clipped by clip-path, clipped by a zero-height parent) and one is covered.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { run } from '../src/run.ts'

const fixture = (name: string) => resolve(import.meta.dirname, 'fixtures', name)

describe('match: what counts as shown', () => {
  it('EN5A-5: a box off the page, at opacity 0, clipped or covered is not shown; one under the fold or under its own child is', async () => {
    const r = await run({
      pages: { urls: [pathToFileURL(fixture('shown-page.html')).href] },
      width: 800,
      rules: { components: 'off', page: 'off', screen: 'off', axe: 'off', words: 'off' },
      match: { drawing: fixture('shown-drawing.html'), widths: [800] },
    })
    expect(r.errors).toEqual([])
    const shown = r.failures.filter((f) => f.finding.id === 'match/shown').map((f) => f.finding.got)
    expect(shown.sort()).toEqual(
      ['ClipParent', 'ClipPath', 'Covered', 'Faded', 'Off'].map((n) => `${n} shown in drawing, hidden on page`),
    )
  })
})
