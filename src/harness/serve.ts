// The harness server: a page is answered inside the browser context, with no server. The app gives one `answer`.
import { statSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import type { BrowserContext, Route } from 'playwright'
import type { Variant } from '../run.ts'

export type AnswerRequest = { method: string; path: string; query: Record<string, string>; accept: string; body?: string }
export type AnswerReply = { status: number; json?: unknown; body?: string; contentType?: string }
/** `sample` is the state's data; every harness call supplies the running `theme` (optional here for old implementations). */
export type Answer = (request: AnswerRequest, sample?: unknown, theme?: Variant) => AnswerReply | undefined | Promise<AnswerReply | undefined>

type Options = {
  build: string
  base: string
  answer: Answer
  sample?: unknown
  theme: Variant
  onUnknown: (line: string) => void
  onBlocked: (url: string) => void
}

function isFile(path: string): boolean {
  try { return statSync(path).isFile() } catch { return false }
}

/** The prepare hook: answers every request on `base`, aborts every request to another origin. */
export function harnessPrepare(o: Options): (context: BrowserContext) => Promise<void> {
  const build = resolve(o.build)
  const index = resolve(build, 'index.html')
  const origin = new URL(o.base).origin
  const baseUrl = o.base.replace(/\/+$/, '')

  // A path that decodes to somewhere outside build, or to no file, gets index.html.
  const fileFor = (path: string): string => {
    let decoded: string
    try { decoded = decodeURIComponent(path) } catch { return index }
    const file = resolve(build, `.${decoded}`)
    return file.startsWith(build + sep) && isFile(file) ? file : index
  }

  return async (context) => {
    // Rules run under tsx, whose keep-names helper rides along in every page.evaluate function.
    await context.addInitScript('globalThis.__name = (f) => f')
    // Playwright tries the latest route first: the base route below wins for base, this one catches the rest.
    await context.route('**/*', async (route: Route) => {
      o.onBlocked(route.request().url())
      await route.abort()
    })
    await context.route(`${baseUrl}/**`, async (route: Route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== origin) {
        o.onBlocked(request.url())
        return route.abort()
      }
      const path = url.pathname
      const accept = request.headers().accept ?? ''
      if (path === '/api' || path.startsWith('/api/')) {
        let reply: AnswerReply | undefined
        try {
          reply = await o.answer({
            method: request.method(),
            path,
            query: Object.fromEntries(url.searchParams),
            accept,
            body: request.postData() ?? undefined,
          }, o.sample, o.theme)
        } catch (error) {
          return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: String(error) }) })
        }
        if (reply) {
          if (reply.json !== undefined) return route.fulfill({ status: reply.status, contentType: 'application/json', body: JSON.stringify(reply.json) })
          return route.fulfill({ status: reply.status, contentType: reply.contentType, body: reply.body ?? '' })
        }
        if (accept.includes('text/event-stream')) return route.fulfill({ status: 200, contentType: 'text/event-stream', body: '' })
        o.onUnknown(`${request.method()} ${path}`)
        return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'No answer for this.' }) })
      }
      // A build with no readable index.html must fail the page, not leave the request hanging.
      return route.fulfill({ path: fileFor(path) }).catch(() => route.abort())
    })
  }
}
