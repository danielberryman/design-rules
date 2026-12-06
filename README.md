# design-rules

Check a drawn web page against rules about how its sizes relate, not about the sizes themselves.

A rule such as "the space under a heading is smaller than the box padding" holds in every theme and every scale, so one set of rules covers them all. The tool opens each page in a real browser (Playwright Chromium), measures each Box, and prints only what fails.

Every rule family runs by default, with its own default roles (`match` checks nothing until the config gives it a drawing). A config key (`components`, `page`, `screen`, `axe`, `words`, `match`) only gives a family other roles. Only the rules table (below) turns rules off, so no rule sits unused without the config saying so.

```
FAIL kit-listcard--default ListCard #1 balanced: top 16.7, bottom 20, left 14, right 14 [light current, dark current]
design-rules: 363 pages, 18 boxes, 48 checks, 1 fail
```

Failures that differ only by variant share one line. A clean run prints one summary line. The exit code is 1 when a rule fails or a page does not open. A warning-level rule prints a `WARN` line and does not change the exit code.

## Rules

### Component rules (`components` in the config)

Each Box you name, or, with no `components` (or an empty list), every box a person sees. The default box is a part that holds other parts (one child element or more) and draws its own surface: an edge on all four sides (a card, a panel), a shadow (a tab strip), or a fill unlike the nearest fill behind it (a top bar). The first painted layer is the page itself, not a box on it. A part with only words (a button, a tag, an input) and a one-sided rule (a divider row) are not boxes. This definition comes from measuring the kit's stories at 390px. A default box is named by its tag and first class, such as `div.stationkit-panel #2`.

| Id | Rule |
|---|---|
| `heading-close` | The heading sits closer to its rows than to the top of the Box. |
| `gap-order` | Row gap ≤ heading gap ≤ Box padding. |
| `balanced` | Opposite space is equal: top = bottom to the text, left = right padding. Top = bottom is compared only when the box's height comes from its content (not a set height or min-height, not stretched or shrunk by flex or grid, not a default box as wide as the page) and the text stays inside the box. |
| `concentric` | A part near a corner has corner = max(4, Box corner − inset), never more than the Box corner. |
| `left-edges` | The heading lines up with the row text, and no two text edges miss by 1–3px. |
| `rows-same` | Rows with the same line count have the same height and the same text start. |
| `inside-parent` | No part sticks out past the Box that holds it by more than 1px. A Box, or a part between, that scrolls or clips (`overflow` not `visible`) on that axis holds what it cuts; a part out of flow (absolute or fixed: a menu, a badge) is skipped. The line names the part and the Box: `button.tab 23px past div.card`. |

### Page rules (`page` in the config)

Default `buttons`: `button, [role=button], input[type=button], input[type=submit], input[type=reset]`, with no primary and no quiet buttons.

| Id | Rule |
|---|---|
| `page-edge` | Nothing is drawn past the right edge of the page. |
| `label-cut` | No button's words are cut off. |
| `button-group` | A group of buttons is one row of one-line buttons, or one full-width column with the main button on top. |

### Screen rules (`screen` in the config)

From hub's research report "Page layout rules and patterns", starter set ranks 1-13. Each rule compares sizes the screen draws with each other, never with a fixed pixel size; the only numbers are the report's ratios (1.33, 1.08, 80 characters).

| Id | Level | Rule |
|---|---|---|
| `focus-hidden` | fail | No fixed or sticky part fully hides the focused control (WCAG 2.4.11). Focus moves to each control in tab order, forward then back. |
| `landmarks` | fail | One `main`; banner, main, complementary and contentinfo are not inside each other; a repeated landmark has a unique name. Reads real ARIA roles only. |
| `gap-chain` | fail | The gap between sibling sections is at least 1.33× the largest gap between the blocks inside them. |
| `section-heading` | fail | A heading in main is closer to the block that follows it than to the block directly above it: a section, a meta row, any block. A heading first in its block takes the block's own neighbour, up to main or a part drawn as a box. A neighbour beside the heading skips it. |
| `screen-title` | fail | One `h1`, at the top and the leading edge of main. A back link or button may lead the title row; then the row starts at the edge. |
| `line-length` | fail | Prose blocks of 3+ lines keep 80 characters a line or fewer, from the block's own font (canvas `measureText`, not `1ch`); prose is not justified. |
| `heading-steps` | fail | Heading size never grows at a deeper level; each step is 1.08× or bolder. |
| `left-edges-screen` | fail | Blocks in one column (of main or of a section) start their first text or control on one left edge. Lists, navs and centred blocks are skipped. |
| `one-primary` | fail | At most one primary button in main, outside dialogs. |
| `heading-skip` | warn | No heading level is skipped (h2 then h4). |

The `screen` roles are CSS selectors; each one left out takes the generic default: `main` (`main, [role=main]`), `section` (`section, [role=region]`), `heading` (h1-h6, `[role=heading]`), `prose` (`p`), `primary` (`.primary, [data-primary], [data-variant=primary]`), `dialog` (`dialog, [role=dialog], [role=alertdialog]`). `main` picks the area the layout rules measure; it never stands in for a missing main landmark. `screen: {}` runs every screen rule with the defaults.

Space to text is measured from the top of the capitals to the baseline, the same edges that CSS `text-box: trim-both cap alphabetic` uses. So a font's own line spacing does not count as space, and the numbers compare the same in any font. A row that CSS `text-box-trim` trims is shorter on purpose, so `rows-same` does not compare its height.

### axe rules (`axe` in the config)

The WCAG rules that axe-core decides with no person to judge. Each prints as `axe/<id>` with the parts that break it. Left out or `axe: {}`, they all run; `axe: { rules: ['button-name'] }` runs some. They run once per variant, at the first width only.

| Rule | WCAG | Says |
|---|---|---|
| `axe/label`, `axe/select-name` | 4.1.2 | Each text field and select has a name. |
| `axe/button-name`, `axe/link-name` | 4.1.2 | Each button and link has a name. |
| `axe/aria-toggle-field-name` | 4.1.2 | Each switch, checkbox and radio part has a name. |
| `axe/color-contrast` | 1.4.3 | Text has 4.5:1 contrast (3:1 when large). |
| `axe/nested-interactive` | 4.1.2 | No control holds another control. |
| `axe/target-size` | 2.5.8 | Each target is 24 by 24 px, or has room around it. |
| `axe/link-in-text-block` | 1.4.1 | A link in a sentence shows more than colour. axe passes a link of the same colour as its text. |
| `axe/label-content-name-mismatch` | 2.5.3 | A control's name holds the words it shows. |

### Words rules (`words` in the config)

Rules that read the words a screen shows, so raw ids and odd text never reach a person. Shown text is text that the browser draws (`checkVisibility`) outside `aria-hidden`. The rules skip `code`, `pre`, `kbd`, `samp`, `input`, `textarea`, `select`, `[role=code]`, `[data-code]` and anything inside `[data-words-skip]`. Left out or `words: {}`, they all run. They run at each width, since a phone can show other words. Each failure names the element and the text.

| Rule | Level | Says |
|---|---|---|
| `raw-id` | fail | Shown text holds no UUID, hex id of 12 or more characters (with a digit and a letter), or `kind:uuid` token. |
| `raw-slug` | warn | Shown text holds no lowercase-hyphen token such as `share-proof`. URLs, paths and e-mail addresses are skipped, and so are words whose first part has one or two letters (`e-mail`, `x-ray`). Plain English has lowercase hyphen words too (`follow-up`), so the rule warns. |
| `repeat-neighbour` | fail | Two neighbour items of a breadcrumb or nav (`nav`, `[role=navigation]`, `[aria-label*=breadcrumb]`) never show the same text. Items are the `li` of its lists, or its children when it has no list; separators such as `›` do not count. |
| `empty-mark` | fail | No placeholder mark (`—`, `–`, `-`, `n/a`, `null`, `undefined`, `NaN`, `Invalid Date`) stands for a value: as the whole text, as a part between `·`, `•` or `|`, or after a label (`Due: n/a`). |
| `avoid-word` | fail | Shown text holds no word from the avoid list, whole word and any case. |

The avoid list is generic: a project feeds it from its own word list.

```ts
words: { avoid: [{ word: 'inbox', use: 'Waits on me' }, { word: 'check item' }] }
```

### Match rules (`match` in the config)

Rules that check a built page against its drawing, the way a design tool links a drawn component to its code component. The drawing is any HTML page, given as a file path or a URL: the family assumes nothing about the tool that made it (a Claude artifact, a Figma export, a page written by hand). Each part has a name, such as a kit part's name. Each side finds a part by a `data-part="<Name>"` attribute or by a selector in the config's `parts` map, so a drawing that cannot be edited still works, and the built page need not be hub. The family reads facts from the drawing at the page's width and checks each fact on the page. A fact is a relation, never a size. With `part`, the check runs at part level: only inside that part, with the page resized so that the part is as wide as the drawn part. Left out (no `drawing`), the family checks nothing.

| Rule | Level | Says |
|---|---|---|
| `match/shown` | fail | A part the drawing shows is shown on the page, and a part it does not show is not. |
| `match/count` | fail | A part drawn once is shown once; a part drawn many times is shown many times. |
| `match/place` | fail | A part keeps its place against its holder (inside) and against its neighbours (above, below, left of, right of). |
| `match/edge` | fail | Two stacked parts that share a left edge in the drawing share it on the page. |
| `match/width` | fail | Of two parts side by side, the wider one in the drawing is the wider one on the page. |
| `match/side` | fail | A part keeps its side inside its holder: the left or the right. |
| `match/pad` | fail | A holder keeps the order of its paddings: top against left, left against right, top against bottom. |

A drawing is rough, so an order fact (`match/width`, `match/side`, `match/pad`) is read from it only when its difference is clear: the larger value is at least `band` larger than the smaller (default `0.25`, 25%) and more than 1 px apart. A smaller difference is no fact, and the page is not checked for it. Two values drawn within 1 px of each other are an equal fact (drawn equal on purpose), and the page must keep them equal. Side compares the distances from the part's middle to the two edges of its holder, so a wide part with a small margin on one side has no side. On the page, two values within 1 px are equal.

A drawing is checked only at the widths it was drawn for: `widths` in `match` (default `[1440]`). At any other page width the family checks nothing, and the report says so once: `SKIP Main.tagged.dc.html match: not drawn at 390 (drawn at 1440, 1000)`. A SKIP is never a failure.

A part counts as shown only when it is in view, painted and on top. In view: some of it is on the page, and it is not cut away by `clip-path` or by a holder that hides its overflow. Painted: not hidden and not at opacity 0. On top: at one of five points of its visible part, the top element is the part, something inside it, or its holder. A part under the fold counts; the check scrolls to it.

Each match run is two steps: read the drawing into claims, then check the page against those claims. The commands `read` and `check` (under Claims format) run each step on its own.

A fact that follows from a broken place is not checked again, so a part that moved is one line:
`FAIL <page> Main.tagged.dc.html match/place: ListCard below PageHead in drawing, right of it on page [default @390]`.

```ts
match: {
  drawing: 'screens/Main.dc.html',
  widths: [1440, 1000],
  parts: { ListCard: { page: '.stationkit-listcard' }, PromiseLine: { drawing: '.prow', page: '.stationkit-promise-line' } },
}
```

### Rule sets (`rules` in the config)

One config file is one rule set. Its `rules` table sets each rule by id to `fail`, `warn` or `off`:

```ts
rules: { 'heading-skip': 'fail', 'axe/target-size': 'warn', concentric: 'off' }
```

A family's config key in the table sets the level of each rule in that family, and a rule's own id wins:

```ts
rules: { axe: 'off' }                          // the axe family does not run
rules: { page: 'warn', 'page-edge': 'fail' }   // page rules warn, except page-edge
```

A family whose rules are all off is not measured at all. A rule left out keeps its own level. `warn` prints `WARN` and does not fail the run. `off` does not check the rule, and it does not count in the checks. An id that no rule has stops the run before any page opens, so a typo never turns a rule off. Keep two config files for two rule sets, such as a strict set and a trial set.

### Adding rules

Each rule family is one module that exports a `Family` (`src/family.ts`): a config key, its default roles, and one
`check(page, roles)` that measures the page and returns findings. Add the family to `FAMILIES` in `run.ts` and its key to `Config`. `run`
never learns how a family measures.

## Use

Needs Node 22.18 or later (it runs the TypeScript directly) and Playwright's Chromium (`npx playwright install chromium`).

A `design-rules.models/1.0` file holds the component Models measured across stories and variants; changing the Model shape requires a new format version. Make it with `design-rules models <config> --out <file>`. The Matcher reads this reuse-matching input, which records CLI measurement by convention rather than serving as provenance proof.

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

Optional config fields: `concurrency` (pages open at once, default 4), `width` (page width, default 1024), `widths` (several widths in turn), `components`, `page`, `screen`, `axe`, `words` and `match` (roles for the rule families above), `rules`, and `login`.

`login: { url, password }` POSTs `{ password }` as JSON to the URL in the browser context before any page loads, so the session cookie goes with each page. Take the password from the environment (`process.env.HUB_PASSWORD`); the run never prints it.

## Use from code

```ts
import { run, format, check } from 'design-rules'
```

`check(model)` runs the rules on a hand-built measurement, with no browser. The tests in `test/` show how.

## Claims format

A claims file says what must be true on a screen. Its format is `design-rules/claims@1.0`, a JSON Schema in
`schema/claims/1.0/claims.schema.json`. design-rules owns this format and depends on nothing outside it.

```json
{
  "claims": [
    { "kind": "place", "parts": ["SaveButton", "ListCard"], "value": "below",
      "where": { "screen": "items", "state": "normal" }, "source": { "reader": "match", "by": "code" } }
  ],
  "marks": { "place": "soft" }
}
```

- `kind` is one of: shown, count, order, place, edge, width, side, pad. Any other kind fails.
- `parts` names the parts. Their order counts: `[A, B]` is not `[B, A]`.
- `value` (optional) says what the claim holds of its parts, such as `below` or `many`.
- `where` has a `screen`, and an optional `part`, `state` and `theme`.
- `source` says who read the claim: a `reader` and `by`, which is `code` or `model`. The file reports this about
  itself, so it is a record, not a proof.

Nobody writes a claim id. `claimId(claim)` makes it from kind, parts and where, in any key order. Two claims with one
id fail, even when one was read by code and one by a model: the file keeps only one of them.

Each claim kind has a mark: `hard` (the rule is on), `soft` (it warns) or `free` (it is off). `markOf(claim, file)`
takes the strictest mark from the file's `partMarks` for every part the claim names; a missing part or kind falls back
to the file's `marks`, then the marks table (`schema/claims/1.0/marks.schema.json`). Use `partMarks` when a live list's
changing data makes one part's claim looser than the rest of the screen. Only the owner sets it, on the judging list.
The table that ships, `marks.defaults.json`:

| Mark | Kinds |
|---|---|
| hard | shown, count, order |
| soft | width, pad |
| free | place, edge, side |

Another file, such as a godwit Screen plan, can carry a claims list in its `claims` slot:
`"claims": { "format": "design-rules/claims@1.0", "items": [...], "source": {...} }`. The items are the claims.
`check` reads only the items, never the rest of the file. A slot that names any other format is refused.

### Read a drawing

```
design-rules read <drawing> [--width 1440] [--screen <name>] [--part <Name>] [--state <s>] [--theme <t>] [--band 0.25]
```

`read` prints the drawing's claims file. Each fact the match rules read from a drawing is one claim, read by code.
Each shown part also gets a width claim with one part and a number: its drawn width. `check` never judges that claim;
a part check uses it to size the page. The file sets no marks. Reading the same drawing twice gives the same bytes.
`--screen` defaults to the drawing's file name.

### Draft the styles file

```
design-rules read <drawing> --styles-diff styles.diff.json [--styles src/kit/styles.tokens.json]
```

With `--styles-diff`, `read` also writes a styles diff: the draft of the app's styles file (W3C design tokens). The
same pass over the drawing that reads its claims collects its style values. Nothing measures the drawing twice. The
claims it prints are the same as without the flag.

- **What it collects.** From each shown element: its font size (`size`), line height (`line`) and first font family
  (`font`) when it has its own text; its paddings, margins and gaps (`space`); its corner radii (`radius`); and the
  colours of its text, its background and its drawn borders. Numbers are px.
- **Snap.** A value within 1 px or 6% (the larger) of a step snaps to that step. Otherwise it starts a new step.
  Values go most-used first, then smallest first, so a new step is always at the most-used value of its group, and
  the same values in any order give the same steps.
- **Names.** `size.<n>`, `space.<n>`, `radius.<n>` and `line.<n>`, numbered by value, smallest first;
  `font.<family>`. A colour is always a slot, never named by its value: `color.bg` (the page's background),
  `color.text` (the most-used text colour), `color.surface` (the most-used fill, greys first), `color.border`,
  `color.text-muted` (a grey text), `color.danger` (a red), `color.success` (a green), `color.accent` (another strong
  colour), and `color.extra-<n>` for every other colour, most-used first.
- **The diff.** `styles.diff.json` holds one row per value: `add` (a new step, with the values that snapped to it in
  `also`) or `snap` (a value the styles file does not have, on a step the file has). Each row names its step, its
  value, the drawings that used it and how many times. With no `--styles`, every row is `add`. With `--styles`, the
  diff lists only new values: a value the file has gives no row.

The owner confirms the draft before it goes into the styles file. `read` never changes the styles file.

### Check a page

```
design-rules check <claims> <page> [--width 1440] [--reasons <file.json>]
```

`check` judges the page (a file path or a URL) against the claims. Parts are found by `data-part`. When every claim
has the same `where.part`, only that part is checked, at its drawn width. A claims file that fails the schema, or a
slot that names another format, exits with 2 and lists each problem.

Each broken claim is one line with the claim, its mark, expected, measured, where (screen, part, state, theme;
`any` where the claim leaves one open) and the kit part to fix:

```
FAIL hard place-1a2b3c4d5e6f (ListCard, PageHead): expected below PageHead; measured right of PageHead; where screen scan, part any, state any, theme any; fix ListCard
```

A broken hard claim fails the run. A broken free claim is not printed. A broken soft claim needs a one-line reason
from the lane, given in `--reasons` as `{ "<claim id>": "<reason>" }`. With a reason, the line starts with `SOFT`,
ends with `reason: <reason>` word for word, and does not fail the run: Review reads the reason. With no reason, the
line ends with `no reason` and fails the run. Exit 0 pass, 1 fail, 2 claims that cannot be read.

Inside the package, `src/match.ts` holds both steps: `derive(shape)` gives the claims of a measured drawing,
`judge(claims, shape)` gives the lines, and `failing(lines)` the ones that fail the run.

```ts
import { validate, claimId, markOf, severity } from 'design-rules/claims'
```

### Read a project

```
design-rules project <folder> [--width 1440]
```

`project` reads every `.html` drawing in the folder as one board of one project, sorted by file name, and prints one
project file (`design-rules/project@0`). Reading the same folder twice gives the same bytes. The file holds:

- `boards`: each board's claims, the same as `read` gives (the screen is the file name), and each `data-part` name's
  part id.
- `parts`: each part id, the boards it is on, its names there and how many times it is drawn. A part on two or more
  boards is `shared`. Two parts get one id, `part-<12 hex>`, when they are drawn alike: the same tag and classes, the
  same colours, font, border widths and radii, and the same for every element inside them down to the next
  `data-part`. Text, place, box size and the parts inside do not count: those are claims.
- `disagreements`: each claim of a shared part (about the part or the parts inside it) that differs between its
  boards, with each board's claim id and value; `null` where a board lacks the claim. It does not pick a winner.
- `liveLists`: a guess. Three or more sibling elements with one part id are likely a live list, whose count the owner
  may set free.
- `goals`: a draft goal list. One goal per shared part, with its claims and the boards that use it; then one per
  board, with the claims no shared part took and `after` naming the shared parts it uses. A part on one board stays in
  its board's goal. Claims are named by claim id.

The project file is a proposal for the owner to grill. It sets no marks and writes no goal files.

## Harness

`design-rules harness <file.harness.ts>` checks every screen of a built app in one call. There is no server to start: the harness answers the app's pages from its build folder, and every `/api` request from your `answer` function. A request to any other host is blocked below the page and makes its run broke (see [What is blocked](#what-is-blocked)). Each screen is run through the match rules against its drawing.

The settings file is plain data and one function. This is `examples/harness-tiny/tiny.harness.ts`:

```ts
// The settings for the tiny app. Plain data and one function; the harness reads this file and nothing else of the app.
const drawing = new URL('./drawing.html', import.meta.url).pathname

export default {
  build: './app',
  base: 'http://tiny.harness',
  // The app asks one /api path; its text colour comes from the theme being run.
  answer: (request: { path: string }, sample?: unknown, theme?: { name: string }) =>
    request.path === '/api/items'
      ? { status: 200, json: { ...(sample as { items: string[] }), colour: theme?.name === 'dark' ? '#bbb' : '#000' } }
      : undefined,
  screens: [
    // The dark theme plants a wrong text colour; light passes in every state.
    { name: 'home', path: '/', match: { drawing } },
    // One planted fail per state: a button with no name, which only that state's data brings out.
    { name: 'planted', path: '/planted.html', match: { drawing } },
    // Broke: the path is a file that downloads, so the page never opens.
    { name: 'download', path: '/export.bin', match: {} },
  ],
  widths: [1440],
  themes: [{ name: 'light' }, { name: 'dark' }],
  // One JSON file per state. Each screen runs in each state, each theme and each width.
  samples: { empty: './samples/empty.json', normal: './samples/normal.json', tooMuch: './samples/too-much.json' },
}
```

Every field but `samples` and `rules` is required. A bad file stops the run with the field and the file name.

| Field | Says |
|---|---|
| `build` | The folder with the built app (`index.html` and the rest), relative to the settings file. A path with no file in it gets `index.html`. |
| `base` | The address the app is opened at. Any name works; nothing is served there. |
| `answer` | Gets `{ method, path, query, accept, body }` for each `/api` request, the sample of the state being run, and the running theme `{ name, query?, globals? }`; it returns `{ status, json }` (or `{ status, body, contentType }`). Returning nothing makes a 404 and a note. |
| `screens` | One `{ name, path, match }` each; use `path: null` with a `why` when a screen is intentionally not built. |
| `widths` | Page widths in pixels, at least one. |
| `themes` | Variants (`{ name, query }`), as `variants` in the config. May be empty. |
| `samples` | Optional. `{ empty, normal, tooMuch }`: one JSON file per state, relative to the settings file. All three or none. |
| `rules` | Optional. A shared rule set for every routed screen: each rule id or family maps to `fail`, `warn` or `off`. |

### States, themes and widths

Each screen runs once for each state × each theme × each width, and each run has its own result and lines. A run is named `[<state>, <theme>, <width>]`, for example `[tooMuch, dark, 390]`. So the tiny app's 3 screens, 3 states, 2 themes and one width make 18 runs; with two widths it would make 36.

- **States.** `empty`, `normal` and `tooMuch`. The harness reads each state's file and gives its data to `answer` as the second argument, beside the request. That is all an app sees: never the state's name. With no `samples` there is one state, `normal`, and `answer` gets no sample.
- **Themes.** Each entry of `themes`, by its `name`. `answer` receives that whole variant (`name`, `query`, and `globals`) as its third argument on every `/api` call. With no themes there is one, `default`.
- **Widths.** Each entry of `widths`. axe rules run at the first width only, as in the config.

The optional sample and theme are positional arguments so existing one- and two-argument `answer` functions keep working. This is a known limit: another harness input would grow the argument list, so a future breaking interface should replace them with one context object.

This is `samples/normal.json`. Its second item has no text, so the planted page shows an item button with no name (`button.item`). With `empty.json` the planted page shows an unnamed add button (`button.add`), and with `too-much.json` an unnamed show-more button (`button.more`). So each state brings out one fail of its own, and the report line names which one:

```json
{ "items": ["Hello from the card.", ""] }
```

### Known fails

A fail line is `<screen> FAIL <rule and message> [<state>, <theme>, <width>]`, with no URL. Lines that are known do not fail their run; a line known for one run says nothing about another. They are listed in a `.ratchet.json` file with the same name as the settings file. This is `tiny.ratchet.json`:

```json
{ "judging": ["app", "drawing.html", "samples"], "knownFails": "known-fails.txt", "pin": "design-rules.pin" }
```

`knownFails` is a text file with one fail line per line (`#` starts a comment). `judging` lists the files and folders that decide the result, besides the settings file, the `.ratchet.json` itself and the `pin` file, which are always judged. A known line that no longer fails is printed as a note, so the file can shrink. A known line that does not end in `[<state>, <theme>, <width>]` (the form before states) is refused: the harness exits 2 and names the line, since it cannot say which runs the line covers.

### Results and exit codes

Each routed run is `PASS`, `FAIL` or `BROKE`, printed with its screen and run, as `PASS home [normal, light, 1440]`. In the tiny app `home` passes in light and catches its planted wrong colour in dark, `planted` fails and `download` is broke, in every state. A screen with `path: null` is printed once as `NOT-BUILT` with its `why`. `BROKE` means the run could not be checked; neither broke nor not-built screens are counted as fixed.

| Exit code | Says |
|---|---|
| 0 | No routed run fails or breaks; not-built screens do not change the code. |
| 1 | At least one run has a fail line that is not known. |
| 2 | At least one run is broke, the settings could not be loaded, a known-fails line names no run, or design-rules is not clean at the pin. |

After the notes the command prints one receipt line, taken during the run: `RECEIPT design-rules <commit> clean|not clean; refused: <hosts>`. From code it is `receipt` on the outcome, one object with `designRules`, `clean` and `refused`.

### What is blocked

A built page reaches no host but the harness's own made-up `base`. The block is at browser launch, below the page: Chromium starts with `--proxy-server` pointed at a local refuser, with `--proxy-bypass-list=<-loopback>` (so loopback is proxied too) and `--host-resolver-rules` that resolve no name. The refuser answers every connection with a refusal and logs its host. `base` itself is answered inside the browser context and never reaches it. So `fetch`, images and scripts, a WebSocket, a service worker or a dedicated or shared worker's fetch, and `sendBeacon` are all refused and logged. WebRTC sends ICE over UDP outside any proxy, so the browser also starts with `--force-webrtc-ip-handling-policy=disable_non_proxied_udp`; its TURN attempt through the proxy is refused and logged. Service workers need a secure context, so they exist only when `base` is `https://`. A `preconnect` or `dns-prefetch` link opens nothing in the harness's headless Chromium, even with no block; with the block it reaches no host either, so it leaves nothing to log. The block is for the page only: the app's `answer` function runs in the harness's own Node process, outside the browser, so its own `fetch` or sockets pass neither the proxy nor the refuser and never reach the receipt.

Each refused host makes its run `BROKE` with a line `<screen> ERROR blocked outside host: <host> [<state>, <theme>, <width>]`, and goes in the receipt's `refused` list. The proof is the refuser's own log, not a browser event. `examples/harness-tiny/app/outside/` plants one page per way out; `test/harness.outside.test.ts` runs them all and also listens on the outside host, which hears nothing.

### The pin

The pin file holds one design-rules commit hash. The real hold is outside design-rules: the caller runs design-rules from a fresh checkout at that hash, outside the app's write area. The harness checks again, as a backup: when the `.ratchet.json` names a `pin`, a design-rules checkout at another commit, or one whose `git status --porcelain` prints anything, stops the run with exit 2 and says why, before any screen runs. With no `pin` in the `.ratchet.json`, the run goes on and prints `NOTE no pin set in the .ratchet.json: the backup pin check did not run`. The pin file and the `.ratchet.json` are always judged by the ratchet, so a branch can neither edit the pin nor point `pin` at another file. The tiny app's pin names an older commit, so running it from a newer checkout exits 2 at the pin check; its tests run copies without the `pin` field.

### The ratchet

```
design-rules ratchet --main <dir>
```

Run in an app tree, it checks the judging files (the settings file, the `.ratchet.json`, and each path in `judging`) against the same files in the main tree, which is `--main` or `RULE_MAIN_TREE`. It prints one line per problem and exits 1 if there is any: a judging file changed, a new settings file, or a known fail that main does not have. Otherwise it exits 0. So a branch cannot pass by loosening what judges it; it can only remove known fails.

## Develop

```
npm test
npm run typecheck
```

## Roadmap

Future concerns, not started:

- **More browsers.** design-rules runs in Chromium only. Browsers draw the same page differently, so runs should also
  use WebKit (Safari's engine) and Firefox, which Playwright drives too. Each finding names its browser.
- **Native apps.** The same rules on iPhone and Android apps. Each rule family reads a Playwright page today. Native
  needs the rules to read a plain tree of boxes and names, which a web page or a native accessibility tree can give.

## License

MIT
