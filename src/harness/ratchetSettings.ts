// A harness app's ratchet settings: the .ratchet.json beside its settings file, shape-checked, and its known-fails lines.
// The ratchet uses it, so it imports only node: built-ins (the merge door runs the ratchet where there is no node_modules).
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

export type RatchetSettings = {
  ok: true
  json: string
  judging: string[]
  knownFails: string
  // The app's pin file (a design-rules commit hash), relative like knownFails; always on judging when named.
  pin?: string
  // The known-fails lines under root (default: the root the settings were read from); null when the file cannot be read.
  known: (root?: string) => string[] | null
}
export type RatchetSettingsProblem = { ok: false; json: string; kind: 'missing' | 'bad'; problem: string }

const lines = (text: string) => text.split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l !== '' && !l.startsWith('#'))

// app is a *.harness.ts path relative to root (or absolute); returned paths are relative the same way.
export function readRatchetSettings(app: string, root = '.'): RatchetSettings | RatchetSettingsProblem {
  const json = app.replace(/\.harness\.ts$/, '.ratchet.json')
  let text: string
  try {
    text = readFileSync(resolve(root, json), 'utf8')
  } catch {
    return { ok: false, json, kind: 'missing', problem: `no ratchet json: ${json}` }
  }
  let raw: unknown
  try { raw = JSON.parse(text) } catch { raw = null }
  const o = raw as { judging?: unknown; knownFails?: unknown; pin?: unknown } | null
  if (!o || typeof o !== 'object' || Array.isArray(o) || !Array.isArray(o.judging) || !o.judging.every((x) => typeof x === 'string') || typeof o.knownFails !== 'string' || (o.pin !== undefined && typeof o.pin !== 'string')) {
    return { ok: false, json, kind: 'bad', problem: `bad ratchet json: ${json}` }
  }
  const knownFails = join(dirname(app), o.knownFails)
  const known = (at = root) => { try { return lines(readFileSync(resolve(at, knownFails), 'utf8')) } catch { return null } }
  const judging: string[] = [...o.judging]
  if (typeof o.pin === 'string' && !judging.includes(o.pin)) judging.push(o.pin)
  const pin = typeof o.pin === 'string' ? join(dirname(app), o.pin) : undefined
  return { ok: true, json, judging, knownFails, ...(pin ? { pin } : {}), known }
}
