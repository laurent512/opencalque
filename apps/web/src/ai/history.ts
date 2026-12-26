import type { Document, Node } from '@opencalque/core'
import { isExpert, type SpeakerId } from './experts'

/*
 * Who added what, read back from the drawing: approving a proposal writes `origin` on what it added
 * and changed (`review.ts`), and the history of the experts, Select › Added by and the card of the
 * panel's clock are worked out from it each time, never kept apart (spec §10.1).
 */

/** The speaker a mark of `origin` names: the Assistant, one of its experts, or none for an agent from outside (`by` is what it wrote of itself). */
export function speakerOfMark(by: string | undefined): SpeakerId | null {
  if (by === 'assistant') return 'assistant'
  const id = by?.startsWith('expert:') ? by.slice(7) : ''
  return isExpert(id) ? id : null
}

/** Whether a node was added by a speaker, as its `origin` says. */
export const addedBy = (node: Node, speaker: SpeakerId): boolean => speakerOfMark(node.origin?.added?.by) === speaker

/** What one approval added or changed: a proposal, by its title and when it was approved. */
export interface HistoryGroup {
  speaker: SpeakerId
  title: string
  at: string
  added: string[]
  changed: string[]
}

/** Most groups the history lists: the latest. */
const GROUPS_KEPT = 100

/** The proposals approved in the drawing, latest first, each with what it added and what it last changed. */
export function historyOf(doc: Document): HistoryGroup[] {
  const groups = new Map<string, HistoryGroup>()
  const put = (node: Node, which: 'added' | 'changed') => {
    const mark = node.origin?.[which]
    const speaker = speakerOfMark(mark?.by)
    if (!mark || !speaker) return
    const key = `${speaker}\n${mark.title ?? ''}\n${mark.at}`
    const group = groups.get(key) ?? { speaker, title: mark.title ?? '', at: mark.at, added: [], changed: [] }
    group[which].push(node.id)
    groups.set(key, group)
  }
  for (const node of Object.values(doc.nodes)) {
    if (!node.origin) continue
    put(node, 'added')
    put(node, 'changed')
  }
  return [...groups.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, GROUPS_KEPT)
}
