// styles: the draft of an app's styles file, from the values its drawings use.
export type Group = 'size' | 'space' | 'radius' | 'line' | 'font' | 'color'
export type ColourUse = 'page' | 'fill' | 'text' | 'border'

export interface Measurement {
  group: Group
  value: number | string
  use?: ColourUse
  drawing: string
}

export interface Row {
  action: 'add' | 'snap'
  step: string
  value: number | string
  also?: number[]
  drawings: string[]
  uses: number
}

export const DIFF_FORMAT = 'design-rules/styles-diff@1'

export interface StylesDiff {
  format: typeof DIFF_FORMAT
  rows: Row[]
}

export function draftStyles(_measured: readonly Measurement[], _existing?: unknown): StylesDiff {
  return { format: DIFF_FORMAT, rows: [] }
}
