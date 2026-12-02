// family: what run needs from a group of rules. One call measures the drawn page and checks it; how the family
// collects (in the page, in Node, by a library) stays inside its own module.
import type { Page } from 'playwright'
import type { Finding } from './relations.ts'

export interface Checked {
  /** Where the findings are: a part (for a box) or the family's name. */
  where: string
  /** True when this is one measured box (it counts in the report's boxes). */
  box?: boolean
  findings: readonly Finding[]
}

export interface Family<Roles> {
  /** The config key that turns the family on and carries its roles. */
  key: string
  /** The id of each rule the family can report, for the config's rules table. */
  ids: readonly string[]
  /** Run only at the first width: the rules do not change with the page width. */
  firstWidthOnly?: boolean
  check(page: Page, roles: Roles): Promise<Checked[]>
}
