import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RunClaudeCli } from '../../../apps/web/src/ai/claudecli'

/*
 * The Claude Code CLI as the evals' model, run as the desktop app runs it (`runClaude` in
 * apps/desktop/src/main/index.ts): in a folder of its own, restricted, without MCP servers or
 * skills, the prompt on stdin, its reply read from the `result` event of its stream. On the
 * account the CLI is signed in with: no key needed, the runs counted against that account.
 */

/** The CLIs running, stopped when the evals end, or a run that timed out would go on. */
const running = new Set<ChildProcess>()

function stop(child: ChildProcess): void {
  // On Windows the CLI runs under a shell: killing the shell leaves the CLI (RECIPES, "shell: true").
  if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
  else child.kill()
}
process.on('exit', () => running.forEach(stop))

let folder: string | undefined

export const runClaudeCli: RunClaudeCli = (input, onDelta) => {
  if (!folder) {
    folder = mkdtempSync(join(tmpdir(), 'opencalque-evals-cli-'))
    writeFileSync(join(folder, 'settings.json'), JSON.stringify({ showThinkingSummaries: true }))
  }
  const pictures = input.pictures ?? []
  const args = ['-p', ...(pictures.length > 0 ? ['--input-format', 'stream-json'] : []), '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--settings', 'settings.json', '--restricted', '--strict-mcp-config', '--disable-slash-commands']
  if (input.session && /^[\w-]+$/.test(input.session)) args.push('--resume', input.session)
  if (input.model && /^[\w.[\]-]+$/.test(input.model)) args.push('--model', input.model)
  return new Promise((done, fail) => {
    const child = spawn('claude', args, { cwd: folder, shell: process.platform === 'win32', windowsHide: true })
    running.add(child)
    let pending = ''
    let stderr = ''
    let result: { is_error?: boolean; result?: unknown; session_id?: unknown; usage?: unknown } | null = null
    const line = (text: string) => {
      if (!text.trim()) return
      let event: { type?: string; event?: { type?: string; delta?: { type?: string; thinking?: string; text?: string } } }
      try {
        event = JSON.parse(text)
      } catch {
        return
      }
      if (event.type === 'result') result = event as typeof result
      const delta = event.type === 'stream_event' && event.event?.type === 'content_block_delta' ? event.event.delta : undefined
      if (delta?.type === 'thinking_delta' && delta.thinking) onDelta?.({ thinking: delta.thinking })
      if (delta?.type === 'text_delta' && delta.text) onDelta?.({ text: delta.text })
    }
    child.stdout!.on('data', (chunk) => {
      pending += chunk
      const lines = pending.split('\n')
      pending = lines.pop() ?? ''
      lines.forEach(line)
    })
    child.stderr!.on('data', (chunk) => (stderr += chunk))
    child.on('error', () => fail(new Error('The "claude" program was not found. Install Claude Code and sign in first.')))
    child.on('close', (code) => {
      running.delete(child)
      line(pending)
      const reply = result as { is_error?: boolean; result?: unknown; session_id?: unknown; usage?: unknown } | null
      if (reply) {
        if (reply.is_error) return fail(new Error(String(reply.result ?? 'The CLI reported an error.')))
        return done({ text: String(reply.result ?? ''), session: String(reply.session_id ?? ''), usage: reply.usage })
      }
      fail(new Error(stderr.trim().slice(0, 300) || `The CLI stopped with code ${code}.`))
    })
    if (pictures.length > 0) {
      const content = [{ type: 'text', text: input.prompt }, ...pictures.map((picture) => ({ type: 'image', source: { type: 'base64', media_type: picture.mime, data: picture.data } }))]
      child.stdin!.end(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`)
    } else child.stdin!.end(input.prompt)
  })
}
