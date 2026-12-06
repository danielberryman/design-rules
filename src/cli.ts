#!/usr/bin/env node
// design-rules <config.ts> [--only <text>]: checks the pages the config lists. Exit 1 when a rule fails.
// design-rules harness <file.harness.ts>: checks an app's screens; exit 0 pass, 1 fail, 2 broke.
// design-rules ratchet [--main <dir>]: checks the judging files match the main tree; exit 1 on any problem.
// The first argument exactly `harness` or `ratchet` is a sub-command; anything else is a config path.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { harness } from './harness/index.ts'
import { ratchet } from './harness/ratchet.ts'
import { format, run, type Config } from './run.ts'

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

const file = args.find((a) => !a.startsWith('--'))
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined
if (!file) {
  console.error('usage: design-rules <config.ts> [--only <text in a page id or URL>] | harness <file> | ratchet [--main <dir>]')
  process.exit(2)
}
const cfg = (await import(pathToFileURL(resolve(file)).href)).default as Config
if (only) cfg.only = only
const report = await run(cfg)
console.log(format(report))
process.exit(report.failures.length || report.errors.length ? 1 : 0)
