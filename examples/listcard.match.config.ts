// match, part level: the kit's ListCard story against the first ListCard drawn in Main.dc.html (tagged copy in
// test/fixtures). The story is resized so that its ListCard is as wide as the drawn one at a 1440 px drawing.
// Run: node src/cli.ts examples/listcard.match.config.ts (kit Storybook on :6006).
import { resolve } from 'node:path'
import type { Config } from '../src/index.ts'

const storybook = process.env.STORYBOOK_URL ?? 'http://127.0.0.1:6006'

export default {
  pages: { urls: [`${storybook}/iframe.html?id=kit-listcard--default&viewMode=story`] },
  width: 1440,
  rules: { components: 'off', page: 'off', screen: 'off', axe: 'off', words: 'off' },
  match: {
    drawing: resolve(import.meta.dirname, '../test/fixtures/Main.tagged.dc.html'),
    part: 'ListCard',
    drawingWidth: 1440,
    parts: {
      ListCard: { page: '.stationkit-listcard' },
      // The card's own heading: the drawing draws none inside the card (its section heading sits above it).
      'ListCard.heading': { drawing: 'h1, h2, h3, h4, h5, h6', page: '.stationkit-listcard-label' },
      // The card's rows: PromiseLines in the drawing, the story's list items.
      PromiseLine: { page: '.stationkit-listcard-row' },
    },
  },
} satisfies Config
