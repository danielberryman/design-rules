// match, screen level: hub's /page screen (src/manual/pageView.tsx) against its drawing, Main.dc.html, tagged with
// data-part in test/fixtures/Main.tagged.dc.html. Hub is only the first config: the part map below is data.
// HUB_PAGE_URL=http://127.0.0.1:4010/page/<id> node scripts/run-verify-script.mjs <design-rules>/src/cli.ts <design-rules>/examples/hub-page.match.config.ts
import { resolve } from 'node:path'
import type { Config } from '../src/index.ts'

const pageUrl = process.env.HUB_PAGE_URL
if (!pageUrl) throw new Error(`HUB_PAGE_URL must name a /page/ URL; received ${String(pageUrl)}`)

let url: URL
try {
  url = new URL(pageUrl)
} catch {
  throw new Error(`HUB_PAGE_URL must be a readable URL; received ${pageUrl}`)
}
if (!url.pathname.startsWith('/page/')) {
  throw new Error(`HUB_PAGE_URL path must start with /page/; received ${url.pathname}`)
}

const password = process.env.HUB_PASSWORD ?? ''

export default {
  pages: { urls: [pageUrl] },
  widths: [1440, 1000, 390],
  login: { url: `${url.origin}/api/auth/login`, password },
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
