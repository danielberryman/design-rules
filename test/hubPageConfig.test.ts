import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const originalEnv = { ...process.env }
const tempDirs: string[] = []

afterEach(async () => {
  process.env = { ...originalEnv }
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

async function loadConfig(pageUrl?: string) {
  const emptyHub = await mkdtemp(join(tmpdir(), 'design-rules-empty-hub-'))
  tempDirs.push(emptyHub)
  process.env.HUB_DIR = emptyHub
  process.env.HUB_PASSWORD = 'x'
  if (pageUrl === undefined) delete process.env.HUB_PAGE_URL
  else process.env.HUB_PAGE_URL = pageUrl
  const configUrl = new URL('../examples/hub-page.match.config.ts', import.meta.url)
  configUrl.searchParams.set('t', `${Date.now()}-${Math.random()}`)
  return import(/* @vite-ignore */ configUrl.href)
}

describe('hub page example config', () => {
  it('DRHP-3: takes the page and login origin from HUB_PAGE_URL', async () => {
    const { default: config } = await loadConfig('http://127.0.0.1:4010/page/p1')
    expect(config.pages.urls).toEqual(['http://127.0.0.1:4010/page/p1'])
    expect(config.login.url).toBe('http://127.0.0.1:4010/api/auth/login')
  })

  it('DRHP-3: refuses an unset HUB_PAGE_URL', async () => {
    await expect(loadConfig()).rejects.toThrow(/HUB_PAGE_URL/)
  })

  it('DRHP-3: refuses a HUB_PAGE_URL outside \/page\/', async () => {
    await expect(loadConfig('http://127.0.0.1:4010/tasks')).rejects.toThrow(/HUB_PAGE_URL/)
  })

  it('DRHP-3: refuses an unreadable HUB_PAGE_URL with a named error', async () => {
    await expect(loadConfig('foo')).rejects.toThrow(/HUB_PAGE_URL/)
  })
})
