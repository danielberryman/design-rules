// axe rules (owner 2026-12-01, step 2): the WCAG rules that axe-core decides by itself, with no person to judge.
// Source: hub docs/research/reports/Part kinds and group rules.md. Only these rules run, so a page gets one
// finding per rule: ok when axe finds no violation, or a list of the parts that break it.
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import type { Page } from 'playwright'
import type { Finding } from './relations.ts'
import type { Family } from './family.ts'

/** Each rule's WCAG success criterion, and what it says in plain words. */
const RULES: Record<string, { n: string; says: string }> = {
  label: { n: '4.1.2', says: 'each text field has a name' },
  'select-name': { n: '4.1.2', says: 'each select has a name' },
  'button-name': { n: '4.1.2', says: 'each button has a name' },
  'link-name': { n: '4.1.2', says: 'each link has a name' },
  'aria-toggle-field-name': { n: '4.1.2', says: 'each switch, checkbox and radio part has a name' },
  'color-contrast': { n: '1.4.3', says: 'text has 4.5:1 contrast (3:1 when large)' },
  'nested-interactive': { n: '4.1.2', says: 'no control holds another control' },
  'target-size': { n: '2.5.8', says: 'each target is 24 by 24 px, or has room around it' },
  'link-in-text-block': { n: '1.4.1', says: 'a link in a sentence shows more than colour' },
  'label-content-name-mismatch': { n: '2.5.3', says: 'a control’s name holds the words it shows' },
}

export const AXE_RULES: readonly string[] = Object.keys(RULES).map((r) => `axe/${r}`)

let source: string | undefined
const axeSource = () => (source ??= readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8'))

interface Violation {
  id: string
  nodes: { target: unknown[] }[]
}

/** Put axe into the page if it is not there, run the rules, and give one finding per rule. */
export async function runAxe(page: Page, rules: readonly string[] = Object.keys(RULES)): Promise<Finding[]> {
  if (!(await page.evaluate(() => 'axe' in window))) await page.addScriptTag({ content: axeSource() })
  const violations = await page.evaluate(
    async (ids) => {
      const axe = (window as unknown as { axe: { run: Function } }).axe
      const r = await axe.run(document, { runOnly: { type: 'rule', values: ids }, resultTypes: ['violations'] })
      // Name each part as the other rules do (tag and first class); axe's own selector is often just ".x".
      const nameOf = (target: unknown[]) => {
        const el = target.length === 1 && typeof target[0] === 'string' ? document.querySelector(target[0]) : null
        if (!el) return target.map(String).join(' > ')
        const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''
        return `${el.tagName.toLowerCase()}${cls}`
      }
      return (r.violations as Violation[]).map((v) => ({ id: v.id, parts: v.nodes.map((n) => nameOf(n.target)) }))
    },
    [...rules],
  )
  return rules.map((id) => {
    const v = violations.find((x) => x.id === id)
    const parts = v?.parts ?? []
    const got = parts.length ? `${parts.slice(0, 3).join(', ')}${parts.length > 3 ? ` and ${parts.length - 3} more` : ''}` : 'none'
    return { id: `axe/${id}`, n: RULES[id]?.n ?? id, says: RULES[id]?.says ?? id, ok: parts.length === 0, got }
  })
}

/** The axe rules: { rules } picks some by axe id; {} runs them all. Colours and names do not change with the width. */
export const axeRules: Family<{ rules?: string[] }> = {
  key: 'axe',
  ids: AXE_RULES,
  defaults: {},
  firstWidthOnly: true,
  check: async (page, o) => [{ where: 'axe', findings: await runAxe(page, o.rules) }],
}
