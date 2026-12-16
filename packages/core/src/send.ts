import { childrenOf, isGroupLike, leavesOf, ordersAt, rootOf } from './document'
import { lookedAt, looksAtPlan } from './elevation'
import { linksAt } from './networks'
import { applyOps, OpError, type Op } from './ops'
import type { Document, Node } from './schema'
import { tagsOf } from './tags'

/** What a link or a tag is of, which it goes with: its two ends, its object. Null for anything else. */
const endsOf = (node: Node | undefined): string[] | null => (node?.type === 'link' ? [node.from, node.to] : node?.type === 'instance' && node.of !== undefined ? [node.of] : null)

/**
 * Moves nodes of one parent to another plan (`to`: a page, or a level of one), at the same place
 * and on top of what is there: their parent changes, their ids stay, so that what points at them
 * by id (a tag, a link, a table, a mosaic) still does. Their tags and the links between two of them
 * come along, wherever they are on the page; a link or a tag picked without what it is of stays with
 * it, and a link left with one end on each side is removed, as it means nothing on either page. A
 * view moved alone keeps looking at the plan it looked at (`page`); moved with walls of that plan,
 * it looks at them where they go. Returns the new document, its operations and the ids moved.
 */
export function sendToPlanOps(doc: Document, ids: readonly string[], to: string): { doc: Document; ops: Op[]; ids: string[] } {
  const target = doc.nodes[to]
  if (target?.type !== 'page' && target?.type !== 'level') throw new OpError(`"${to}" is not a page or a level`)
  const first = doc.nodes[ids[0]]
  if (!first || first.parent === null) throw new OpError('Nothing to send')
  const from = first.parent
  const leaves = (node: Node): Node[] => (isGroupLike(node) ? leavesOf(doc, node.id) : [node])
  const picked = childrenOf(doc, from).filter((n) => ids.includes(n.id))
  const ends = new Set(picked.flatMap((n) => leaves(n).map((leaf) => leaf.id)))
  // What is of something moved and is not moved itself: its tags, the links between two of them.
  const inside = new Set(ends)
  const joining = linksAt(doc, ends).filter((link) => !inside.has(link.id) && ends.has(link.from) && ends.has(link.to))
  const tags = [...ends].flatMap((id) => tagsOf(doc, id)).filter((tag) => !inside.has(tag.id))
  // Objects first: a tag or a link is checked against where what it is of already is.
  const objects = picked.filter((n) => !endsOf(n)?.length)
  const along = [...picked.filter((n) => endsOf(n)?.every((end) => ends.has(end))), ...joining, ...tags]
  const moved = [...objects, ...along.filter((n, i) => along.findIndex((other) => other.id === n.id) === i)]
  if (moved.length === 0) return { doc, ops: [], ids: [] }

  const all = new Set(moved.flatMap((n) => leaves(n).map((leaf) => leaf.id)))
  // A link from something moved to something left, or a tag in a group moved of what is left: removed, as deleting either end would.
  const cut = [...linksAt(doc, all).filter((link) => all.has(link.from) !== all.has(link.to)), ...[...all].flatMap((id) => (doc.nodes[id]?.type === 'instance' && endsOf(doc.nodes[id])?.some((end) => !all.has(end)) ? [doc.nodes[id]] : []))]
  const orders = ordersAt(childrenOf(doc, to), childrenOf(doc, to).length, moved.length)
  const plan = rootOf(doc, from)?.id ?? from
  const withWalls = [...all].some((id) => doc.nodes[id]?.type === 'wall')
  const ops: Op[] = [...cut.map((link): Op => ({ op: 'remove_node', id: link.id })), ...moved.map((n, i): Op => ({ op: 'update_node', id: n.id, patch: { parent: to, order: orders[i] } }))]
  // Each view, wherever it is in what moves, says the plan it looks at, unless it is the one it lands on.
  for (const id of all) {
    const view = doc.nodes[id]
    if (!looksAtPlan(view)) continue
    const looked = withWalls && lookedAt(doc, view) === plan ? to : lookedAt(doc, view)
    const page = looked === to ? null : looked
    if ((view.page ?? null) !== page) ops.push({ op: 'update_node', id, patch: { page } })
  }
  return { doc: applyOps(doc, ops), ops, ids: moved.filter((n) => n.parent === from).map((n) => n.id) }
}
