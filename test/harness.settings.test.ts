// harness settings: one typed schema; a missing field fails with its name and the file.
import { afterAll, describe, expect, it } from 'vitest'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { loadSettings, SettingsError } from '../src/harness/settings.ts'

// The fixture is kept as .txt so the ratchet does not take it for an app; it is copied to the temp folder to load.
const today = join(import.meta.dirname, 'fixtures', 'harness', 'today.settings.txt')
const tmp = mkdtempSync(join(tmpdir(), 'harness-settings-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

const good = (): Record<string, unknown> => ({
  build: './dist',
  base: 'http://app.harness',
  answer: () => undefined,
  screens: [{ name: 'home', path: '/', match: {} }],
  widths: [390],
  themes: [],
})
let n = 0
const write = (obj: Record<string, unknown>, name = `s${n++}.harness.ts`) => {
  const entries = Object.entries(obj).map(([k, v]) => (typeof v === 'function' ? `${k}: ${v}` : `${k}: ${JSON.stringify(v)}`))
  const file = join(tmp, name)
  writeFileSync(file, `export default { ${entries.join(', ')} }\n`)
  return file
}
const without = (k: string) => {
  const o = good()
  delete o[k]
  return o
}

describe('loadSettings', () => {
  it('loads a good settings file', async () => {
    const s = await loadSettings(write(good()))
    expect(s.widths).toEqual([390])
    expect(s.screens[0].name).toBe('home')
  })

  it('DRF2-1: loads a rule set and defaults it to empty', async () => {
    const configured = await loadSettings(write({ ...good(), rules: { axe: 'off' } }))
    const defaults = await loadSettings(write(good()))
    expect(configured.rules).toEqual({ axe: 'off' })
    expect(defaults.rules).toEqual({})
  })

  it('loads the file written today', async () => {
    const file = join(tmp, 'today.harness.ts')
    copyFileSync(today, file)
    const s = await loadSettings(file)
    expect(s.base).toBe('http://app.harness')
  })

  it('DRF2-4: keeps today settings compatible and documents both optional forms', async () => {
    const file = join(tmp, 'compatible-today.harness.ts')
    copyFileSync(today, file)
    await expect(loadSettings(file)).resolves.toMatchObject({ rules: {} })
    const harnessDocs = readFileSync(join(import.meta.dirname, '../README.md'), 'utf8').split('## Harness')[1]
    expect(harnessDocs).toMatch(/`rules`/)
    expect(harnessDocs).toMatch(/`path: null`.*`why`/s)
  })

  it('refuses a file name that does not end in .harness.ts', async () => {
    await expect(loadSettings(write(good(), 'x.ts'))).rejects.toThrow(SettingsError)
  })

  it('returns build as an absolute path beside the settings file', async () => {
    const s = await loadSettings(write(good()))
    expect(s.build).toBe(resolve(tmp, 'dist'))
  })

  for (const field of ['build', 'base', 'answer', 'screens', 'widths', 'themes']) {
    it(`names ${field} when it is missing`, async () => {
      const file = write(without(field))
      await expect(loadSettings(file)).rejects.toThrow(new RegExp(`harness settings .*\\.harness\\.ts: ${field} is missing`))
    })
  }

  const wrong: Record<string, unknown> = { build: 3, base: 3, answer: 'x', screens: 'x', widths: 'x', themes: 'x' }
  for (const [field, value] of Object.entries(wrong)) {
    it(`names ${field} when it has the wrong type`, async () => {
      const file = write({ ...good(), [field]: value })
      const message = await loadSettings(file).then(() => '', (e: Error) => e.message)
      expect(message).toContain(`harness settings ${file}: `)
      expect(message).toMatch(new RegExp(`: ${field} `))
    })
  }

  it('refuses empty screens, empty widths and duplicate screen names', async () => {
    await expect(loadSettings(write({ ...good(), screens: [] }))).rejects.toThrow(/screens/)
    await expect(loadSettings(write({ ...good(), widths: [] }))).rejects.toThrow(/widths/)
    const dup = [{ name: 'a', path: '/', match: {} }, { name: 'a', path: '/b', match: {} }]
    await expect(loadSettings(write({ ...good(), screens: dup }))).rejects.toThrow(/screens.*duplicate/)
  })

  it('DRF2-3: accepts why only for a screen with no path', async () => {
    const notBuilt = { name: 'settle', path: null, why: 'No route yet', match: {} }
    await expect(loadSettings(write({ ...good(), screens: [notBuilt] }))).resolves.toMatchObject({ screens: [notBuilt] })
    await expect(loadSettings(write({ ...good(), screens: [{ name: 'settle', path: null, match: {} }] }))).rejects.toThrow(/screens\[0\]/)
    await expect(loadSettings(write({ ...good(), screens: [{ name: 'home', path: '/', why: 'not allowed', match: {} }] }))).rejects.toThrow(/screens\[0\]/)
  })

  it('DRF1-5: temp files live under the OS temp folder', () => {
    expect(tmp.startsWith(tmpdir())).toBe(true)
  })

  it('names a field the schema does not know', async () => {
    await expect(loadSettings(write({ ...good(), colour: 1 }))).rejects.toThrow(/colour is not a known field/)
  })
})
