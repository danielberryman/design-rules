// family: what run needs from a group of rules. One call measures the drawn page and checks it; how the family
// collects (in the page, in Node, by a library) stays inside its own module.
import type { Page } from 'playwright'
import type { Finding, Model } from './relations.ts'

export interface Checked {
  /** Where the findings are: a part (for a box) or the family's name. */
  where: string
  /** True when this is one measured box (it counts in the report's boxes). */
  box?: boolean
  /** The Model measured for this box, when this family measures one. */
  model?: Model
  findings: readonly Finding[]
  /** Set when the family did not check here, and why (such as a width its drawing was not drawn for). The report says
   *  each reason once, as a SKIP line before the summary: never a failure. */
  skipped?: string
}

export interface Family<Roles> {
  /** The config key that carries the family's roles. In the rules table it sets the level of each of the family's
   *  rules (a rule's own id wins), so { axe: 'off' } turns the whole family off. */
  key: string
  /** The roles the family runs with when the config does not give its key: every family runs unless its rules are off. */
  defaults: Roles
  /** The id of each rule the family can report, for the config's rules table. */
  ids: readonly string[]
  /** Run only at the first width: the rules do not change with the page width. */
  firstWidthOnly?: boolean
  check(page: Page, roles: Roles): Promise<Checked[]>
}
