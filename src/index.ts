// The package's interface: run a config, format the report. Each rule family stays inside its own module.
export { run, format, type Config, type Variant, type Report, type Failure } from './run.ts'
export type { Finding } from './relations.ts'
export type { ComponentRoles } from './collect.ts'
export type { PageRoles } from './page.ts'
export type { ScreenRoles } from './screen.ts'
export type { WordsRoles, AvoidWord } from './words.ts'
