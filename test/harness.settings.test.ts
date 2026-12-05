// harness settings: one typed schema; a missing field fails with its name and the file.
import { afterAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadSettings, SettingsError } from '../src/harness/settings.ts'

const root = join(import.meta.dirname, 'fixtures', 'harness')
mkdirSync(root, { recursive: true })
const tmp = mkdtempSync(join(root, 'tmp-'))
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

  it('loads the file written today', async () => {
    const s = await loadSettings(join(root, 'today.harness.ts'))
    expect(s.base).toBe('http://app.harness')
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
      await expect(loadSettings(file)).rejects.toThrow(new RegExp(`${field} `))
    })
  }

  it('refuses empty screens, empty widths and duplicate screen names', async () => {
    await expect(loadSettings(write({ ...good(), screens: [] }))).rejects.toThrow(/screens/)
    await expect(loadSettings(write({ ...good(), widths: [] }))).rejects.toThrow(/widths/)
    const dup = [{ name: 'a', path: '/', match: {} }, { name: 'a', path: '/b', match: {} }]
    await expect(loadSettings(write({ ...good(), screens: dup }))).rejects.toThrow(/screens.*duplicate/)
  })

  it('names a field the schema does not know', async () => {
    await expect(loadSettings(write({ ...good(), colour: 1 }))).rejects.toThrow(/colour is not a known field/)
  })
})
