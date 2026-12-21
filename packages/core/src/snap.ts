import { boundsContainPoint, dist, type Bounds, type Vec2 } from './geometry'
import { kindOf } from './kinds'
import { count, span as measured } from './perf'
import { lineMeetsRound, nearestOnRound, normalFeet, quadrantsOf, roundsCross, tangentPoints, type OnRound, type Round } from './round'
import type { Registry } from './registry'
import { heldItems, sceneBounds, snapPointsOf, type SceneItem } from './scene'
import type { Document, Node } from './schema'

/**
 * Snapping: where a point being placed lands on what is already drawn, and how something being
 * moved lines up with the things around it. Both are worked out from the scene alone, so they
 * know nothing of node types beyond what each kind says of itself (`snapPoints`, `snapLines`,
 * `snapRounds`).
 */

/**
 * What a point snapped to: a point of an object, the centre of a shape, the middle of a line,
 * a quadrant point of a circle or an ellipse (the end of one of its axes), where two lines cross,
 * the foot of a perpendicular, where a line touches a circle, the nearest place on a line, a place
 * lined up with points around it, a place on a line carried on past its end, or a place on the
 * line through the start parallel to a line the pointer rested on.
 */
export type SnapKind = 'point' | 'centre' | 'quadrant' | 'middle' | 'crossing' | 'perpendicular' | 'tangent' | 'edge' | 'aligned' | 'extension' | 'parallel'

/** Every kind of snap, in the order they are listed to be switched on and off. */
export const SNAP_KINDS: readonly SnapKind[] = ['point', 'middle', 'centre', 'quadrant', 'crossing', 'perpendicular', 'tangent', 'edge', 'extension', 'parallel', 'aligned']

export interface Snap {
  p: Vec2
  kind: SnapKind
  /** For a place lined up with points around it: the lines from each of those points to it, to be shown. */
  guides?: [Vec2, Vec2][]
  /** For the nearest place on a straight line: the stretch of it, which a line drawn next may be held parallel to. */
  along?: [Vec2, Vec2]
}

export interface SnapOptions {
  /** Items that are not snapped to: usually the one being drawn or dragged. */
  exclude?: string[]
  /**
   * Where the line being drawn starts. With it, the foot of a perpendicular from there onto a line
   * is offered. Several for a point between two lines, such as a point of a polyline dragged: each
   * of its neighbours.
   */
  from?: Vec2 | Vec2[]
  /**
   * Points to line up with, besides `from`: in the editor, those the pointer rested on lately.
   * Lining up with every point of a drawing would find a line almost anywhere in a full plan.
   */
  aligners?: Vec2[]
  /**
   * Lines carried on past an end, each as the end and the way it goes on: in the editor, those
   * of the lines ending at a point the pointer rested on. A point near one is taken on it.
   */
  extensions?: { from: Vec2; dir: Vec2 }[]
  /**
   * Lines through the start of what is drawn, each going the way of a line `to` (its two ends):
   * in the editor, those the pointer rested on lately. A point near one is taken on it, both ways
   * from the start, `to` shown with it; square to `to` with `square` (a perpendicular).
   */
  parallels?: { from: Vec2; dir: Vec2; to: [Vec2, Vec2]; square?: boolean }[]
  /** Kinds of snap not offered (switched off by the user). */
  off?: readonly SnapKind[]
  /** The pointer as the grid would have it. A line with nothing more precise nearby is then taken at the place nearest to this, so that going along a level or upright line still goes by grid steps. */
  gridded?: Vec2
}

/** Which is kept of two places equally near the pointer: the more specific. The centre of a circle is also one of its points, and is called its centre. */
const RANK: Record<SnapKind, number> = { centre: 0, point: 1, quadrant: 2, crossing: 3, middle: 4, perpendicular: 5, tangent: 6, edge: 7, aligned: 8, extension: 9, parallel: 10 }
/** A line that turns by less than this (radians, 12°) at a point is a curve passing through it, not a corner. */
const CORNER = Math.PI / 15
/** No more than this many stretches of line near the pointer are tried against one another for crossings. */
const MAX_NEAR = 60
/** No more than this many rounds near the pointer are tried against one another and against those stretches. */
const MAX_ROUNDS = 20
/** How many lines a line drawn may be held parallel to at once (each gives two ways). */
const MAX_PARALLELS = 4

/** The lines of an item that can be snapped onto, each as the points it goes through. */
export function snapLinesOf(item: SceneItem): Vec2[][] {
  const drawn = item.prims.flatMap((p) => (p.kind === 'path' && !p.texture && p.backdrop !== 'floor' && p.points.length > 1 ? [p.closed ? [...p.points, p.points[0]] : p.points] : []))
  return kindOf(item.node).snapLines?.(item.node, drawn) ?? drawn
}

/**
 * The circles, ellipses and arcs of an item that can be snapped onto, as they are (`round.ts`):
 * those its kind gives, else the ellipses it draws, unless its kind says what its lines are.
 */
export function snapRoundsOf(item: SceneItem): Round[] {
  const kind = kindOf(item.node)
  if (kind.snapRounds) return kind.snapRounds(item.node)
  if (kind.snapLines) return []
  return item.prims.flatMap((p) => (p.kind === 'ellipse' && !p.texture && !p.backdrop && p.rx > 0 && p.ry > 0 ? [{ cx: p.cx, cy: p.cy, rx: p.rx, ry: p.ry, rotation: p.rotation }] : []))
}

/** The point of a-b nearest to `p`, and how far along it is as a fraction. */
function nearestOn(p: Vec2, a: Vec2, b: Vec2): { at: Vec2; t: number } {
  const d = { x: b.x - a.x, y: b.y - a.y }
  const length2 = d.x * d.x + d.y * d.y
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / length2))
  return { at: { x: a.x + d.x * t, y: a.y + d.y * t }, t }
}

/** One straight stretch of a line near the pointer. `corners` says whether each of its ends is a corner (or the end of the line) rather than a point a curve passes through. */
interface Stretch {
  a: Vec2
  b: Vec2
  corners: [boolean, boolean]
}

/** Whether a line turns sharply at point `i`; its two ends count as corners. */
function isCorner(line: Vec2[], i: number): boolean {
  if (i <= 0 || i >= line.length - 1) return true
  const turn = Math.atan2(line[i + 1].y - line[i].y, line[i + 1].x - line[i].x) - Math.atan2(line[i].y - line[i - 1].y, line[i].x - line[i - 1].x)
  return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > CORNER
}

/**
 * Where a point being placed at `at` snaps to among what is drawn, within `reach` (in mm: a
 * number of screen pixels at the current zoom), or null when nothing is near enough.
 *
 * Offered, nearest first and the more specific first when equally near: the points each object
 * gives to snap to and the corners of its lines, the centre and the quadrant points of a circle or
 * an ellipse, the places where two lines cross (a circle and a line, or two circles, worked out on
 * the curves), the middle of a straight line, and the foot of the perpendicular from `from` (from
 * each, when several) and where a line from it touches a circle. With none of those in reach, the
 * place upright from one point and level with another, of `aligners` and `from`, where both are in
 * reach; then a line of `extensions` carried on, or of `parallels` through the start, where it
 * meets a line or one of those levels if that is in reach; then a line itself, the place on it nearest to the pointer; then a place upright or level
 * with one of them, the grid saying where along.
 */
export function snapTo(scene: SceneItem[], at: Vec2, reach: number, options: SnapOptions = {}): Snap | null {
  return measured('snap', () => snapNow(scene, at, reach, options))
}

/** What an item offers to snap to by its points alone, and the box around those and everything it draws. */
interface Pointed {
  points: Vec2[]
  centre: Vec2 | null | undefined
  box: Bounds | null
}

/**
 * The points of each item, worked out once for it rather than at every movement of the pointer:
 * a scene item is not changed once built (an edit builds a new one), so it can be the key.
 */
const pointed = new WeakMap<SceneItem, Pointed>()

function pointsOf(item: SceneItem): Pointed {
  const known = pointed.get(item)
  if (known) return known
  const centre = kindOf(item.node).centre?.(item.node)
  const points = snapPointsOf(item)
  // A point may lie outside what is drawn (the centre of an arc does): the box holds them all.
  let box = item.bounds ? { ...item.bounds } : null
  for (const p of centre ? [...points, centre] : points) {
    if (!box) box = { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y }
    else {
      box.minX = Math.min(box.minX, p.x)
      box.minY = Math.min(box.minY, p.y)
      box.maxX = Math.max(box.maxX, p.x)
      box.maxY = Math.max(box.maxY, p.y)
    }
  }
  const found = { points, centre, box }
  pointed.set(item, found)
  return found
}

function snapNow(scene: SceneItem[], at: Vec2, reach: number, options: SnapOptions): Snap | null {
  const { exclude = [], gridded, aligners = [], extensions = [], parallels = [], off = [] } = options
  const starts = options.from === undefined ? [] : Array.isArray(options.from) ? options.from : [options.from]
  const wanted = (kind: SnapKind) => !off.includes(kind)
  let best: Snap | null = null
  let nearest = Infinity
  const offer = (p: Vec2, kind: SnapKind) => {
    const d = dist(p, at)
    if (d > reach || !wanted(kind)) return
    if (d < nearest - 1e-9 || (best !== null && Math.abs(d - nearest) <= 1e-9 && RANK[kind] < RANK[best.kind])) {
      best = { p, kind }
      nearest = d
    }
  }

  const near: Stretch[] = []
  /** The rounds near the pointer, with the place on each nearest to it. */
  const rounds: { round: Round; here: OnRound }[] = []
  let looked = 0
  for (const item of scene) {
    if (exclude.includes(item.id)) continue
    const { points, centre, box } = pointsOf(item)
    // Nothing of an item out of reach is near enough: neither its points nor its lines.
    if (!box || !boundsContainPoint(box, at, reach)) continue
    looked++
    // The centre of a circle is one of its points too, and goes with centres when they are switched off.
    for (const q of points) if (!centre || wanted('centre') || dist(q, centre) > 1e-9) offer(q, 'point')
    if (centre) offer(centre, 'centre')
    if (!item.bounds || !boundsContainPoint(item.bounds, at, reach)) continue
    for (const round of snapRoundsOf(item)) {
      // A round smaller than the reach is a mark (a dot at the end of a line), not a shape to point at.
      if (Math.max(round.rx, round.ry) < reach) continue
      offer({ x: round.cx, y: round.cy }, 'centre')
      const here = nearestOnRound(round, at)
      if (dist(here.p, at) > reach) continue
      rounds.push({ round, here })
      for (const q of quadrantsOf(round)) offer(q, 'quadrant')
      for (const from of starts) {
        for (const foot of normalFeet(round, from)) if (dist(foot.p, from) > 1e-6) offer(foot.p, 'perpendicular')
        for (const touch of tangentPoints(round, from)) offer(touch.p, 'tangent')
      }
    }
    for (const line of snapLinesOf(item)) {
      for (let i = 0; i + 1 < line.length; i++) {
        const [a, b] = [line[i], line[i + 1]]
        if (dist(nearestOn(at, a, b).at, at) > reach) continue
        near.push({ a, b, corners: [isCorner(line, i), isCorner(line, i + 1)] })
      }
    }
  }
  count('snap: items near the pointer', looked)

  for (const { a, b, corners } of near) {
    if (corners[0]) offer(a, 'point')
    if (corners[1]) offer(b, 'point')
    // The middle of a straight line means something; the middle of one small stretch of a curve
    // does not, and nor does one so close to both ends that they would be snapped to instead.
    if (corners[0] && corners[1] && dist(a, b) > 4 * reach) offer({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 'middle')
    for (const from of starts) {
      const d = { x: b.x - a.x, y: b.y - a.y }
      const length2 = d.x * d.x + d.y * d.y
      const t = length2 === 0 ? -1 : ((from.x - a.x) * d.x + (from.y - a.y) * d.y) / length2
      const foot = { x: a.x + d.x * t, y: a.y + d.y * t }
      // A line started on this very line has no perpendicular to it.
      if (t >= 0 && t <= 1 && dist(foot, from) > 1e-6) offer(foot, 'perpendicular')
    }
  }
  const tried = near.slice(0, MAX_NEAR)
  for (let i = 0; i < tried.length; i++) {
    for (let j = i + 1; j < tried.length; j++) {
      const [p, q] = [tried[i], tried[j]]
      const r = { x: p.b.x - p.a.x, y: p.b.y - p.a.y }
      const s = { x: q.b.x - q.a.x, y: q.b.y - q.a.y }
      const denominator = r.x * s.y - r.y * s.x
      if (Math.abs(denominator) < 1e-9) continue
      const between = { x: q.a.x - p.a.x, y: q.a.y - p.a.y }
      const t = (between.x * s.y - between.y * s.x) / denominator
      const u = (between.x * r.y - between.y * r.x) / denominator
      if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) continue
      // Two stretches that follow one another meet at the point they share, which is no crossing.
      const ends = (v: number) => v < 1e-9 || v > 1 - 1e-9
      if (ends(t) && ends(u)) continue
      offer({ x: p.a.x + r.x * t, y: p.a.y + r.y * t }, 'crossing')
    }
  }
  // Where a round crosses a line, or another round, on the curve itself.
  const roundsTried = rounds.slice(0, MAX_ROUNDS)
  for (let i = 0; i < roundsTried.length; i++) {
    const { round, here } = roundsTried[i]
    for (const { a, b } of tried) {
      for (const meeting of lineMeetsRound(round, a, { x: b.x - a.x, y: b.y - a.y })) if (meeting.t >= -1e-9 && meeting.t <= 1 + 1e-9) offer(meeting.p, 'crossing')
    }
    for (let j = i + 1; j < roundsTried.length; j++) for (const p of roundsCross(round, roundsTried[j].round, { angle: here.angle, reach })) offer(p, 'crossing')
  }
  if (best) return best

  // Lined up with the points given: upright from the nearest across, level with the nearest up and down.
  let upright: Vec2 | null = null
  let level: Vec2 | null = null
  const line = (q: Vec2) => {
    const dx = Math.abs(q.x - at.x)
    const dy = Math.abs(q.y - at.y)
    if (dx <= reach && dist(q, at) > reach && (!upright || dx < Math.abs(upright.x - at.x) - 1e-9)) upright = q
    if (dy <= reach && dist(q, at) > reach && (!level || dy < Math.abs(level.y - at.y) - 1e-9)) level = q
  }
  for (const q of aligners) line(q)
  for (const q of starts) line(q)
  const [x, y] = wanted('aligned') ? [upright as Vec2 | null, level as Vec2 | null] : [null, null]
  if (x && y) {
    const p = { x: x.x, y: y.y }
    return { p, kind: 'aligned', guides: [[x, p], [y, p]] }
  }

  // On a line carried on past its end, and where that meets a line or a level or upright line
  // through a point rested on: the place nearest to the pointer, within reach.
  let carried: Snap | null = null
  let meeting = false
  let gap = Infinity
  // A place where it meets something is preferred to one merely on it; of those alike, the nearer.
  // Parallels go the same way: lines through the start, each way, the line they follow shown too.
  const lines = [
    ...(wanted('extension') ? extensions.map((line) => ({ ...line, kind: 'extension' as const, shown: [] as [Vec2, Vec2][] })) : []),
    ...parallels
      .slice(0, MAX_PARALLELS)
      .filter(({ square }) => wanted(square ? 'perpendicular' : 'parallel'))
      .flatMap(({ from, dir, to, square }) => [dir, { x: -dir.x, y: -dir.y }].map((way) => ({ from, dir: way, kind: square ? ('perpendicular' as const) : ('parallel' as const), shown: [to] }))),
  ]
  let kind: SnapKind = 'extension'
  let shown: [Vec2, Vec2][] = []
  const take = (p: Vec2, guides: [Vec2, Vec2][], meets: boolean, d = dist(p, at)) => {
    if (d > reach || (meeting && !meets) || (meets === meeting && d >= gap)) return
    carried = { p, kind, guides: [...guides, ...shown] }
    meeting = meets
    gap = d
  }
  for (const line of lines) {
    const { from: q, dir } = line
    kind = line.kind
    shown = line.shown
    const ahead = (at.x - q.x) * dir.x + (at.y - q.y) * dir.y
    const foot = { x: q.x + dir.x * ahead, y: q.y + dir.y * ahead }
    // Over the end itself, the end is what is pointed at.
    if (ahead <= reach || dist(foot, at) > reach) continue
    // Along it, by grid steps when the grid is on, as along a line drawn.
    const g = gridded && (gridded.x - q.x) * dir.x + (gridded.y - q.y) * dir.y
    const stepped = g ? { x: q.x + dir.x * g, y: q.y + dir.y * g } : foot
    const on = g && g > 0 && dist(stepped, at) <= 3 * reach ? stepped : foot
    take(on, [[q, on]], false, dist(foot, at))
    const meets = (a: Vec2, b: Vec2, guide?: Vec2) => {
      const s = { x: b.x - a.x, y: b.y - a.y }
      const denominator = dir.x * s.y - dir.y * s.x
      if (Math.abs(denominator) < 1e-9) return
      const between = { x: a.x - q.x, y: a.y - q.y }
      const t = (between.x * s.y - between.y * s.x) / denominator
      const u = (between.x * dir.y - between.y * dir.x) / denominator
      // A drawn line is met within its length; a level or upright line through a point anywhere.
      if (t <= 0 || (!guide && (u < -1e-9 || u > 1 + 1e-9))) return
      const p = { x: q.x + dir.x * t, y: q.y + dir.y * t }
      take(p, guide ? [[q, p], [guide, p]] : [[q, p]], true)
    }
    for (const { a, b } of near) meets(a, b)
    // Where it meets a round near the pointer, ahead of the end.
    for (const { round } of rounds) for (const meeting of lineMeetsRound(round, q, dir)) if (meeting.t > 0) take(meeting.p, [[q, meeting.p]], true)
    if (x) meets(x, { x: x.x, y: x.y + 1 }, x)
    if (y) meets(y, { x: y.x + 1, y: y.y }, y)
    // Where it crosses another of these lines (going on parallel to a wall, to the line square from where a run of walls began).
    for (const other of lines) if (other.from !== q || other.dir !== dir) meets(other.from, { x: other.from.x + other.dir.x, y: other.from.y + other.dir.y }, other.from)
  }
  if (carried) return carried

  let edge: Snap | null = null
  let closest = Infinity
  for (const { a, b } of wanted('edge') ? near : []) {
    const here = nearestOn(at, a, b).at
    if (dist(here, at) >= closest) continue
    closest = dist(here, at)
    const stepped = gridded ? nearestOn(gridded, a, b).at : here
    edge = { p: dist(stepped, at) <= 3 * reach ? stepped : here, kind: 'edge', along: [a, b] }
  }
  // On a round, the place nearest to the pointer, never by grid steps: they are not along it.
  for (const { here } of wanted('edge') ? rounds : []) {
    if (dist(here.p, at) >= closest) continue
    closest = dist(here.p, at)
    edge = { p: here.p, kind: 'edge' }
  }
  if (edge || (!x && !y)) return edge
  const along = gridded ?? at
  const p = x ? { x: x.x, y: along.y } : { x: along.x, y: y!.y }
  return { p, kind: 'aligned', guides: [[(x ?? y)!, p]] }
}

/** Something that can be lined up with: the box around it, and the points it gives to snap to. */
export interface Alignable {
  bounds: Bounds
  points: Vec2[]
  /** The node it stands for, to say what was lined up with. */
  id?: string
}

/** A thing with more points than this lines up by its box alone: matching them all would find a fit almost anywhere. */
const ALIGN_POINTS = 12
/** A group holding more things than this, of those kept, lines up by its own box alone, so that each movement stays quick. */
const ALIGN_HELD = 2000

/**
 * What a move of the items `ids` of a scene lines up by, the box around them with their points,
 * and with: each other item that `keep` keeps (in the editor, those in sight) by its box and its
 * points. A group counts as itself and as each thing it holds, however deeply, so that a thing
 * lines up with one wall of a plan whose walls were grouped together. Pictures to trace over are
 * not lined up with.
 */
export function alignables(scene: SceneItem[], doc: Document, registry: Registry, ids: ReadonlySet<string>, keep: (bounds: Bounds) => boolean = () => true): { moving: Alignable | null; others: Alignable[] } {
  const points = (items: SceneItem[]) => {
    const all = items.flatMap(snapPointsOf)
    return all.length > ALIGN_POINTS ? [] : all
  }
  // Something inside a group may be what is moved, picked in the Structure panel, or be in a group that is.
  const moved = (node: Node, group: string) => {
    for (let at: Node | undefined = node; at && at.id !== group; at = doc.nodes[at.parent ?? '']) if (ids.has(at.id)) return true
    return false
  }
  const counts = (item: SceneItem): item is SceneItem & { bounds: Bounds } => !!item.bounds && item.node.type !== 'image' && keep(item.bounds)
  const others = scene.flatMap((item): Alignable[] => {
    if (ids.has(item.id) || !counts(item)) return []
    const held = item.node.type === 'group' ? heldItems(doc, item.id, registry).filter((one) => !moved(one.node, item.id) && counts(one)) : []
    return [item, ...(held.length > ALIGN_HELD ? [] : held)].map((one) => ({ bounds: one.bounds!, points: points([one]), id: one.id }))
  })
  const mine = scene.filter((item) => ids.has(item.id))
  const bounds = sceneBounds(mine)
  return { moving: bounds && { bounds, points: points(mine) }, others }
}

export interface MoveSnap {
  /** The movement to make instead of the one asked for. */
  d: Vec2
  /** Whether the movement was changed along X, and along Y. Where it was not, the caller is free to round it to the grid. */
  x: boolean
  y: boolean
  /** What it was lined up by along each axis, where it was. */
  why: { x: AlignCandidate | null; y: AlignCandidate | null }
}

/** A side of a box (left and right along X, top and bottom along Y), its middle, or one of the thing's points. */
export type MarkName = 'left' | 'right' | 'top' | 'bottom' | 'middle' | 'point'

/**
 * One way what is moved could be lined up along an axis: against a neighbour in its row
 * (`touch`), a side, middle or point on another's (`line`), or at equal gaps from its neighbours
 * (`space`, for which `target` and `other` say nothing).
 */
export interface AlignCandidate {
  rule: 'touch' | 'line' | 'space'
  axis: 'x' | 'y'
  /** What to add to the movement along the axis. */
  change: number
  /** Which part of what is moved, and which of the other thing, it brings together. */
  own: MarkName
  target: MarkName
  /** The other thing, as an index into the list it was found in; -1 for equal gaps. */
  other: number
}

/** Whether a way of lining up is not to be taken, given what it lines up with: one a drag was pulled away from (the editor's `refusals.ts`). */
export type SkipCandidate = (candidate: AlignCandidate, other: Alignable | undefined) => boolean

export interface MoveGuides {
  /** Lines to show where what is moved lines up with something: each from the one to the other. */
  lines: [Vec2, Vec2][]
  /** Equal gaps to show, each as the stretch of empty space it is. */
  gaps: [Vec2, Vec2][]
  /** Whether the lines are dashed: a line carried on past its end is. */
  dashed?: boolean
}

type Axis = 'x' | 'y'
const across = (axis: Axis): Axis => (axis === 'x' ? 'y' : 'x')
const span = (b: Bounds, axis: Axis): [number, number] => (axis === 'x' ? [b.minX, b.maxX] : [b.minY, b.maxY])
const pointOn = (axis: Axis, along: number, other: number): Vec2 => (axis === 'x' ? { x: along, y: other } : { x: other, y: along })

/**
 * A value along an axis that can be lined up with, and the stretch of the other axis it is found
 * over. The sides and middle of a box line up with those of other boxes, and points with points:
 * matching everything with everything would find something to snap to almost anywhere.
 */
interface Mark {
  v: number
  from: number
  to: number
  /** A side of the box, its middle, or one of the thing's points. */
  at: 'side' | 'middle' | 'point'
  /** How long the thing is along the axis. */
  size: number
  name: MarkName
}

const sideNames = (axis: Axis): [MarkName, MarkName] => (axis === 'x' ? ['left', 'right'] : ['top', 'bottom'])

function marks(thing: Alignable, axis: Axis, d: Vec2 = { x: 0, y: 0 }): Mark[] {
  const [lo, hi] = span(thing.bounds, axis)
  const [from, to] = span(thing.bounds, across(axis)).map((v) => v + d[across(axis)])
  const size = hi - lo
  const [low, high] = sideNames(axis)
  return [
    ...([[lo, 'side', low], [(lo + hi) / 2, 'middle', 'middle'], [hi, 'side', high]] as const).map(([v, at, name]) => ({ v: v + d[axis], from, to, at, size, name })),
    ...thing.points.map((p) => ({ v: p[axis] + d[axis], from: p[across(axis)] + d[across(axis)], to: p[across(axis)] + d[across(axis)], at: 'point' as const, size, name: 'point' as const })),
  ]
}

/** How much larger than the other one of two things may be for the side of one to line up with the middle of the other. */
const SIDE_TO_MIDDLE = 2

/**
 * Whether two marks may be lined up: points with points, sides with sides, middles with middles,
 * and a side with a middle only between things of about the same size. The middle of a long wall
 * is no place for the side of a unit set against it.
 */
function matches(mark: Mark, target: Mark): boolean {
  if ((mark.at === 'point') !== (target.at === 'point')) return false
  if (mark.at === 'point' || mark.at === target.at) return true
  const [small, large] = [Math.min(mark.size, target.size), Math.max(mark.size, target.size)]
  return large <= SIDE_TO_MIDDLE * small
}

/** The things beside what is moved along an axis: those it would pass in front of if it slid that way. */
function mates(moving: Alignable, others: Alignable[], axis: Axis, d: Vec2): Bounds[] {
  const [from, to] = span(moving.bounds, across(axis)).map((v) => v + d[across(axis)])
  return others.map((o) => o.bounds).filter((b) => span(b, across(axis))[0] < to && span(b, across(axis))[1] > from)
}

/** A place along an axis where what is moved would stand at equal gaps from its neighbours, with those gaps. */
interface Spacing {
  /** Where its near side would be. */
  lo: number
  gaps: [number, number][]
}

function spacings(moving: Alignable, others: Alignable[], axis: Axis, d: Vec2, reach: number): Spacing[] {
  const [lo, hi] = span(moving.bounds, axis).map((v) => v + d[axis])
  const width = hi - lo
  const row = mates(moving, others, axis, d).map((b) => span(b, axis))
  // Its neighbours on either side: the nearest thing that ends before it, the nearest that starts after it.
  const before = row.filter((s) => s[1] <= lo + reach).sort((p, q) => q[1] - p[1])[0]
  const after = row.filter((s) => s[0] >= hi - reach).sort((p, q) => p[0] - q[0])[0]
  const found: Spacing[] = []
  // Halfway between its two neighbours.
  if (before && after && after[0] - before[1] > width) {
    const at = (before[1] + after[0] - width) / 2
    found.push({ lo: at, gaps: [[before[1], at], [at + width, after[0]]] })
  }
  // As far from its neighbour as that one is from the next one along.
  if (before) {
    const further = row.filter((s) => s[1] <= before[0]).sort((p, q) => q[1] - p[1])[0]
    if (further && before[0] - further[1] > 0) found.push({ lo: before[1] + before[0] - further[1], gaps: [[further[1], before[0]], [before[1], before[1] + before[0] - further[1]]] })
  }
  if (after) {
    const further = row.filter((s) => s[0] >= after[1]).sort((p, q) => p[0] - q[0])[0]
    if (further && further[0] - after[1] > 0) found.push({ lo: after[0] - (further[0] - after[1]) - width, gaps: [[after[0] - (further[0] - after[1]), after[0]], [after[1], further[0]]] })
  }
  return found
}

/**
 * Every way what is moved by `d` could be lined up along `axis`, however far: against each
 * neighbour in its row, side to facing side; each side, middle and point of its own on those of
 * every other thing that `matches` allows; and the places at equal gaps from its neighbours (found
 * within `reach`). `alignMove` picks among them; a log of moves lists the nearest of each kind.
 */
export function alignCandidates(moving: Alignable, others: Alignable[], d: Vec2, axis: 'x' | 'y', reach: number): AlignCandidate[] {
  const found: AlignCandidate[] = []
  const [lo, hi] = span(moving.bounds, axis).map((v) => v + d[axis])
  const [from, to] = span(moving.bounds, across(axis)).map((v) => v + d[across(axis)])
  const [low, high] = sideNames(axis)
  const own = marks(moving, axis, d)
  others.forEach((other, i) => {
    const [olo, ohi] = span(other.bounds, axis)
    const [ofrom, oto] = span(other.bounds, across(axis))
    if (ofrom < to && oto > from) {
      found.push({ rule: 'touch', axis, change: ohi - lo, own: low, target: high, other: i }, { rule: 'touch', axis, change: olo - hi, own: high, target: low, other: i })
    }
    for (const target of marks(other, axis)) for (const mark of own) if (matches(mark, target)) found.push({ rule: 'line', axis, change: target.v - mark.v, own: mark.name, target: target.name, other: i })
  })
  for (const spacing of spacings(moving, others, axis, d, reach)) found.push({ rule: 'space', axis, change: spacing.lo - lo, own: low, target: low, other: -1 })
  return found
}

/**
 * How a movement by `d` should be adjusted so that what is moved lines up with what is around
 * it, along each axis on its own. First, within `touchReach`, it goes against a neighbour in its
 * row, side to facing side, as units of a kitchen are set side by side. Failing that, within
 * `reach`, the sides and the middle of its box are tried against those of every other thing
 * (`matches`), and its points against their points. Only where nothing lines up is it put at equal
 * gaps from its neighbours. At each of these steps the nearest wins. What `skip` turns down is
 * left out, so that the next best is taken.
 */
export function alignMove(moving: Alignable, others: Alignable[], d: Vec2, reach: number, touchReach = 2 * reach, skip?: SkipCandidate): MoveSnap {
  const candidates = (axis: Axis) => {
    const all = alignCandidates(moving, others, d, axis, reach)
    return skip ? all.filter((c) => !skip(c, others[c.other])) : all
  }
  const fix = (axis: Axis): AlignCandidate | null => {
    const all = candidates(axis)
    const nearest = (rule: AlignCandidate['rule'], within: number) => {
      let best: AlignCandidate | null = null
      for (const one of all) if (one.rule === rule && Math.abs(one.change) <= within && (best === null || Math.abs(one.change) < Math.abs(best.change))) best = one
      return best
    }
    return nearest('touch', touchReach) ?? nearest('line', reach) ?? nearest('space', reach)
  }
  /** Set against `against` along the other axis, in line with it along this one, within `touchReach`: side to same side, or middles. */
  const inLine = (axis: Axis, against: AlignCandidate | null): AlignCandidate | null => {
    if (against?.rule !== 'touch') return null
    let best: AlignCandidate | null = null
    for (const one of candidates(axis)) {
      if (one.rule === 'line' && one.other === against.other && one.own === one.target && one.own !== 'point' && Math.abs(one.change) <= touchReach && (best === null || Math.abs(one.change) < Math.abs(best.change))) best = one
    }
    return best
  }
  let [x, y] = [fix('x'), fix('y')]
  // What is set against a neighbour carries on its line, as a unit set beside another carries on
  // its back and its front, however far it is off within the reach of touching: even when it would
  // touch something else that way too (a wall a few centimetres behind, along which there is no
  // line to keep to). Against two things it can be in line with, the nearer decides.
  const [lineY, lineX] = [inLine('y', x), inLine('x', y)]
  if (lineY && (!lineX || Math.abs(x!.change) <= Math.abs(y!.change))) y = lineY
  else if (lineX) x = lineX
  return { d: { x: d.x + (x?.change ?? 0), y: d.y + (y?.change ?? 0) }, x: x !== null, y: y !== null, why: { x, y } }
}

/** As close as two values need to be to count as lined up, in mm. */
const LINED_UP = 0.01

/**
 * What to show once something has been moved by `d`: a line wherever it now lines up with
 * another thing, and the gaps it now keeps equal with its neighbours. It reports what is true of
 * where things are, however they got there, so the grid lining things up shows as well.
 *
 * Given what the move `caught` along each axis (`alignMove`'s `why`), only that is shown: a line
 * between what is moved and the one thing it was lined up with, along each axis at most. Every
 * other thing that happens to share a side drew a line of its own, and on a full sheet the
 * lines crossed the screen at every move (the owner found them more confusing than useful).
 */
export function moveGuides(moving: Alignable, others: Alignable[], d: Vec2, caught?: { x: AlignCandidate | null; y: AlignCandidate | null }): MoveGuides {
  const lines: [Vec2, Vec2][] = []
  const gaps: [Vec2, Vec2][] = []
  for (const axis of ['x', 'y'] as const) {
    // One line for each value lined up on, running over everything that shares it.
    const found = new Map<number, [number, number]>()
    const own = marks(moving, axis, d)
    const why = caught?.[axis]
    const among = !caught ? others : why && why.other >= 0 && others[why.other] ? [others[why.other]] : []
    for (const other of among) {
      for (const target of marks(other, axis)) {
        for (const mark of own) {
          if (!matches(mark, target) || Math.abs(target.v - mark.v) > LINED_UP) continue
          const key = Math.round(target.v / LINED_UP)
          const seen = found.get(key)
          found.set(key, [Math.min(seen?.[0] ?? Infinity, mark.from, target.from), Math.max(seen?.[1] ?? -Infinity, mark.to, target.to)])
        }
      }
    }
    for (const [key, [from, to]] of [...found].slice(0, 6)) lines.push([pointOn(axis, key * LINED_UP, from), pointOn(axis, key * LINED_UP, to)])

    const lo = span(moving.bounds, axis)[0] + d[axis]
    const [from, to] = span(moving.bounds, across(axis)).map((v) => v + d[across(axis)])
    // Equal gaps are shown when they are what it was set by, or are true of where it is with nothing caught to say.
    const spacing = caught && why?.rule !== 'space' ? undefined : spacings(moving, others, axis, d, LINED_UP).find((s) => Math.abs(s.lo - lo) <= LINED_UP)
    for (const [start, end] of spacing?.gaps ?? []) gaps.push([pointOn(axis, start, (from + to) / 2), pointOn(axis, end, (from + to) / 2)])
  }
  return { lines, gaps }
}
