import { dist, isLocked, type Document, type NodeOf, type Vec2 } from '@opencalque/core'
import { t } from '../../i18n'
import { preview } from '../../store'
import { formatLength } from '../../units'
import { heldAxis, lineEnd, snap } from '../aim'
import type { Move } from '../runtime'
import { get } from '../runtime'

/*
 * The grip in the middle of each straight edge of the one selected polyline or polygon: dragged,
 * the edge moves as it is, both of its corners by the same amount, and the edges either side
 * stretch or turn to follow, their far ends staying where they are.
 */

/** A grip in the middle of an edge: the edge from point `index` to the next, where its middle is, and which way it runs. */
export interface EdgeGrip {
  index: number
  at: Vec2
  angle: number
}

/** How long an edge must be on screen, in pixels, to have a grip in its middle: shorter, it would lie on its corners' grips. */
const EDGE_MIN = 28

/** The grips in the middle of the straight edges of the one polyline selected, not of a curve, nor of one locked. */
export function edgeGripsOf(doc: Document, selection: string[], zoom: number): EdgeGrip[] {
  const node = selection.length === 1 ? doc.nodes[selection[0]] : undefined
  if (node?.type !== 'polyline' || node.smooth || isLocked(doc, node)) return []
  const { points } = node
  const count = node.closed ? points.length : points.length - 1
  const grips: EdgeGrip[] = []
  for (let i = 0; i < count; i++) {
    const [a, b] = [points[i], points[(i + 1) % points.length]]
    if (dist(a, b) * zoom < EDGE_MIN) continue
    grips.push({ index: i, at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, angle: Math.atan2(b.y - a.y, b.x - a.x) })
  }
  return grips
}

/** The edge whose middle grip is under a point of the canvas, by the index of its first point, or -1. */
export function edgeGripAt(at: Vec2): number {
  const { doc, selection, view, tool } = get()
  if (tool !== 'select') return -1
  const grip = edgeGripsOf(doc, selection, view.zoom).find((g) => dist({ x: g.at.x * view.zoom + view.x, y: g.at.y * view.zoom + view.y }, at) < 7)
  return grip ? grip.index : -1
}

/** The two points of the edge from point `index`, moved by `d`. */
export function edgeMoved(node: NodeOf<'polyline'>, index: number, d: Vec2): Vec2[] {
  const next = (index + 1) % node.points.length
  const round = (n: number) => Math.round(n * 1000) / 1000
  return node.points.map((p, i) => (i === index || i === next ? { x: round(p.x + d.x), y: round(p.y + d.y) } : p))
}

/**
 * The edge follows the pointer from where it was taken: the middle of the edge goes where the
 * pointer snaps (Shift, an arrow key or Ortho holding it level or upright), as a point would.
 */
export const edgeMove: Move<'edge'> = (c, g, e, _at, world, out) => {
  const node = g.node
  const [a, b] = [node.points[g.index], node.points[(g.index + 1) % node.points.length]]
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  // Where the middle would go for the pointer where it is, keeping how far from it the edge was taken.
  const aimed = { x: middle.x + world.x - g.start.x, y: middle.y + world.y - g.start.y }
  const target = heldAxis(middle, aimed) ? lineEnd(c, aimed, e, [node.id], middle) : snap(c, aimed, e, [node.id])
  const d = { x: target.p.x - middle.x, y: target.p.y - middle.y }
  out.marker = target.marker
  out.link = target.link
  const lock = heldAxis(middle, aimed)
  if (lock) out.guide = { at: middle, angle: lock === 'x' ? 0 : Math.PI / 2 }
  out.status = t('Move by {distance}', { distance: formatLength(Math.hypot(d.x, d.y)) })
  out.previewed = preview([{ op: 'update_node', id: node.id, patch: { points: edgeMoved(node, g.index, d) } }])
}
