import { boundsOf, equalValues, nodePrimitives, pointInPolygon, problemsMadeBy, roomAt, rootOf, type Document, type DrawingProblem, type Node, type Op, type Origin, type Registry } from '@opencalque/core'
import type { Draft } from './draft'
import type { SpeakerId } from './experts'

/*
 * Proposals: what the assistant drafted for one request (`draft.ts`), kept in the conversation
 * until the person approves or declines it. Its states and what moves it from one to another,
 * worked out from the drawing alone: no store and no DOM, so that it is tested as `agent.ts` is.
 * The editor's side (approving, previewing, undoing) is `review.ts`.
 */

export type ProposalStatus =
  /** Waiting for the person: shown whole, with Preview, Approve, Decline and Adjust. */
  | 'proposed'
  /** Approved: one step of the undo history. */
  | 'applied'
  /** Declined by the person; it can be opened again. */
  | 'declined'
  /** What it changes was changed since in the drawing: approving it would undo that. */
  | 'stale'
  /** Approved, then undone (Ctrl+Z, or Undo on the card). */
  | 'undone'
  /** Could not be applied to the drawing as it is. */
  | 'failed'
  /** A later request of the conversation carried it on: the newer proposal holds all of it. */
  | 'replaced'

/** The collections of a drawing a proposal can change, each kept by id. */
const COLLECTIONS = ['nodes', 'layers', 'colors', 'materials', 'dimensionStyles', 'presets', 'networks'] as const
type Collection = (typeof COLLECTIONS)[number]
/** What a drawing says of itself, changed by `set_document`. */
const OWN = ['name', 'info', 'settings'] as const

/**
 * The value of each thing a proposal touches, by collection and id, null where it is not there
 * (added, or removed); `own` for what the drawing says of itself.
 */
export interface Snapshot {
  nodes?: Record<string, Node | null>
  layers?: Record<string, unknown>
  colors?: Record<string, unknown>
  materials?: Record<string, unknown>
  dimensionStyles?: Record<string, unknown>
  presets?: Record<string, unknown>
  networks?: Record<string, unknown>
  own?: { name?: unknown; info?: unknown; settings?: unknown }
}

/** What a proposal changed, from one drawing to the other: each thing touched, before and after. */
export interface Change {
  before: Snapshot
  after: Snapshot
}

export interface Proposal extends Change {
  id: string
  /** What it does, in a few words: the first sentence of the assistant's reply. */
  title: string
  status: ProposalStatus
  /** The operations of the draft, as applied there: what approving applies. Left out of old conversations to save room. */
  ops?: Op[]
  /** The page (or component) the changes are on, to show them there. */
  page: string
  /** The problems the changes make, that the drawing did not have (`problemsMadeBy`). */
  problems: DrawingProblem[]
  /** When it was proposed, in milliseconds since 1970. */
  made: number
  /** When it was approved: the moment `origin` records. */
  approved?: number
  /** What approving it did to the drawing, for Undo on the card: the follows and the rooms with it. */
  applied?: Change
  /** Why it could not be applied ('failed'). */
  reason?: string
  /** The proposal that holds it now ('replaced'). */
  replacedBy?: string
  /** The state the model was last told it is in (`proposalsNews` in `chat.ts`). */
  told?: ProposalStatus
  /** Who proposed it: an expert, or the Assistant when absent. */
  speaker?: SpeakerId
  /** What the speaker says it does, in at most two lines, and why: its words, never what the card counts. */
  summary?: string
  rationale?: string
  /** The consultation it was made in, if one. */
  within?: string
  /** Proposals it goes on from (it changes what they add): it can be approved only after them, and is declined with them. */
  dependsOn?: string[]
  /** What it adds and changes, room by room, worked out by the app (`roomsOf`). */
  rooms?: { name: string; ids: string[] }[]
  /** The needs of other trades it answers. */
  answers?: string[]
  /** Why the person declined it, if they said; told to the speaker with the next message. */
  declineReason?: string
  /** A programme of the client's adviser rather than a change of the drawing: its needs, one a line. */
  programme?: string[]
  /** Applied as it came, without the person's approval ('now'; 'auto' in conversations of the mode taken out). */
  auto?: 'auto' | 'now'
  /** The proposal in conflict with it that the person approved anyway: it is out of date while that one is applied. */
  overruledBy?: string
}

/** The most problems a card lists: past that, the Problems panel says the rest. */
const PROBLEMS_KEPT = 20

/**
 * What changed from `before` to `after`: each node, layer, colour, material, dimension style and
 * preset that is not the same object in both (a drawing is immutable, so what an edit left alone is
 * the very same object), and what the drawing says of itself. Once for each proposal, never at an
 * operation.
 */
export function changeBetween(before: Document, after: Document): Change {
  const was: Snapshot = {}
  const now: Snapshot = {}
  for (const collection of COLLECTIONS) {
    const a = (before[collection] ?? {}) as Record<string, unknown>
    const b = (after[collection] ?? {}) as Record<string, unknown>
    if (a === b) continue
    for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (a[id] === b[id]) continue
      ;((was[collection] ??= {}) as Record<string, unknown>)[id] = a[id] ?? null
      ;((now[collection] ??= {}) as Record<string, unknown>)[id] = b[id] ?? null
    }
  }
  for (const key of OWN) {
    if (before[key] === after[key]) continue
    ;(was.own ??= {})[key] = before[key] ?? null
    ;(now.own ??= {})[key] = after[key] ?? null
  }
  return { before: was, after: now }
}

/**
 * Changes made one after the other, as one: each thing touched as the first found it and as the
 * last left it; what came back as it was is left out. How a turn's cards are undone in one step.
 */
export function mergeChanges(changes: readonly Change[]): Change {
  const before: Snapshot = {}
  const after: Snapshot = {}
  for (const change of changes) {
    for (const { collection, id, value } of entriesOf(change.before)) {
      const was = (before[collection] ??= {}) as Record<string, unknown>
      if (!Object.hasOwn(was, id)) was[id] = value
    }
    for (const { collection, id, value } of entriesOf(change.after)) ((after[collection] ??= {}) as Record<string, unknown>)[id] = value
  }
  for (const { collection, id, value } of entriesOf(after)) {
    const was = before[collection] as Record<string, unknown>
    if (equalValues(value, was[id])) {
      delete was[id]
      delete (after[collection] as Record<string, unknown>)[id]
    }
  }
  return { before, after }
}

/** Each thing a snapshot holds, with its collection, id and value. */
function entriesOf(snapshot: Snapshot): { collection: Collection | 'own'; id: string; value: unknown }[] {
  const out: { collection: Collection | 'own'; id: string; value: unknown }[] = []
  for (const collection of COLLECTIONS) for (const [id, value] of Object.entries(snapshot[collection] ?? {})) out.push({ collection, id, value })
  for (const [id, value] of Object.entries(snapshot.own ?? {})) out.push({ collection: 'own', id, value })
  return out
}

/** The value a drawing holds now where a snapshot holds one. */
function valueIn(doc: Document, collection: Collection | 'own', id: string): unknown {
  if (collection === 'own') return (doc as unknown as Record<string, unknown>)[id] ?? null
  return ((doc[collection] ?? {}) as Record<string, unknown>)[id] ?? null
}

/** Whether `doc` holds what `snapshot` holds, thing by thing, by value. */
export function holds(doc: Document, snapshot: Snapshot): boolean {
  return entriesOf(snapshot).every(({ collection, id, value }) => equalValues(withoutOrigin(valueIn(doc, collection, id)), withoutOrigin(value)))
}

/**
 * A node as a proposal compares it: who added it (`origin`, written on approval) is not a change
 * of it, or a proposal that goes on from one approved before it would never fit.
 */
function withoutOrigin(value: unknown): unknown {
  if (!value || typeof value !== 'object' || !('origin' in value)) return value
  const { origin: _origin, ...rest } = value as Record<string, unknown>
  return rest
}

/** How many things a snapshot names. */
export const sizeOf = (snapshot: Snapshot): number => entriesOf(snapshot).length

/** The first sentence of a reply, without its Markdown, as the title of a card; `fallback` when it has none. */
export function titleFrom(reply: string, fallback: string): string {
  const plain = reply
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>|]/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  const sentence = /^(.+?[.!?。！？])(\s|$)/.exec(plain)?.[1] ?? plain
  const cut = sentence.length > 90 ? `${sentence.slice(0, 89).trimEnd()}…` : sentence
  return cut || fallback
}

/** The page or component most of what a draft changed is on. */
function pageOf(change: Change, base: Document, doc: Document, fallback: string): string {
  const counts = new Map<string, number>()
  for (const id of Object.keys(change.after.nodes ?? {})) {
    const node = doc.nodes[id] ?? base.nodes[id]
    const root = node && (node.parent === null ? node : rootOf(node === doc.nodes[id] ? doc : base, node.parent))
    // A level is on its page.
    const page = root ? (root.type === 'level' && root.parent ? root.parent : root.id) : null
    if (page) counts.set(page, (counts.get(page) ?? 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback
}

/** A proposal of what `draft` changed, or null when it changed nothing. */
export function proposalOf(draft: Draft, setup: { id: string; title: string; page: string; registry: Registry; made: number }): Proposal | null {
  if (draft.ops.length === 0) return null
  const change = changeBetween(draft.base, draft.doc)
  if (sizeOf(change.after) === 0) return null
  const problems = problemsMadeBy(draft.base, draft.doc, setup.registry).slice(0, PROBLEMS_KEPT)
  const { added, changed } = nodesOf(change)
  const rooms = roomsOf(draft.doc, [...added, ...changed.map((c) => c.after)].filter((n) => n.type !== 'room' && n.type !== 'wall').map((n) => n.id), setup.registry)
  return { id: setup.id, title: setup.title, status: 'proposed', ops: draft.ops, page: pageOf(change, draft.base, draft.doc, setup.page), problems, made: setup.made, ...(rooms.length > 0 ? { rooms } : {}), ...change }
}

/** Most rooms a card sums up, and most things it looks for rooms of. */
const ROOMS_KEPT = 30
const ROOMED = 400

/**
 * The things among `ids` that stand in each named room of the drawing, by the middle of what they
 * draw: the summary of a card room by room. Rooms are the spaces the walls leave (`roomAt`), each
 * named by the room node in it.
 */
export function roomsOf(doc: Document, ids: string[], registry: Registry): { name: string; ids: string[] }[] {
  if (ids.length === 0) return []
  const parents = new Set(ids.slice(0, ROOMED).map((id) => doc.nodes[id]?.parent).filter((p): p is string => !!p))
  const named = Object.values(doc.nodes).filter((n): n is Extract<Node, { type: 'room' }> => n.type === 'room' && n.parent !== null && parents.has(n.parent))
  if (named.length === 0) return []
  const outlines = named.slice(0, ROOMS_KEPT).flatMap((room) => {
    const region = roomAt(doc, room.parent, { x: room.x, y: room.y })
    return region ? [{ name: room.name || '', outline: region.outline }] : []
  })
  const found = new Map<string, string[]>()
  for (const id of ids.slice(0, ROOMED)) {
    const node = doc.nodes[id]
    if (!node) continue
    let box
    try {
      box = boundsOf(nodePrimitives(node, { doc, registry, depth: 0 }))
    } catch {
      continue
    }
    if (!box) continue
    const middle = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 }
    const room = outlines.find((o) => o.name && pointInPolygon(middle, o.outline))
    if (room) found.set(room.name, [...(found.get(room.name) ?? []), id])
  }
  return [...found].map(([name, ids]) => ({ name, ids }))
}

/** Whether a proposal waiting for the person can still be applied as it was seen: what it changes is as it found it. */
export const stillFits = (proposal: Proposal, doc: Document): boolean => holds(doc, proposal.before)

/** The nodes a proposal adds, changes (as they will be) and removes (as they are). */
export function nodesOf(change: Change): { added: Node[]; changed: { before: Node; after: Node }[]; removed: Node[] } {
  const added: Node[] = []
  const changed: { before: Node; after: Node }[] = []
  const removed: Node[] = []
  for (const [id, after] of Object.entries(change.after.nodes ?? {})) {
    const before = change.before.nodes?.[id] ?? null
    if (after && !before) added.push(after)
    else if (after && before) changed.push({ before, after })
    else if (before) removed.push(before)
  }
  return { added, changed, removed }
}

/**
 * Whether anything but nodes changes: a layer, a material, a colour, what the drawing says of
 * itself. Counted apart in the summary.
 */
export function otherChanges(change: Change): number {
  return sizeOf({ ...change.after, nodes: undefined })
}

/**
 * The operations that write who proposed what (`origin`) on what approving `change` added and
 * changed. The rooms and the doors that followed a wall count too: they came with it.
 */
export function originOps(change: Change, mark: { by: string; at: string; title: string }): Op[] {
  const ops: Op[] = []
  for (const [id, after] of Object.entries(change.after.nodes ?? {})) {
    if (!after) continue
    const before = change.before.nodes?.[id] ?? null
    const origin: Origin = before ? { ...after.origin, changed: mark } : { added: mark }
    ops.push({ op: 'update_node', id, patch: { origin } })
  }
  return ops
}

/** Ids of the nodes of `ids` whose parent is not among them: the outermost. */
function outermost(nodes: Node[]): Node[] {
  const ids = new Set(nodes.map((node) => node.id))
  return nodes.filter((node) => node.parent === null || !ids.has(node.parent))
}

/** `nodes`, each after its parent when its parent is among them. */
function parentsFirst(nodes: Node[]): Node[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const out: Node[] = []
  const done = new Set<string>()
  const visit = (node: Node, depth = 0) => {
    if (done.has(node.id) || depth > nodes.length) return
    const parent = node.parent === null ? undefined : byId.get(node.parent)
    if (parent) visit(parent, depth + 1)
    done.add(node.id)
    out.push(node)
  }
  for (const node of nodes) visit(node)
  // Links and tags join what is there: after the rest.
  return [...out.filter((n) => n.type !== 'link' && !(n.type === 'instance' && n.of !== undefined)), ...out.filter((n) => n.type === 'link' || (n.type === 'instance' && n.of !== undefined))]
}

/** A patch that turns `from` into `to`: every property of either, null where `to` has none. */
function patchFrom(from: Record<string, unknown>, to: Record<string, unknown>, fixed: string[] = []): Record<string, unknown> {
  const patch: Record<string, unknown> = {}
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    if (fixed.includes(key) || equalValues(from[key], to[key])) continue
    patch[key] = to[key] ?? null
  }
  return patch
}

const ADD = { layers: 'add_layer', colors: 'add_color', materials: 'add_material', dimensionStyles: 'add_dimension_style', presets: 'add_preset', networks: 'add_network' } as const
const UPDATE = { layers: 'update_layer', colors: 'update_color', materials: 'update_material', dimensionStyles: 'update_dimension_style', presets: 'update_preset', networks: 'update_network' } as const
const REMOVE = { layers: 'remove_layer', colors: 'remove_color', materials: 'remove_material', dimensionStyles: 'remove_dimension_style', presets: 'remove_preset', networks: 'remove_network' } as const
const FIELD = { layers: 'layer', colors: 'color', materials: 'material', dimensionStyles: 'dimensionStyle', presets: 'preset', networks: 'network' } as const

/**
 * The operations that take `change` back out of `doc`, as a step of its own: what it added
 * removed, what it changed and removed put back as it was. Null when `doc` no longer holds what it
 * made, since then putting things back would undo what was done since.
 */
export function undoOps(change: Change, doc: Document): Op[] | null {
  if (!holds(doc, change.after)) return null
  const ops: Op[] = []
  // Layers, materials and the rest first, so that the nodes put back find theirs.
  for (const collection of COLLECTIONS) {
    if (collection === 'nodes') continue
    for (const [id, after] of Object.entries(change.after[collection] ?? {})) {
      const before = change.before[collection]?.[id] ?? null
      if (before && !after) ops.push({ op: ADD[collection], [FIELD[collection]]: before } as unknown as Op)
      else if (before && after) ops.push({ op: UPDATE[collection], id, patch: patchFrom(after as Record<string, unknown>, before as Record<string, unknown>, ['id']) } as Op)
    }
  }
  const { added, changed, removed } = nodesOf(change)
  for (const node of parentsFirst(removed)) ops.push({ op: 'add_node', node: node as never })
  for (const { before, after } of changed) {
    const patch = patchFrom(after as unknown as Record<string, unknown>, before as unknown as Record<string, unknown>, ['id', 'type'])
    if (Object.keys(patch).length > 0) ops.push({ op: 'update_node', id: before.id, patch })
  }
  // Links and tags first: removing what they join takes them along.
  const joins = (node: Node) => node.type === 'link' || (node.type === 'instance' && node.of !== undefined)
  const out = outermost(added)
  for (const node of [...out.filter(joins), ...out.filter((node) => !joins(node))]) ops.push({ op: 'remove_node', id: node.id })
  for (const collection of COLLECTIONS) {
    if (collection === 'nodes') continue
    for (const [id, after] of Object.entries(change.after[collection] ?? {})) {
      const before = change.before[collection]?.[id] ?? null
      if (after && !before) ops.push({ op: REMOVE[collection], id } as Op)
    }
  }
  if (change.before.own) {
    const own = change.before.own as { name?: string; info?: Record<string, string>; settings?: Record<string, unknown> }
    const now = change.after.own as typeof own
    const info = 'info' in own ? patchFrom(now.info ?? {}, own.info ?? {}) : undefined
    const settings = 'settings' in own ? patchFrom(now.settings ?? {}, own.settings ?? {}) : undefined
    ops.push({ op: 'set_document', ...('name' in own && typeof own.name === 'string' ? { name: own.name } : {}), ...(info ? { info: info as Record<string, string | null> } : {}), ...(settings ? { settings: settings as never } : {}) })
  }
  return ops
}

/**
 * The operations that take every `origin` out of the drawing: who proposed what, for someone who
 * wants to hand a file over without it. One pass over the nodes, outside any operation.
 */
export function clearOriginOps(doc: Document): Op[] {
  return Object.values(doc.nodes).flatMap((node): Op[] => (node.origin ? [{ op: 'update_node', id: node.id, patch: { origin: null } }] : []))
}

/**
 * What the conversation keeps of a proposal decided long ago: the card stays readable, but what it
 * would apply and put back is given up, to save room ('declined', 'replaced', and those applied).
 */
export function slimmed(proposal: Proposal): Proposal {
  if (proposal.status === 'proposed' || proposal.status === 'stale') return proposal
  const summary = (change: Change): Change => {
    const { added, changed, removed } = nodesOf(change)
    // The nodes themselves are kept as their type and kind, which is all the card shows.
    const slim = (node: Node | null) => (node ? ({ id: node.id, type: node.type, parent: node.parent, ...(node.type === 'parametric' ? { kind: node.kind } : {}), ...(node.type === 'instance' ? { component: node.component } : {}), ...(node.name ? { name: node.name } : {}) } as unknown as Node) : null)
    const nodes = (list: Node[], side: 'before' | 'after') => Object.fromEntries(list.map((node) => [node.id, side === 'before' ? slim(node) : null]))
    return {
      before: { nodes: { ...nodes(removed, 'before'), ...Object.fromEntries(changed.map(({ before }) => [before.id, slim(before)])), ...Object.fromEntries(added.map((node) => [node.id, null])) } },
      after: { nodes: { ...nodes(removed, 'after'), ...Object.fromEntries(changed.map(({ after }) => [after.id, slim(after)])), ...Object.fromEntries(added.map((node) => [node.id, slim(node)])) } },
    }
  }
  return { ...proposal, ops: undefined, applied: undefined, ...summary(proposal) }
}

/**
 * The sheet a proposal makes to hand a craftsman (`make_trade_sheet`): the page it adds, named after
 * the trade, and the papers on it. Null for any other proposal.
 */
export function sheetOf(proposal: Pick<Proposal, 'before' | 'after'>): { page: string; name: string; papers: string[] } | null {
  const added = Object.entries(proposal.after.nodes ?? {}).flatMap(([id, node]) => (node && !proposal.before.nodes?.[id] ? [node] : []))
  const page = added.find((node) => node.type === 'page')
  if (!page) return null
  const papers = added.filter((node) => node.type === 'paper' && node.parent === page.id).map((node) => node.id)
  return papers.length > 0 ? { page: page.id, name: page.name ?? '', papers } : null
}
