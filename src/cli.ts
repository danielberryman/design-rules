#!/usr/bin/env node
// design-rules <config.ts> [--only <text>]: checks the pages the config lists. Exit 1 when a rule fails.
// design-rules harness <file.harness.ts>: checks an app's screens; exit 0 pass, 1 fail, 2 broke.
// design-rules ratchet [--main <dir>]: checks the judging files match the main tree; exit 1 on any problem.
// design-rules read <drawing> [--styles-diff <out> [--styles <app styles file>]]: prints the drawing's claims file, and
// writes the styles diff from the same pass. design-rules check <claims> <page>: judges the page;
// exit 0 pass, 1 fail, 2 for claims that cannot be read.
// design-rules project <folder>: prints the project file of a folder of drawings, a proposal (src/project.ts).
// The first argument exactly `harness`, `ratchet`, `read`, `check`, `models` or `project` is a sub-command; else a config path.
import { readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { ClaimsError, readClaims, type ClaimsFile } from './claims.ts'
import { checkPage, failing, formatLines, readDrawingWithStyles } from './match.ts'
import { project } from './project.ts'
import { draftStyles } from './styles/index.ts'
import { harness } from './harness/index.ts'
import { ratchet } from './harness/ratchet.ts'
import { format, run, type Config } from './run.ts'
import { formatModels } from './models.ts'

const args = process.argv.slice(2)

if (args[0] === 'harness') {
  const settings = args[1]
  if (!settings) {
    console.error('usage: design-rules harness <file.harness.ts>')
    process.exit(2)
  }
  const out = await harness(settings)
  for (const r of out.results) {
    console.log(`${r.result.toUpperCase()} ${r.id}`)
    for (const l of r.lines) console.log(`  ${l}`)
  }
  for (const n of out.notes) console.log(`NOTE ${n}`)
  const { designRules, clean, refused } = out.receipt
  console.log(`RECEIPT design-rules ${designRules} ${clean ? 'clean' : 'not clean'}; refused: ${refused.join(' ') || 'none'}`)
  process.exit(out.exitCode)
}

if (args[0] === 'ratchet') {
  const at = args.indexOf('--main')
  const mainRoot = (at >= 0 ? args[at + 1] : undefined) ?? process.env.RULE_MAIN_TREE ?? ''
  const problems = ratchet({ hereRoot: process.cwd(), mainRoot })
  for (const p of problems) console.log(p)
  process.exit(problems.length ? 1 : 0)
}

/** The value after `--name`, or undefined. */
const flag = (name: string) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined)
const plain = (from: number) => args.slice(from).filter((a, i, all) => !a.startsWith('--') && !all[i - 1]?.startsWith('--'))

if (args[0] === 'read' || args[0] === 'check') {
  const [a, b] = plain(1)
  if (!a || (args[0] === 'check' && !b)) {
    console.error('usage: design-rules read <drawing> [--width <px>] [--screen <name>] [--part <Name>] [--state <s>] [--theme <t>] [--band <n>] [--styles-diff <out.json> [--styles <styles.tokens.json>]]\n       design-rules check <claims> <page> [--width <px>] [--reasons <file.json>]')
    process.exit(2)
  }
  let file: ClaimsFile | undefined
  let reasons: Record<string, string> | undefined
  if (args[0] === 'check') {
    try {
      file = readClaims(readFileSync(a, 'utf8'))
      const r = flag('reasons')
      reasons = r ? JSON.parse(readFileSync(r, 'utf8')) : undefined
    } catch (e) {
      console.error(`design-rules check: ${a}: ${e instanceof ClaimsError ? e.problems.join('\n  ') : (e as Error).message}`)
      process.exit(2)
    }
  }
  const width = Number(flag('width') ?? 1440)
  const browser = await chromium.launch()
  try {
    const page = await (await browser.newContext({ viewport: { width, height: 800 } })).newPage()
    if (args[0] === 'read') {
      const where = { screen: flag('screen') ?? basename(a).replace(/\.[^.]*$/, ''), ...(flag('state') ? { state: flag('state')! } : {}), ...(flag('theme') ? { theme: flag('theme')! } : {}) }
      const band = flag('band') === undefined ? undefined : Number(flag('band'))
      const out = flag('styles-diff')
      const read = await readDrawingWithStyles(page, a, { width, where, part: flag('part'), band }, out !== undefined)
      if (out) {
        const existing = flag('styles') ? JSON.parse(readFileSync(flag('styles')!, 'utf8')) : undefined
        writeFileSync(out, `${JSON.stringify(draftStyles(read.measured, existing), null, 2)}\n`)
      }
      process.stdout.write(`${JSON.stringify(read.claims, null, 2)}\n`)
      process.exitCode = 0
    } else {
      await page.goto(/^[a-z][a-z0-9+.-]*:/i.test(b) ? b : pathToFileURL(resolve(b)).href, { waitUntil: 'load' })
      const lines = await checkPage(page, file!, { reasons })
      const fails = failing(lines)
      for (const l of formatLines(lines)) console.log(l)
      console.log(`design-rules check: ${file!.claims.length} claims, ${lines.length} lines, ${fails.length} fail`)
      process.exitCode = fails.length ? 1 : 0
    }
  } finally {
    await browser.close()
  }
  process.exit(process.exitCode)
}

if (args[0] === 'models') {
  const config = plain(1)[0]
  const out = flag('out')
  if (!config || !out) {
    console.error('usage: design-rules models <config.ts> --out <file>')
    process.exit(2)
  }
  const cfg = (await import(pathToFileURL(resolve(config)).href)).default as Config
  const report = await run({ ...cfg, models: true })
  writeFileSync(out, formatModels(report))
  console.log(format(report))
  process.exit(report.failures.length || report.errors.length ? 1 : 0)
}

if (args[0] === 'project') {
  const [folder] = plain(1)
  if (!folder) {
    console.error('usage: design-rules project <folder> [--width <px>]')
    process.exit(2)
  }
  process.stdout.write(`${JSON.stringify(await project(folder, { width: Number(flag('width') ?? 1440) }), null, 2)}\n`)
  process.exit(0)
}

const file = args.find((a) => !a.startsWith('--'))
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined
if (!file) {
  console.error('usage: design-rules <config.ts> [--only <text in a page id or URL>] | models <config.ts> --out <file> | project <folder> [--width <px>] | harness <file> | ratchet [--main <dir>]')
  process.exit(2)
}
const cfg = (await import(pathToFileURL(resolve(file)).href)).default as Config
if (only) cfg.only = only
const report = await run(cfg)
console.log(format(report))
process.exit(report.failures.length || report.errors.length ? 1 : 0)
