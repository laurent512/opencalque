import { add, applyTransform, dist, inverseTransform, rotate, type Vec2 } from '../geometry'
import type { Primitive } from '../primitives'
import type { Registry } from '../registry'
import type { NodeOf } from '../schema'
import { wallArc, type Wall } from './course'

/*
 * A door or a window set in a curved wall is drawn along the curve: what it draws, straight in its
 * own frame (X along the opening, Y across the wall), is bent onto the arc its two ends lie on, so
 * that its frame, its panes and its jambs follow the wall it cuts. Its two ends stay where they
 * are: on the arc, at the ends of the gap the wall leaves for it.
 */

/** How an opening is bent, in its own frame: the centre of the arc, its radius at the opening's line, the opening's middle and half its width, and the angle each half takes. */
export interface Bend {
  centre: Vec2
  radius: number
  middle: number
  half: number
  angle: number
  /** 1 when going +Y in its frame goes away from the centre. */
  side: 1 | -1
}

/** The bend of an opening of span `from`-`to` set in `wall`, or null when the wall is straight (or the opening wider than its curve). */
export function openingBend(node: NodeOf<'parametric'>, span: { from: number; to: number }, wall: Wall): Bend | null {
  const arc = wallArc(wall)
  if (!arc) return null
  const half = Math.abs(span.to - span.from) / 2
  const middle = (span.from + span.to) / 2
  // Its ends are on the middle of the thickness, which may be another radius than the wall's line.
  const radius = dist(applyTransform({ x: span.from, y: 0 }, node), arc.centre)
  if (half < 1e-6 || half >= radius) return null
  const centre = inverseTransform(arc.centre, node)
  return { centre, radius, middle, half, angle: Math.asin(half / radius), side: centre.y < 0 ? 1 : -1 }
}

/** Where a point of the opening's frame goes once bent: as far along the arc as it was along the opening, as far out from it as it was across. */
export function bendPoint(p: Vec2, b: Bend): Vec2 {
  const phi = ((p.x - b.middle) / b.half) * b.angle
  const reach = b.radius + b.side * p.y
  return { x: b.centre.x + reach * Math.sin(phi), y: b.centre.y + b.side * reach * Math.cos(phi) }
}

/** How far a stretch along the opening may run before it is cut, so that once bent it reads as a curve: a sixteenth of its width. */
const PIECES = 16

/** The points of a line through `points` cut finer along the opening, then bent. */
function bentLine(points: Vec2[], closed: boolean, b: Bend): Vec2[] {
  const step = (2 * b.half) / PIECES
  const out: Vec2[] = []
  const count = closed ? points.length : points.length - 1
  for (let i = 0; i < count; i++) {
    const [p, q] = [points[i], points[(i + 1) % points.length]]
    const n = Math.min(64, Math.max(1, Math.ceil(Math.abs(q.x - p.x) / step)))
    for (let k = 0; k < n; k++) out.push(bendPoint({ x: p.x + ((q.x - p.x) * k) / n, y: p.y + ((q.y - p.y) * k) / n }, b))
  }
  if (!closed && points.length > 0) out.push(bendPoint(points[points.length - 1], b))
  return out
}

/** One primitive of the opening, bent: lines and outlines along the arc, an ellipse as the line round it, a text where its anchor goes, turned with the curve. */
export function bendPrimitive(p: Primitive, b: Bend): Primitive {
  if (p.kind === 'path') return { ...p, points: bentLine(p.points, !!p.closed, b) }
  if (p.kind === 'ellipse') {
    const steps = 48
    const ring = Array.from({ length: steps }, (_, i) => {
      const t = (i / steps) * 2 * Math.PI
      return add({ x: p.cx, y: p.cy }, rotate({ x: p.rx * Math.cos(t), y: p.ry * Math.sin(t) }, p.rotation ?? 0))
    })
    const { kind: _kind, cx: _cx, cy: _cy, rx: _rx, ry: _ry, rotation: _rotation, ...look } = p
    return { ...look, kind: 'path', closed: true, points: bentLine(ring, true, b) }
  }
  if (p.kind === 'text') {
    const at = bendPoint(p, b)
    const phi = ((p.x - b.middle) / b.half) * b.angle
    const turn = (Math.atan2(-b.side * Math.sin(phi), Math.cos(phi)) * 180) / Math.PI
    return { ...p, x: at.x, y: at.y, rotation: (p.rotation ?? 0) + turn }
  }
  return p
}

/** What an opening draws, bent along its wall when the wall is curved. */
export function bentOpening(prims: Primitive[], node: NodeOf<'parametric'>, registry: Registry, wall: Wall | null | undefined): Primitive[] {
  if (!wall) return prims
  const kind = registry.parametric.get(node.kind)
  const span = kind?.opening?.(registry.resolveProps(kind, node.props))
  const bend = span ? openingBend(node, span, wall) : null
  return bend ? prims.map((p) => bendPrimitive(p, bend)) : prims
}
