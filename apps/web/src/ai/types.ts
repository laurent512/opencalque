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
  /** 'done': nothing more to run. 'refused': the model declined. 'truncated': it ran out of output before finishing. */
  stop: 'done' | 'tools' | 'refused' | 'truncated'
  /** With 'truncated': the model spent the whole output on its thinking and wrote no reply or call. */
  truncatedByThinking?: boolean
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
   * `createSession` later. It is made small enough to store: old copies of the drawing are left
   * out, and so is the data of pictures: one the person attached is named by its key
   * (`pictureRef`), kept apart by the app (`kept.ts`) and put back by `createSession`'s `pictures`;
   * one a tool returned, a view of the drawing as it was then, becomes a note (`PICTURE_GONE`).
   */
  snapshot(): unknown
}

export interface Provider {
  /** Whether pictures attached to a message reach the model. */
  pictures: boolean
  /** `history` is a snapshot taken from a session of this same provider, to carry a conversation on. */
  createSession(setup: { system: string; tools: ToolSpec[]; history?: unknown; pictures?: PictureLookup }): ChatSession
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

/** Finds a picture a stored conversation names by its key; undefined when it is no longer kept. */
export type PictureLookup = (key: string) => Picture | undefined

/** What a stored conversation holds in place of a picture's data: this, then its key. */
const REF = 'opencalque-picture:'
const REFERENCE = /opencalque-picture:([a-z0-9]+)/g

/** A short fingerprint of a picture's data, the same each time: the key it is kept under. */
export function pictureKey(picture: Picture): string {
  const { data } = picture
  // cyrb53: two 32-bit hashes, fast over a megabyte of text.
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < data.length; i++) {
    const c = data.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return `${(h2 >>> 0).toString(36)}${(h1 >>> 0).toString(36)}${data.length.toString(36)}`
}

/** What a stored conversation holds in place of a picture's data. */
export const pictureRef = (picture: Picture) => `${REF}${pictureKey(picture)}`

/** The key a stored picture's data names, or null when it is the data itself. */
export const refKey = (data: string): string | null => (data.startsWith(REF) ? data.slice(REF.length) : null)

/** The keys of the pictures a stored conversation names, wherever they are in it. */
export function pictureKeys(history: unknown): string[] {
  if (history === undefined) return []
  return [...new Set([...JSON.stringify(history).matchAll(REFERENCE)].map((m) => m[1]))]
}
