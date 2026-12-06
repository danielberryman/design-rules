// project: a folder of drawings read as one project. Each board (one .html file) is read into claims by match.ts's
// readDrawing (derive over the measured drawing); this module adds what only a set of boards has: parts that repeat,
// the places where boards disagree, likely live lists, and a draft goal list. The file is a proposal: it sets no mark
// and writes no goal file. The same folder gives the same bytes.
//
// A part is an element with data-part. Its id is made from its own drawn structure and style: its tag and classes,
// its colours, font, border widths and radii, and the same for every element inside it down to the next data-part.
// Text, position, box size and the data-part parts inside it are not in the id: those are its claims, and claims are
// what can disagree between boards.
import { createHash } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, type Page } from 'playwright'
import { claimId, type Claim } from './claims.ts'
import { readDrawing } from './match.ts'
import { TOL } from './relations.ts'

export const PROJECT_FORMAT = 'design-rules/project@0'

export interface ProjectFile {
  format: typeof PROJECT_FORMAT
  /** One per drawing, sorted by file name. `parts`: each data-part name to its part id. */
  boards: { board: string; file: string; parts: Record<string, string>; claims: Claim[] }[]
  /** One per part id, sorted by id. `count`: how many elements with this id the board draws. */
  parts: { id: string; shared: boolean; boards: { board: string; names: string[]; count: number }[] }[]
  /** One per claim of a shared part that differs between its boards. `parts` are part ids. A board without the claim
   *  has `claim` and `value` null. No winner. */
  disagreements: { part: string; kind: Claim['kind']; parts: string[]; boards: { board: string; claim: string | null; value: Claim['value'] | null }[] }[]
  /** A guess: three or more sibling elements with one part id on one board. */
  liveLists: { part: string; board: string; names: string[]; count: number }[]
  /** Draft goals: one per shared part, then one per board (its own claims, after the shared parts it uses). */
  goals: ({ id: string; kind: 'part'; part: string; boards: string[]; claims: string[]; after: string[] } | { id: string; kind: 'board'; board: string; claims: string[]; after: string[] })[]
}

/** One data-part element as the browser sees it. */
interface Seen {
  name: string
  /** The drawn structure and style, as JSON; hashed into the part id. */
  look: string
  /** The index of its parent element among all elements: siblings share it. */
  parent: number
  /** The data-part names of the elements around it. */
  around: string[]
}

/** Every data-part element of the open page, in document order. Runs in the browser. */
function look(): Seen[] {
  const PROPS = ['color', 'background-color', 'background-image', 'border-top-color', 'border-right-color', 'border-bottom-color',
    'border-left-color', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
    'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius',
    'font-family', 'font-size', 'font-weight', 'font-style', 'box-shadow', 'opacity']
  const all = [...document.querySelectorAll('*')]
  const node = (el: Element): unknown[] => {
    const s = getComputedStyle(el)
    const kids = [...el.children].filter((k) => !k.hasAttribute('data-part')).map(node)
    return [el.tagName.toLowerCase(), [...el.classList].sort(), PROPS.map((p) => s.getPropertyValue(p)), kids]
  }
  return [...document.querySelectorAll('[data-part]')].map((el) => {
    const around: string[] = []
    for (let e = el.parentElement; e; e = e.parentElement) if (e.hasAttribute('data-part')) around.push(e.getAttribute('data-part')!)
    return { name: el.getAttribute('data-part')!, look: JSON.stringify(node(el)), parent: el.parentElement ? all.indexOf(el.parentElement) : -1, around }
  })
}

const hash = (s: string) => `part-${createHash('sha256').update(s).digest('hex').slice(0, 12)}`
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const uniq = (xs: string[]) => [...new Set(xs)].sort(byText)

async function readBoard(page: Page, path: string, width: number) {
  const board = path.split('/').pop()!.replace(/\.html$/, '')
  const claims = (await readDrawing(page, path, { width, where: { screen: board } })).claims
  await page.goto(pathToFileURL(path).href, { waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const seen = (await page.evaluate(look)).map((s) => ({ ...s, id: hash(s.look) }))
  // A name drawn with two looks takes the id of its first element.
  const parts: Record<string, string> = {}
  for (const s of seen) parts[s.name] ??= s.id
  return { board, claims, seen, parts }
}

/** Reads every .html file in `folder` (sorted by name) as one project. */
export async function project(folder: string, opts: { width?: number } = {}): Promise<ProjectFile> {
  const width = opts.width ?? 1440
  const files = readdirSync(folder).filter((f) => f.endsWith('.html')).sort(byText)
  const browser = await chromium.launch()
  let read: Awaited<ReturnType<typeof readBoard>>[]
  try {
    const page = await (await browser.newContext({ viewport: { width, height: 800 } })).newPage()
    await page.route('**/*', (r) => (/^(file|data):/.test(r.request().url()) ? r.continue() : r.abort()))
    read = []
    for (const f of files) read.push(await readBoard(page, resolve(join(folder, f)), width))
  } finally {
    await browser.close()
  }

  const ids = uniq(read.flatMap((b) => b.seen.map((s) => s.id)))
  const parts: ProjectFile['parts'] = ids.map((id) => {
    const boards = read
      .map((b) => ({ board: b.board, names: uniq(b.seen.filter((s) => s.id === id).map((s) => s.name)), count: b.seen.filter((s) => s.id === id).length }))
      .filter((b) => b.count > 0)
    return { id, shared: boards.length > 1, boards }
  })
  const shared = parts.filter((p) => p.shared)

  /** The claims of a part on a board: every claim whose parts are the part or parts drawn inside it. */
  const inside = (b: (typeof read)[number], id: string) => {
    const own = new Set(b.seen.filter((s) => s.id === id).map((s) => s.name))
    const names = new Set([...own, ...b.seen.filter((s) => s.around.some((n) => own.has(n))).map((s) => s.name)])
    return b.claims.filter((c) => c.parts.every((n) => names.has(n)))
  }
  const key = (b: (typeof read)[number], c: Claim) => JSON.stringify([c.kind, c.parts.map((n) => b.parts[n] ?? n)])
  const same = (vs: (Claim['value'] | null)[]) =>
    vs.every((v) => typeof v === 'number' && typeof vs[0] === 'number' ? Math.abs(v - vs[0]) <= TOL : v === vs[0])

  const disagreements: ProjectFile['disagreements'] = []
  for (const p of shared) {
    const on = read.filter((b) => p.boards.some((x) => x.board === b.board))
    const byKey = on.map((b) => {
      const m = new Map<string, Claim>()
      for (const c of inside(b, p.id)) if (!m.has(key(b, c))) m.set(key(b, c), c)
      return m
    })
    for (const k of uniq(byKey.flatMap((m) => [...m.keys()]))) {
      const claims = byKey.map((m) => m.get(k) ?? null)
      if (same(claims.map((c) => c?.value ?? null))) continue
      const [kind, ps] = JSON.parse(k) as [Claim['kind'], string[]]
      disagreements.push({
        part: p.id,
        kind,
        parts: ps,
        boards: on.map((b, i) => ({ board: b.board, claim: claims[i] && claimId(claims[i]), value: claims[i]?.value ?? null })),
      })
    }
  }

  const liveLists: ProjectFile['liveLists'] = []
  for (const b of read) {
    const groups = new Map<string, Seen[]>()
    for (const s of b.seen) groups.set(`${s.parent} ${s.id}`, [...(groups.get(`${s.parent} ${s.id}`) ?? []), s])
    for (const g of groups.values())
      if (g.length >= 3) liveLists.push({ part: hash(g[0].look), board: b.board, names: uniq(g.map((s) => s.name)), count: g.length })
  }
  liveLists.sort((x, y) => byText(x.board, y.board) || byText(x.part, y.part) || y.count - x.count)

  const partGoals = shared.map((p) => {
    const on = read.filter((b) => p.boards.some((x) => x.board === b.board))
    return { id: `part/${p.id}`, kind: 'part' as const, part: p.id, boards: on.map((b) => b.board), claims: uniq(on.flatMap((b) => inside(b, p.id).map(claimId))), after: [] }
  })
  const taken = new Set(partGoals.flatMap((g) => g.claims))
  const boardGoals = read.map((b) => ({
    id: `board/${b.board}`,
    kind: 'board' as const,
    board: b.board,
    claims: b.claims.map(claimId).filter((c) => !taken.has(c)),
    after: partGoals.filter((g) => g.boards.includes(b.board)).map((g) => g.id),
  }))

  return {
    format: PROJECT_FORMAT,
    boards: read.map((b) => ({ board: b.board, file: `${b.board}.html`, parts: b.parts, claims: b.claims })),
    parts,
    disagreements,
    liveLists,
    goals: [...partGoals, ...boardGoals],
  }
}
