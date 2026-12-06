// run: opens each page in each variant, measures each component the config names, and checks the relations.
// It prints only what fails, one line each, so a session that reads the output spends few tokens.
import { chromium, type BrowserContext, type LaunchOptions, type Page } from 'playwright'
import { componentRules, type ComponentRoles } from './collect.ts'
import type { Finding, Model } from './relations.ts'
import { pageRules, type PageRoles } from './page.ts'
import { screenRules, type ScreenRoles } from './screen.ts'
import { axeRules } from './axe.ts'
import { wordsRules, type WordsRoles } from './words.ts'
import { matchRules, type MatchRoles } from './match.ts'
import type { Family } from './family.ts'

/** The rule families, in report order. Each runs with its config key's roles, or its own defaults, unless the rules
 *  table turns all its rules off; adding one is a line here and a key in Config, never a change to run. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each family takes its own roles type
export const FAMILIES: readonly Family<any>[] = [componentRules, pageRules, screenRules, axeRules, wordsRules, matchRules]

/** How a rule counts in this rule set: fail breaks the run, warn prints WARN, off does not check it. */
export type Level = 'fail' | 'warn' | 'off'

export interface Variant {
  /** A short name for the report line, such as "dark sharp". */
  name: string
  /** Added to each page URL. */
  query?: string
  /** Storybook globals, such as { theme: 'dark' }. A story loads once and switches each variant in the page. */
  globals?: Record<string, string>
}

export interface Config {
  /** Pages to check: plain URLs, or a Storybook to list. */
  pages: { urls?: string[]; storybook?: { url: string; titlePrefix?: string } }
  variants?: Variant[]
  /** Boxes for the component rules (balanced, concentric, inside-parent, ...). Left out or empty: every box a person
   *  sees (see collect.ts). */
  components?: ComponentRoles[]
  /** Buttons for the page rules (page-edge, label-cut, button-group). Left out: every button. */
  page?: PageRoles
  /** Screen parts for the screen rules (focus-hidden, landmarks, gap-chain, ...). Left out or {}: the generic defaults. */
  screen?: ScreenRoles
  /** The axe-core WCAG rules (label, button-name, color-contrast, target-size, ...). Left out or {}: all of them; rules
   *  picks some by axe id. They run once per variant, at the first width only. */
  axe?: { rules?: string[] }
  /** The words rules (raw-id, raw-slug, repeat-neighbour, empty-mark, avoid-word) read the text the screen shows.
   *  Left out or {}: all of them; avoid lists words the screen must not show. */
  words?: WordsRoles
  /** The match rules: the page keeps the relations of a drawing (any HTML page, by path or URL). Left out: no drawing,
   *  nothing to match. See match.ts. */
  match?: MatchRoles
  /** The rule set: a level for each rule by id, such as { 'heading-skip': 'fail', 'axe/target-size': 'off' }, or for
   *  each rule of a family by its config key, such as { axe: 'off' }. A rule's own id wins over its family's key; a rule
   *  left out keeps its own level. Every family runs unless all its rules are off. An id that no family or rule has
   *  stops the run before any page opens. */
  rules?: Record<string, Level>
  /** Log in before pages load: POST { password } to url in the browser context, so its cookie goes with each page.
   *  Take the password from the environment; the run never prints it. */
  login?: { url: string; password: string }
  /** Set up the browser context once, before login and before any page loads: such as routes that answer every
   *  request, so a branch is checked with no server (hub's match:branch). With prepare, login may be left out. */
  prepare?: (context: BrowserContext) => Promise<void>
  /** Options for the one browser launch, set by the caller of run, never by prepare: prepare gets only the context
   *  made from this browser, after launch (the harness passes its refuser's proxy here). */
  launch?: LaunchOptions
  /** Pages open at once. */
  concurrency?: number
  /** CSS width of the page. */
  width?: number
  /** CSS widths to check each page at, in turn; the page is resized, not loaded again. Overrides width. */
  widths?: number[]
  /** Keep only pages whose id or URL holds this text. */
  only?: string
  /** Retain each component Model in the report for reuse matching. */
  models?: boolean
}

export interface Failure {
  page: string
  variant: string
  /** The width it was measured at. None for a family measured once per variant (axe): it belongs to the first width. */
  width?: number
  where: string
  finding: Finding
}

/** The findings that belong to width w of a run checked at widths: their own width, or the first width when they have none. */
export function atWidth<T extends Pick<Failure, 'width'>>(findings: T[], widths: number[], w: number): T[] {
  return findings.filter((f) => (f.width === undefined ? w === widths[0] : f.width === w))
}

/** Why a page (or the whole run) was not checked: the message alone, and the page and variant it was, if any. */
export interface RunError {
  page?: string
  variant?: string
  message: string
}

interface Target {
  label: string
  url: string
  /** A Storybook story: it can switch globals in the page. */
  story?: boolean
}

/** The pages to open: the plain URLs, then every story under the title prefix. */
export async function targets(cfg: Config): Promise<Target[]> {
  const out: Target[] = (cfg.pages.urls ?? []).map((u) => ({ label: u, url: u }))
  const sb = cfg.pages.storybook
  if (sb) {
    const base = sb.url.replace(/\/$/, '')
    const index = (await (await fetch(`${base}/index.json`)).json()) as { entries: Record<string, { type: string; id: string; title: string }> }
    for (const e of Object.values(index.entries)) {
      if (e.type !== 'story' || (sb.titlePrefix && !e.title.startsWith(sb.titlePrefix))) continue
      out.push({ label: e.id, url: `${base}/iframe.html?id=${encodeURIComponent(e.id)}&viewMode=story`, story: true })
    }
  }
  return cfg.only ? out.filter((t) => t.label.includes(cfg.only!) || t.url.includes(cfg.only!)) : out
}

const withQuery = (url: string, q?: string) => (q ? `${url}${url.includes('?') ? '&' : '?'}${q}` : url)
/** A variant's query: its own, then its globals in Storybook's URL form. */
const queryOf = (v: Variant) =>
  [v.query, v.globals && `globals=${Object.entries(v.globals).map(([k, x]) => `${k}:${x}`).join(';')}`].filter(Boolean).join('&') || undefined

/** Switch a loaded story's globals and wait until Storybook draws it again. */
async function switchGlobals(page: Page, globals: Record<string, string>) {
  await page.evaluate(
    (g) =>
      new Promise<void>((resolve, reject) => {
        const ch = (window as unknown as { __STORYBOOK_ADDONS_CHANNEL__?: { on: Function; off: Function; emit: Function } }).__STORYBOOK_ADDONS_CHANNEL__
        if (!ch) return reject(new Error('no Storybook channel'))
        const timer = setTimeout(() => reject(new Error('Storybook did not draw the story again')), 10000)
        const done = () => {
          clearTimeout(timer)
          ch.off('storyRendered', done)
          resolve()
        }
        ch.on('storyRendered', done)
        ch.emit('updateGlobals', { globals: g })
      }),
    globals,
  )
  await settle(page)
  await drew(page)
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  // Two frames: layout and late styles land.
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
}

/** A story that did not draw shows Storybook's error display: that page did not open, so it can never pass. */
async function drew(page: Page) {
  const shown = await page.evaluate(() => {
    const d = document.querySelector('.sb-errordisplay')
    return d && d.checkVisibility() ? (d.querySelector('h1')?.textContent ?? d.textContent ?? '').trim() || 'error' : null
  })
  if (shown !== null) throw new Error(`the story did not draw: ${shown}`)
}

/** Open a page and let it settle; one retry, since a dev server can abort a load while it rebuilds. */
async function open(page: Page, url: string) {
  for (let i = 0; ; i++) {
    try {
      await page.goto(url)
      await settle(page)
      await drew(page)
      return
    } catch (e) {
      if (i >= 1) throw e
      await page.waitForTimeout(1000)
    }
  }
}

export interface Report {
  /** Pages that did not open, one line each: `<page> [<variant>]: <message>`, or the message alone. Made from problems. */
  errors: string[]
  /** The same errors as fields, in the same order. */
  problems: RunError[]
  pages: number
  boxes: number
  checks: number
  failures: Failure[]
  /** Broken warning-level rules: printed as WARN, never a failure. */
  warnings: Failure[]
  /** Why a family did not check somewhere, each reason once (`<where> <family>: <why>`). Never a failure. */
  skipped?: string[]
  /** Present only when Config.models is true. */
  models?: ModelEntry[]
}

export interface ModelEntry {
  story: string
  variant: string
  where: string
  model: Model
}

export async function run(cfg: Config): Promise<Report> {
  const list = await targets(cfg)
  const variants: Variant[] = cfg.variants?.length ? cfg.variants : [{ name: 'default' }]
  const report: Report = { errors: [], problems: [], pages: list.length, boxes: 0, checks: 0, failures: [], warnings: [], skipped: [], ...(cfg.models ? { models: [] } : {}) }
  const broke = (e: RunError) => {
    report.problems.push(e)
    report.errors.push(e.page === undefined ? e.message : `${e.page} [${e.variant}]: ${e.message}`)
  }
  const known = new Set(FAMILIES.flatMap((f) => [f.key, ...f.ids]))
  /** A rule's level: its own id in the table, then its family's key, then the rule's own level. */
  const levelOf = (f: Family<unknown>, id: string, own?: Level): Level => cfg.rules?.[id] ?? cfg.rules?.[f.key] ?? own ?? 'fail'
  const live = FAMILIES.filter((f) => f.ids.some((id) => levelOf(f, id) !== 'off'))
  for (const id of Object.keys(cfg.rules ?? {})) if (!known.has(id)) broke({ message: `rules: no rule has the id ${id}` })
  if (report.errors.length) return report
  const browser = await chromium.launch(cfg.launch)
  try {
    const widths = cfg.widths?.length ? cfg.widths : [cfg.width ?? 1024]
    const context = await browser.newContext({ viewport: { width: widths[0], height: 800 } })
    if (cfg.prepare) await cfg.prepare(context)
    if (cfg.login) {
      let status = 0
      try {
        status = (await context.request.post(cfg.login.url, { data: { password: cfg.login.password } })).status()
      } catch (e) {
        broke({ message: `login ${cfg.login.url}: ${String(e).split('\n')[0].replaceAll(cfg.login.password, '***')}` })
        return report
      }
      if (status < 200 || status >= 300) {
        broke({ message: `login ${cfg.login.url}: status ${status}` })
        return report
      }
    }
    let next = 0
    const worker = async () => {
      const page = await context.newPage()
      while (next < list.length) {
        const t = list[next++]
        // A story loads once; each later variant with globals switches in the page. Anything else loads again.
        let loaded = false
        for (const v of variants) {
          const url = withQuery(t.url, queryOf(v))
          try {
            if (loaded && t.story && v.globals) {
              try {
                await switchGlobals(page, v.globals)
              } catch {
                await open(page, url)
              }
            } else await open(page, url)
            loaded = true
          } catch (e) {
            broke({ page: t.label, variant: v.name, message: String(e).split('\n')[0] })
            loaded = false
            continue
          }
          // A dev server can reload the page while it is measured ("Execution context was destroyed"):
          // open it again and measure once more.
          const measure = async <T,>(read: () => Promise<T>): Promise<T> => {
            try {
              return await read()
            } catch {
              await open(page, url)
              return await read()
            }
          }
          // Each width resizes the loaded page; the next variant starts again at the first width. A page that cannot be
          // measured (it did not draw again after a reload) is reported as not opened, and the run goes on.
          try {
            for (const w of widths) {
              const name = widths.length > 1 ? `${v.name} @${w}` : v.name
              if (page.viewportSize()?.width !== w) {
                await page.setViewportSize({ width: w, height: 800 })
                await settle(page)
              }
              const add = (fam: Family<unknown>, where: string, fs: readonly Finding[]) => {
                for (const f of fs) {
                  const level = levelOf(fam, f.id, f.level)
                  if (level === 'off') continue
                  report.checks++
                  if (f.ok) continue
                  // The finding carries the level the table gave it.
                  const { level: _own, ...rest } = f
                  const finding: Finding = level === 'warn' ? { ...rest, level } : rest
                  ;(level === 'warn' ? report.warnings : report.failures).push({ page: t.label, variant: name, ...(fam.firstWidthOnly ? {} : { width: w }), where, finding })
                }
              }
              for (const f of live) {
                if (f.firstWidthOnly && w !== widths[0]) continue
                const roles = cfg[f.key as keyof Config] ?? f.defaults
                for (const c of await measure(() => f.check(page, roles))) {
                  if (c.skipped !== undefined) {
                    const why = `${c.where} ${f.key}: ${c.skipped}`
                    if (!report.skipped!.includes(why)) report.skipped!.push(why)
                  }
                  if (c.box) report.boxes++
                  if (cfg.models && c.model) report.models!.push({ story: t.label, variant: name, where: c.where, model: c.model })
                  add(f, c.where, c.findings)
                }
              }
            }
          } catch (e) {
            broke({ page: t.label, variant: v.name, message: String(e).split('\n')[0] })
            loaded = false
          }
        }
      }
      // No page.close(): it never returns after a load that failed (Chromium shows chrome-error://, 2026-12-02);
      // browser.close() below closes every page.
    }
    await Promise.all(Array.from({ length: Math.min(cfg.concurrency ?? 4, list.length) }, worker))
  } finally {
    await browser.close()
  }
  return report
}

/** Failures that differ only by variant share one line, which lists the variants. */
function grouped(fs: readonly Failure[], tag = 'FAIL'): string[] {
  const by = new Map<string, string[]>()
  for (const f of fs) {
    const key = `${f.page} ${f.where} ${f.finding.id}: ${f.finding.got}`
    by.set(key, [...(by.get(key) ?? []), f.variant])
  }
  return [...by].map(([key, vs]) => `${tag} ${key} [${vs.join(', ')}]`)
}

/** One line per failure (variants merged), then one summary line. */
export function format(r: Report): string {
  const lines = [
    ...r.errors.map((e) => `ERROR ${e}`),
    ...grouped(r.failures),
    ...grouped(r.warnings ?? [], 'WARN'),
    ...(r.skipped ?? []).map((s) => `SKIP ${s}`),
  ]
  lines.push(`design-rules: ${r.pages} pages, ${r.boxes} boxes, ${r.checks} checks, ${r.failures.length} fail${r.warnings?.length ? `, ${r.warnings.length} warn` : ''}${r.errors.length ? `, ${r.errors.length} did not open` : ''}`)
  return lines.join('\n')
}
