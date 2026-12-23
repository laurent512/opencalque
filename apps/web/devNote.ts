import { readFileSync, unwatchFile, watchFile } from 'node:fs'
import type { Plugin } from 'vite'

/*
 * What to try in the editor being served, for the owner trying a fix: a Markdown file given to the
 * dev server (`pnpm dev:web --port 7134 --note <path>.md`, and the same for `pnpm dev`; `scripts/dev.mjs`
 * takes it out of what Vite is given, and passes it as OPENCALQUE_NOTE), read here
 * and sent to the editor again each time it changes, which shows it in the What to try panel
 * (`src/devNote.ts`). The dev server only: a build has neither the file nor the panel.
 *
 * The file may not exist yet when the server starts (an agent writes it once its fix is ready): it
 * is watched by polling, which sees it come, and the agents keep it in `.git`, which Vite's own
 * watcher leaves out.
 */

/** Where the editor asks for the note, under the dev server's own address. */
export const DEV_NOTE_PATH = '/__dev-note'
/** The event the editor is sent, through Vite's own connection, when the note changes. */
export const DEV_NOTE_EVENT = 'opencalque:note'
/** The longest note read, in characters: a note is a few lines. */
const MAX_NOTE = 100_000

export function devNote(): Plugin {
  const path = process.env.OPENCALQUE_NOTE || null
  const read = (): string | null => {
    if (!path) return null
    try {
      return readFileSync(path, 'utf8').slice(0, MAX_NOTE)
    } catch {
      return null
    }
  }
  return {
    name: 'opencalque-dev-note',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(DEV_NOTE_PATH, (_req, res) => {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ given: path !== null, text: read() }))
      })
      if (!path) return
      server.config.logger.info(`  What to try: ${path}`)
      watchFile(path, { interval: 500 }, () => server.ws.send({ type: 'custom', event: DEV_NOTE_EVENT, data: { given: true, text: read() } }))
      server.httpServer?.on('close', () => unwatchFile(path))
    },
  }
}
