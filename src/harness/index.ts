// Stub for the red run: answers pass for nothing.
export type HarnessResult = { id: string; result: 'pass' | 'fail' | 'broke'; lines: string[] }
export type HarnessOutcome = { exitCode: 0 | 1 | 2; results: HarnessResult[]; notes: string[] }

export async function harness(_file: string): Promise<HarnessOutcome> {
  return { exitCode: 0, results: [], notes: [] }
}
