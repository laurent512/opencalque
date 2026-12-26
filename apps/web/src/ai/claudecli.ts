import type { Provider, ToolCall, ToolSpec, TurnInput, Usage } from './types'

/** Runs one prompt through the Claude Code CLI and returns its reply and conversation id. */
export type RunClaudeCli = (
  input: { prompt: string; session?: string; model?: string; pictures?: { mime: string; data: string }[] },
  onDelta?: (delta: { thinking?: string; text?: string }) => void,
) => Promise<{ text: string; session: string; usage?: unknown }>

const BLOCK = /<opencalque-tool>([\s\S]*?)<\/opencalque-tool>/g

/**
 * The CLI answers in text only, so tool use is carried in the text: the model ends its message
 * with one block per call and the results come back in the next prompt.
 */
function protocol(tools: ToolSpec[]): string {
  return `In this conversation you cannot call tools directly, and you must not use any tool of your own. To use one of the tools listed below, end your message with one block per call, exactly in this form:

<opencalque-tool>{"name":"apply_operations","input":{"operations":[]}}</opencalque-tool>

The content of a block is a single JSON object with "name" and "input". After writing blocks, stop: the results arrive in the next message, and you can then continue or give your final answer. When you need no tool, reply normally with no block.

The tools:

${JSON.stringify(tools.map((t) => ({ name: t.name, description: t.description, input: t.schema })))}`
}

const OPEN = '<opencalque-tool>'

/**
 * What of a reply being written can be shown already: all before its first tool block, less a
 * last few characters that may be the start of one.
 */
export function shownSoFar(written: string): string {
  const block = written.indexOf(OPEN)
  if (block >= 0) return written.slice(0, block)
  const last = written.lastIndexOf('<')
  return last >= 0 && OPEN.startsWith(written.slice(last)) ? written.slice(0, last) : written
}

/** The tokens of a step as the CLI's `result` event gives them, as the other providers count them (read including the cache). */
function usageOf(used: unknown): Usage | undefined {
  if (!used || typeof used !== 'object') return undefined
  const n = (key: string) => (typeof (used as Record<string, unknown>)[key] === 'number' ? ((used as Record<string, number>)[key] as number) : 0)
  return { input: n('input_tokens') + n('cache_read_input_tokens') + n('cache_creation_input_tokens'), output: n('output_tokens'), cacheRead: n('cache_read_input_tokens'), cacheWrite: n('cache_creation_input_tokens') }
}

/** Splits a reply into the text meant for the user and the tool calls it asks for. */
export function parseReply(reply: string): { text: string; calls: ToolCall[] } {
  const calls: ToolCall[] = []
  for (const match of reply.matchAll(BLOCK)) {
    const id = `cli_${calls.length + 1}`
    try {
      const { name, input } = JSON.parse(match[1])
      calls.push({ id, name: String(name), input })
    } catch {
      // Passed on as a call to a tool that does not exist, so the model is told and can retry.
      calls.push({ id, name: 'unreadable tool block', input: match[1] })
    }
  }
  return { text: reply.replace(BLOCK, '').trim(), calls }
}

/**
 * Claude through the Claude Code CLI installed on this computer, using whatever account the CLI is
 * signed in with. Desktop only: a web page cannot start a program.
 */
export function claudeCliProvider(config: { model: string }, run: RunClaudeCli, describe: (error: unknown) => string): Provider {
  return {
    // A message with pictures is handed to the CLI as its JSON messages by the desktop app (`runClaude`).
    pictures: true,
    createSession({ system, tools, history }) {
      // The CLI keeps conversations itself; all there is to remember is which one this is.
      let session = (history as { session?: string } | undefined)?.session

      return {
        async send(input: TurnInput, out, signal) {
          let prompt: string
          // The pictures go with the message: those attached, or those of the results that have one, in their order.
          const pictures = ('results' in input ? input.results.flatMap((r) => (r.image ? [r.image] : [])) : (input.images ?? [])).slice(0, 8)
          if ('results' in input) {
            const results = input.results.map((r) => ({ id: r.id, ok: !r.isError, result: r.image ? `${r.content} (Its picture is attached.)` : r.content }))
            prompt = `Tool results:\n${JSON.stringify(results)}`
          } else {
            // The CLI keeps the conversation, so the instructions go in once, with the first message.
            prompt = session ? input.text : `${system}\n\n${protocol(tools)}\n\n${input.text}`
          }
          // What it thinks and writes is shown as it comes; its tool blocks never are.
          let written = ''
          let shown = ''
          // A stop ends the turn at once, not when the CLI has finished what it was thinking.
          if (signal.aborted) throw new DOMException('Stopped', 'AbortError')
          const stopped = new Promise<never>((_, fail) => signal.addEventListener('abort', () => fail(new DOMException('Stopped', 'AbortError')), { once: true }))
          const running = run({ prompt, session, model: config.model || undefined, pictures: pictures.length > 0 ? pictures : undefined }, (delta) => {
            if (signal.aborted) return
            if (delta.thinking) out.thinking?.(delta.thinking)
            if (!delta.text) return
            written += delta.text
            const now = shownSoFar(written)
            if (now.length > shown.length) {
              out.text(now.slice(shown.length))
              shown = now
            }
          })
          const reply = await Promise.race([running, stopped])
          if (signal.aborted) throw new DOMException('Stopped', 'AbortError')
          session = reply.session
          const { text, calls } = parseReply(reply.text)
          // What was not streamed (all of it from a CLI that streams nothing, or what came after a block) comes now.
          const before = shown.trim()
          if (!before) {
            if (text) out.text(text)
          } else if (text.startsWith(before) && text.length > before.length) out.text(text.slice(before.length))
          return { calls, stop: calls.length > 0 ? 'tools' : 'done', usage: usageOf(reply.usage) }
        },
        snapshot: () => ({ session }),
      }
    },
    describeError: describe,
  }
}
