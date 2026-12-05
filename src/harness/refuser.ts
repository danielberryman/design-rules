// The block below the page: Chromium starts with every connection sent to a local proxy that refuses it and logs its host.
// The page's own made-up origin never reaches it: the prepare hook answers that origin inside the context.
import { readFileSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { extname } from 'node:path'
import type { LaunchOptions } from 'playwright'
import { buildFiles } from './serve.ts'

export type Refuser = {
  /** Launch options that send all traffic to the refuser; the only way the harness starts a browser. */
  launch: LaunchOptions
  /** Each host refused since the last take, in order, once each; waits for connections still being read. */
  take: () => Promise<string[]>
  close: () => Promise<void>
}

const hostOf = (target: string) => {
  try { return new URL(target.includes('://') ? target : `http://${target}`).hostname.replace(/^\[|\]$/g, '') } catch { return target }
}

const TYPES: Record<string, string> = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }

/** `base` is the harness's made-up origin, the one host answered here: a build file for a GET (such as a service
 *  worker's script, which loads below the context's routes), a refusal for anything else, and never logged. */
export async function startRefuser(base: string, build: string): Promise<Refuser> {
  const own = new URL(base)
  const fileFor = buildFiles(build)
  let seen: string[] = []
  const open = new Set<Socket>()
  const log = (host: string) => { if (host && host !== own.hostname && !seen.includes(host)) seen.push(host) }
  const server = createServer((req: IncomingMessage, res) => {
    open.delete(req.socket)
    const url = new URL(req.url?.startsWith('/') ? `http://${req.headers.host ?? ''}${req.url}` : req.url ?? '', 'http://invalid')
    if (url.origin === own.origin && req.method === 'GET' && !url.pathname.startsWith('/api')) {
      const file = fileFor(url.pathname)
      return res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', connection: 'close' }).end(readFileSync(file))
    }
    log(url.hostname.replace(/^\[|\]$/g, ''))
    res.writeHead(403, { 'content-type': 'text/plain', connection: 'close' }).end('blocked by the design-rules harness\n')
  })
  server.on('connection', (s: Socket) => { open.add(s); s.on('close', () => open.delete(s)) })
  server.on('connect', (req: IncomingMessage, socket: Socket) => {
    log(hostOf(req.url ?? ''))
    open.delete(socket)
    socket.end('HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n')
  })
  server.on('upgrade', (req: IncomingMessage, socket: Socket) => {
    log(hostOf(req.url?.startsWith('/') ? req.headers.host ?? '' : req.url ?? ''))
    open.delete(socket)
    socket.end('HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n')
  })
  await new Promise<void>((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok) })
  const port = (server.address() as AddressInfo).port
  // <-loopback> proxies loopback too; WebRTC ICE goes over UDP outside any proxy unless its policy forbids that;
  // base counts as a secure origin, as the app's real https origin does, so its service workers register.
  const launch: LaunchOptions = {
    args: [
      `--unsafely-treat-insecure-origin-as-secure=${new URL(base).origin}`,
      `--proxy-server=http://127.0.0.1:${port}`,
      '--proxy-bypass-list=<-loopback>',
      '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    ],
  }
  const take = async () => {
    for (let i = 0; i < 20 && open.size; i++) await new Promise((r) => setTimeout(r, 25))
    const out = seen
    seen = []
    return out
  }
  const close = () => new Promise<void>((ok) => { for (const s of open) s.destroy(); server.close(() => ok()) })
  return { launch, take, close }
}
