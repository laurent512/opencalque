import { spawn } from 'node:child_process'
import { resolve } from 'node:path'

const [app, ...args] = process.argv.slice(2)
const note = args.indexOf('--note')
const env = { ...process.env }
if (note !== -1) {
  const path = args[note + 1]
  if (!path || path.startsWith('--')) {
    console.error('--note needs a Markdown file')
    process.exit(1)
  }
  env.OPENCALQUE_DEV_NOTE = resolve(path)
  args.splice(note, 2)
}

// Resolve the note before pnpm changes into the app's directory.
const child = spawn(process.execPath, [process.env.npm_execpath, '--filter', `@opencalque/${app}`, 'dev', ...args], { env, stdio: 'inherit' })
child.on('exit', (code) => { process.exitCode = code ?? 1 })
