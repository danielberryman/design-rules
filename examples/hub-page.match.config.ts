// match, screen level: hub's /page screen (src/manual/pageView.tsx) against its drawing, Main.dc.html, tagged with
// data-part in test/fixtures/Main.tagged.dc.html. Hub is only the first config: the part map below is data.
// Run from hub (it puts the dev password in HUB_PASSWORD and never prints it):
//   node scripts/run-verify-script.mjs <design-rules>/src/cli.ts <design-rules>/examples/hub-page.match.config.ts
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Config } from '../src/index.ts'

const base = process.env.HUB_URL ?? 'http://127.0.0.1:4010'
const password = process.env.HUB_PASSWORD ?? ''
const hub = process.env.HUB_DIR ?? resolve(homedir(), 'CodeNext/code/hub')
// The first manual page with promises, from hub's own screen table (the same sample the screen rules use).
const { screenUrls } = await import(pathToFileURL(resolve(hub, 'scripts/screenTable.ts')).href)
const urls = ((await screenUrls(base, password)) as string[]).filter((u) => new URL(u).pathname.startsWith('/page/')).slice(0, 1)

export default {
  pages: { urls },
  widths: [1440, 1000, 390],
  login: { url: `${base}/api/auth/login`, password },
  rules: { components: 'off', page: 'off', screen: 'off', axe: 'off', words: 'off' },
  match: {
    drawing: resolve(import.meta.dirname, '../test/fixtures/Main.tagged.dc.html'),
    // Main.dc.html is drawn for desktop only (no media rules): checked at 1440, skipped at 1000 and 390.
    widths: [1440],
    // Part name (a kit part, from hub's KIT-MAP.md) to the built page's selector. The drawing's side is its data-part.
    parts: {
      'StationFrame.bar': { page: '.stationkit-frame-bar' },
      'StationFrame.where': { page: '.stationkit-frame-where' },
      'StationFrame.main': { page: '.stationkit-frame-main' },
      Screen: { page: '.stationkit-screen' },
      PageHead: { page: '.stationkit-page-head' },
      'ScreenSection.heading': { page: '.stationkit-screen-section-heading' },
      ListCard: { page: '.stationkit-listcard' },
      PromiseLine: { page: '.stationkit-promise-line' },
    },
  },
  concurrency: 1,
} satisfies Config
