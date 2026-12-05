import type { BrowserContext } from 'playwright'
export type AnswerRequest = { method: string; path: string; query: Record<string, string>; accept: string; body?: string }
export type AnswerReply = { status: number; json?: unknown; body?: string; contentType?: string }
export type Answer = (request: AnswerRequest) => AnswerReply | undefined | Promise<AnswerReply | undefined>
export function harnessPrepare(_o: { build: string; base: string; answer: Answer; onUnknown: (line: string) => void; onBlocked: (url: string) => void }): (context: BrowserContext) => Promise<void> {
  return async () => {}
}
