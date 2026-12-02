// Worktrees under .claude/ hold their own copy of the tests: a run on main checks only main's.
import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({ test: { exclude: [...configDefaults.exclude, '.claude/**'] } })
