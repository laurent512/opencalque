import { applyOps, footprint, objectHeights, problemsMadeBy, type Document, type DrawingProblem, type Node, type Registry, type Vec2 } from '@opencalque/core'
import { nodesOf, type Proposal } from './proposals'

/*
 * Conflicts between the proposals waiting for the person (§11 of the spec), found by the app, never
 * asked of a model: two cards that touch the same objects, two that put things in the same place,
 * and two that each are right but together make a problem of the drawing. No store and no DOM, as
 * `proposals.ts`; the editor keeps what is found with the cards (`review.ts`).
 */

export interface Conflict {
  /** The other proposal. */
  with: string
  /** 'same': both change these objects; 'place': what they put stands in the same place; 'problems': together they make problems neither makes alone. */
  kind: 'same' | 'place' | 'problems'
  /** The objects concerned: those both change, or those that stand in each other's way. */
  ids: string[]
  /** What they make together, for 'problems'. */
  problems?: DrawingProblem[]
}

/** Least overlap of two footprints, in mm², that counts: a unit set against a radiator touches it, it does not stand in it. */
const LEAST_OVERLAP = 20_000
/** Most pairs of objects compared for one pair of cards, and most pairs of cards: values a model drives. */
const MOST_OBJECT_PAIRS = 4000
const MOST_CARD_PAIRS = 28

/** Whether a proposal waits for the person with something to apply: what conflicts are looked for among. */
const open = (p: Proposal) => p.status === 'proposed' && !!p.ops && !p.programme

/** The existing nodes a proposal changes or removes. */
function touched(p: Proposal): Set<string> {
  return new Set(
    Object.entries(p.before.nodes ?? {})
      .filter(([, before]) => before !== null)
      .map(([id]) => id),
  )
}

/** What a proposal puts somewhere: the objects it adds, and those it moves or reshapes, as they will be. */
function placed(p: Proposal): Node[] {
  const { added, changed } = nodesOf(p)
  return [...added, ...changed.map((c) => c.after)].filter((n) => n.type === 'parametric' || n.type === 'instance')
}

/** The area two convex outlines share (Sutherland-Hodgman, one clipped by the other). */
export function sharedArea(a: Vec2[], b: Vec2[]): number {
  if (a.length < 3 || b.length < 3) return 0
  const orient = (poly: Vec2[]) => {
    let s = 0
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]
      const q = poly[(i + 1) % poly.length]
      s += p.x * q.y - q.x * p.y
    }
    return s
  }
  const clipper = orient(b) < 0 ? [...b].reverse() : b
  let out = orient(a) < 0 ? [...a].reverse() : a
  for (let i = 0; i < clipper.length && out.length > 0; i++) {
    const c1 = clipper[i]
    const c2 = clipper[(i + 1) % clipper.length]
    const inside = (p: Vec2) => (c2.x - c1.x) * (p.y - c1.y) - (c2.y - c1.y) * (p.x - c1.x) >= 0
    const cut = (p: Vec2, q: Vec2): Vec2 => {
      const a1 = c2.y - c1.y
      const b1 = c1.x - c2.x
      const d = a1 * (q.x - p.x) + b1 * (q.y - p.y)
      const k = d === 0 ? 0 : (a1 * (c1.x - p.x) + b1 * (c1.y - p.y)) / d
      return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k }
    }
    const input = out
    out = []
    for (let j = 0; j < input.length; j++) {
      const p = input[j]
      const q = input[(j + 1) % input.length]
      if (inside(q)) {
        if (!inside(p)) out.push(cut(p, q))
        out.push(q)
      } else if (inside(p)) out.push(cut(p, q))
    }
  }
  return out.length < 3 ? 0 : Math.abs(orient(out)) / 2
}

/** How high an object stands, from its underside to its top; null for what is flat (a rug), which is in nobody's way. */
function heights(doc: Document, node: Node, registry: Registry): [number, number] | null {
  return node.type === 'parametric' || node.type === 'instance' ? objectHeights(doc, node, registry) : null
}

/** The objects of `a` and of `b` that stand in each other's way: their footprints overlap, at heights that overlap. */
function inTheWay(a: Proposal, b: Proposal, docA: Document, docB: Document, registry: Registry): string[] {
  const mine = placed(a)
  const theirs = placed(b)
  if (mine.length === 0 || theirs.length === 0 || mine.length * theirs.length > MOST_OBJECT_PAIRS) return []
  const shape = (doc: Document, node: Node) => {
    try {
      return { outline: footprint(doc, node, registry), heights: heights(doc, node, registry) }
    } catch {
      return { outline: [] as Vec2[], heights: null }
    }
  }
  const others = theirs.filter((n) => !mine.some((m) => m.id === n.id)).map((n) => ({ node: n, ...shape(docB, n) }))
  const found = new Set<string>()
  for (const node of mine) {
    const own = shape(docA, node)
    if (own.outline.length < 3 || !own.heights) continue
    for (const other of others) {
      if (other.outline.length < 3 || !other.heights) continue
      if (own.heights[1] <= other.heights[0] || other.heights[1] <= own.heights[0]) continue
      if (node.parent !== other.node.parent) continue
      if (sharedArea(own.outline, other.outline) < LEAST_OVERLAP) continue
      found.add(node.id)
      found.add(other.node.id)
    }
  }
  return [...found]
}

const problemKey = (p: DrawingProblem) => `${p.kind}:${p.nodes.join(',')}`

/** The conflict between two proposals waiting, if they have one: the first of same objects, same place, problems together. */
export function conflictBetween(a: Proposal, b: Proposal, doc: Document, registry: Registry): Conflict | null {
  if (!a.ops || !b.ops) return null
  // One goes on from the other: it is meant to change what that one adds.
  if (a.dependsOn?.includes(b.id) || b.dependsOn?.includes(a.id)) return null
  const mine = touched(a)
  const same = [...touched(b)].filter((id) => mine.has(id))
  if (same.length > 0) return { with: b.id, kind: 'same', ids: same }
  let withA: Document
  let withB: Document
  let both: Document
  try {
    withA = applyOps(doc, a.ops)
    withB = applyOps(doc, b.ops)
  } catch {
    return null
  }
  try {
    both = applyOps(withA, b.ops)
  } catch {
    // Each applies alone, not one after the other: they cannot both be.
    return { with: b.id, kind: 'same', ids: [] }
  }
  const place = inTheWay(a, b, withA, withB, registry)
  if (place.length > 0) return { with: b.id, kind: 'place', ids: place }
  const alone = new Set([...problemsMadeBy(doc, withA, registry), ...problemsMadeBy(doc, withB, registry)].map(problemKey))
  const together = problemsMadeBy(doc, both, registry).filter((p) => !alone.has(problemKey(p)))
  return together.length > 0 ? { with: b.id, kind: 'problems', ids: [...new Set(together.flatMap((p) => p.nodes))], problems: together.slice(0, 5) } : null
}

/**
 * The conflicts among the proposals waiting for the person, each told on both cards, against the
 * drawing as it is now. Proposals on different pages never conflict.
 */
export function conflictsAmong(proposals: Proposal[], doc: Document, registry: Registry): Record<string, Conflict[]> {
  const waiting = proposals.filter(open).sort((x, y) => x.made - y.made)
  const found: Record<string, Conflict[]> = {}
  let pairs = 0
  for (let i = 0; i < waiting.length; i++) {
    for (let j = i + 1; j < waiting.length; j++) {
      const a = waiting[i]
      const b = waiting[j]
      if (a.page !== b.page) continue
      if (++pairs > MOST_CARD_PAIRS) return found
      const conflict = conflictBetween(a, b, doc, registry)
      if (!conflict) continue
      ;(found[a.id] ??= []).push(conflict)
      ;(found[b.id] ??= []).push({ ...conflict, with: a.id })
    }
  }
  return found
}
