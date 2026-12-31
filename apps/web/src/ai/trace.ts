import type { ChatSession, ToolCall } from './types'

/*
 * The Assistant's log, for development (the owner's request): what happens in the background of a
 * request, one JSON line a step, to see whether each step does well or could do better. Which
 * speaker sent what to its model and how long it took, the tools it called and what each answered
 * (an error whole, the rest by size), the tokens, the cards made, applied, declined and undone.
 * The desktop app writes it to assistant.log in its logs folder in a development build only
 * (`log:write` in its main process, handed in by `chat.ts` with `writeTraceTo`, which keeps this
 * file free of the DOM and testable alone); the last lines are kept in memory too, for the dev server and
 * the probes (`opencalque.trace()`). Never in the installed app, never sent anywhere. `pnpm trace`
 * reads the file and sums up each request.
 */

/** One line of the log: when, which request, how long into it, what happened, and its details. */
export interface TraceLine {
  at: string
  turn?: string
  /** Milliseconds since the request began. */
  ms?: number
  event: string
  [detail: string]: unknown
}

/** On in a development build only. */
export const tracing = import.meta.env.DEV
/** How many lines are kept in memory. */
const KEPT = 2000
const kept: TraceLine[] = []
let turn: { id: string; started: number } | null = null
let write: ((text: string) => void) | null = null

/** Where the lines go besides memory: the desktop app's log file. */
export const writeTraceTo = (to: ((text: string) => void) | null): void => {
  write = to
}

/** A text cut to `max` characters, for the log. */
export const clip = (text: string, max = 300): string => (text.length > max ? `${text.slice(0, max)}…` : text)

/** Writes one line of the log, within the request under way if there is one. */
export function trace(event: string, details: Record<string, unknown> = {}): void {
  if (!tracing) return
  const line: TraceLine = { at: new Date().toISOString(), ...(turn ? { turn: turn.id, ms: Math.round(performance.now() - turn.started) } : {}), event, ...details }
  kept.push(line)
  if (kept.length > KEPT) kept.splice(0, kept.length - KEPT)
  write?.(`${JSON.stringify(line)}\n`)
}

/** A request begins: its lines are numbered from it. */
export function startTurn(details: Record<string, unknown>): void {
  if (!tracing) return
  turn = { id: `t${Date.now().toString(36)}`, started: performance.now() }
  trace('request', details)
}

/** The request is over. */
export function endTurn(details: Record<string, unknown> = {}): void {
  if (!tracing || !turn) return
  trace('request done', details)
  turn = null
}

/** The lines kept in memory, the newest last. */
export const traceLines = (): TraceLine[] => kept.slice()

/** What a tool was called with, short: its size, and its words when they are few. */
const inputOf = (call: ToolCall) => {
  const text = JSON.stringify(call.input ?? null)
  return text.length > 200 ? { size: text.length, input: clip(text, 200) } : { input: text }
}

/**
 * A speaker's session that logs each model step: what was sent (a message, or the results of the
 * tools, an error whole), how long the model took, what it wrote and thought (by size), the tools it
 * called, why it stopped and the tokens.
 */
export function traced(speaker: string, session: ChatSession): ChatSession {
  if (!tracing) return session
  const names = new Map<string, string>()
  return {
    snapshot: (options) => session.snapshot(options),
    async send(input, out, signal) {
      if ('results' in input)
        trace('tool results', {
          speaker,
          results: input.results.map((r) => ({ tool: names.get(r.id) ?? '?', size: r.content.length, ...(r.isError ? { error: clip(r.content, 600) } : {}), ...(r.image ? { picture: true } : {}) })),
        })
      else trace('sent', { speaker, size: input.text.length, words: clip(input.text, 400), ...(input.images?.length ? { pictures: input.images.length } : {}) })
      const started = performance.now()
      let first = 0
      let written = 0
      let thought = 0
      const arrived = () => (first ||= performance.now() - started)
      try {
        const output = await session.send(
          input,
          {
            text: (delta) => {
              arrived()
              written += delta.length
              out.text(delta)
            },
            thinking: (delta) => {
              arrived()
              thought += delta.length
              out.thinking?.(delta)
            },
          },
          signal,
        )
        for (const call of output.calls) names.set(call.id, call.name)
        trace('model step', {
          speaker,
          took: Math.round(performance.now() - started),
          ...(first ? { firstWords: Math.round(first) } : {}),
          wrote: written,
          ...(thought ? { thought } : {}),
          stop: output.stop,
          calls: output.calls.map((call) => ({ tool: call.name, ...inputOf(call) })),
          ...(output.usage ? { usage: output.usage } : {}),
        })
        return output
      } catch (error) {
        trace('model step failed', { speaker, took: Math.round(performance.now() - started), error: clip(String((error as Error)?.message ?? error), 600) })
        throw error
      }
    },
  }
}
