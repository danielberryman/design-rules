// The backup pin check. The real hold is the caller running design-rules from a fresh checkout at the app's pin;
// this only checks again, at the moment of the run, that the code judging the build is the pinned commit with no edits.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export type Here = { designRules: string; clean: boolean }

const home = fileURLToPath(new URL('../..', import.meta.url))

/** The commit design-rules runs at and whether its tree is clean; outside a git checkout, 'unknown' and not clean. */
export function here(): Here {
  try {
    const git = (...a: string[]) => execFileSync('git', a, { cwd: home, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    return { designRules: git('rev-parse', 'HEAD').trim(), clean: git('status', '--porcelain') === '' }
  } catch {
    return { designRules: 'unknown', clean: false }
  }
}

/** Why the run must stop, or null when design-rules is clean and at the hash in the pin file. */
export function pinProblem(pinFile: string, at: Here): string | null {
  let pin: string
  try { pin = readFileSync(pinFile, 'utf8').trim() } catch { return `pin file not found: ${pinFile}` }
  if (!/^[0-9a-f]{40}$/.test(pin)) return `pin file does not hold one commit hash: ${pinFile}`
  if (at.designRules !== pin) return `design-rules is at ${at.designRules}, the pin names ${pin}`
  if (!at.clean) return 'design-rules tree is not clean'
  return null
}
