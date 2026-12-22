/**
 * Dimensions that follow what they measure, by position, as doors and windows follow their walls:
 * an edit that moves a point of a wall (an end, a corner of its outline, a side of one of its doors
 * or windows) or of anything else (a point it draws) takes with it the end of each dimension that
 * was on that point. Nothing ties a dimension to what it measures in the drawing; where its end is
 * says it.
 */

import { rootOf } from './document'
import { dist, type Vec2 } from './geometry'
import { nodePrimitives } from './kinds'
import type { Op } from './ops'
import { planLookedAt } from './planview'
import type { Registry } from './registry'
import type { Document, Node, NodeOf } from './schema'
import { courseOf, distToBody, type Wall } from './walls/course'
import { faceAcross } from './walls/mount'
import { openingSpan, wallOpenings } from './walls/openings'
import { wallOutline } from './walls/outline'
import { wallsIn } from './walls/spatial'
import { footprintOf } from './derive/footprint'

/**
 * What a dimension on the plan measures, and so whose points are looked at: not a view, a sheet, a
 * table, a text or another dimension, whose drawing would be worked out twice for nothing at every
 * step of a drag (a view's picture is its whole elevation).
 */
const MEASURED = new Set(['wall', 'parametric', 'instance', 'line', 'polyline', 'rect', 'ellipse', 'gridline', 'divider'])

/** How near a point of what moved a dimension's end must be, in mm, to be on it. */
const ON_POINT = 0.5

/**
 * The points of a node a dimension's end may be on, each by a name that stays as the node changes,
 * so that where each went can be told: a wall's ends, the sides of its openings on each face (by
 * the opening), the corners of its outline (by their place, when it has as many before and after);
 * the points anything else draws (by their place, likewise).
 */
function pointsOf(doc: Document, node: Node, registry: Registry, openings = true): Map<string, Vec2> {
  const out = new Map<string, Vec2>()
  if (node.type === 'wall') {
    out.set('a', node.a)
    out.set('b', node.b)
    const course = courseOf(node)
    for (const opening of openings ? wallOpenings(doc, node, registry) : []) {
      for (const face of ['left', 'right'] as const) {
        out.set(`${opening.node.id} ${face} from`, course.offset(opening.from, faceAcross(node, face)))
        out.set(`${opening.node.id} ${face} to`, course.offset(opening.to, faceAcross(node, face)))
      }
    }
    wallOutline(node, doc).forEach((p, i) => out.set(`corner ${i}`, p))
    return out
  }
  let i = 0
  for (const p of nodePrimitives(node, { doc, registry, depth: 0 })) {
    const points = p.kind === 'path' ? p.points : p.kind === 'ellipse' ? [{ x: p.cx, y: p.cy }] : []
    for (const point of points) out.set(`point ${i++}`, point)
  }
  return out
}

/** Whether a wall meets another at an end: an edit of one may move the corners of the other. */
const meets = (wall: Wall, other: Wall) => {
  if (wall.id === other.id) return false
  const reach = wall.thickness + other.thickness + Math.abs(other.bulge ?? 0)
  // Far from the other's box, an end is far from its body: most walls of a plan are far from a wall moved.
  const [minX, maxX, minY, maxY] = [Math.min(other.a.x, other.b.x) - reach, Math.max(other.a.x, other.b.x) + reach, Math.min(other.a.y, other.b.y) - reach, Math.max(other.a.y, other.b.y) + reach]
  return [wall.a, wall.b].some((p) => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY && distToBody(p, other) <= wall.thickness + other.thickness)
}

/**
 * The coordinate space a node is drawn in: its plan (its level, page or component), or the plan
 * view holding it; null inside an elevation, whose coordinates are its own.
 */
function spaceOf(doc: Document, node: Node): string | null {
  const parent = node.parent === null ? undefined : doc.nodes[node.parent]
  if (!parent || parent.type === 'elevation') return null
  if (parent.type === 'planview') return parent.id
  return rootOf(doc, node.parent)?.id ?? null
}

/**
 * The spaces a dimension measures: its plan (its level, page or component), or, inside a plan view,
 * both the plan the view looks at and the view itself; empty inside an elevation.
 */
function measuredSpaces(doc: Document, dimension: NodeOf<'dimension'>): string[] {
  const parent = dimension.parent === null ? undefined : doc.nodes[dimension.parent]
  if (!parent || parent.type === 'elevation') return []
  if (parent.type === 'planview') {
    const plan = planLookedAt(doc, parent)
    return plan ? [plan, parent.id] : [parent.id]
  }
  const root = rootOf(doc, dimension.parent)?.id
  return root ? [root] : []
}

/**
 * Looks up where a dimension's end moves to among `went`, filed by squares as wide as how near an
 * end must be (`ON_POINT`): each end looks in the squares round it for the first point near enough
 * (a plan dragged as a whole moves thousands of points, and has hundreds of dimensions).
 */
function pointFinder(went: [Vec2, Vec2][]): (end: Vec2) => Vec2 | undefined {
  const square = (v: number) => Math.floor(v / ON_POINT)
  const filed = new Map<string, number[]>()
  went.forEach(([p], i) => {
    const key = `${square(p.x)} ${square(p.y)}`
    const list = filed.get(key)
    if (list) list.push(i)
    else filed.set(key, [i])
  })
  return (end) => {
    let first = Infinity
    for (let x = square(end.x) - 1; x <= square(end.x) + 1; x++)
      for (let y = square(end.y) - 1; y <= square(end.y) + 1; y++)
        for (const i of filed.get(`${x} ${y}`) ?? []) if (i < first && dist(went[i][0], end) <= ON_POINT) first = i
    return first < Infinity ? went[first][1] : undefined
  }
}

/**
 * The operations that bring the ends of the dimensions of `after` onto the points they were on in
 * `before`, where the nodes `changed` on the same plan (and the walls meeting the walls among them,
 * and the walls an opening among them is in) moved them. Dimensions on another level, page or
 * component, those that changed themselves, and those drawn on an elevation (in its coordinates),
 * are left as they are.
 */
export function dimensionFollowOps(before: Document, after: Document, changed: Iterable<string>, registry: Registry): Op[] {
  const moved = new Set(changed)
  if (moved.size === 0) return []

  const dimensions: { node: NodeOf<'dimension'>; spaces: string[] }[] = []
  const bySpace = new Map<string, NodeOf<'dimension'>[]>()
  for (const node of Object.values(after.nodes)) {
    if (node.type !== 'dimension' || moved.has(node.id)) continue
    const spaces = measuredSpaces(after, node)
    if (spaces.length === 0) continue
    dimensions.push({ node, spaces })
    for (const space of spaces) {
      const list = bySpace.get(space)
      if (list) list.push(node)
      else bySpace.set(space, [node])
    }
  }
  if (dimensions.length === 0) return []

  const lookedBySpace = new Map<string, Set<string>>()
  const look = (space: string, id: string) => {
    let set = lookedBySpace.get(space)
    if (!set) lookedBySpace.set(space, (set = new Set()))
    set.add(id)
  }
  // The walls each door or window is in, before and after, each wall asked in its own drawing (where
  // its openings are indexed): once for all, where asking every wall for each object moved, with the
  // walls of the drawing after in the drawing before, went through the whole plan for each (#66).
  const holders = new Map<string, Map<string, Set<string>>>()
  const holdersIn = (space: string): Map<string, Set<string>> => {
    let found = holders.get(space)
    if (!found) {
      holders.set(space, (found = new Map()))
      for (const doc of [before, after])
        for (const wall of wallsIn(doc, space))
          for (const { node } of wallOpenings(doc, wall, registry)) {
            let walls = found.get(node.id)
            if (!walls) found.set(node.id, (walls = new Set()))
            walls.add(wall.id)
          }
    }
    return found
  }
  for (const id of moved) {
    const [was, now] = [before.nodes[id], after.nodes[id]]
    if (!was || !now || was.type !== now.type || !MEASURED.has(now.type)) continue
    const space = spaceOf(before, was)
    if (!space || space !== spaceOf(after, now) || !bySpace.has(space)) continue
    look(space, id)
    if (now.type === 'wall' && was.type === 'wall') {
      for (const other of wallsIn(after, space)) if (meets(other, was) || meets(other, now)) look(space, other.id)
    } else if (now.type === 'parametric' && (openingSpan(was, registry) || openingSpan(now, registry))) {
      // The sides of an opening are its wall's points. Only a door or a window is in a wall: the
      // walls of the plan asked for their openings, at every step of a table dragged, took most of it.
      for (const wall of holdersIn(space).get(id) ?? []) look(space, wall)
    }
  }
  if (lookedBySpace.size === 0) return []

  const finders = new Map<string, (end: Vec2) => Vec2 | undefined>()
  for (const [space, looked] of lookedBySpace) {
    const went: [Vec2, Vec2][] = []
    const ends = bySpace.get(space)!.flatMap((dimension) => [dimension.a, dimension.b])
    for (const id of looked) {
      const [was, now] = [before.nodes[id], after.nodes[id]]
      if (!was || !now || spaceOf(before, was) !== space || spaceOf(after, now) !== space) continue
      // The sides of a wall's openings are on its faces, inside its footprint: looked for only when an
      // end of a dimension is there. Finding them asked for every opening of the plan to be placed
      // again, at each step of a wall dragged, where hardly ever a dimension measures one (#97).
      const box = was.type === 'wall' ? footprintOf(was) : null
      const openings = !box || ends.some((p) => p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY)
      const [from, to] = [pointsOf(before, was, registry, openings), pointsOf(after, now, registry, openings)]
      // Places in a list mean the same point only when the list is as long.
      const sameCorners = [...from.keys()].filter((key) => key.startsWith('corner')).length === [...to.keys()].filter((key) => key.startsWith('corner')).length
      const samePoints = [...from.keys()].filter((key) => key.startsWith('point')).length === [...to.keys()].filter((key) => key.startsWith('point')).length
      for (const [key, p] of from) {
        if ((key.startsWith('corner') && !sameCorners) || (key.startsWith('point') && !samePoints)) continue
        const q = to.get(key)
        if (q && dist(p, q) > 1e-6) went.push([p, q])
      }
    }
    if (went.length > 0) finders.set(space, pointFinder(went))
  }
  if (finders.size === 0) return []

  const ops: Op[] = []
  for (const { node: dimension, spaces } of dimensions) {
    const active = spaces.flatMap((space) => {
      const finder = finders.get(space)
      return finder ? [finder] : []
    })
    if (active.length === 0) continue
    const onto = (end: Vec2): Vec2 | undefined => {
      for (const finder of active) {
        const to = finder(end)
        if (to) return to
      }
      return undefined
    }
    const [a, b] = [onto(dimension.a), onto(dimension.b)]
    if (a || b) ops.push({ op: 'update_node', id: dimension.id, patch: { a: a ?? dimension.a, b: b ?? dimension.b } })
  }
  return ops
}
