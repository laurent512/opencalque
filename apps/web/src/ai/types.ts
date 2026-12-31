import type { Picture, ToolSpec } from '@opencalque/core'

/**
 * The seam between the assistant and whichever model service answers it. A provider turns these
 * neutral shapes into its own wire format and keeps the conversation history in that format, so
 * nothing provider-specific (reasoning blocks, tool-call ids) is lost in translation.
 */

export type { Picture, ToolSpec }

export interface ToolCall {
  id: string
  name: string
  input: unknown
}

export interface ToolResult {
  id: string
  content: string
  isError?: boolean
  image?: Picture
}

/** What is sent to the model: the user's words and pictures, or the results of the tools it just called. */
export type TurnInput = { text: string; images?: Picture[] } | { results: ToolResult[] }

export interface TurnOutput {
  calls: ToolCall[]
  /** 'done': nothing more to run. 'refused': the model declined. 'truncated': it ran out of output mid-call. */
  stop: 'done' | 'tools' | 'refused' | 'truncated'
  /** The tokens the step took, when the service says. */
  usage?: Usage
}

/** Tokens a model step took: read (of which from the prompt cache, and written to it) and written. */
export interface Usage {
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
}

/** Where a model step reports what it writes, as it arrives. */
export interface TurnStream {
  /** The reply meant for the person. */
  text(delta: string): void
  /** What the model thinks before or between its replies and tool calls, when the service gives it. */
  thinking?(delta: string): void
}

export interface ChatSession {
  /** Runs one model step, reporting what it writes through `out` as it arrives. */
  send(input: TurnInput, out: TurnStream, signal: AbortSignal): Promise<TurnOutput>
  /**
   * The conversation so far, as plain JSON in the provider's own format, to keep and hand back to
   * `createSession` later. It is made small enough to store: pictures and old copies of the drawing
   * are left out.
   */
  snapshot(options?: SnapshotOptions): unknown
}

/** How `snapshot` gives the conversation back: compacted for storage, or as it was sent. */
export interface SnapshotOptions {
  /**
   * The history as it was sent, pictures and reasoning included: for a session made again in this
   * run of the app (the model or a setting changed). Never stored as it is.
   */
  full?: boolean
  /**
   * While compacting (not `full`), what stands in the place of a picture: a reference to read it
   * back from later. Absent, a note that it is gone (`PICTURE_GONE`) is written.
   */
  picture?: (picture: Picture, part: Record<string, unknown>) => unknown
}

export interface Provider {
  /** Whether pictures attached to a message reach the model. */
  pictures: boolean
  /** `history` is a snapshot taken from a session of this same provider, to carry a conversation on. */
  createSession(setup: { system: string; tools: ToolSpec[]; history?: unknown }): ChatSession
  /** A message for the user explaining a failed request, or '' when they cancelled it. */
  describeError(error: unknown): string
}

const STATE = /<drawing_state>[\s\S]*?<\/drawing_state>/g
/** Longest text kept from one message when a conversation is stored. */
const KEEP = 4000

/**
 * Shortens a message for a stored conversation. Each request carries the whole drawing as it was
 * then, and tools return it again; neither is worth keeping, since the next request sends the
 * drawing as it is now.
 */
export function shorten(text: string): string {
  const slim = text.replace(STATE, '<drawing_state>(The drawing as it was then; left out.)</drawing_state>')
  return slim.length > KEEP ? `${slim.slice(0, KEEP)}… (shortened)` : slim
}

export const PICTURE_GONE = '(A picture was here; it is no longer available.)'
