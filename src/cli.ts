#!/usr/bin/env node
// design-rules <config.ts> [--only <text>]: checks the pages the config lists. Exit 1 when a rule fails.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { format, run, type Config } from './run.ts'

const args = process.argv.slice(2)
const file = args.find((a) => !a.startsWith('--'))
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined
if (!file) {
  console.error('usage: design-rules <config.ts> [--only <text in a page id or URL>]')
  process.exit(2)
}
const cfg = (await import(pathToFileURL(resolve(file)).href)).default as Config
if (only) cfg.only = only
const report = await run(cfg)
console.log(format(report))
process.exit(report.failures.length || report.errors.length ? 1 : 0)
