import ClipperLib from 'clipper-lib'
import { curveOf, dist, type Vec2 } from './geometry'
import { canJoin, joinOps } from './join'
import { arcOf, rectCorners } from './kinds'
import { applyOps } from './ops'
import { span } from './perf'
import type { Document, Node } from './schema'
import { JOIN_TOLERANCE } from './walls/course'

/*
 * The area a drawn shape encloses, as CAD programs measure it from an outline: a rectangle, a
 * polygon (a closed polyline, curved or not), a circle or an ellipse; and lines or polylines that
 * meet end to end all round, as they would close once joined (`joinOps`). It is the shape's own
 * outline, before its modifiers. Rooms are not measured here: theirs is the space their walls
 * leave (`roomAt`).
 */

/** In square millimetres, and millimetres round it. */
export interface Measure {
  area: number
  perimeter: number
}

/** Clipper works in whole numbers: hundredths of a millimetre. */
const SCALE = 100

const loop = (points: Vec2[]): number => points.reduce((total, p, i) => total + dist(p, points[(i + 1) % points.length]), 0)

/** The area inside a ring of points, all of what it covers counted once, where it crosses itself as well (a bow tie is both its halves). */
function ringArea(points: Vec2[]): number {
  const path = points.map((p) => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }))
  return ClipperLib.Clipper.SimplifyPolygon(path, ClipperLib.PolyFillType.pftNonZero).reduce((total, part) => total + Math.abs(ClipperLib.Clipper.Area(part)), 0) / (SCALE * SCALE)
}

/** The ring a polyline closes: when closed, or when drawn back to its first point. */
function ringOf(node: Node): Vec2[] | null {
  if (node.type !== 'polyline') return null
  const back = !node.closed && node.points.length >= 4 && dist(node.points[0], node.points[node.points.length - 1]) <= JOIN_TOLERANCE
  if (!node.closed && !back) return null
  const points = back ? node.points.slice(0, -1) : node.points
  return points.length >= 3 ? curveOf(points, true, node.smooth) : null
}

/** What one shape encloses; null for one that encloses nothing (a line, an open polyline, an arc, anything else). */
export function shapeMeasure(node: Node): Measure | null {
  switch (node.type) {
    case 'rect':
      return { area: node.width * node.height, perimeter: loop(rectCorners(node)) }
    case 'ellipse': {
      if (arcOf(node)) return null
      // Ramanujan's second approximation, exact for a circle.
      const [a, b] = [node.rx, node.ry]
      const h = a + b > 0 ? ((a - b) / (a + b)) ** 2 : 0
      return { area: Math.PI * a * b, perimeter: Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h))) }
    }
    case 'polyline': {
      const ring = ringOf(node)
      return ring && { area: ringArea(ring), perimeter: loop(ring) }
    }
    case 'slab':
      return { area: ringArea(node.points), perimeter: loop(node.points) }
    default:
      return null
  }
}

/**
 * How many lines and open polylines are joined, at most, to measure what they close: joining
 * looks for each end among all the others, and a DXF imported, selected whole, has thousands.
 */
export const MAX_JOINED = 500

/**
 * What the shapes among `ids` enclose together, each counted on its own, with the lines and open
 * polylines among them that meet end to end taken as the shapes they would make joined (`joinOps`),
 * when there are no more than `MAX_JOINED` of them. `shapes` is how many enclosed something; null
 * when none does.
 */
export function enclosedMeasure(doc: Document, ids: readonly string[]): (Measure & { shapes: number }) | null {
  return span('area of shapes', () => measured(doc, ids))
}

function measured(doc: Document, ids: readonly string[]): (Measure & { shapes: number }) | null {
  const open = ids.filter((id) => canJoin(doc.nodes[id])).length
  const joined = open >= 2 && open <= MAX_JOINED ? joinOps(doc, ids) : null
  let after = doc
  let measured = ids
  if (joined) {
    try {
      after = applyOps(doc, joined.ops)
      measured = [...ids.filter((id) => after.nodes[id]), ...joined.ids]
    } catch {
      // Measured as they are, not joined.
    }
  }
  const total = { area: 0, perimeter: 0, shapes: 0 }
  for (const id of new Set(measured)) {
    const node = after.nodes[id]
    const one = node && shapeMeasure(node)
    if (!one) continue
    total.area += one.area
    total.perimeter += one.perimeter
    total.shapes++
  }
  return total.shapes > 0 ? total : null
}
