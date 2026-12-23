/*
 * Starts a dev server (`vite`, or `electron-vite dev` for the desktop app) with what to try in the
 * editor served: `--note <file>.md`, which neither command accepts, is taken out here and handed to
 * the plugin that serves it (`devNote.ts`) as OPENCALQUE_NOTE, the rest given to the command.
 *
 *   node scripts/dev.mjs vite --port 7134 --note try.md
 */

import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * The arguments without `--note <file>` (or `--note=<file>`), and that file, from where the command
 * was typed (`from`): pnpm runs the script in the package's folder, and sets INIT_CWD to that place.
 */
export function takeNote(args, from) {
  const at = args.findIndex((arg) => arg === '--note' || arg.startsWith('--note='))
  if (at < 0) return { args, note: null }
  const inline = args[at].startsWith('--note=')
  const given = inline ? args[at].slice('--note='.length) : args[at + 1]
  const valued = inline || (given !== undefined && !given.startsWith('--'))
  const rest = [...args.slice(0, at), ...args.slice(at + (valued && !inline ? 2 : 1))]
  return { args: rest, note: valued && given ? resolve(from, given) : null }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...given] = process.argv.slice(2)
  const { args, note } = takeNote(given, process.env.INIT_CWD || process.cwd())
  // The command's own script, run with this Node: no shell, so that no path needs quoting.
  const require = createRequire(join(process.cwd(), 'package.json'))
  const manifest = require.resolve(`${command}/package.json`)
  const { bin } = JSON.parse(readFileSync(manifest, 'utf8'))
  const script = join(dirname(manifest), typeof bin === 'string' ? bin : bin[command])
  const env = { ...process.env }
  if (note) env.OPENCALQUE_NOTE = note
  else delete env.OPENCALQUE_NOTE
  const child = spawn(process.execPath, [script, ...args], { stdio: 'inherit', env })
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
  child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)))
}
