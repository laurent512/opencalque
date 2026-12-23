import { readFile } from 'node:fs/promises'
import type { Plugin } from 'vite'

/** Only the file chosen at launch is served, and only by a dev server. */
export function devNote(): Plugin {
  const file = process.env.OPENCALQUE_DEV_NOTE
  return {
    name: 'opencalque-dev-note',
    apply: 'serve',
    config: () => ({ define: { 'import.meta.env.DEV_NOTE': JSON.stringify(!!file) } }),
    configureServer(server) {
      if (!file) return
      server.middlewares.use('/__dev-note', async (req, res) => {
        if (req.method !== 'GET') {
          res.writeHead(405).end()
          return
        }
        try {
          const text = await readFile(file, 'utf8')
          res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }).end(text)
        } catch {
          res.writeHead(404).end()
        }
      })
    },
  }
}
