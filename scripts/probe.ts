/*
 * `pnpm probe`: look at the editor from a script, off the screen, without writing a test. It opens
 * the editor in a headless Chromium (no window comes up: AGENTS.md), with the debug handle
 * `window.opencalque` (apps/web/src/debug.ts), opens a drawing if given one, runs a script or an
 * expression, prints what it returned and every script error the page logged, and keeps
 * screenshots in a folder it names. docs/RECIPES.md, "Looking at the app", says when to use it.
 *
 *   pnpm probe -e "opencalque.summary()"                       an expression, `opencalque` in scope
 *   pnpm probe --open plan.opencalque -e "opencalque.ids('Kitchen')"
 *   pnpm probe scripts/probes/example.ts                       a script: export default async (probe) => …
 *   pnpm probe --url http://localhost:7108/ scripts/probes/example.ts   against a dev server already up
 *
 * With no --url it serves the editor itself (the Vite dev server, on a free port) and stops it at the
 * end. Options: --out <dir> (screenshots), --width/--height (1400×900), --lang (en), --keep (leave
 * the server running and print its address).
 */
import { chromium, type Page } from '@playwright/test'
import { spawn, execSync, type ChildProcess } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { DebugHandle } from '../apps/web/src/debug'
import { building } from '../e2e/build'

export interface Probe {
  page: Page
  /** Runs `fn` in the page with the debug handle, and returns what it returns (JSON-like values only). */
  app<T, A = undefined>(fn: (opencalque: DebugHandle, arg: A) => T | Promise<T>, arg?: A): Promise<T>
  /** Opens a drawing: its JSON text, an object, or a `building()`. Returns what reading it repaired. */
  open(drawing: string | object | { json(): string }): Promise<string[]>
  /** Saves a screenshot of the window (or of what `selector` finds) under the output folder, and returns its path. */
  shot(name: string, selector?: string): Promise<string>
  /** Where a point of the drawing (mm, page shown) is in the window, for `page.mouse`. */
  onScreen(x: number, y: number): Promise<{ x: number; y: number }>
  /** Builds drawings as the e2e tests do (e2e/build.ts). */
  building: typeof building
  out: string
}

function options(argv: string[]) {
  const named: Record<string, string | true> = {}
  const rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '-e' || arg === '--eval') named.eval = argv[++i]
    else if (arg === '--keep') named.keep = true
    else if (arg.startsWith('--')) named[arg.slice(2)] = argv[++i]
    else rest.push(arg)
  }
  return { named, script: rest[0] }
}

const freePort = () =>
  new Promise<number>((done, fail) => {
    const server = createServer()
    server.once('error', fail)
    server.listen(0, () => {
      const { port } = server.address() as { port: number }
      server.close(() => done(port))
    })
  })

async function waitFor(url: string, seconds: number) {
  for (let i = 0; i < seconds * 4; i++) {
    try {
      if ((await fetch(url)).ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`Nothing answered at ${url} after ${seconds} s.`)
}

function stop(server: ChildProcess) {
  if (server.pid === undefined) return
  if (process.platform === 'win32') execSync(`taskkill /pid ${server.pid} /T /F`, { stdio: 'ignore' })
  else server.kill('SIGTERM')
}

async function main() {
  const { named, script } = options(process.argv.slice(2))
  if (!script && !named.eval) {
    console.log(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0])
    process.exit(1)
  }
  const out = resolve(typeof named.out === 'string' ? named.out : join(tmpdir(), `opencalque-probe-${Date.now()}`))
  mkdirSync(out, { recursive: true })

  let server: ChildProcess | undefined
  let url = typeof named.url === 'string' ? named.url : undefined
  if (!url) {
    const port = await freePort()
    server = spawn(`pnpm --filter @opencalque/web dev --port ${port} --strictPort`, { shell: true, stdio: 'ignore' })
    url = `http://localhost:${port}/`
    await waitFor(url, 90)
  }

  const browser = await chromium.launch({ headless: true })
  const errors: string[] = []
  let failed = false
  try {
    const page = await browser.newPage({ viewport: { width: Number(named.width ?? 1400), height: Number(named.height ?? 900) } })
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
    await page.addInitScript((language) => {
      if (sessionStorage.getItem('probed')) return
      localStorage.setItem('opencalque.prefs', JSON.stringify({ showWelcome: false, unit: 'mm', language }))
      localStorage.setItem('opencalque.debug', '1')
      sessionStorage.setItem('probed', '1')
    }, typeof named.lang === 'string' ? named.lang : 'en')
    await page.goto(url)
    await page.waitForFunction(() => 'opencalque' in window && !document.querySelector('#splash:not(.leaving)'), undefined, { timeout: 60_000 })

    let shots = 0
    const probe: Probe = {
      page,
      out,
      building,
      app: (fn, arg) => page.evaluate(({ source, arg }) => new Function('opencalque', 'arg', `return (${source})(opencalque, arg)`)((window as any).opencalque, arg), { source: fn.toString(), arg }) as never,
      open: async (drawing) => {
        const json = typeof drawing === 'string' ? drawing : 'json' in drawing && typeof drawing.json === 'function' ? drawing.json() : JSON.stringify(drawing)
        const repairs = await page.evaluate((text) => (window as any).opencalque.open(text), json)
        await page.waitForTimeout(200)
        return repairs
      },
      shot: async (name, selector) => {
        const path = join(out, `${String(++shots).padStart(2, '0')}-${name.replace(/[^\w.-]+/g, '-')}.png`)
        await (selector ? page.locator(selector).first().screenshot({ path }) : page.screenshot({ path }))
        return path
      },
      onScreen: (x, y) => page.evaluate(([x, y]) => (window as any).opencalque.onScreen(x, y), [x, y]),
    }

    if (typeof named.open === 'string') {
      const repairs = await probe.open(readFileSync(resolve(named.open), 'utf8'))
      if (repairs.length) console.log('Repaired on opening:', repairs)
    }
    let result: unknown
    if (script) {
      const module = await import(pathToFileURL(resolve(script)).href)
      result = await (module.default as (probe: Probe) => unknown)(probe)
    }
    if (typeof named.eval === 'string') result = await page.evaluate((source) => new Function('opencalque', `return (async () => (${source}))()`)((window as any).opencalque), named.eval)
    if (result !== undefined) console.log(JSON.stringify(result, null, 2))
    await probe.shot('end')
  } catch (error) {
    failed = true
    console.error(error instanceof Error ? error.message : error)
  } finally {
    await browser.close()
    if (server && !named.keep) stop(server)
    else if (server) console.log(`The editor is still served at ${url}`)
  }
  if (errors.length) console.log('Errors in the page:\n  ' + errors.join('\n  '))
  console.log(`Screenshots: ${out}`)
  process.exit(failed || errors.length ? 1 : 0)
}

void main()
