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

/** The end of a line or wall nearer `p`: the one the fillet tool joins, picked by pointing near it. */
export const nearerEnd = (line: Filleted, p: Vec2): 'a' | 'b' => (len(sub(p, line.a)) <= len(sub(p, line.b)) ? 'a' : 'b')

/**
 * Where to take `line` (as `filletOps` and `filletLimit` take it, by a point of the part kept) for
 * its end `end` to be the one that goes to the corner with `other`: on the rest of it, past their
 * crossing when the crossing lies between its ends (that end is cut back to it), else anywhere,
 * when the crossing lies beyond that end (it is carried on to it). When the crossing lies beyond
 * its other end, it is that other end that `filletOps` would carry there: `filletEnds` refuses it.
 */
export function keptFor(line: Filleted, end: 'a' | 'b', other: Filleted): Vec2 {
  const [from, to] = end === 'a' ? [line.a, line.b] : [line.b, line.a]
  const d = sub(to, from)
  const t = crossingAlong(line, end, other)
  return t !== null && t > 0 && t < 1 ? add(from, scale(d, (t + 1) / 2)) : add(from, scale(d, 0.5))
}

/** How far along `line`, from its end `end` (0) to its other end (1), it crosses the line of `other`; null for lines side by side. */
function crossingAlong(line: Filleted, end: 'a' | 'b', other: Filleted): number | null {
  const [from, to] = end === 'a' ? [line.a, line.b] : [line.b, line.a]
  const d = sub(to, from)
  const d2 = sub(other.b, other.a)
  const denom = cross(d, d2)
  if (len(d) < 1e-9 || len(d2) < 1e-9 || Math.abs(denom) < 1e-9 * len(d) * len(d2)) return null
  return cross(sub(other.a, from), d2) / denom
}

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
  const arc = arcBetween(first, one.moves, ends[0], ends[1], middle, radius, arcId)
  return arc && [...ops, { op: 'add_node', node: arc }]
}

/**
 * The arc of `radius` from `from` to `to` through `middle`, carrying `first` on from its end
 * `moved`: between lines an arc of an ellipse in its layer and look, between walls a curved wall like it.
 */
function arcBetween(first: Filleted, moved: 'a' | 'b', from: Vec2, to: Vec2, middle: Vec2, radius: number, arcId: string): NodeInput | null {
  if (first.type === 'wall') return curvedWall(first, moved, from, to, middle, arcId)
  const arc = arcThrough(from, to, middle)
  if (!arc) return null
  return {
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
}

/** How many times the longer of the two the ends may be carried, at most, to a corner: past that, lines nearly parallel would meet out of sight, and are rounded at their ends instead. */
export const FILLET_FAR = 3

/** Why two ends cannot be joined (`filletEnds`). */
export type FilletRefusal =
  /** A line and a wall. */
  | { refused: 'kinds' }
  /** In line with each other: no corner between them. */
  | { refused: 'inline' }
  /** Side by side, their ends facing away from each other: no turn joins them. */
  | { refused: 'away' }
  /** Side by side, closer than the wall is thick: a turn between them would fold on itself. */
  | { refused: 'tight' }
  /** They meet past the other end of those `ends` (`first`, `second`): the end picked points away from the corner. */
  | { refused: 'beyond'; ends: ('first' | 'second')[] }
  /** What is kept of them cannot hold the corner. */
  | { refused: 'short' }

/** Two ends joined: the edit, the radius used and the largest one that fits there, and where the ends that move are now. */
export interface FilletJoin {
  ops: Op[]
  radius: number
  limit: number
  ends: Vec2[]
  /**
   * Rounded with a radius of their own, not the one asked: `half`, side by side, by a half circle of
   * half the distance between them; `ends`, nearly parallel (they would meet more than `FILLET_FAR`
   * times the longer away), by the arc that starts at the end further on; `distance` is how far away
   * their corner would have been.
   */
  turn: false | 'half' | 'ends'
  distance?: number
}

/**
 * What joining the end `end1` of `first` to the end `end2` of `second` takes, as the fillet tool
 * does: the two ends meet at their corner, each cut back or carried on to it, with an arc of the
 * radius `radius` gives from the largest that fits (none, a sharp corner); or, when they run side by
 * side, their ends facing the same way, they are joined by a half circle, the shorter carried on
 * level with the longer; nearly parallel, by the arc that turns from one to the other at the end
 * further on, as a half circle does (a corner would be out of sight). Or why they cannot be.
 */
export function filletEnds(first: Filleted, end1: 'a' | 'b', second: Filleted, end2: 'a' | 'b', radius: (limit: number) => number, arcId: string): FilletJoin | FilletRefusal {
  if (first.type !== second.type || first.id === second.id) return { refused: 'kinds' }
  const d1 = sub(first.b, first.a)
  const d2 = sub(second.b, second.a)
  if (len(d1) < 1e-9 || len(d2) < 1e-9) return { refused: 'short' }
  const [e1, f1] = end1 === 'a' ? [first.a, first.b] : [first.b, first.a]
  const [e2, f2] = end2 === 'a' ? [second.a, second.b] : [second.b, second.a]
  if (Math.abs(cross(norm(d1), norm(d2))) < 1e-9) return turn(first, end1, e1, f1, second, end2, e2, f2, arcId)
  // An end picked whose line meets the other only past its other end points away from the corner.
  const beyond = ([[first, end1, second, 'first'], [second, end2, first, 'second']] as const).filter(([line, end, other]) => (crossingAlong(line, end, other) ?? 0) >= 1 - 1e-9).map(([, , , which]) => which)
  if (beyond.length > 0) return { refused: 'beyond', ends: beyond }
  const [firstAt, secondAt] = [keptFor(first, end1, second), keptFor(second, end2, first)]
  const met = corner(first, firstAt, second, secondAt)
  if (!met) return { refused: 'inline' }
  const distance = Math.max(len(sub(first[met.one.moves], met.crossing)), len(sub(second[met.two.moves], met.crossing)))
  if (distance > FILLET_FAR * Math.max(len(d1), len(d2))) {
    // The arc that starts at the end nearer the corner, the other carried on to where it ends: the
    // fillet whose arc touches both lines that far from where they cross.
    const back = Math.min(len(sub(first[met.one.moves], met.crossing)), len(sub(second[met.two.moves], met.crossing)))
    const round = back * Math.tan(met.angle / 2)
    if (first.type === 'wall' && second.type === 'wall' && round <= Math.max(first.thickness, second.thickness) / 2) return { refused: 'tight' }
    const ops = filletOps(first, firstAt, second, secondAt, round, arcId)
    if (!ops) return { refused: 'short' }
    return { ops, radius: round, limit: round, ends: [first[met.one.moves], second[met.two.moves]], turn: 'ends', distance }
  }
  const limit = filletLimit(first, firstAt, second, secondAt)
  if (limit === null) return { refused: 'short' }
  const used = Math.max(0, Math.min(radius(limit), limit))
  const ops = filletOps(first, firstAt, second, secondAt, used, arcId)
  if (!ops) return { refused: 'short' }
  return { ops, radius: used, limit, ends: [first[met.one.moves], second[met.two.moves]], turn: false }
}

/** The half circle that joins two lines or walls side by side at their ends `e1` and `e2` (their other ends `f1`, `f2`). */
function turn(first: Filleted, end1: 'a' | 'b', e1: Vec2, f1: Vec2, second: Filleted, end2: 'a' | 'b', e2: Vec2, f2: Vec2, arcId: string): FilletJoin | FilletRefusal {
  // The way the first's end points, which the second's must point too.
  const way = norm(sub(e1, f1))
  const across = { x: -way.y, y: way.x }
  const apart = dot(sub(e2, e1), across)
  if (Math.abs(apart) < 1e-6) return { refused: 'inline' }
  if (dot(sub(e2, f2), way) <= 0) return { refused: 'away' }
  const radius = Math.abs(apart) / 2
  if (first.type === 'wall' && second.type === 'wall' && radius <= Math.max(first.thickness, second.thickness) / 2) return { refused: 'tight' }
  // Both ends level with the one further on.
  const level = Math.max(dot(e1, way), dot(e2, way))
  const [to1, to2] = [add(e1, scale(way, level - dot(e1, way))), add(e2, scale(way, level - dot(e2, way)))].map(point)
  const middle = add(scale(add(to1, to2), 0.5), scale(way, radius))
  const arc = arcBetween(first, end1, to1, to2, middle, radius, arcId)
  if (!arc) return { refused: 'inline' }
  const ops: Op[] = [
    ...(len(sub(to1, e1)) > 1e-9 ? [{ op: 'update_node', id: first.id, patch: { [end1]: to1 } } as Op] : []),
    ...(len(sub(to2, e2)) > 1e-9 ? [{ op: 'update_node', id: second.id, patch: { [end2]: to2 } } as Op] : []),
    { op: 'add_node', node: arc },
  ]
  return { ops, radius, limit: radius, ends: [e1, e2], turn: 'half' }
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
