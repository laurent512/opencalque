import { childrenOf, newId, ordersAt } from './document'
import { dist, type Vec2 } from './geometry'
import { rectCorners } from './kinds'
import { removeOps, type NodeInput, type Op } from './ops'
import type { Document, Node, NodeOf } from './schema'
import { JOIN_TOLERANCE } from './walls/course'

/* Joining lines end to end into one, and taking a shape apart into its lines, as CAD programs join and explode. */

type Marker = NodeOf<'line'>['startMarker']

/** A run of straight stretches, from its start to its end, with the symbols at either end. */
interface Run {
  node: NodeOf<'line'> | NodeOf<'polyline'>
  points: Vec2[]
  start: Marker
  end: Marker
}

/** What can be joined to something else: a line, or a polyline that is neither closed nor curved. */
export const canJoin = (node: Node | undefined): boolean => node?.type === 'line' || (node?.type === 'polyline' && !node.closed && !node.smooth && node.points.length >= 2)

/** What can be taken apart into lines: a polyline or a polygon of straight stretches, a rectangle. */
export const canExplode = (node: Node | undefined): boolean => node?.type === 'rect' || (node?.type === 'polyline' && !node.smooth && node.points.length >= 2)

const runOf = (node: Node): Run | null => {
  if (!canJoin(node)) return null
  if (node.type === 'line') return { node, points: [node.a, node.b], start: node.startMarker, end: node.endMarker }
  const line = node as NodeOf<'polyline'>
  return { node: line, points: line.points, start: line.startMarker, end: line.endMarker }
}

const reversed = (run: Run): Run => ({ ...run, points: [...run.points].reverse(), start: run.end, end: run.start })
const meet = (p: Vec2, q: Vec2) => dist(p, q) <= JOIN_TOLERANCE

/**
 * The operations that join the lines and polylines among `ids` whose ends meet into one polyline
 * for each run they make, end to end, whatever way each was drawn; a run that comes back to where
 * it started is closed. Only things in the same group or page are joined. The first polyline of a
 * run becomes the whole of it, keeping its name and look; when the run has only lines, a polyline
 * takes the look of the lowest of them in the stacking order, and its place there. The ends of the run keep their symbols. `ids` gives what is joined
 * once done, null when nothing meets.
 */
export function joinOps(doc: Document, ids: readonly string[]): { ops: Op[]; ids: string[] } | null {
  const byParent = new Map<string | null, Run[]>()
  for (const id of new Set(ids)) {
    const node = doc.nodes[id]
    const run = node && runOf(node)
    if (run) byParent.set(node.parent, [...(byParent.get(node.parent) ?? []), run])
  }
  const ops: Op[] = []
  const made: string[] = []
  for (const [parent, pool] of byParent) {
    // A run starts from a polyline, which keeps its direction, else from the lowest in the stacking order.
    pool.sort((p, q) => Number(q.node.type === 'polyline') - Number(p.node.type === 'polyline') || (p.node.order < q.node.order ? -1 : p.node.order > q.node.order ? 1 : 0))
    while (pool.length > 0) {
      const runs = [pool.shift()!]
      let { points, start, end } = runs[0]
      // Takes on, at either end, the next run that meets it, until none does.
      for (let found = true; found; ) {
        found = false
        for (let i = 0; i < pool.length && !found; i++) {
          const candidate = pool[i]
          const first = points[0]
          const last = points[points.length - 1]
          const forwards = meet(last, candidate.points[0]) ? candidate : meet(last, candidate.points[candidate.points.length - 1]) ? reversed(candidate) : null
          const backwards = forwards ? null : meet(first, candidate.points[candidate.points.length - 1]) ? candidate : meet(first, candidate.points[0]) ? reversed(candidate) : null
          if (forwards) {
            points = [...points, ...forwards.points.slice(1)]
            end = forwards.end
          } else if (backwards) {
            points = [...backwards.points.slice(0, -1), ...points]
            start = backwards.start
          } else continue
          runs.push(candidate)
          pool.splice(i, 1)
          found = true
        }
      }
      if (runs.length < 2) continue
      // Back where it started: a polygon, its last point the first one again.
      const closed = points.length >= 4 && meet(points[0], points[points.length - 1])
      if (closed) [points, start, end] = [points.slice(0, -1), undefined, undefined]
      const kept = runs.find((run) => run.node.type === 'polyline')?.node
      if (kept) {
        ops.push({ op: 'update_node', id: kept.id, patch: { points, closed: closed || null, startMarker: start ?? null, endMarker: end ?? null } })
        made.push(kept.id)
      } else {
        // Only lines: a polyline in the place of the first, with its look.
        const first = runs[0].node as NodeOf<'line'>
        const { id: _, order: __, type: ___, a: ____, b: _____, startMarker: ______, endMarker: _______, ...look } = first
        const id = newId()
        const siblings = parent === null ? [] : childrenOf(doc, parent)
        const [order] = ordersAt(siblings, siblings.findIndex((node) => node.id === first.id) + 1, 1)
        const node = { ...look, id, type: 'polyline', order, points, ...(closed ? { closed: true } : {}), ...(start ? { startMarker: start } : {}), ...(end ? { endMarker: end } : {}) }
        ops.push({ op: 'add_node', node: node as NodeInput })
        made.push(id)
      }
      ops.push(...removeOps(doc, runs.filter((run) => run.node !== kept).map((run) => run.node.id)))
    }
  }
  return made.length > 0 ? { ops, ids: made } : null
}

/**
 * The operations that take the polylines, polygons and rectangles among `ids` apart into a line
 * for each of their stretches, in their place, each with the look of what it came from (and an open
 * polyline's symbols on the first and the last). Curves are left as they are. `ids` gives the lines
 * made, null when there was nothing to take apart.
 */
export function explodeOps(doc: Document, ids: readonly string[]): { ops: Op[]; ids: string[] } | null {
  const ops: Op[] = []
  const made: string[] = []
  for (const id of new Set(ids)) {
    const node = doc.nodes[id]
    if (!node || !canExplode(node) || node.parent === null) continue
    let corners: Vec2[]
    let closed: boolean
    let look: Record<string, unknown>
    let ends: { start?: Marker; end?: Marker } = {}
    if (node.type === 'rect') {
      corners = rectCorners(node)
      closed = true
      const { id: _, order: __, type: ___, x: ____, y: _____, width: ______, height: _______, rotation: ________, ...rest } = node
      look = rest
    } else {
      const line = node as NodeOf<'polyline'>
      corners = line.points
      closed = !!line.closed
      const { id: _, order: __, type: ___, points: ____, closed: _____, smooth: ______, startMarker, endMarker, ...rest } = line
      look = rest
      if (!closed) ends = { start: startMarker, end: endMarker }
    }
    const stretches = corners.flatMap((a, i): [Vec2, Vec2][] => {
      const b = i + 1 < corners.length ? corners[i + 1] : closed ? corners[0] : null
      return b && dist(a, b) > 1e-6 ? [[a, b]] : []
    })
    if (stretches.length === 0) continue
    const siblings = childrenOf(doc, node.parent)
    const keys = ordersAt(siblings, siblings.findIndex((sibling) => sibling.id === node.id) + 1, stretches.length)
    stretches.forEach(([a, b], i) => {
      const lineId = newId()
      const start = i === 0 ? ends.start : undefined
      const end = i === stretches.length - 1 ? ends.end : undefined
      ops.push({ op: 'add_node', node: { ...look, id: lineId, type: 'line', order: keys[i], a, b, ...(start ? { startMarker: start } : {}), ...(end ? { endMarker: end } : {}) } as NodeInput })
      made.push(lineId)
    })
    ops.push(...removeOps(doc, [node.id]))
  }
  return made.length > 0 ? { ops, ids: made } : null
}
