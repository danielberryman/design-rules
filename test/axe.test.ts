// axe rules: the WCAG rules that axe-core can decide by itself, run on a real page in Chromium.
// Each rule gets a bad case it must catch and a good case it must pass.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright'
import { AXE_RULES, runAxe } from '../src/axe.ts'

let browser: Browser
beforeAll(async () => {
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
})

const style = `<style>body { margin: 0; font: 16px/1.4 sans-serif; color: #111; background: #fff; } button { font: inherit; min-width: 24px; min-height: 24px; }</style>`

async function findings(body: string) {
  const p = await browser.newPage({ viewport: { width: 640, height: 480 } })
  await p.setContent(`<!doctype html><html lang="en"><head><title>t</title>${style}</head><body><main>${body}</main></body></html>`)
  const fs = await runAxe(p)
  await p.close()
  return fs
}
const rule = async (body: string, id: string) => {
  const f = (await findings(body)).find((x) => x.id === id)
  expect(f, `no finding for ${id}`).toBeDefined()
  return f!
}

describe('the set', () => {
  it('gives one finding per rule, each with its WCAG number', async () => {
    const fs = await findings('<p>Pack the books</p>')
    expect(fs.map((f) => f.id).sort()).toEqual([...AXE_RULES].sort())
    expect(fs.every((f) => f.ok)).toBe(true)
    expect(fs.find((f) => f.id === 'axe/color-contrast')?.n).toBe('1.4.3')
  })
})

const cases: { id: string; bad: string; good: string; names: string }[] = [
  { id: 'label', bad: '<input class="who">', good: '<label>Who <input class="who"></label>', names: 'input.who' },
  { id: 'select-name', bad: '<select class="pick"><option>A</option></select>', good: '<label>Pick <select class="pick"><option>A</option></select></label>', names: 'select.pick' },
  { id: 'button-name', bad: '<button class="icon"></button>', good: '<button class="icon" aria-label="Close"></button>', names: 'button.icon' },
  { id: 'link-name', bad: '<a class="go" href="#x"></a>', good: '<a class="go" href="#x">Open the plan</a>', names: 'a.go' },
  { id: 'aria-toggle-field-name', bad: '<div class="sw" role="switch" aria-checked="false" tabindex="0"></div>', good: '<div class="sw" role="switch" aria-checked="false" tabindex="0" aria-label="Dark"></div>', names: 'div.sw' },
  { id: 'color-contrast', bad: '<p class="faint" style="color:#bbb">Pack the books</p>', good: '<p class="faint" style="color:#555">Pack the books</p>', names: 'p.faint' },
  { id: 'nested-interactive', bad: '<div class="row" role="button" tabindex="0">Open <button>Delete</button></div>', good: '<div class="row">Open <button>Delete</button></div>', names: 'div.row' },
  {
    id: 'target-size',
    bad: '<div><button class="tiny" style="min-width:0;min-height:0;width:12px;height:12px;padding:0" aria-label="A"></button><button class="tiny2" style="min-width:0;min-height:0;width:12px;height:12px;padding:0;margin-left:2px" aria-label="B"></button></div>',
    good: '<div><button class="tiny" style="width:32px;height:32px" aria-label="A"></button><button style="width:32px;height:32px;margin-left:8px" aria-label="B"></button></div>',
    names: 'button.tiny',
  },
  {
    id: 'link-in-text-block',
    // axe passes a link of the same colour as its text, and one at 3:1 or more: the bad case is close but not equal.
    bad: '<p>Read <a class="inline" href="#x" style="color:#333;text-decoration:none">the plan</a> before you start.</p>',
    good: '<p>Read <a class="inline" href="#x" style="color:#333;text-decoration:underline">the plan</a> before you start.</p>',
    names: 'a.inline',
  },
  { id: 'label-content-name-mismatch', bad: '<button class="say" aria-label="Remove">Delete</button>', good: '<button class="say" aria-label="Delete the card">Delete</button>', names: 'button.say' },
]

for (const c of cases) {
  describe(`axe/${c.id}`, () => {
    it('fails the bad case and names the part', async () => {
      const f = await rule(c.bad, `axe/${c.id}`)
      expect(f.ok).toBe(false)
      expect(f.got).toContain(c.names)
    })
    it('passes the good case', async () => {
      expect((await rule(c.good, `axe/${c.id}`)).ok).toBe(true)
    })
  })
}
