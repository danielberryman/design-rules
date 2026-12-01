// run: a page that shows Storybook's error display (the story did not draw) is a page that did not open, never a pass.
// 2026-12-01: hub's StationFrame story showed "Cannot read properties of null" and design-rules gave it 0 fails.
import { describe, expect, it } from 'vitest'
import { run } from '../src/run.ts'

const page = (body: string) => `data:text/html,${encodeURIComponent(`<!doctype html><body>${body}</body>`)}`

describe('run', () => {
  it('reports a story that shows Storybook\'s error display as not opened', async () => {
    const r = await run({
      pages: { urls: [page('<div class="sb-errordisplay"><h1>Cannot read properties of null</h1></div>')] },
      components: [],
    })
    expect(r.errors).toHaveLength(1)
    expect(r.errors[0]).toContain('Cannot read properties of null')
  })
  it('keeps a hidden error display (a story that drew) as a page that opened', async () => {
    const r = await run({
      pages: { urls: [page('<div class="sb-errordisplay" style="display:none"><h1>x</h1></div><p>Plan the move</p>')] },
      components: [],
    })
    expect(r.errors).toHaveLength(0)
  })
  it('reports a page that cannot be measured, and goes on with the next page', async () => {
    const r = await run({
      pages: { urls: [page('<p>Plan the move</p>'), page('<p>Pack the books</p>')] },
      components: [{ name: 'Bad', box: '[[bad' }],
      concurrency: 1,
    })
    expect(r.errors).toHaveLength(2)
    expect(r.pages).toBe(2)
  })
})
