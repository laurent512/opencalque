import { add, arcThrough, len, norm, scale, sub, type Vec2 } from './geometry'
import type { NodeInput, Op } from './ops'
import type { Node, NodeOf } from './schema'
import { cross, dot, tidy } from './walls/course'

/*
 * The fillet tool, as in CAD: two lines made to meet. With no radius, each is cut back or carried
 * on to where they cross, which makes a clean corner; with a radius, each stops where an arc of
 * that radius, added between them, takes over. Two straight walls are made to meet the same way,
 * along their lines (`a`-`b`, a face when they have a `justify`), the arc between them a curved
 * wall like the first.
 */

/** What can be filleted: a straight line, or a straight wall. */
export type Filleted = NodeOf<'line'> | NodeOf<'wall'>

/** What can be filleted: a straight line, or a wall that is not curved. */
export const canFillet = (node: Node): node is Filleted => node.type === 'line' || (node.type === 'wall' && !node.bulge)

const point = (p: Vec2): Vec2 => ({ x: tidy(p.x), y: tidy(p.y) })

/**
 * Where `first` and `second`, each clicked at `at`, would meet: their crossing, and for each the
 * way from it to the part kept, the end that moves and how far the end kept is; with the angle
 * between them. Null when they cannot meet: lines that run side by side, or a line and a wall.
 */
function corner(first: Filleted, firstAt: Vec2, second: Filleted, secondAt: Vec2) {
  if (first.id === second.id || first.type !== second.type) return null
  const d1 = sub(first.b, first.a)
  const d2 = sub(second.b, second.a)
  const denom = cross(d1, d2)
  if (len(d1) < 1e-9 || len(d2) < 1e-9 || Math.abs(denom) < 1e-9 * len(d1) * len(d2)) return null
  const crossing = add(first.a, scale(d1, cross(sub(second.a, first.a), d2) / denom))
  // For each line: the way from the crossing to the part kept, the end that stays, and how far it is.
  const kept = (line: Filleted, at: Vec2) => {
    const dir = norm(sub(line.b, line.a))
    const along = (q: Vec2) => dot(sub(q, crossing), dir)
    // Clicked on the crossing itself: the longer part is kept.
    const side = Math.abs(along(at)) > 1e-6 ? Math.sign(along(at)) : Math.abs(along(line.a)) >= Math.abs(along(line.b)) ? Math.sign(along(line.a)) : Math.sign(along(line.b))
    const stays: 'a' | 'b' = along(line.a) * side >= along(line.b) * side ? 'a' : 'b'
    return { way: scale(dir, side || 1), moves: stays === 'a' ? ('b' as const) : ('a' as const), reach: along(line[stays]) * side }
  }
  const one = kept(first, firstAt)
  const two = kept(second, secondAt)
  const angle = Math.acos(Math.max(-1, Math.min(1, dot(one.way, two.way))))
  if (angle < 1e-6 || Math.PI - angle < 1e-6) return null
  return { crossing, one, two, angle }
}

/**
 * The largest radius, in whole millimetres, that rounds the corner of `first` and `second` (each
 * clicked at `at`) with what is kept of them long enough to hold it: the arc may take all of the
 * shorter. Null when they cannot meet at all.
 */
export function filletLimit(first: Filleted, firstAt: Vec2, second: Filleted, secondAt: Vec2): number | null {
  const met = corner(first, firstAt, second, secondAt)
  if (!met) return null
  const reach = Math.min(met.one.reach, met.two.reach)
  // Half a millimetre short of the whole, so that what is kept of the shorter is never nothing.
  return reach > 0 ? Math.max(0, Math.floor(reach * Math.tan(met.angle / 2) - 0.5)) : null
}

/**
 * The operations that make `first` and `second` meet, each clicked at `at` (the part of each kept
 * is the one on the side of their crossing it was clicked on), with an arc of `radius` between
 * them when it is more than 0. The arc is a node with the id given, on the first one's layer and
 * in its look: between two walls, a curved wall of its thickness, material, height and side.
 * Null when they cannot meet: lines that run side by side, too short for the radius (see
 * `filletLimit`), or a line and a wall.
 */
export function filletOps(first: Filleted, firstAt: Vec2, second: Filleted, secondAt: Vec2, radius: number, arcId: string): Op[] | null {
  if (!(radius >= 0)) return null
  const met = corner(first, firstAt, second, secondAt)
  if (!met) return null
  const { crossing, one, two, angle } = met
  // How far back from the crossing each line stops, for the arc to touch it there.
  const back = radius / Math.tan(angle / 2)
  if (one.reach <= back + 1e-6 || two.reach <= back + 1e-6) return null
  const ends = [add(crossing, scale(one.way, back)), add(crossing, scale(two.way, back))].map(point)
  const ops: Op[] = [
    { op: 'update_node', id: first.id, patch: { [one.moves]: ends[0] } },
    { op: 'update_node', id: second.id, patch: { [two.moves]: ends[1] } },
  ]
  if (radius === 0) return ops
  // The arc's middle is the point of it nearest the crossing, on the line halfway between the two.
  const halfway = norm(add(one.way, two.way))
  const centre = add(crossing, scale(halfway, radius / Math.sin(angle / 2)))
  const middle = sub(centre, scale(halfway, radius))
  if (first.type === 'wall') return [...ops, { op: 'add_node', node: curvedWall(first, one.moves, ends[0], ends[1], middle, arcId) }]
  const arc = arcThrough(ends[0], ends[1], middle)
  if (!arc) return null
  const node = {
    id: arcId,
    type: 'ellipse',
    parent: first.parent,
    ...(first.layer ? { layer: first.layer } : {}),
    ...(first.style ? { style: first.style } : {}),
    cx: tidy(arc.cx),
    cy: tidy(arc.cy),
    rx: radius,
    ry: radius,
    from: arc.from,
    to: arc.to,
  } as NodeInput
  return [...ops, { op: 'add_node', node }]
}

/**
 * The curved wall from `from` to `to` through `middle`, made like `wall`, which it carries on from
 * at its end `moved`: its line on the same side, a wall drawn by a face keeping that face.
 */
function curvedWall(wall: NodeOf<'wall'>, moved: 'a' | 'b', from: Vec2, to: Vec2, middle: Vec2, id: string): NodeInput {
  const chord = sub(to, from)
  // Positive bows to the right of the way from a to b, as seen on screen (Y down).
  const right = norm({ x: -chord.y, y: chord.x })
  const bulge = tidy(dot(sub(middle, scale(add(from, to), 0.5)), right))
  // Run on from the wall's b, it goes the wall's way; from its a, the other way, and its sides swap.
  const justify = wall.justify && wall.justify !== 'center' && moved === 'a' ? (wall.justify === 'left' ? 'right' : 'left') : wall.justify
  const { a: _a, b: _b, bulge: _bulge, joins: _joins, edges: _edges, justify: _justify, id: _id, order: _order, name: _name, ...made } = wall
  return { ...made, id, a: from, b: to, bulge, ...(justify ? { justify } : {}) } as NodeInput
}
