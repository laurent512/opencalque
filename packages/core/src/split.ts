import { dividerLine } from './divider'
import { childrenOf } from './document'
import { add, dist, norm, rotate, scale, smoothPoints, splinePoints, sub, type Vec2 } from './geometry'
import { arcOf, rectCorners } from './kinds'
import type { NodeInput, Op } from './ops'
import type { Document, Node, NodeOf } from './schema'
import { span } from './perf'
import { courseOf, cross, dot, JOIN_TOLERANCE, tidy, wallArc, wallParallel, wallPoints, wallSides } from './walls/course'
import { extendWallOps, splitWallOps } from './walls/edit'

/** A place to cut something in two: the point, which way the thing runs there, and how long it is on either side. */
export interface SplitPlace {
  at: Vec2
  dir: Vec2
  before: number
  after: number
  /** Points halfway along each side, to write their lengths at. */
  beforeMiddle: Vec2
  afterMiddle: Vec2
  /** Each side as a string of points along the thing, from its start to the cut and from the cut to its end, to show what the lengths measure. */
  parts: [Vec2[], Vec2[]]
}

/** What can be cut in two: a wall, a line, a room divider, or a polyline that is not closed. */
export const canSplit = (node: Node): boolean => node.type === 'wall' || node.type === 'line' || node.type === 'divider' || (node.type === 'polyline' && !node.closed)

/** How many stretches each span of a curve is cut into where it is cut or cuts: fine enough that a cut lands on the curve as drawn. */
const CURVE_STEPS = 64

/** The points of a curve as finely as it is cut: its own, a curve through them (`smooth`), or the spline they pull. */
function curveFine(points: Vec2[], closed: boolean | undefined, smooth: boolean | 'spline' | undefined): Vec2[] {
  if (points.length < 3 || !smooth) return closed ? [...points, points[0]] : points
  const curve = smooth === 'spline' ? splinePoints(points, closed, CURVE_STEPS) : smoothPoints(points, closed, CURVE_STEPS)
  return closed ? [...curve, curve[0]] : curve
}

/** Something positions run along, from its start: lengths for a line or a curve, degrees round from where it starts for an ellipse. */
interface Run {
  length: number
  at(s: number): Vec2
  dir(s: number): Vec2
  project(p: Vec2): number
}

/** A run of straight stretches through `points`; `locate` says which stretch a position is on, and how far along it. */
function pathRun(points: Vec2[]): Run & { starts: number[]; locate(s: number): { i: number; f: number } } {
  const starts: number[] = []
  let length = 0
  for (let i = 0; i < points.length - 1; i++) {
    starts.push(length)
    length += dist(points[i], points[i + 1])
  }
  const locate = (s: number) => {
    let i = starts.length - 1
    while (i > 0 && starts[i] > s) i--
    const piece = dist(points[i], points[i + 1])
    return { i, f: piece < 1e-9 ? 0 : (s - starts[i]) / piece }
  }
  return {
    length,
    starts,
    locate,
    at: (s) => {
      const { i, f } = locate(s)
      return add(points[i], scale(sub(points[i + 1], points[i]), f))
    },
    dir: (s) => norm(sub(points[locate(s).i + 1], points[locate(s).i])),
    project: (p) => {
      let best = { s: 0, d: Infinity }
      for (let i = 0; i < points.length - 1; i++) {
        const piece = dist(points[i], points[i + 1])
        if (piece < 1e-9) continue
        const d = norm(sub(points[i + 1], points[i]))
        const t = Math.max(0, Math.min(piece, dot(sub(p, points[i]), d)))
        const q = add(points[i], scale(d, t))
        if (dist(q, p) < best.d) best = { s: starts[i] + t, d: dist(q, p) }
      }
      return best.s
    },
  }
}

type Round = Pick<NodeOf<'ellipse'>, 'cx' | 'cy' | 'rx' | 'ry' | 'rotation' | 'from' | 'to'>

const turn = (degrees: number) => ((degrees % 360) + 360) % 360

/** How far an arc runs round, in degrees, from where it starts; a whole ellipse, all the way. */
const sweepOf = (e: Round) => {
  const arc = arcOf(e)
  return arc ? turn(arc.to - arc.from) || 360 : 360
}

/** The point of an ellipse at an angle, as an arc's `from` and `to` measure it. */
function roundAt(e: Round, degrees: number): Vec2 {
  const a = (degrees * Math.PI) / 180
  const local = rotate({ x: e.rx * Math.cos(a), y: e.ry * Math.sin(a) }, e.rotation ?? 0)
  return { x: e.cx + local.x, y: e.cy + local.y }
}

/** The angle of an ellipse a point lies at (or the nearest to it, for a point off it), as an arc's `from` and `to` measure it. */
function roundAngle(e: Round, p: Vec2): number {
  const local = rotate(sub(p, { x: e.cx, y: e.cy }), -(e.rotation ?? 0))
  return (Math.atan2(local.y / e.ry, local.x / e.rx) * 180) / Math.PI
}

/** An ellipse, or the arc of it, as a run: positions are degrees round from where it starts. */
function roundRun(e: Round): Run {
  const start = arcOf(e)?.from ?? 0
  const sweep = sweepOf(e)
  return {
    length: sweep,
    at: (s) => roundAt(e, start + s),
    dir: (s) => {
      const a = ((start + s) * Math.PI) / 180
      return norm(rotate({ x: -e.rx * Math.sin(a), y: e.ry * Math.cos(a) }, e.rotation ?? 0))
    },
    project: (p) => {
      const off = turn(roundAngle(e, p) - start)
      // Past the end of an arc: the nearer of its ends.
      return off <= sweep ? off : off - sweep < 360 - off ? sweep : 0
    },
  }
}

/** Where the line through `p` along `d` meets an ellipse (on the arc, for an arc): at `p + t d`, and at that angle of the ellipse. */
function lineRound(p: Vec2, d: Vec2, e: Round): { t: number; angle: number }[] {
  if (!(e.rx > 1e-9 && e.ry > 1e-9)) return []
  // In the ellipse's own frame, scaled to a circle of radius 1, where a line keeps its `t`.
  const lp = rotate(sub(p, { x: e.cx, y: e.cy }), -(e.rotation ?? 0))
  const ld = rotate(d, -(e.rotation ?? 0))
  const P = { x: lp.x / e.rx, y: lp.y / e.ry }
  const D = { x: ld.x / e.rx, y: ld.y / e.ry }
  const a = dot(D, D)
  const b = 2 * dot(P, D)
  const c = dot(P, P) - 1
  const disc = b * b - 4 * a * c
  if (a < 1e-18 || disc < 0) return []
  const root = Math.sqrt(disc)
  const ts = root < 1e-12 ? [-b / (2 * a)] : [(-b - root) / (2 * a), (-b + root) / (2 * a)]
  const arc = arcOf(e)
  const sweep = sweepOf(e)
  return ts.flatMap((t) => {
    const angle = (Math.atan2(P.y + t * D.y, P.x + t * D.x) * 180) / Math.PI
    const off = arc ? turn(angle - arc.from) : 0
    return !arc || off <= sweep + 1e-9 || off >= 360 - 1e-9 ? [{ t, angle }] : []
  })
}

/** The points an ellipse, or the arc of it, is cut against: fine enough that a cut lands on it as drawn. */
function roundPoints(e: Round): Vec2[] {
  const start = arcOf(e)?.from ?? 0
  const sweep = sweepOf(e)
  const steps = Math.max(8, Math.ceil(sweep * 2))
  return Array.from({ length: steps + 1 }, (_, i) => roundAt(e, start + (sweep * i) / steps))
}

/** What can be cut, as positions along it: a course for a wall, a run of straight stretches for a line or a polyline (along the curve it draws), degrees round for an ellipse. */
function along(node: Node): Run | null {
  if (node.type === 'wall') {
    const course = courseOf(node)
    return { length: course.length, at: course.at, dir: course.dir, project: (p) => course.project(p).along }
  }
  if (node.type === 'ellipse') return node.rx > 1e-9 && node.ry > 1e-9 ? roundRun(node) : null
  // A divider is cut along its curve too, though it is not trimmed.
  const points = node.type === 'divider' ? dividerLine(node) : (loopPoints(node) ?? runPoints(node))
  return points && points.length >= 2 ? pathRun(points) : null
}

/**
 * Where `node` would be cut for a pointer at `p`: the nearest point on it, or, with `step`, the
 * point whose distance from its start is the nearest whole number of steps. Null when that is
 * at one of its ends, or the node cannot be cut.
 */
export function splitPlace(node: Node, p: Vec2, step?: number): SplitPlace | null {
  const run = canSplit(node) ? along(node) : null
  if (!run) return null
  let s = run.project(p)
  if (step && step > 0) s = Math.round(s / step) * step
  if (s < JOIN_TOLERANCE * 2 || s > run.length - JOIN_TOLERANCE * 2) return null
  const at = run.at(s)
  const stretch = (from: number, to: number) => Array.from({ length: 33 }, (_, i) => run.at(from + ((to - from) * i) / 32))
  return {
    at: { x: tidy(at.x), y: tidy(at.y) },
    dir: run.dir(s),
    before: s,
    after: run.length - s,
    beforeMiddle: run.at(s / 2),
    afterMiddle: run.at((s + run.length) / 2),
    parts: [stretch(0, s), stretch(s, run.length)],
  }
}

/** The operations that cut `node` in two at `place`, the second part becoming a node with the id given. */
export function splitOps(node: Node, place: SplitPlace, newId: string): Op[] | null {
  if (node.type === 'wall') return splitWallOps(node, place.at, newId)?.ops ?? null
  const { id: _, order: __, ...rest } = node
  if (node.type === 'divider' && node.through?.length) {
    // Each part of a curved divider keeps the points it flows through on its side of the cut.
    const run = along(node)!
    const { through, ...plain } = rest as typeof rest & { through: Vec2[] }
    const first = through.filter((p) => run.project(p) < place.before - 1e-6)
    const second = through.filter((p) => run.project(p) > place.before + 1e-6)
    const kept = (points: Vec2[]) => (points.length > 0 ? points : null)
    return [
      { op: 'update_node', id: node.id, patch: { b: place.at, through: kept(first) } },
      { op: 'add_node', node: { ...plain, ...(second.length > 0 ? { through: second } : {}), id: newId, a: place.at, b: node.b } as NodeInput },
    ]
  }
  if (node.type === 'line' || node.type === 'divider') {
    // The ends keep their symbols: the first part its start, the second its end.
    const { startMarker, endMarker, ...plain } = rest as typeof rest & { startMarker?: unknown; endMarker?: unknown }
    return [
      { op: 'update_node', id: node.id, patch: { b: place.at, endMarker: null } },
      { op: 'add_node', node: { ...plain, ...(endMarker === undefined ? {} : { endMarker }), id: newId, a: place.at, b: node.b } as NodeInput },
    ]
  }
  if (node.type === 'polyline') {
    // The points before the cut stay with the first part, those after go to the second; a curve keeps its shape.
    const length = along(node)?.length ?? 0
    const first = polylinePiece(node, 0, place.before)
    const second = polylinePiece(node, place.before, length)
    if (!first || !second || length < 1e-6) return null
    const { startMarker, endMarker, ...plain } = rest as typeof rest & { startMarker?: unknown; endMarker?: unknown }
    return [
      { op: 'update_node', id: node.id, patch: { points: first, endMarker: null } },
      { op: 'add_node', node: { ...plain, ...(endMarker === undefined ? {} : { endMarker }), id: newId, points: second } as NodeInput },
    ]
  }
  return null
}

/**
 * What the trim tool would take away of something: the stretch between `from` and `to`, positions
 * along it from its start (lengths; for an ellipse, degrees round from where it starts, `from`
 * below 0 where the stretch runs on round a whole one past where it starts), of its `length`;
 * `piece`, that stretch as points.
 */
export interface TrimPlace {
  from: number
  to: number
  length: number
  piece: Vec2[]
}

/** What the trim tool works on: a straight wall, a line, a straight divider, a polyline or a curve (closed too), a rectangle, an ellipse, a circle or an arc. */
export const canTrim = (node: Node): boolean => canSplit(node) || node.type === 'ellipse' || loopPoints(node) !== null

/**
 * The points round a closed shape that is trimmed, from where it starts back to it: a rectangle's
 * corners, a polygon's, or the curve a closed curve draws, finely. Null for anything else.
 */
function loopPoints(node: Node): Vec2[] | null {
  if (node.type === 'rect') return node.width > 1e-6 && node.height > 1e-6 ? [...rectCorners(node), rectCorners(node)[0]] : null
  return node.type === 'polyline' && node.closed && node.points.length >= 3 ? curveFine(node.points, true, node.smooth) : null
}

/**
 * Where the corners of a rectangle or of a polyline of straight stretches are, along it: what stops
 * the trim tool where too little crosses it, so that it takes the side under the pointer away. The
 * ends of an open one are left out; a curve has none.
 */
function cornersAlong(node: Node, run: Run & { starts?: number[] }): number[] {
  if (!run.starts || !(node.type === 'rect' || (node.type === 'polyline' && !node.smooth))) return []
  return node.type === 'polyline' && !node.closed ? run.starts.slice(1) : run.starts
}

/**
 * The points of what can be trimmed or cut, from its start to its end: a straight wall's line, a
 * line, a divider, an open polyline (the curve it draws, finely, for a curve).
 */
function runPoints(node: Node): Vec2[] | null {
  if (node.type === 'wall') return wallArc(node) ? null : [node.a, node.b]
  // A curved divider runs on through no straight line, as a curved wall does not.
  if (node.type === 'divider') return node.through?.length ? null : [node.a, node.b]
  if (node.type === 'line') return [node.a, node.b]
  return node.type === 'polyline' && !node.closed && node.points.length >= 2 ? curveFine(node.points, false, node.smooth) : null
}

/** What cuts what is trimmed: runs of straight stretches (`paths`), and ellipses and arcs (`rounds`). */
interface Edges {
  paths: Vec2[][]
  rounds: Round[]
}

/**
 * What cuts what is trimmed, among what lies beside it: for a wall, the lines of the other walls,
 * so that what is left of it ends against them as a T; for anything else, the lines, dividers,
 * polylines and curves, rectangles, ellipses, circles, arcs and grid lines, and the faces of walls.
 */
function cuttingEdges(doc: Document, node: Node): Edges {
  const edges: Edges = { paths: [], rounds: [] }
  for (const other of childrenOf(doc, node.parent!)) {
    if (other.id === node.id || other.visible === false) continue
    if (node.type === 'wall') {
      if (other.type === 'wall') edges.paths.push(wallPoints(other))
      continue
    }
    if (other.type === 'line' || other.type === 'gridline') edges.paths.push([other.a, other.b])
    else if (other.type === 'divider') edges.paths.push(dividerLine(other))
    else if (other.type === 'polyline' && other.points.length >= 2) edges.paths.push(curveFine(other.points, other.closed, other.smooth))
    else if (other.type === 'rect') edges.paths.push([...rectCorners(other), rectCorners(other)[0]])
    else if (other.type === 'ellipse') edges.rounds.push(other)
    else if (other.type === 'wall') {
      const { left, right } = wallSides(other)
      edges.paths.push(wallParallel(other, -left), wallParallel(other, right))
    }
  }
  return edges
}

interface Box {
  minX: number
  minY: number
  maxX: number
  maxY: number
}
const boxOf = (points: Vec2[]): Box => ({
  minX: Math.min(...points.map((p) => p.x)),
  minY: Math.min(...points.map((p) => p.y)),
  maxX: Math.max(...points.map((p) => p.x)),
  maxY: Math.max(...points.map((p) => p.y)),
})
const meet = (a: Box, b: Box) => a.minX <= b.maxX + 1e-6 && b.minX <= a.maxX + 1e-6 && a.minY <= b.maxY + 1e-6 && b.minY <= a.maxY + 1e-6
const roundBox = (e: Round): Box => {
  const r = Math.max(e.rx, e.ry)
  return { minX: e.cx - r, minY: e.cy - r, maxX: e.cx + r, maxY: e.cy + r }
}

/** The edges in short runs, each with the box round it, so that a stretch far from one is passed over at once: a curve is many stretches. */
function inChunks(paths: Vec2[][]): { points: Vec2[]; box: Box }[] {
  return paths.flatMap((path) =>
    Array.from({ length: Math.ceil((path.length - 1) / 32) }, (_, k) => {
      const points = path.slice(k * 32, k * 32 + 33)
      return { points, box: boxOf(points) }
    }),
  )
}

/** Where the edges cross a run of points, as distances along it from its start. */
function cutsAlong(points: Vec2[], edges: Edges): number[] {
  const cuts: number[] = []
  const chunks = inChunks(edges.paths)
  const rounds = edges.rounds.map((round) => ({ round, box: roundBox(round) }))
  let start = 0
  for (let i = 0; i + 1 < points.length; i++) {
    const d = sub(points[i + 1], points[i])
    const piece = Math.hypot(d.x, d.y)
    const box = boxOf([points[i], points[i + 1]])
    for (const { points: edge, box: around } of chunks) {
      if (!meet(box, around)) continue
      for (let j = 0; j + 1 < edge.length; j++) {
        const e = sub(edge[j + 1], edge[j])
        const denom = cross(d, e)
        if (Math.abs(denom) < 1e-9) continue
        const between = sub(edge[j], points[i])
        const t = cross(between, e) / denom
        const u = cross(between, d) / denom
        if (t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-6 && u <= 1 + 1e-6) cuts.push(start + t * piece)
      }
    }
    for (const { round, box: around } of rounds) {
      if (meet(box, around)) for (const { t } of lineRound(points[i], d, round)) if (t >= -1e-9 && t <= 1 + 1e-9) cuts.push(start + t * piece)
    }
    start += piece
  }
  return cuts
}

/** Where the edges cross an ellipse or an arc, as degrees round from where it starts. */
function cutsRound(e: Round, edges: Edges): number[] {
  const start = arcOf(e)?.from ?? 0
  const cuts: number[] = []
  const box = roundBox(e)
  for (const { points: edge, box: around } of inChunks([...edges.paths, ...edges.rounds.filter((round) => meet(box, roundBox(round))).map(roundPoints)])) {
    if (!meet(box, around)) continue
    for (let j = 0; j + 1 < edge.length; j++) {
      for (const { t, angle } of lineRound(edge[j], sub(edge[j + 1], edge[j]), e)) if (t >= -1e-6 && t <= 1 + 1e-6) cuts.push(turn(angle - start))
    }
  }
  return cuts
}

/**
 * Where other things cross `node`, as positions along it (`along`), in order: its ends left out,
 * and on a whole ellipse, which has none, all of them.
 */
function cutsOf(doc: Document, node: Node, run: Run): number[] {
  return span('trim: crossings', () => crossings(doc, node, run))
}

function crossings(doc: Document, node: Node, run: Run): number[] {
  const edges = cuttingEdges(doc, node)
  if (node.type === 'ellipse') {
    // Closer to an end than a join's tolerance, round the ellipse.
    const near = ((JOIN_TOLERANCE / Math.max(node.rx, node.ry)) * 180) / Math.PI
    const cuts = cutsRound(node, edges).sort((p, q) => p - q)
    return arcOf(node) ? cuts.filter((s) => s > near && s < run.length - near) : cuts.filter((s, i) => i === 0 || s - cuts[i - 1] > near)
  }
  const loop = loopPoints(node)
  if (loop) {
    // Round a closed shape, which has no end: each crossing once, one on a corner or where it starts too.
    const cuts = cutsAlong(loop, edges)
      .map((s) => (s >= run.length - JOIN_TOLERANCE ? 0 : s))
      .sort((p, q) => p - q)
    return cuts.filter((s, i) => (i === 0 || s - cuts[i - 1] > JOIN_TOLERANCE) && (i === 0 || i < cuts.length - 1 || cuts[0] + run.length - s > JOIN_TOLERANCE))
  }
  const points = runPoints(node)
  return points ? cutsAlong(points, edges).filter((s) => s > JOIN_TOLERANCE && s < run.length - JOIN_TOLERANCE).sort((p, q) => p - q) : []
}

/** The points along a run of straight stretches `points` from `from` to `to`: where it starts, the corners between, where it ends; round a closed one, past where it starts. */
function stretchOf(points: Vec2[], from: number, to: number, closed: boolean): Vec2[] {
  const run = pathRun(points)
  const wrap = (s: number) => (closed ? ((s % run.length) + run.length) % run.length : s)
  const at = (s: number): Vec2 => {
    const p = run.at(wrap(s))
    return { x: tidy(p.x), y: tidy(p.y) }
  }
  // Each corner where it lies along the stretch, round once more for a closed one.
  const corners = (closed ? [-1, 0, 1, 2] : [0]).flatMap((round) => run.starts.map((s, i) => ({ s: s + round * run.length, p: points[i] })))
  const between = corners.filter((c) => c.s > from + 1e-6 && c.s < to - 1e-6).sort((a, b) => a.s - b.s)
  return [at(from), ...between.map((c) => ({ x: tidy(c.p.x), y: tidy(c.p.y) })), at(to)]
}

/**
 * What the trim tool takes away of `node` for a pointer at `p`, as CAD programs trim: the stretch
 * of it between the nearest places where other things cross it on either side of the pointer, or
 * from one of its ends to the nearest. A whole ellipse or circle has no end: it needs two crossings,
 * and loses what lies between them round it. Null when nothing crosses it, or it cannot be trimmed
 * (a curved wall, a closed shape).
 */
export function trimPlace(doc: Document, node: Node, p: Vec2): TrimPlace | null {
  const loop = loopPoints(node)
  const run = canTrim(node) && node.parent !== null && (node.type === 'ellipse' || loop || runPoints(node)) ? along(node) : null
  if (!run || run.length < 1e-6) return null
  // A whole ellipse, a rectangle and a closed polyline have no end: what is taken lies between two crossings.
  const whole = (node.type === 'ellipse' && !arcOf(node)) || loop !== null
  const enough = whole ? 2 : 1
  let cuts = cutsOf(doc, node, run)
  // Too little crosses it: a rectangle or a polyline of straight stretches loses the side under the pointer, from corner to corner.
  if (cuts.length < enough) cuts = [...new Set([...cuts, ...cornersAlong(node, run)])].sort((a, b) => a - b)
  if (cuts.length < enough) return null
  const s = run.project(p)
  const from = cuts.filter((cut) => cut < s).pop() ?? (whole ? cuts[cuts.length - 1] - run.length : 0)
  const to = cuts.find((cut) => cut > s) ?? (whole ? cuts[0] + run.length : run.length)
  const fine = node.type === 'rect' || (node.type === 'polyline' && !node.smooth)
  if (fine) return { from, to, length: run.length, piece: stretchOf(loop ?? runPoints(node)!, from, to, loop !== null) }
  const steps = Math.max(2, Math.ceil(((to - from) / run.length) * (node.type === 'ellipse' ? 90 : 32)))
  const at = (t: number) => run.at(loop ? ((t % run.length) + run.length) % run.length : t)
  return { from, to, length: run.length, piece: Array.from({ length: steps + 1 }, (_, i) => at(from + ((to - from) * i) / steps)) }
}

/**
 * What is left of a rectangle or a closed polyline once `place` is taken away: an open polyline
 * from where the stretch ends round to where it starts. A curve through its points keeps those it
 * flows through; a spline, points that pull it along what is left as it ran (`splineThrough`).
 */
function loopRest(node: NodeOf<'rect'> | NodeOf<'polyline'>, place: TrimPlace): Vec2[] | null {
  const from = place.to
  const to = place.from + place.length
  if (to - from < 1e-6) return null
  if (node.type === 'rect' || !node.smooth) return stretchOf(loopPoints(node)!, from, to, true)
  const curve = loopPoints(node)!
  const run = pathRun(curve)
  const wrap = (s: number) => ((s % run.length) + run.length) % run.length
  const at = (s: number): Vec2 => {
    const p = run.at(wrap(s))
    return { x: tidy(p.x), y: tidy(p.y) }
  }
  // Where each of its own points lies along the curve it draws (`CURVE_STEPS` pieces to each stretch), round once more past where it starts.
  const own = [0, 1].flatMap((round) => node.points.map((point, i) => ({ s: run.starts[i * CURVE_STEPS] + round * run.length, point })))
  const kept = own.filter((o) => o.s > from + JOIN_TOLERANCE && o.s < to - JOIN_TOLERANCE)
  if (node.smooth !== 'spline') return [at(from), ...kept.map((o) => ({ x: tidy(o.point.x), y: tidy(o.point.y) })), at(to)]
  const count = Math.max(8, Math.ceil(((to - from) / run.length) * curve.length))
  const shares = Array.from({ length: count + 1 }, (_, i) => i / count)
  const samples = shares.map((share) => at(from + (to - from) * share))
  return splineThrough(samples, shares, Math.max(1, kept.length + 1)).map((p) => ({ x: tidy(p.x), y: tidy(p.y) }))
}

/**
 * The points of an open polyline that draw the stretch of it between `from` and `to`, distances
 * along what it draws: those of its points in the stretch, and where it starts and ends. A curve
 * through its points keeps those it flows through, the stretch beside a cut changing a little; a
 * spline, points that pull it along that stretch as it ran (`splineThrough`).
 */
function polylinePiece(node: NodeOf<'polyline'>, from: number, to: number): Vec2[] | null {
  const points = node.points
  const curve = curveFine(points, false, node.smooth)
  const run = pathRun(curve)
  const at = (s: number): Vec2 => {
    const p = run.at(s)
    return { x: tidy(p.x), y: tidy(p.y) }
  }
  if (to - from < 1e-6) return null
  // Where along what it draws a point of its own lies (`step` pieces of it to each stretch).
  const where = (i: number, step: number) => (i * step >= curve.length - 1 ? run.length : run.starts[i * step])
  if (curve === points) return [at(from), ...points.filter((_, i) => where(i, 1) > from + 1e-6 && where(i, 1) < to - 1e-6), at(to)]
  if (node.smooth === 'spline') {
    // The spline drawn finely is `CURVE_STEPS` pieces to each of its stretches: the stretch kept, as points at even steps of its own measure.
    const ends = [run.locate(from), run.locate(to)]
    const samples = [at(from), ...curve.slice(ends[0].i + 1, ends[1].i + 1), at(to)]
    const measure = [ends[0].i + ends[0].f, ...curve.slice(ends[0].i + 1, ends[1].i + 1).map((_, k) => ends[0].i + 1 + k), ends[1].i + ends[1].f]
    const span = measure[measure.length - 1] - measure[0]
    if (span < 1e-9) return null
    const stretches = Math.ceil(measure[measure.length - 1] / CURVE_STEPS) - Math.floor(measure[0] / CURVE_STEPS)
    return splineThrough(samples, measure.map((m) => (m - measure[0]) / span), Math.max(1, stretches)).map((p) => ({ x: tidy(p.x), y: tidy(p.y) }))
  }
  // A curve flows through each of its points; those too near a cut go.
  return [at(from), ...points.filter((_, i) => where(i, CURVE_STEPS) > from + JOIN_TOLERANCE && where(i, CURVE_STEPS) < to - JOIN_TOLERANCE), at(to)]
}

/** The weights of the points of an open spline (`splinePoints`) of `count` points at `u`, in its own measure (0 at its start, one more for each stretch). */
function splineWeights(count: number, u: number): number[] {
  const degree = Math.min(3, count - 1)
  const spans = count - degree
  const knots = [...Array(degree).fill(0), ...Array.from({ length: spans + 1 }, (_, i) => i), ...Array(degree).fill(spans)]
  // Cox and de Boor's way, from the stretch `u` is in (the last one at the very end).
  const span = Math.min(spans - 1, Math.max(0, Math.floor(u))) + degree
  let weights: number[] = knots.map((_, i) => (i === span ? 1 : 0))
  for (let p = 1; p <= degree; p++) {
    weights = weights.map((_, i) => {
      const left = knots[i + p] - knots[i]
      const right = (knots[i + p + 1] ?? 0) - knots[i + 1]
      return (left > 0 ? ((u - knots[i]) / left) * weights[i] : 0) + (right > 0 && i + 1 < weights.length ? ((knots[i + p + 1] - u) / right) * weights[i + 1] : 0)
    })
  }
  return weights.slice(0, count)
}

/**
 * The points of a spline (`splinePoints`, open) that draws, as nearly as it can, the curve through
 * `samples`, each at its share `at` of the way along it: it starts and ends on the first and the
 * last, and has as few points as draw the others within half a millimetre (least squares), from
 * about as many as a spline of `stretches` stretches has. How a trimmed spline keeps its shape: a
 * spline's points pull it evenly, so no choice of them draws exactly part of another.
 */
function splineThrough(samples: Vec2[], at: number[], stretches: number): Vec2[] {
  const first = samples[0]
  const last = samples[samples.length - 1]
  let best: { points: Vec2[]; off: number } | null = null
  for (let count = Math.max(3, stretches + 1); count <= Math.min(200, stretches * 2 + 8); count++) {
    const degree = Math.min(3, count - 1)
    const rows = at.map((share) => splineWeights(count, share * (count - degree)))
    // The normal equations for the points between the two ends, which are fixed.
    const free = count - 2
    const m = Array.from({ length: free }, () => Array(free + 2).fill(0))
    rows.forEach((row, k) => {
      const rx = samples[k].x - row[0] * first.x - row[count - 1] * last.x
      const ry = samples[k].y - row[0] * first.y - row[count - 1] * last.y
      for (let i = 0; i < free; i++) {
        for (let j = 0; j < free; j++) m[i][j] += row[i + 1] * row[j + 1]
        m[i][free] += row[i + 1] * rx
        m[i][free + 1] += row[i + 1] * ry
      }
    })
    for (let c = 0; c < free; c++) {
      let pivot = c
      for (let r = c + 1; r < free; r++) if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r
      ;[m[c], m[pivot]] = [m[pivot], m[c]]
      if (Math.abs(m[c][c]) < 1e-12) continue
      for (let r = 0; r < free; r++) {
        if (r === c) continue
        const f = m[r][c] / m[c][c]
        for (let k = c; k < free + 2; k++) m[r][k] -= f * m[c][k]
      }
    }
    if (m.some((row, i) => Math.abs(row[i]) < 1e-12)) continue
    const points = [first, ...m.map((row, i) => ({ x: row[free] / row[i], y: row[free + 1] / row[i] })), last]
    const off = Math.max(...rows.map((row, k) => dist(samples[k], row.reduce((p, w, i) => add(p, scale(points[i], w)), { x: 0, y: 0 }))))
    if (!best || off < best.off - 1e-9) best = { points, off }
    if (off < 0.5) break
  }
  return best?.points ?? [first, last]
}

/**
 * The operations that take `place` (from `trimPlace`) away from `node`: an end is cut back to where
 * the stretch starts, and a stretch in the middle leaves two parts, the second a node with the id
 * given. A wall cut so ends against the wall that crossed it; a whole ellipse or circle becomes the
 * arc of it that is left.
 */
export function trimOps(node: Node, place: TrimPlace, newId: string): Op[] | null {
  const arc = node.type === 'ellipse' ? arcOf(node) : null
  const angle = (s: number) => tidy(turn((arc?.from ?? 0) + s))
  // Of a whole ellipse, what is left runs on round from where the stretch ends to where it starts.
  if (node.type === 'ellipse' && !arc) return place.to - place.from < place.length ? [{ op: 'update_node', id: node.id, patch: { from: angle(place.to), to: angle(place.from) } }] : null
  // A rectangle or a polygon is left open, as a polyline of the same look: a rectangle becomes one, with the id given.
  if (node.type === 'rect' || (node.type === 'polyline' && node.closed)) {
    const points = loopRest(node, place)
    if (!points || points.length < 2) return null
    if (node.type === 'polyline') return [{ op: 'update_node', id: node.id, patch: { points, closed: false } }]
    const { id, type: _, x: __, y: ___, width: ____, height: _____, rotation: ______, ...rest } = node
    return [
      { op: 'remove_node', id },
      { op: 'add_node', node: { ...rest, type: 'polyline', id: newId, points } as NodeInput },
    ]
  }
  const atStart = place.from <= 0
  const atEnd = place.to >= place.length
  if (atStart && atEnd) return null
  if (node.type === 'ellipse' && arc) {
    if (atStart) return [{ op: 'update_node', id: node.id, patch: { from: angle(place.to), to: arc.to } }]
    if (atEnd) return [{ op: 'update_node', id: node.id, patch: { from: arc.from, to: angle(place.from) } }]
    const { id: _, order: __, ...rest } = node
    return [
      { op: 'update_node', id: node.id, patch: { from: arc.from, to: angle(place.from) } },
      { op: 'add_node', node: { ...rest, id: newId, from: angle(place.to), to: arc.to } as NodeInput },
    ]
  }
  const run = along(node)
  if (!run || !runPoints(node)) return null
  const at = (s: number): Vec2 => {
    const p = run.at(s)
    return { x: tidy(p.x), y: tidy(p.y) }
  }
  if (node.type !== 'polyline') {
    if (atStart) return [{ op: 'update_node', id: node.id, patch: { a: at(place.to) } }]
    if (atEnd) return [{ op: 'update_node', id: node.id, patch: { b: at(place.from) } }]
    // In the middle: cut in two where the stretch ends, then the first part back to where it starts.
    const split = splitPlace(node, at(place.to))
    const ops = split && splitOps(node, split, newId)
    return ops && [...ops, { op: 'update_node', id: node.id, patch: { b: at(place.from) } }]
  }
  // A polyline keeps the corners before the stretch, and those after it.
  const before = atStart ? null : polylinePiece(node, 0, place.from)
  const after = atEnd ? null : polylinePiece(node, place.to, place.length)
  if (atStart) return after && [{ op: 'update_node', id: node.id, patch: { points: after } }]
  if (atEnd) return before && [{ op: 'update_node', id: node.id, patch: { points: before } }]
  if (!before || !after) return null
  const { id: _, order: __, startMarker: ___, ...rest } = node
  return [
    { op: 'update_node', id: node.id, patch: { points: before, endMarker: null } },
    { op: 'add_node', node: { ...rest, id: newId, points: after } as NodeInput },
  ]
}

/** What the extend tool would add to something: the end that runs on (`a` or `b`, the first or last point of a polyline), from where it is to where it would stop. */
export interface ExtendPlace {
  end: 'a' | 'b'
  from: Vec2
  to: Vec2
}

/**
 * What the extend tool does to `node` for a pointer at `p`, as CAD programs extend: the end nearer
 * the pointer, along it, runs straight on to the first thing in its way (what trims it: other
 * lines, polylines and curves, rectangles, ellipses, circles, arcs, grid lines and the faces of walls; for a wall, the line of another
 * wall, at a free end only). Null when nothing lies ahead, or it cannot be extended (a curved wall,
 * a curve, a closed shape).
 */
export function extendPlace(doc: Document, node: Node, p: Vec2): ExtendPlace | null {
  if (node.parent === null) return null
  if (node.type === 'polyline' && node.smooth) return null
  const points = runPoints(node)
  const run = points && along(node)
  if (!points || !run || run.length < 1e-6) return null
  const end = run.project(p) < run.length / 2 ? 'a' : 'b'
  const tip = end === 'a' ? points[0] : points[points.length - 1]
  if (node.type === 'wall') {
    // A wall ends against the line of the next wall, as Extend in the menu does; a joined end does not move.
    const patch = extendWallOps(doc, [node]).flatMap((op) => (op.op === 'update_node' ? [op.patch as Record<string, Vec2>] : []))[0]
    return patch?.[end] ? { end, from: tip, to: patch[end] } : null
  }
  const behind = end === 'a' ? points[1] : points[points.length - 2]
  const d = sub(tip, behind)
  const reach = Math.hypot(d.x, d.y)
  if (reach < 1e-9) return null
  const dir = scale(d, 1 / reach)
  let ahead = Infinity
  const edges = cuttingEdges(doc, node)
  for (const round of edges.rounds) for (const { t } of lineRound(tip, dir, round)) if (t > JOIN_TOLERANCE && t < ahead) ahead = t
  for (const edge of edges.paths) {
    for (let j = 0; j + 1 < edge.length; j++) {
      const e = sub(edge[j + 1], edge[j])
      const denom = cross(dir, e)
      if (Math.abs(denom) < 1e-9) continue
      const between = sub(edge[j], tip)
      const t = cross(between, e) / denom
      const u = cross(between, dir) / denom
      // What the end already touches is not in its way.
      if (t > JOIN_TOLERANCE && t < ahead && u >= -1e-6 && u <= 1 + 1e-6) ahead = t
    }
  }
  if (!Number.isFinite(ahead)) return null
  const to = add(tip, scale(dir, ahead))
  return { end, from: tip, to: { x: tidy(to.x), y: tidy(to.y) } }
}

/** The operation that extends `node` as `place` (from `extendPlace`) says. */
export function extendOps(node: Node, place: ExtendPlace): Op[] | null {
  if (node.type === 'wall' || node.type === 'line' || node.type === 'divider') return [{ op: 'update_node', id: node.id, patch: { [place.end]: place.to } }]
  if (node.type !== 'polyline' || node.points.length < 2) return null
  const points = place.end === 'a' ? [place.to, ...node.points.slice(1)] : [...node.points.slice(0, -1), place.to]
  return [{ op: 'update_node', id: node.id, patch: { points } }]
}
