import { add, dist, hitTest, newId, norm, rectCorners, scale, sub, wallArc, type Node, type NodeInput, type Vec2 } from '@opencalque/core'
import { dimensionToolLook } from '../../actions'
import { t } from '../../i18n'
import { cancel, commit, layerHere, preview } from '../../store'
import { unit } from '../../units'
import { toast } from '../../windows'
import type { Canvas, Move, Press } from '../runtime'
import { get } from '../runtime'

/*
 * The radius and angle dimension tools. A radius dimension: click an arc, a circle or a curved
 * wall where its arrow goes, then where its words go. An angle dimension: click two lines (a
 * straight wall, a side of a polyline or a rectangle), then where its arc goes, on the side of the
 * angle to measure.
 */

/** How near, in screen pixels, the pointer must be to a line or an arc to take it. */
const PICK = 6

/** What a new dimension of either tool is drawn with: the Dimension tool's look and style, in the unit the user works in unless its style gives one. */
function newLook(): Record<string, unknown> {
  const { doc } = get()
  const look = dimensionToolLook()
  const style = typeof look.dimensionStyle === 'string' ? doc.dimensionStyles?.[look.dimensionStyle] : undefined
  // Only a dimension measures along a line: these have no offset nor height of an opening.
  const { offset: _offset, openingHeight: _height, ...rest } = look
  return { ...(style?.unit === undefined ? { unit: unit() } : {}), ...rest }
}

/** What the pointer is on, among what can be clicked on the drawing. */
function under(c: Canvas, world: Vec2): Node | undefined {
  return hitTest(c.scene, world, PICK / get().view.zoom)?.node
}

/**
 * The arc under the pointer, by its centre and radius: of a circle or an arc, or of the face of a
 * curved wall nearest the pointer. Null where there is none.
 */
export function arcAt(c: Canvas, world: Vec2): { centre: Vec2; radius: number } | null {
  const node = under(c, world)
  if (node?.type === 'ellipse' && Math.abs(node.rx - node.ry) < 1e-6 && node.rx > 0) return { centre: { x: node.cx, y: node.cy }, radius: node.rx }
  if (node?.type === 'wall') {
    const arc = wallArc(node)
    if (!arc) return null
    // The wall's line is its middle, or with `justify` one of its faces: its faces are half its thickness each side of the middle.
    const r = arc.radius
    const faces = node.justify ? [r, r - node.thickness, r + node.thickness] : [r - node.thickness / 2, r + node.thickness / 2]
    const off = dist(world, arc.centre)
    const radius = faces.filter((f) => f > 0).reduce((best, f) => (Math.abs(f - off) < Math.abs(best - off) ? f : best))
    return { centre: arc.centre, radius }
  }
  return null
}

/** The straight stretch under the pointer: a line, a straight wall's line, a side of a polyline or of a rectangle. */
export function stretchAt(c: Canvas, world: Vec2): [Vec2, Vec2] | null {
  const node = under(c, world)
  if (!node) return null
  if (node.type === 'line' || (node.type === 'wall' && !node.bulge)) return [node.a, node.b]
  const nearest = (points: Vec2[], closed: boolean): [Vec2, Vec2] | null => {
    let best: [Vec2, Vec2] | null = null
    let off = Infinity
    const count = closed ? points.length : points.length - 1
    for (let i = 0; i < count; i++) {
      const [a, b] = [points[i], points[(i + 1) % points.length]]
      const d = b.x === a.x && b.y === a.y ? dist(world, a) : distToStretch(world, a, b)
      if (d < off) [off, best] = [d, [a, b]]
    }
    return best
  }
  if (node.type === 'polyline' && !node.smooth) return nearest(node.points, !!node.closed)
  if (node.type === 'rect') return nearest(rectCorners(node), true)
  return null
}

function distToStretch(p: Vec2, a: Vec2, b: Vec2): number {
  const d = sub(b, a)
  const k = Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / (d.x * d.x + d.y * d.y)))
  return dist(p, { x: a.x + d.x * k, y: a.y + d.y * k })
}

/** Where the lines through two stretches meet, or null when they are parallel. */
export function meeting([p, q]: [Vec2, Vec2], [r, s]: [Vec2, Vec2]): Vec2 | null {
  const d1 = sub(q, p)
  const d2 = sub(s, r)
  const cross = d1.x * d2.y - d1.y * d2.x
  if (Math.abs(cross) < 1e-9 * Math.hypot(d1.x, d1.y) * Math.hypot(d2.x, d2.y)) return null
  const k = ((r.x - p.x) * d2.y - (r.y - p.y) * d2.x) / cross
  return add(p, scale(d1, k))
}

/** How far a direction must turn clockwise on screen (Y down) to come to another, in [0, 2π). */
const turn = (from: Vec2, to: Vec2) => (((Math.atan2(to.y, to.x) - Math.atan2(from.y, from.x)) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)

/**
 * The angle dimension between two stretches meeting at `centre`, on the side of it the pointer is
 * in: of the four angles the two lines make there, the one the pointer is inside, its arc as far
 * from the centre as the pointer. Each of its points is on its stretch, as far out along it as the
 * stretch goes, so that an extension line is drawn only where the arc lies past it.
 */
export function angleNode(id: string, centre: Vec2, one: [Vec2, Vec2], two: [Vec2, Vec2], world: Vec2): NodeInput {
  const [u1, u2] = [norm(sub(one[1], one[0])), norm(sub(two[1], two[0]))]
  const w = sub(world, centre)
  let chosen: [Vec2, [Vec2, Vec2], Vec2, [Vec2, Vec2]] = [u1, one, u2, two]
  for (const s1 of [1, -1])
    for (const s2 of [1, -1]) {
      const [d1, d2] = [scale(u1, s1), scale(u2, s2)]
      const sweep = turn(d1, d2)
      if (sweep < Math.PI && turn(d1, w) <= sweep) chosen = [d1, one, d2, two]
    }
  const [d1, s1, d2, s2] = chosen
  const reach = (d: Vec2, [p, q]: [Vec2, Vec2]) => Math.max(1, (p.x - centre.x) * d.x + (p.y - centre.y) * d.y, (q.x - centre.x) * d.x + (q.y - centre.y) * d.y)
  const round = (p: Vec2) => ({ x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 })
  const { scope } = get()
  return {
    ...newLook(),
    id,
    parent: scope,
    ...layerHere(),
    type: 'angleDimension',
    centre: round(centre),
    a: round(add(centre, scale(d1, reach(d1, s1)))),
    b: round(add(centre, scale(d2, reach(d2, s2)))),
    radius: Math.max(1, Math.round(dist(world, centre))),
  } as NodeInput
}

/** The radius dimension of an arc, its arrow at `at` on it, its leader running on to where the pointer is. */
export function radialNode(id: string, centre: Vec2, at: Vec2, world: Vec2): NodeInput {
  const dir = norm(sub(at, centre))
  const { scope } = get()
  return {
    ...newLook(),
    id,
    parent: scope,
    ...layerHere(),
    type: 'radialDimension',
    centre,
    at,
    leader: Math.round((world.x - at.x) * dir.x + (world.y - at.y) * dir.y),
  } as NodeInput
}

export const radialDown: Press = (c, _e, _at, world) => {
  const g = c.gesture
  if (g.kind === 'radial') {
    if (preview([{ op: 'add_node', node: radialNode(g.id, g.centre, g.at, world) }])) commit()
    else cancel()
    c.gesture = { kind: 'idle' }
    return
  }
  const arc = arcAt(c, world)
  if (!arc) return toast(t('Click an arc, a circle or a curved wall'))
  const off = dist(world, arc.centre)
  const at = off > 1e-6 ? add(arc.centre, scale(sub(world, arc.centre), arc.radius / off)) : add(arc.centre, { x: arc.radius, y: 0 })
  c.gesture = { kind: 'radial', id: newId(), centre: arc.centre, at: { x: Math.round(at.x * 1000) / 1000, y: Math.round(at.y * 1000) / 1000 } }
}

export const radialMove: Move<'radial'> = (_c, g, _e, _at, world, out) => {
  out.previewed = preview([{ op: 'add_node', node: radialNode(g.id, g.centre, g.at, world) }])
  out.status = t('Click where its words go')
}

export const angularDown: Press = (c, _e, _at, world) => {
  const g = c.gesture
  if (g.kind === 'angular' && g.second && g.centre) {
    if (preview([{ op: 'add_node', node: angleNode(g.id, g.centre, g.first, g.second, world) }])) commit()
    else cancel()
    c.gesture = { kind: 'idle' }
    return
  }
  const stretch = stretchAt(c, world)
  if (!stretch) return toast(t('Click a line, a straight wall or a side of a shape'))
  if (g.kind !== 'angular') {
    c.gesture = { kind: 'angular', id: newId(), first: stretch }
    return
  }
  const centre = meeting(g.first, stretch)
  if (!centre) return toast(t('These two lines are parallel: they make no angle'))
  c.gesture = { ...g, second: stretch, centre }
}

export const angularMove: Move<'angular'> = (_c, g, _e, _at, world, out) => {
  if (!g.second || !g.centre) {
    out.status = t('Click the second line')
    return
  }
  out.previewed = preview([{ op: 'add_node', node: angleNode(g.id, g.centre, g.first, g.second, world) }])
  out.status = t('Click where the arc goes: on the side of the angle to measure')
}
