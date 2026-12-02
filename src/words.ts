// words rules (owner 2026-12-01): rules that read the words a screen shows. Before them no rule read the text, so raw
// ids and odd text reached the owner. Real cases from one hub screen on a phone: a raw kind:uuid id in a sentence, a
// raw slug after "Due", a breadcrumb "Share proof › Share proof", and "Test · — · No check yet".
// Shown text is text that checkVisibility draws, outside aria-hidden. Code, inputs and anything marked as code or
// with data-words-skip are skipped. collectWords runs inside the page (Playwright's page.evaluate), so it imports
// nothing and keeps every helper inside. The checks run in Node on what it collects.
import type { Finding } from './relations.ts'
import type { Family } from './family.ts'

export interface AvoidWord {
  /** A word or phrase that the screen must not show. Matched whole word, case-insensitive. */
  word: string
  /** The word to show in its place, for the report line. */
  use?: string
}

export interface WordsRoles {
  /** Words the screen must not show. {} or no list: avoid-word passes every page. */
  avoid?: AvoidWord[]
}

export interface WordsModel {
  /** Each shown text node: its element's name and its text, with spaces collapsed and trimmed. */
  texts: { name: string; text: string }[]
  /** Each breadcrumb or nav list: its name and the shown text of each item, in order. */
  lists: { name: string; items: string[] }[]
}

export function collectWords(_given: WordsRoles): WordsModel {
  const SKIP =
    'code, pre, kbd, samp, input, textarea, select, script, style, noscript, template, [role=code], [data-code], [data-words-skip], [aria-hidden=true]'
  const NAV = 'nav, [role=navigation], [aria-label*=breadcrumb i]'
  const nameOf = (el: Element) => {
    const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''
    return `${el.tagName.toLowerCase()}${cls}`
  }
  const shown = (el: Element) => !el.closest(SKIP) && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
  const clean = (s: string) => s.replace(/\s+/g, ' ').trim()

  const texts: WordsModel['texts'] = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = clean(n.textContent ?? '')
    const el = n.parentElement
    if (!text || !el || !shown(el)) continue
    texts.push({ name: nameOf(el), text })
  }

  // A separator between crumbs is not an item; one at either end of an item is not part of its name.
  const SEP = /^[\s›>»/|·•,:\-–—]+|[\s›>»/|·•,:\-–—]+$/g
  const itemText = (el: Element) => clean((el as HTMLElement).innerText ?? el.textContent ?? '').replace(SEP, '')
  const lists: WordsModel['lists'] = []
  for (const nav of document.querySelectorAll(NAV)) {
    // A nav that holds a breadcrumb leaves the breadcrumb to be read on its own.
    if (!shown(nav) || nav.querySelector(NAV)) continue
    const groups = [...nav.querySelectorAll('ol, ul')]
    const sets = groups.length ? groups.map((l) => [...l.children].filter((c) => c.tagName === 'LI')) : [[...nav.children]]
    for (const set of sets) {
      const items = set.filter((c) => shown(c)).map(itemText).filter(Boolean)
      if (items.length > 1) lists.push({ name: nameOf(nav), items })
    }
  }
  return { texts, lists }
}

const MARKS = new Set(['—', '–', '-', 'n/a', 'null', 'undefined', 'nan', 'invalid date'])
const isMark = (s: string) => MARKS.has(s.trim().toLowerCase())

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
/** A UUID with an optional kind prefix (share-piece:…), or a hex run of 12 or more characters. */
const RAW_ID = new RegExp(`(?<![\\p{L}\\p{N}#])(?:(?:[a-z][\\w-]*:)?${UUID}|[0-9a-f]{12,})(?![\\p{L}\\p{N}])`, 'giu')
/** A hex run is an id only with both a digit and a letter: 555123456789 is a number, not an id. */
const isId = (s: string) => s.includes('-') || (/\d/.test(s) && /[a-f]/i.test(s))
/** URLs, paths and e-mail addresses: a slug in them is part of an address, not a raw slug. */
const ADDRESS = /\b[a-z][a-z0-9+.-]*:\/\/\S+|\bwww\.\S+|\S*\/\S*|\S+@\S+/gi
/** A lowercase token with one hyphen or more. A first part of one or two letters (e-mail, x-ray, co-op) is a word. */
const SLUG = /(?<![\p{L}\p{N}_\-./:#@])[a-z][a-z0-9]*(?:-[a-z0-9]+)+(?![\p{L}\p{N}_\-/@]|\.[\p{L}\p{N}])/gu
const isSlug = (s: string) => s.split('-')[0].length > 2

const clip = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const few = (bad: string[], fine: string) => {
  const u = [...new Set(bad)]
  return { ok: u.length === 0, got: u.length ? u.slice(0, 3).join('; ') + (u.length > 3 ? `; +${u.length - 3} more` : '') : fine }
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

interface WordsRule {
  id: string
  says: string
  level?: 'warn'
  test(m: WordsModel, roles: WordsRoles): { ok: boolean; got: string }
}

export const WORDS_RULES: readonly WordsRule[] = [
  {
    id: 'raw-id',
    says: 'Shown text holds no UUID, hex id of 12 or more characters, or kind:uuid token.',
    test: (m) =>
      few(
        m.texts.flatMap((t) => [...t.text.matchAll(RAW_ID)].filter((x) => isId(x[0])).map((x) => `${t.name}: ${x[0]} in "${clip(t.text)}"`)),
        'no raw id',
      ),
  },
  {
    id: 'raw-slug',
    says: 'Shown text holds no lowercase-hyphen token (a raw slug) outside code, a URL or an input.',
    level: 'warn',
    test: (m) =>
      few(
        m.texts.flatMap((t) => {
          const words = t.text.replace(RAW_ID, ' ').replace(ADDRESS, ' ')
          return [...words.matchAll(SLUG)].filter((x) => isSlug(x[0])).map((x) => `${t.name}: ${x[0]} in "${clip(t.text)}"`)
        }),
        'no raw slug',
      ),
  },
  {
    id: 'repeat-neighbour',
    says: 'Two neighbour items of a breadcrumb or nav never show the same text.',
    test: (m) =>
      few(
        m.lists.flatMap((l) =>
          l.items.slice(1).flatMap((x, i) => (x.toLowerCase() === l.items[i].toLowerCase() ? [`${l.name}: "${clip(x)}" twice in a row`] : [])),
        ),
        'no neighbour items repeat',
      ),
  },
  {
    id: 'empty-mark',
    says: 'No placeholder mark (—, –, -, n/a, null, undefined, NaN, Invalid Date) stands for a value.',
    test: (m) =>
      few(
        m.texts
          .filter((t) => {
            if (isMark(t.text)) return true
            // A part between separators ("Test · — · No check yet"), or the value after a label ("Due: n/a").
            if (t.text.split(/\s[·•|]\s/).some(isMark)) return true
            const after = /:\s*(\S.*)$/.exec(t.text)
            return !!after && isMark(after[1])
          })
          .map((t) => `${t.name}: "${clip(t.text)}"`),
        'no placeholder mark',
      ),
  },
  {
    id: 'avoid-word',
    says: 'Shown text holds no word from the avoid list (whole word, any case).',
    test: (m, roles) => {
      const list = (roles.avoid ?? []).filter((a) => a.word.trim())
      const res = list.map((a) => ({
        a,
        re: new RegExp(`(?<![\\p{L}\\p{N}])${a.word.trim().split(/\s+/).map(escape).join('\\s+')}(?![\\p{L}\\p{N}])`, 'iu'),
      }))
      return few(
        m.texts.flatMap((t) =>
          res.flatMap(({ a, re }) => {
            const hit = re.exec(t.text)
            return hit ? [`${t.name}: ${hit[0]} in "${clip(t.text)}"${a.use ? `, use ${a.use}` : ''}`] : []
          }),
        ),
        list.length ? 'no avoided word' : 'no avoid list',
      )
    },
  },
]

export function checkWords(m: WordsModel, roles: WordsRoles): Finding[] {
  return WORDS_RULES.map((r) => ({ id: r.id, n: r.id, says: r.says, ...(r.level ? { level: r.level } : {}), ...r.test(m, roles) }))
}

/** The words rules: { avoid } carries the avoid list; {} runs every rule. It runs at each width: a phone can show other words. */
export const wordsRules: Family<WordsRoles> = {
  key: 'words',
  ids: WORDS_RULES.map((r) => r.id),
  defaults: {},
  check: async (page, roles) => [{ where: 'words', findings: checkWords(await page.evaluate(collectWords, roles), roles) }],
}
