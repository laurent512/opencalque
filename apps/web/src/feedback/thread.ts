/**
 * A report's thread as the person who sent it reads it in the app ("Your reports"), and the reply
 * they write there. The worker reads the issue and its comments on GitHub and hands them over in
 * this shape; the app draws the text with `blocks` and `inlines`, as elements, never as HTML.
 * Nothing here touches the DOM, so the worker imports it too.
 */

import { inert, LIMITS } from './report'

/** Who wrote an entry: the person (their report, their replies), the project, a report from the app that named the issue, anyone else on GitHub. */
export type Speaker = 'you' | 'team' | 'app' | 'someone'

export interface ThreadEntry {
  from: Speaker
  /** The GitHub account, for `someone`. */
  name?: string
  /** When it was written, as GitHub says (ISO 8601). */
  at: string
  /** Its Markdown, without what is written for maintainers (`readable`). */
  text: string
}

export interface Thread {
  number: number
  title: string
  state: 'open' | 'closed'
  /** The issue on GitHub. */
  url: string
  /** The report first, then every comment, oldest first. */
  entries: ThreadEntry[]
}

/** What lets a device answer the report it sent: 32 random bytes in hex. The worker keeps only its SHA-256. */
export const REPLY_KEY = /^[0-9a-f]{64}$/

/** The longest reply, as long as a report's description. */
export const REPLY_LIMIT = LIMITS.description

/** Comments the worker reads of one thread: GitHub's largest page. */
export const THREAD_COMMENTS = 100

/** Hidden in a reply the worker posted for the holder of the report's key, so that the app knows it as theirs. */
export const REPLY_MARK = '<!-- opencalque:reporter -->'
const REPLY_NOTE = '_Written in OpenCalque by the person who sent this report._'

/** A reply as posted on GitHub: inert like a report, what was attached (`attachedSection`), then a line saying who wrote it. */
export function replyBody(text: string, attached = ''): string {
  return [inert(text.trim()), attached, `${REPLY_NOTE}\n${REPLY_MARK}`].filter(Boolean).join('\n\n')
}

/** The roles GitHub gives the project's own people on its issues. */
const TEAM = new Set(['OWNER', 'MEMBER', 'COLLABORATOR'])

/** Who wrote a comment on a report from the app, whose author is the feedback App (`bot`). */
export function speakerOf(comment: { user?: { login: string } | null; author_association?: string; body?: string | null }, bot: string): { from: Speaker; name?: string } {
  const login = comment.user?.login ?? ''
  if (login === bot) return { from: comment.body?.includes(REPLY_MARK) ? 'you' : 'app' }
  if (TEAM.has(comment.author_association ?? '')) return { from: 'team' }
  return { from: 'someone', name: login || undefined }
}

/** An issue's or a comment's text as the person reads it: without the environment, the notes for maintainers and the hidden marks. */
export function readable(body: string | null | undefined): string {
  return (body ?? '')
    .replace(/<details>[^]*?<\/details>/g, '')
    .replace(/<!--[^]*?-->/g, '')
    // The pictures and recordings show for themselves.
    .replace(/^### Attached$/gm, '')
    .replace(/^_Sent from inside OpenCalque[^\n]*_$/gm, '')
    .replace(/^_Written in OpenCalque by the person[^\n]*_$/gm, '')
    .replace(/^_Sent from the app with this issue[^\n]*_$/gm, '')
    .replace(/@\u200b/g, '@')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
