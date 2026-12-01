# design-rules

Check a drawn web page against rules about how its sizes relate, not about the sizes themselves.

A rule such as "the space under a heading is smaller than the box padding" holds in every theme and every scale, so one set of rules covers them all. The tool opens each page in a real browser (Playwright Chromium), measures each Box you name, and prints only what fails.

```
FAIL kit-listcard--default ListCard #1 balanced: top 16.7, bottom 20, left 14, right 14 [light current, dark current]
design-rules: 363 pages, 18 boxes, 48 checks, 1 fail
```

Failures that differ only by variant share one line. A clean run prints one summary line. The exit code is 1 when a rule fails or a page does not open.

## Rules

| Id | Rule |
|---|---|
| `heading-close` | The heading sits closer to its rows than to the top of the Box. |
| `gap-order` | Row gap ≤ heading gap ≤ Box padding. |
| `balanced` | Opposite space is equal: top = bottom to the text, left = right padding. |
| `concentric` | A part near a corner has corner = max(4, Box corner − inset), never more than the Box corner. |
| `left-edges` | The heading lines up with the row text, and no two text edges miss by 1–3px. |
| `rows-same` | Rows with the same line count have the same height and the same text start. |

Space to text is measured from the top of the capitals to the baseline, the same edges that CSS `text-box: trim-both cap alphabetic` uses. So a font's own line spacing does not count as space, and the numbers compare the same in any font. A row that CSS `text-box-trim` trims is shorter on purpose, so `rows-same` does not compare its height.

## Use

Needs Node 22.18 or later (it runs the TypeScript directly) and Playwright's Chromium (`npx playwright install chromium`).

Write a config file:

```ts
// design-rules.config.ts
export default {
  // Plain URLs, a Storybook (every story under the title prefix), or both.
  pages: { storybook: { url: 'http://localhost:6006', titlePrefix: 'Kit/' } },
  // Optional. Each variant adds its query to every page URL.
  variants: [
    { name: 'light', query: 'globals=theme:light' },
    { name: 'dark', query: 'globals=theme:dark' },
  ],
  // Where each component is on a page: CSS selectors. heading and row are found inside the Box.
  components: [
    { name: 'ListCard', box: '.listcard', heading: '.listcard-label', row: '.listcard-row' },
  ],
}
```

Run it:

```
design-rules design-rules.config.ts
design-rules design-rules.config.ts --only listcard   # only pages whose id or URL holds this text
```

Optional config fields: `concurrency` (pages open at once, default 4) and `width` (page width, default 1024).

## Use from code

```ts
import { run, format, check } from 'design-rules'
```

`check(model)` runs the rules on a hand-built measurement, with no browser. The tests in `test/` show how.

## Develop

```
npm test
npm run typecheck
```

## License

MIT
