// project: a folder of drawings read as one project. Three boards: home and map draw the same map place (map under
// another name, elsewhere, with other text and a badge), list draws a five-row list; all three draw the head.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { claimId, type Claim } from '../src/claims.ts'

const cli = (...args: string[]) => spawnSync('node', [join(import.meta.dirname, '../src/cli.ts'), ...args], { encoding: 'utf8' })
const folder = resolve(import.meta.dirname, 'fixtures', 'project')

type Board = { board: string; file: string; parts: Record<string, string>; claims: Claim[] }
let first: ReturnType<typeof cli>
let second: ReturnType<typeof cli>
let file: any = {}
const board = (name: string): Board | undefined => file.boards?.find((b: Board) => b.board === name)
const idOf = (b: string, name: string) => board(b)?.parts[name]

beforeAll(() => {
  first = cli('project', folder, '--width', '800')
  second = cli('project', folder, '--width', '800')
  try {
    file = JSON.parse(first.stdout)
  } catch {
    file = {}
  }
}, 120_000)

describe('design-rules project', () => {
  it('EN5D-1: gives each board its claims and each part an id; one part drawn on two boards has one id; same bytes twice', () => {
    expect(first.stderr).toBe('')
    expect(first.status).toBe(0)
    expect(second.stdout).toBe(first.stdout)
    expect(file.boards?.map((b: Board) => b.board)).toEqual(['home', 'list', 'map'])
    for (const b of file.boards ?? []) {
      expect(b.claims.length).toBeGreaterThan(0)
      expect(b.claims.every((c: Claim) => c.where.screen === b.board)).toBe(true)
    }
    expect(idOf('home', 'Place')).toMatch(/^part-[0-9a-f]{12}$/)
    expect(idOf('map', 'MapPlace')).toBe(idOf('home', 'Place'))
    expect(idOf('list', 'Head')).toBe(idOf('home', 'Head'))
    expect(idOf('map', 'Head')).toBe(idOf('home', 'Head'))
    expect(idOf('home', 'Head')).not.toBe(idOf('home', 'Place'))
    expect(idOf('list', 'Row')).not.toBe(idOf('list', 'List'))
  })

  it('EN5D-2: lists each part with its boards and how many times; a part on two or more boards is shared', () => {
    const part = (id: string | undefined) => file.parts?.find((p: any) => p.id === id)
    expect(part(idOf('home', 'Place'))).toMatchObject({
      shared: true,
      boards: [
        { board: 'home', names: ['Place'], count: 1 },
        { board: 'map', names: ['MapPlace'], count: 1 },
      ],
    })
    expect(part(idOf('home', 'Head'))?.boards.map((b: any) => b.board)).toEqual(['home', 'list', 'map'])
    expect(part(idOf('home', 'Head'))?.shared).toBe(true)
    expect(part(idOf('list', 'Row'))).toMatchObject({ shared: false, boards: [{ board: 'list', names: ['Row'], count: 5 }] })
  })

  it('EN5D-3: lists where one part differs between boards, with each board\'s claim, and picks no winner', () => {
    const place = idOf('home', 'Place')
    const badge = idOf('map', 'PlaceBadge')
    const d = file.disagreements?.find((x: any) => x.part === place && x.kind === 'shown' && x.parts[0] === badge)
    expect(d).toBeDefined()
    expect(d.boards.map((b: any) => [b.board, b.value])).toEqual([
      ['home', null],
      ['map', 'shown'],
    ])
    const mapShown = board('map')!.claims.find((c) => c.kind === 'shown' && c.parts[0] === 'PlaceBadge')!
    expect(d.boards[1].claim).toBe(claimId(mapShown))
    expect(d.boards[0].claim).toBeNull()
    expect(Object.keys(d)).not.toContain('winner')
    expect(file.disagreements.some((x: any) => x.part === idOf('home', 'Head'))).toBe(false)
  })

  it('EN5D-4: guesses a repeated row of three or more as a likely live list, and sets no marks', () => {
    expect(file.liveLists).toEqual([{ part: idOf('list', 'Row'), board: 'list', names: ['Row'], count: 5 }])
    expect(first.stdout).not.toMatch(/"(marks|partMarks)"/)
  })

  it('EN5D-5: drafts one goal per shared part and one per board, parts first, each naming its claims by claimId', () => {
    const goals: any[] = file.goals ?? []
    const place = idOf('home', 'Place')!
    const partGoals = goals.filter((g) => g.kind === 'part')
    const boardGoals = goals.filter((g) => g.kind === 'board')
    expect(partGoals.map((g) => g.part).sort()).toEqual(file.parts.filter((p: any) => p.shared).map((p: any) => p.id).sort())
    expect(boardGoals.map((g) => g.board)).toEqual(['home', 'list', 'map'])
    expect(goals.findIndex((g) => g.kind === 'board')).toBe(partGoals.length)
    const placeGoal = partGoals.find((g) => g.part === place)
    expect(placeGoal.boards).toEqual(['home', 'map'])
    const homeShown = board('home')!.claims.find((c) => c.kind === 'shown' && c.parts[0] === 'Place')!
    expect(placeGoal.claims).toContain(claimId(homeShown))
    const home = boardGoals.find((g) => g.board === 'home')
    expect(home.after).toContain(placeGoal.id)
    const list = boardGoals.find((g) => g.board === 'list')
    const rowShown = board('list')!.claims.find((c) => c.kind === 'shown' && c.parts[0] === 'Row')!
    expect(list.claims).toContain(claimId(rowShown))
    const all = new Set(file.boards.flatMap((b: Board) => b.claims.map(claimId)))
    for (const g of goals) for (const c of g.claims) expect(all.has(c)).toBe(true)
  })

  it('EN5D-6: the README says what project reads and writes, and that its output is a proposal the owner grills', () => {
    const docs = readFileSync(join(import.meta.dirname, '../README.md'), 'utf8').split('### Read a project')[1] ?? ''
    expect(docs).toContain('design-rules project <folder>')
    for (const key of ['boards', 'parts', 'disagreements', 'liveLists', 'goals']) expect(docs).toContain(`\`${key}\``)
    expect(docs).toMatch(/proposal for the owner to grill/)
    expect(docs).toMatch(/sets no marks and writes no goal files/)
  })
})
