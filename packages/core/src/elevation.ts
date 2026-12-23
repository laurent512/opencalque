import { count, span } from './perf'
import { isPlan, isVisible, leavesOf, levelBelow, levelsOn, onlyHowSeen, pageOf, rootOf, slabThickness, storeysOf } from './document'
import { add, applyTransform, boundsOfPoints, convexHull, dist, norm, perp, pointInPolygon, scale, sub, unionBounds, type Bounds, type Vec2 } from './geometry'
import type { Op } from './ops'
import { primitiveBounds, transformPrimitive, type PathPrim, type Primitive } from './primitives'
import type { ParametricKind, Registry, ViewCut } from './registry'
import { leavesOf as everythingIn } from './document'
import { floorOpenings, levelFloor, middleOf, openBelow, opened, roomAt, roomRegions, type Region } from './rooms'
import { slabCuts } from './stairwells'
import type { Document, Node, NodeOf } from './schema'
import { courseOf, cross, distToBody, dot, middleAcross, railingStyle, tidy, wallContains, wallSides, type Wall } from './walls/course'
import { GLASS_RAILING_FILL, glassHeights, postsHeights, RAILING_BAR, RAILING_METAL, RAILING_POST, railingBarSpots, railingPostSpots } from './walls/railing'
import { followAlong } from './walls/follow'
import { DEFAULT_WALL_HEIGHT, faceAcross, faceFrame, faceStretch, heightAboveFloor, heightInPlace, heightOf, mountAt, mountedOn, mountOf, propsInPlace, wallMounted } from './walls/mount'
import { openingSpan, wallOpenings } from './walls/openings'
import { wallOutline } from './walls/outline'
import { wallsIn } from './walls/spatial'
import { moveCornerOps } from './walls/joints'
import { HATCH_INK, HATCH_WEIGHT, patternStrokes, viewLayers, viewLevels } from './modifiers'

/*
 * Views of the plan (ARCHITECTURE §4, "Elevations and sections"), worked out from the plan each time
 * they are drawn, as a room's floor is: nothing of a view is stored but its line, its depth and
 * where it is drawn. There is one drawing, never two kept in step. A view (an `elevation` node)
 * holds its line (ARCHITECTURE §10, "Views"), which says what is seen: a cut along it, seen from the
 * right of it (as it runs from `a` to `b`), looking at what lies beyond it up to its depth: what
 * crosses the line is cut, what is beyond it seen; and it is drawn at its `x`, `y`, on its page or
 * on another (`page` is then the page it looks at). An elevation is a view whose far side lies on
 * the face of a wall: it is tied to that wall only by that, and follows it as doors do.
 */

/**
 * How the drawing draws a node, in the drawing's coordinates: what an elevation reads the place of
 * furniture from. Given by kinds.ts, which draws elevations and so cannot be imported here.
 */
let drawnBy: ((node: Node, doc: Document, registry: Registry) => Primitive[]) | null = null
export function drawElevationsWith(drawn: (node: Node, doc: Document, registry: Registry) => Primitive[]): void {
  drawnBy = drawn
}

/** How far beyond its line a view sees, when it does not say. */
export const DEFAULT_DEPTH = 6000
/** How far in front of a face the line of an elevation of it is put: where whoever looks at it stands. */
export const ELEVATION_DEPTH = 1000
/** The faces a view sees, filled so that nearer ones hide those behind. */
const WALL_SEEN = '#ffffff'
/** What a view's line cuts through: a wall, or an object that draws itself cut (`ViewCut`), plain grey, all alike. */
export const CUT_FILL = '#e8ecf1'
/** The walls in front of them, cut by its line or in the way of what it sees: plain grey, all alike. */
const WALL_GREY = CUT_FILL

export { DEFAULT_WALL_HEIGHT, heightOf }
/** How far a wall may be turned from the line of a view, as a sine (30°), and be a face it looks at, at a slant; turned further, it is at the side. */
const FACE_TURN = 0.5
/** How far, in mm, the line may be off a face, and still be on it. */
const ON_FACE = 1
/** How far above and below the floor the clip at the ends of a view reaches, in mm: past anything drawn. */
const VIEW_HEIGHT = 1e6
/** The square what is fixed on a wall is drawn as when its kind gives no front, in mm. */
const PLATE = 80
/** What stands in front of the face, lighter than the face and what is on it. */
const STANDING_WEIGHT = 0.6
const FLOOR_WEIGHT = 2

export type Elevation = NodeOf<'elevation'>
/** What a view sees, and from where: its line, its depth, and the page or component whose plan it looks at (`parent`). */
export interface ViewLine {
  a: Vec2
  b: Vec2
  depth?: number
  parent: string | null
}
type Face = 'left' | 'right'
/** What a line sees, and from where. */
type Sight = Pick<ViewLine, 'a' | 'b' | 'depth'>

/** The plan a view looks at: the page or level it says (`page`) while the drawing has it, else the plan it is on (its level, page or component). */
export function lookedAt(doc: Document, view: Pick<Elevation, 'page' | 'parent'>): string | null {
  if (view.page && isPlan(doc.nodes[view.page])) return view.page
  return rootOf(doc, view.parent)?.id ?? view.parent
}

/** Whether a node is a view that looks at a plan, which it keeps looking at from another page (`page`): an elevation or a section, a 3D view, a plan view. */
export const looksAtPlan = <T extends Pick<Node, 'type'>>(node: T | undefined): node is Extract<T, { type: 'elevation' | 'camera' | 'planview' }> =>
  node?.type === 'elevation' || node?.type === 'camera' || node?.type === 'planview'

/** What a view sees, and from where: its own line, on the plan it looks at. */
export function lineOf(doc: Document, view: Pick<Elevation, 'a' | 'b' | 'depth' | 'page' | 'parent'>): ViewLine {
  return { a: view.a, b: view.b, depth: view.depth, parent: lookedAt(doc, view) }
}

/** The views (elevations, viewpoints) that look at a page from another, by that page: kept with each state of the drawing. */
const lookers = new WeakMap<Document['nodes'], Map<string, Node[]>>()

/**
 * The views shown on another page that look at the plan of `pageId` (`page`): the plan draws their
 * marks, to place them, and a click there selects them (`buildScene`).
 */
export function viewsLookingAt(doc: Document, pageId: string): Node[] {
  let index = lookers.get(doc.nodes)
  if (!index) {
    index = new Map()
    for (const node of Object.values(doc.nodes)) {
      if ((node.type !== 'elevation' && node.type !== 'camera' && node.type !== 'planview') || !node.page || node.page === rootOf(doc, node.parent)?.id) continue
      index.set(node.page, [...(index.get(node.page) ?? []), node])
    }
    lookers.set(doc.nodes, index)
  }
  return index.get(pageId) ?? []
}

/** Whether a view's line is on the page or component it is drawn on, where its line is shown and dragged. */
export const lineHere = (doc: Document, view: Pick<Elevation, 'page' | 'parent'>): boolean => lookedAt(doc, view) === (rootOf(doc, view.parent)?.id ?? view.parent)

/**
 * When a patch moves the start of a view's line, the view moved across by as much as its start
 * went along the line, so that what it still shows stays where it was on the sheet: a view made
 * shorter at its start by dragging its line keeps its end where it was. Only for the editor's drags
 * of a line by its ends and corners; a line moved whole, with the plan, leaves the view where it is.
 */
export function keptViewPatch(view: Pick<Elevation, 'a' | 'b' | 'x' | 'scale'>, patch: Record<string, unknown>): Record<string, unknown> {
  const a = patch.a as Vec2 | undefined
  if (!a || dist(view.a, view.b) < 1e-6) return patch
  const shift = dot(sub(a, view.a), norm(sub(view.b, view.a))) * viewScale(view)
  if (Math.abs(shift) < 1e-9) return patch
  return { ...patch, x: tidy(view.x + shift) }
}

/** Each view as it is drawn inside it, kept by its node (which every change of it replaces). */
const insides = new WeakMap<Elevation, Elevation>()

/**
 * A view as it is drawn once gone into (ARCHITECTURE §10, "Views: one way to work in them"): in
 * its own coordinates, along its line from its start and up from its floor (Y negative), as large as
 * the plan, so that what it shows is placed, picked and dragged there by the same functions that
 * work on the page. Only where it is drawn changes (at its origin, unscaled); what it sees is the
 * view's. Read the view's own node for anything that patches it.
 */
export function viewInside(view: Elevation): Elevation {
  let inside = insides.get(view)
  if (!inside) {
    const { scale: _scale, ...seeing } = view
    insides.set(view, (inside = { ...seeing, x: 0, y: 0 }))
  }
  return inside
}

/** The way to the right of a line from `a` to `b`, which is where a view along it is seen from. */
const viewer = (a: Vec2, b: Vec2) => perp(norm(sub(b, a)))

/** How far beyond its line a view sees, in mm. */
export const depthOf = (node: Pick<ViewLine, 'depth'>) => node.depth ?? DEFAULT_DEPTH

/**
 * The part of the plan a view sees, as four corners: its line from `a` to `b`, then its far side,
 * the same line moved off it by its depth, the way it looks (away from whoever looks).
 */
export function seenArea(node: Sight): [Vec2, Vec2, Vec2, Vec2] {
  if (dist(node.a, node.b) < 1e-6) return [node.a, node.b, node.b, node.a]
  const [c, d] = farSide(node)
  return [node.a, node.b, d, c]
}

/** The far side of what a view sees, from the end across from `a` to the end across from `b`: where an elevation's face is. */
export function farSide(node: Sight): [Vec2, Vec2] {
  if (dist(node.a, node.b) < 1e-6) return [node.a, node.b]
  const n = viewer(node.a, node.b)
  const reach = -depthOf(node)
  return [
    { x: node.a.x + n.x * reach, y: node.a.y + n.y * reach },
    { x: node.b.x + n.x * reach, y: node.b.y + n.y * reach },
  ]
}

/**
 * The patch that gives a view another depth (undefined: the default). An elevation, whose far side
 * is on the face of a wall (`elevationWall`), keeps its far side there: its line moves, nearer the
 * face or further from it. A section keeps its line, where it cuts, and sees nearer or further.
 */
export function depthPatch(doc: Document, view: Elevation, depth: number | undefined): Record<string, unknown> {
  const line = lineOf(doc, view)
  const next = depth === undefined ? undefined : Math.max(0, depth)
  const stored = { depth: next ?? null }
  if (dist(line.a, line.b) < 1e-6 || !elevationWall(doc, line)) return stored
  const shift = (next ?? DEFAULT_DEPTH) - depthOf(line)
  const n = viewer(line.a, line.b)
  const moved = (p: Vec2) => ({ x: tidy(p.x + n.x * shift), y: tidy(p.y + n.y * shift) })
  return { ...stored, a: moved(line.a), b: moved(line.b) }
}

/** How short a view may be made by its ends, in mm. */
const SHORTEST = 100
/** How far, in degrees, an end may be dragged off the line and the line still keep its way: the sine. */
const KEEP_WAY = Math.sin((4 * Math.PI) / 180)

/**
 * The patch that moves an end of a view line to `p`. Dragged nearly along the line, the end stays on
 * it, which makes its views shorter or longer, and elevations still of their face; further off, the
 * line turns, and its views become sections along it. The ends are kept apart by `SHORTEST`.
 * (`keepViewsOps` keeps what the views still show where it was on the sheet.)
 */
export function moveViewEnd(node: Pick<ViewLine, 'a' | 'b'>, end: 'a' | 'b', p: Vec2): Record<string, unknown> {
  const length = dist(node.a, node.b)
  if (length < 1e-6) return {}
  const d = norm(sub(node.b, node.a))
  const s = dot(sub(p, node.a), d)
  const at = (t: number) => ({ x: tidy(node.a.x + d.x * t), y: tidy(node.a.y + d.y * t) })
  const other = end === 'a' ? node.b : node.a
  const way = sub(p, other)
  const keeps = dist(p, other) < 1e-6 || Math.abs(cross(norm(way), d)) <= KEEP_WAY
  if (end === 'b') return { b: keeps ? at(Math.max(SHORTEST, s)) : { x: tidy(p.x), y: tidy(p.y) } }
  const t = Math.min(s, length - SHORTEST)
  return { a: keeps ? at(t) : { x: tidy(p.x), y: tidy(p.y) } }
}

/** The way a view's line runs from its start to its end, in degrees from 0 to 360 (Y points down, so turning clockwise on the plan): what Properties shows as its rotation. */
export function viewTurn(node: Pick<ViewLine, 'a' | 'b'>): number {
  const degrees = (Math.atan2(node.b.y - node.a.y, node.b.x - node.a.x) * 180) / Math.PI
  return ((degrees % 360) + 360) % 360
}

/**
 * The patch that turns a view's line about its middle until it runs at `degrees` (`viewTurn`), as
 * long and seeing as far: its marker stays where it is, looking the other way. Turned off the face
 * of a wall, an elevation's far side leaves it, and it is a section along its new line.
 */
export function turnViewPatch(node: Pick<ViewLine, 'a' | 'b'>, degrees: number): Record<string, unknown> {
  const length = dist(node.a, node.b)
  if (length < 1e-6 || !Number.isFinite(degrees)) return {}
  const middle = { x: (node.a.x + node.b.x) / 2, y: (node.a.y + node.b.y) / 2 }
  const r = (degrees * Math.PI) / 180
  const half = { x: (Math.cos(r) * length) / 2, y: (Math.sin(r) * length) / 2 }
  return {
    a: { x: tidy(middle.x - half.x), y: tidy(middle.y - half.y) },
    b: { x: tidy(middle.x + half.x), y: tidy(middle.y + half.y) },
  }
}

/** How far, in degrees, a corner may turn the area it is dragged by and the area still keep its way: the sine. */
const KEEP_TURN = Math.sin((3 * Math.PI) / 180)

/**
 * The patch that moves a corner of what a view sees (`seenArea`: 0 its start on its line, 1 its
 * end, 2 the far corner across from its end, 3 the far corner across from its start) to where `p`
 * is, the corner across from it staying where it is and the area a rectangle.
 *
 * 'turn' (dragging a corner): the area turns about that corner and is as long as it then must be,
 * keeping its depth, so that the corner dragged is where the pointer is; within 3° of its way it
 * keeps its way, and is only made longer or shorter. Turned, the far side of an elevation leaves its
 * face, and it is a section along its new line.
 *
 * 'stretch' (with Shift): the area keeps its way, taken in its own directions along its line and
 * beyond it: a corner on the line moves the line, its far side staying where it is (an elevation
 * stays one of its face, seen from nearer or further); a far corner moves the far side.
 *
 * It stays `SHORTEST` long, and sees no less than nothing. (`keepViewsOps` keeps what its views
 * still show where it was on the sheet.)
 */
export function moveViewCorner(node: Sight, corner: 0 | 1 | 2 | 3, p: Vec2, how: 'turn' | 'stretch' = 'turn'): Record<string, unknown> {
  if (how === 'turn') return turnViewCorner(node, corner, p)
  const length = dist(node.a, node.b)
  if (length < 1e-6) return {}
  const d = norm(sub(node.b, node.a))
  // Beyond the line, the way it looks.
  const n = viewer(node.a, node.b)
  const look = { x: -n.x, y: -n.y }
  const deep = depthOf(node)
  const s = dot(sub(p, node.a), d)
  const t = dot(sub(p, node.a), look)
  const point = (along: number, beyond: number) => ({ x: tidy(node.a.x + d.x * along + look.x * beyond), y: tidy(node.a.y + d.y * along + look.y * beyond) })
  const atStart = corner === 0 || corner === 3
  const from = atStart ? Math.min(s, length - SHORTEST) : 0
  const to = atStart ? length : Math.max(SHORTEST, s)
  if (corner === 0 || corner === 1) {
    // The line moved, its far side where it was.
    const near = Math.min(t, deep)
    return { a: point(from, near), b: point(to, near), depth: tidy(deep - near) }
  }
  return { ...(atStart ? { a: point(from, 0) } : { b: point(to, 0) }), depth: tidy(Math.max(0, t)) }
}

/**
 * A corner dragged to `p`, the one across from it staying, the area keeping its depth and turning
 * as it must (see `moveViewCorner`).
 */
function turnViewCorner(node: Sight, corner: 0 | 1 | 2 | 3, p: Vec2): Record<string, unknown> {
  const length = dist(node.a, node.b)
  if (length < 1e-6) return {}
  const was = norm(sub(node.b, node.a))
  const lookOf = (u: Vec2) => ({ x: u.y, y: -u.x })
  const deep = depthOf(node)
  const area = seenArea(node)
  const fixed = area[(corner + 2) % 4]
  // From the corner that stays to the one dragged: so many lengths along the line and depths beyond it.
  const [along, beyond] = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const)[corner]
  const w = sub(p, fixed)
  const far = Math.hypot(w.x, w.y)
  // As long as the corner must be from the one that stays; a corner brought nearer than the depth allows takes the depth down.
  const span = Math.sqrt(Math.max(SHORTEST ** 2, far ** 2 - deep ** 2))
  const depth = far ** 2 < SHORTEST ** 2 + deep ** 2 ? Math.sqrt(Math.max(0, far ** 2 - SHORTEST ** 2)) : deep
  // w = u × (along·span − i·beyond·depth), as complex numbers (the way it looks is u turned by -90°).
  const [cr, ci] = [along * span, -beyond * depth]
  const m = cr * cr + ci * ci
  let u = m > 1e-9 ? norm({ x: (w.x * cr + w.y * ci) / m, y: (w.y * cr - w.x * ci) / m }) : was
  let l = span
  // Nearly its way: it keeps it, only longer or shorter.
  if (Math.abs(cross(u, was)) <= KEEP_TURN && dot(u, was) > 0) {
    u = was
    l = Math.max(SHORTEST, Math.abs(dot(w, was)))
  }
  const look = lookOf(u)
  // Where each corner is from the start of the line: its end along it, the far ones beyond.
  const offsets = [
    { x: 0, y: 0 },
    { x: u.x * l, y: u.y * l },
    { x: u.x * l + look.x * depth, y: u.y * l + look.y * depth },
    { x: look.x * depth, y: look.y * depth },
  ]
  const start = sub(fixed, offsets[(corner + 2) % 4])
  const end = { x: start.x + u.x * l, y: start.y + u.y * l }
  return {
    a: { x: tidy(start.x), y: tidy(start.y) },
    b: { x: tidy(end.x), y: tidy(end.y) },
    depth: tidy(depth),
  }
}

/**
 * The patch that moves an edge of what a view line sees (`seenArea`) to where `p` is, across itself,
 * the area a rectangle the way it lies, as a wall's face is dragged: 'line', the line itself, its far
 * side staying where it is (an elevation stays one of its face, seen from nearer or further);
 * 'far', its far side, the line staying (`depthThrough`); 'start' and 'end', the sides across from
 * its ends, which make it start or end further along, at least `SHORTEST` long. Only how far `p` is
 * across the edge counts, so that the edge is taken anywhere along it.
 */
export function moveViewEdge(node: Sight, edge: 'line' | 'far' | 'start' | 'end', p: Vec2): Record<string, unknown> {
  const length = dist(node.a, node.b)
  if (length < 1e-6) return {}
  if (edge === 'far') return { depth: depthThrough(node, p) }
  const d = norm(sub(node.b, node.a))
  const s = dot(sub(p, node.a), d)
  const at = (t: number) => ({ x: tidy(node.a.x + d.x * t), y: tidy(node.a.y + d.y * t) })
  if (edge === 'start') return { a: at(Math.min(s, length - SHORTEST)) }
  if (edge === 'end') return { b: at(Math.max(SHORTEST, s)) }
  // Beyond the line, the way it looks; never past its far side.
  const n = viewer(node.a, node.b)
  const deep = depthOf(node)
  const t = Math.min(deep, -dot(sub(p, node.a), n))
  const moved = (q: Vec2) => ({ x: tidy(q.x - n.x * t), y: tidy(q.y - n.y * t) })
  return { a: moved(node.a), b: moved(node.b), depth: tidy(deep - t) }
}

/** The depth that puts the far side of what a view sees through `p`, never below 0. */
export function depthThrough(node: Pick<ViewLine, 'a' | 'b'>, p: Vec2): number {
  if (dist(node.a, node.b) < 1e-6) return 0
  return Math.max(0, Math.round(-dot(sub(p, node.a), viewer(node.a, node.b))))
}

/**
 * An elevation of a face, as `wallFaceAt` gives it (from `a` to `b`, seen from its right): its line
 * `depth` in front of the face, where whoever looks at it stands, and its far side on the face.
 */
export function viewOfFace(face: { a: Vec2; b: Vec2 }, depth = ELEVATION_DEPTH): { a: Vec2; b: Vec2; depth: number } {
  const n = viewer(face.a, face.b)
  const out = (p: Vec2) => ({ x: tidy(p.x + n.x * depth), y: tidy(p.y + n.y * depth) })
  return { a: out(face.a), b: out(face.b), depth }
}

/** How far beyond its line the view of a side of a building is put down: room for the line's arrows and the view's dimensions. */
const SIDE_GAP = 3000

/** A side of a building, as the plan is seen on the page: its top, right, bottom and left. */
export type BuildingSide = 'top' | 'right' | 'bottom' | 'left'

/**
 * The views of the four sides of what `walls` build (left out, every wall of the plan of `parent`
 * that the plan shows), seen from outside, clockwise from the top of the page: for each, its line
 * `ELEVATION_DEPTH` out from the box round the walls' outlines, as long as the building is on that
 * side, seeing across all of it to as far beyond (so that its far side is on no face: it is no
 * elevation of one wall, but sees every face of that side, set back or not); and where it is drawn
 * (`x`, `y`, its floor under `a`), beyond its line, on that side of the plan: in line with the plan
 * above and below it, level with its middle left and right of it, as high as the highest wall.
 * None when no wall has an outline.
 */
export function sideViews(doc: Document, parent: string, walls: Wall[] = wallsIn(doc, parent).filter((wall) => shownOnPlan(doc, wall))): { side: BuildingSide; a: Vec2; b: Vec2; depth: number; x: number; y: number }[] {
  let box: Bounds | null = null
  for (const wall of walls) box = unionBounds(box, boundsOfPoints(wallOutline(wall, doc)))
  if (!box || walls.length === 0) return []
  const { minX, minY, maxX, maxY } = box
  const height = Math.max(...walls.map((wall) => heightOf(doc, wall)))
  const [wide, deep] = [maxX - minX, maxY - minY]
  const out = ELEVATION_DEPTH
  const middle = (minY + maxY) / 2 + height / 2
  const views = [
    // Seen from above the page, `a` on the right: whoever looks from there has the right of the plan on their left.
    { side: 'top' as const, a: { x: maxX, y: minY - out }, b: { x: minX, y: minY - out }, depth: deep + 2 * out, x: minX, y: minY - out - SIDE_GAP },
    { side: 'right' as const, a: { x: maxX + out, y: maxY }, b: { x: maxX + out, y: minY }, depth: wide + 2 * out, x: maxX + out + SIDE_GAP, y: middle },
    { side: 'bottom' as const, a: { x: minX, y: maxY + out }, b: { x: maxX, y: maxY + out }, depth: deep + 2 * out, x: minX, y: maxY + out + SIDE_GAP + height },
    { side: 'left' as const, a: { x: minX - out, y: minY }, b: { x: minX - out, y: maxY }, depth: wide + 2 * out, x: minX - out - SIDE_GAP - deep, y: middle },
  ]
  const tidied = (p: Vec2) => ({ x: tidy(p.x), y: tidy(p.y) })
  return views.map((view) => ({ ...view, a: tidied(view.a), b: tidied(view.b), depth: tidy(view.depth), x: tidy(view.x), y: tidy(view.y) }))
}

/**
 * The face of the wall nearest to `p`, on `p`'s side of it, as the line an elevation of it looks at:
 * from `a` to `b`, seen from the right of that line, so `a` is on the left of the view. It is the
 * face as drawn (`faceStretch`): an inside face from corner to corner of the room, not into the
 * walls it meets. Null when no straight wall is within `reach` of `p`.
 */
export function wallFaceAt(doc: Document, containerId: string, p: Vec2, reach: number): { wall: Wall; face: Face; a: Vec2; b: Vec2 } | null {
  let wall: Wall | null = null
  let nearest = Infinity
  for (const w of wallsIn(doc, containerId)) {
    if (w.bulge) continue
    const distance = distToBody(p, w)
    if (distance <= reach && distance < nearest) {
      wall = w
      nearest = distance
    }
  }
  if (!wall) return null
  return faceLine(doc, wall, courseOf(wall).project(p).across >= middleAcross(wall) ? 'right' : 'left')
}

/** A face of a straight wall as `wallFaceAt` gives it. */
function faceLine(doc: Document, wall: Wall, face: Face): WallFace {
  const course = courseOf(wall)
  const [from, to] = faceStretch(doc, wall, face)
  const start = course.offset(from, faceAcross(wall, face))
  const end = course.offset(to, faceAcross(wall, face))
  // Its right face is to the right of the wall's own line, so seen the way the wall runs; its left face the other way round.
  const [a, b] = face === 'right' ? [start, end] : [end, start]
  return { wall, face, a: { x: tidy(a.x), y: tidy(a.y) }, b: { x: tidy(b.x), y: tidy(b.y) } }
}

/** A face of a wall as an elevation looks at it: from `a` to `b`, seen from its right. */
export type WallFace = { wall: Wall; face: Face; a: Vec2; b: Vec2 }

/** How far off a face, on the side it is seen from, a point tells whether a room or the outside is there. */
const OFF_FACE = 5

/** The point just in front of a face, `along` its length (0 at `a`, 1 at `b`). */
function offFace(line: { a: Vec2; b: Vec2 }, along = 0.5): Vec2 {
  const n = viewer(line.a, line.b)
  return { x: line.a.x + (line.b.x - line.a.x) * along + n.x * OFF_FACE, y: line.a.y + (line.b.y - line.a.y) * along + n.y * OFF_FACE }
}

/** Where along a face the space in front of it is looked at: a wall meeting it there may stand in front of one or two of them. */
const ALONG_FACE = [0.1, 0.3, 0.5, 0.7, 0.9]

const inRegion = (p: Vec2, region: Region) => pointInPolygon(p, region.outline) && !region.holes.some((hole) => pointInPolygon(p, hole))

/**
 * The faces of the walls round the room at `p` (`roomAt`), each seen from inside and as long as the
 * room is along it, in turn round the room: what its interior elevations look at. A side of the
 * room on no wall (a divider, a curved wall) has none. None outside a room.
 */
export function roomFaces(doc: Document, parent: string, p: Vec2): WallFace[] {
  const region = roomAt(doc, parent, p)
  if (!region) return []
  const walls = wallsIn(doc, parent).filter((wall) => !wall.bulge)
  let ring = region.outline
  // Seen from inside, the room is on the right of each side: the ring is turned that way round.
  const longest = ring.reduce((best, q, i) => (dist(q, ring[(i + 1) % ring.length]) > dist(ring[best], ring[(best + 1) % ring.length]) ? i : best), 0)
  if (!inRegion(offFace({ a: ring[longest], b: ring[(longest + 1) % ring.length] }), region)) ring = [...ring].reverse()
  const out: WallFace[] = []
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]]
    if (dist(a, b) < 1) continue
    let found: WallFace | null = null
    for (const wall of walls) {
      const face = faceUnder(wall, a, b)
      if (face) found = { wall, face, a, b }
      if (found) break
    }
    if (!found) continue
    // Pieces of one face one after the other (where another wall meets it from behind) are one face.
    const last = out[out.length - 1]
    if (last && last.wall === found.wall && last.face === found.face && dist(last.b, a) <= ON_FACE) last.b = b
    else out.push(found)
  }
  if (out.length > 1 && out[0].wall === out[out.length - 1].wall && out[0].face === out[out.length - 1].face && dist(out[out.length - 1].b, out[0].a) <= ON_FACE) out[0].a = out.pop()!.a
  return out.map((f) => ({ ...f, a: { x: tidy(f.a.x), y: tidy(f.a.y) }, b: { x: tidy(f.b.x), y: tidy(f.b.y) } }))
}

/**
 * Which side of the building a face looks out to (`BuildingSide`), when what is in front of it is
 * in no room: an outer face. Walls that close no room yet are no building, and have none.
 */
export function outerSide(doc: Document, parent: string, face: { a: Vec2; b: Vec2 }): BuildingSide | null {
  // In front of it, wherever no other wall stands against it: in no room anywhere.
  const walls = wallsIn(doc, parent)
  const fronts = ALONG_FACE.map((along) => offFace(face, along)).filter((p) => !walls.some((wall) => wallContains(wall, p)))
  const regions = roomRegions(doc, parent)
  if (regions.length === 0 || fronts.length === 0 || fronts.some((p) => regions.some((region) => inRegion(p, region)))) return null
  const n = viewer(face.a, face.b)
  return Math.abs(n.x) > Math.abs(n.y) ? (n.x > 0 ? 'right' : 'left') : n.y > 0 ? 'bottom' : 'top'
}

const outerCache = new WeakMap<Document['nodes'], Map<string, (WallFace & { side: BuildingSide })[]>>()

/** Every outer face of the straight walls the plan of `parent` shows, with the side of the building it looks out to. */
export function outerFaces(doc: Document, parent: string): (WallFace & { side: BuildingSide })[] {
  let byParent = outerCache.get(doc.nodes)
  if (!byParent) outerCache.set(doc.nodes, (byParent = new Map()))
  let found = byParent.get(parent)
  if (!found) {
    found = []
    for (const wall of wallsIn(doc, parent)) {
      if (wall.bulge || !shownOnPlan(doc, wall)) continue
      for (const face of ['left', 'right'] as const) {
        const line = faceLine(doc, wall, face)
        const side = dist(line.a, line.b) >= 1 ? outerSide(doc, parent, line) : null
        if (side) found.push({ ...line, side })
      }
    }
    byParent.set(parent, found)
  }
  return found
}

/** How wide the marker of an elevation is on its plan, in mm: as large as a grid line's bubble is, nearly. */
export const MARKER = 500

/** Where a view's line is sampled to tell a section, whose line crosses a wall, from an elevation, whose line crosses none. */
const SECTION_SAMPLES = 40

/** Whether a view's line crosses a wall: a section, which is marked by its own line, not by a marker. */
function crossesWall(doc: Document, view: Elevation): boolean {
  const walls = wallsIn(doc, lookedAt(doc, view) ?? view.parent)
  // Its ends left out: the line of a room's elevation runs from wall to wall, touching them.
  for (let i = 1; i < SECTION_SAMPLES; i++) {
    const p = { x: view.a.x + ((view.b.x - view.a.x) * i) / SECTION_SAMPLES, y: view.a.y + ((view.b.y - view.a.y) * i) / SECTION_SAMPLES }
    if (walls.some((wall) => wallContains(wall, p))) return true
  }
  return false
}

/** An elevation's marker as it is drawn: where, how wide, the way it looks and its number. */
export interface ViewMarker {
  centre: Vec2
  size: number
  way: Vec2
  label: string
}

const planViewsCache = new WeakMap<Document['nodes'], Map<string, Elevation[]>>()

/** The views that look at the plan of `planId`, in their order: what a view's number on its marker counts in when its name ends with none. */
function viewsOfPlan(doc: Document, planId: string): Elevation[] {
  let byPlan = planViewsCache.get(doc.nodes)
  if (!byPlan) planViewsCache.set(doc.nodes, (byPlan = new Map()))
  let views = byPlan.get(planId)
  if (!views) {
    views = Object.values(doc.nodes)
      .filter((node): node is Elevation => node.type === 'elevation' && lookedAt(doc, node) === planId)
      .sort((one, other) => (one.order < other.order ? -1 : one.order > other.order ? 1 : one.id < other.id ? -1 : 1))
    byPlan.set(planId, views)
  }
  return views
}

/**
 * An elevation's marker on its plan: at the middle of its line, where whoever looks at the face
 * stands, pointing the way it looks, with the number its name ends with ("Elevation 3"), else its
 * place among the views of the plan. Each elevation has its own, part of it, which goes where its
 * line goes (the owner's choice: one shared by the elevations of a room had to be an object of its
 * own, kept in step with them). None for a view that leaves it off (`marker: false`), a line of no
 * length, or a section, whose line crosses a wall and is its mark.
 */
export function markerOf(doc: Document, view: Elevation): ViewMarker | null {
  const plan = lookedAt(doc, view)
  if (view.marker === false || !plan || dist(view.a, view.b) < 1e-6 || crossesWall(doc, view)) return null
  const label = view.name?.match(/(\d+)\s*$/)?.[1] ?? String(viewsOfPlan(doc, plan).indexOf(view) + 1)
  return { centre: { x: (view.a.x + view.b.x) / 2, y: (view.a.y + view.b.y) / 2 }, size: MARKER, way: viewer(view.b, view.a), label }
}

/**
 * The symbol of a marker: a white circle, a filled triangle on it pointing the way it looks, and the
 * number inside. Printed with the view, but not part of its box (`aside`): its box is its drawing.
 */
export function markerPrimitives(marker: ViewMarker): Primitive[] {
  const { centre: c, way, label } = marker
  const r = marker.size / 2
  const spread = 0.9
  const at = (along: number, across: number) => {
    const side = perp(way)
    return { x: c.x + way.x * along + side.x * across, y: c.y + way.y * along + side.y * across }
  }
  // A longer number is written smaller, to fit.
  const size = r * 0.9 * Math.min(1, 2 / Math.max(2, label.length))
  return [
    { kind: 'ellipse', cx: c.x, cy: c.y, rx: r, ry: r, fill: '#ffffff', aside: true },
    { kind: 'path', points: [at(r * 1.65, 0), at(r * Math.cos(spread), r * Math.sin(spread)), at(r * Math.cos(spread), -r * Math.sin(spread))], closed: true, fill: 'stroke', aside: true },
    { kind: 'text', x: c.x, y: c.y + size * 0.35, text: label, size, align: 'center', aside: true },
  ]
}

/** Room left below the views already put down for their dimensions, in mm at their scale. */
const BELOW_VIEW = 1500
/** Room between the views of a room, side by side. */
const ROW_GAP = 1500

/**
 * The interior elevations of the room at `p` (`roomFaces`): a view of each wall, its line
 * `ELEVATION_DEPTH` in front of the face, and where it is drawn (`x`, `y`, its floor under `a`):
 * in a row from the left of the plan, below it and below the views of the plan already put down.
 * None outside a room.
 */
export function roomViews(doc: Document, parent: string, p: Vec2): { a: Vec2; b: Vec2; depth: number; x: number; y: number }[] {
  const faces = roomFaces(doc, parent, p)
  if (faces.length === 0) return []
  let box: Bounds | null = null
  for (const wall of wallsIn(doc, parent).filter((wall) => shownOnPlan(doc, wall))) box = unionBounds(box, boundsOfPoints(wallOutline(wall, doc)))
  if (!box) return []
  const height = Math.max(...faces.map((f) => heightOf(doc, f.wall)))
  const views = Object.values(doc.nodes).filter((node): node is Elevation => node.type === 'elevation' && node.parent === parent)
  const lowest = Math.max(box.maxY + ELEVATION_DEPTH, ...views.map((view) => view.y + BELOW_VIEW * viewScale(view)))
  const y = tidy(lowest + SIDE_GAP + height)
  let x = box.minX
  return faces.map((face) => {
    const view = { ...viewOfFace(face), x: tidy(x), y }
    x += dist(face.a, face.b) + ROW_GAP
    return view
  })
}

/** Which face of a straight wall the line from `a` to `b` lies on, facing the side it is seen from, if any. */
function faceUnder(wall: Wall, a: Vec2, b: Vec2): Face | null {
  if (wall.bulge || dist(a, b) < 1e-6 || dist(wall.a, wall.b) < 1e-6) return null
  const course = courseOf(wall)
  if (Math.abs(cross(course.dir(0), norm(sub(b, a)))) > 1e-3) return null
  // Seen from its right, the line is on the face whose outside is that way.
  const face: Face = dot(viewer(a, b), perp(course.dir(0))) > 0 ? 'right' : 'left'
  const across = faceAcross(wall, face)
  return [a, b].every((p) => Math.abs(course.project(p).across - across) <= ON_FACE) ? face : null
}

/** The first wall, in the drawing's order, whose face the far side of a view line lies on, and that face: what makes its views elevations of it. */
export function elevationWall(doc: Document, node: ViewLine): { wall: Wall; face: Face } | null {
  const [a, b] = farSide(node)
  for (const wall of wallsIn(doc, node.parent)) {
    const face = faceUnder(wall, a, b)
    if (face) return { wall, face }
  }
  return null
}

/**
 * Where an opening is, up the wall: from the floor, or from its sill when its kind says one
 * (`sill`), up to its `height` parameter, never above the wall; the whole wall without one.
 */
export function heightsOf(kind: ParametricKind, props: Record<string, any>, wall: number): [number, number] {
  const bottom = kind.sill ? Math.max(0, Number(props[kind.sill]) || 0) : 0
  const tall = typeof props.height === 'number' && props.height > 0 ? props.height : wall - bottom
  return [Math.min(bottom, wall), Math.min(bottom + tall, wall)]
}


/**
 * The points a primitive is drawn through, in the drawing: a path's own, round an ellipse every
 * fifteen degrees. Not the box around it, upright on the page, which is wider than an object turned
 * at an angle: two kitchen units side by side along a slanted wall would be drawn over each other.
 */
export function outlineOf(p: Primitive): Vec2[] {
  if (p.kind === 'path') return p.points
  if (p.kind !== 'ellipse') return []
  const turn = ((p.rotation ?? 0) * Math.PI) / 180
  return Array.from({ length: 24 }, (_, i) => {
    const a = (i * Math.PI) / 12
    const [x, y] = [p.rx * Math.cos(a), p.ry * Math.sin(a)]
    return { x: p.cx + x * Math.cos(turn) - y * Math.sin(turn), y: p.cy + x * Math.sin(turn) + y * Math.cos(turn) }
  })
}

/** What of `subject` (any simple polygon) lies inside `clip`, a convex polygon (Sutherland-Hodgman). */
function clipConvex(subject: Vec2[], clip: Vec2[]): Vec2[] {
  const middle = clip.reduce((m, q) => ({ x: m.x + q.x / clip.length, y: m.y + q.y / clip.length }), { x: 0, y: 0 })
  let out = subject
  for (let i = 0; i < clip.length && out.length > 0; i++) {
    const [u, v] = [clip[i], clip[(i + 1) % clip.length]]
    let n = perp(sub(v, u))
    if (dot(n, sub(middle, u)) < 0) n = { x: -n.x, y: -n.y }
    const side = (p: Vec2) => dot(n, sub(p, u))
    const kept: Vec2[] = []
    for (let j = 0; j < out.length; j++) {
      const [p, q] = [out[j], out[(j + 1) % out.length]]
      const [sp, sq] = [side(p), side(q)]
      if (sp >= 0) kept.push(p)
      if (sp >= 0 !== sq >= 0) {
        const t = sp / (sp - sq)
        kept.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t })
      }
    }
    out = kept
  }
  return out
}

/** The stretch, as distances along a line from `p` in direction `d`, that a convex polygon covers, or null. */
function clipLine(p: Vec2, d: Vec2, length: number, polygon: Vec2[]): [number, number] | null {
  let [from, to] = [0, length]
  // Every edge of the polygon is kept on its inner side, which is the side of its middle.
  const middle = polygon.reduce((m, q) => ({ x: m.x + q.x / polygon.length, y: m.y + q.y / polygon.length }), { x: 0, y: 0 })
  for (let i = 0; i < polygon.length; i++) {
    const [u, v] = [polygon[i], polygon[(i + 1) % polygon.length]]
    let n = perp(sub(v, u))
    if (dot(n, sub(middle, u)) < 0) n = { x: -n.x, y: -n.y }
    const start = dot(n, sub(p, u))
    const rate = dot(n, d)
    if (Math.abs(rate) < 1e-12) {
      if (start < 0) return null
      continue
    }
    const t = -start / rate
    if (rate > 0) from = Math.max(from, t)
    else to = Math.min(to, t)
  }
  return to - from > 1e-6 ? [from, to] : null
}

/**
 * What an elevation draws, in the drawing's coordinates: the point (s, h) of the view, `s` mm along
 * its line from `a` and `h` mm above the floor, is at (x + s, y - h). From the back: the faces of
 * the walls along the line, their doors and windows, what is fixed on those faces, the walls the
 * line runs into cut through, the floor, and its dimensions.
 */
export function elevationPrimitives(node: Elevation, doc: Document, registry: Registry): Primitive[] {
  return layout(node, doc, registry).prims
}

/** Draws a dimension from `a` to `b`, its line `offset` mm to the right of the way from `a` to `b` (as a dimension node does). */
export type Measure = (a: Vec2, b: Vec2, offset: number) => Primitive[]

/** How far below the floor the dimensions along it stand, in mm. */
const CHAIN_BELOW = 300
/** How far right of what it measures the height of an object fixed on the face is written, in mm. */
const HEIGHT_BESIDE = 60
/** How far left of a view the height of the face it looks at is written, in mm. */
const FACE_HEIGHT_BESIDE = 300

/** An object of the plan as an elevation shows it: a door or window, what is fixed on the face, or what stands in front of it, and the box it is drawn in. */
export interface ElevationItem {
  node: NodeOf<'parametric'> | NodeOf<'instance'>
  role: 'opening' | 'fixed' | 'standing'
  box: Bounds
  /** Whether it goes up and down when dragged: anything but a door or window, and a window whose kind says its sill. */
  raises: boolean
  /** Whether what is drawn in front of it hides all of it: it is then neither dimensioned nor taken by a click in the view. */
  hidden?: boolean
  /**
   * The Y in the drawing of the level lines drawn across it, inside its box (`levelsOf`): under a
   * door, the edges of an oven or a fridge, between two drawers. What is dragged lines up with them.
   */
  levels: number[]
}

/** How much of the width of an object a level line drawn in it must take to be one to line up with: not a handle, a knob or the curve of a corner. */
const LEVEL_SHARE = 0.3
/**
 * How near, in mm, two level lines are one to line up with: the two edges of the gap between two
 * fronts, a few millimetres apart, of which lining up with the wrong one left the fronts of units
 * side by side out by as much.
 */
const LEVEL_GAP = 6

/**
 * The Y of the level lines that `prims` draw across `box`, inside it (not its top and bottom, nor
 * within `LEVEL_GAP` of them), each once: the straight stretches of paths within half a millimetre
 * of level that take at least `LEVEL_SHARE` of its width. Of lines within `LEVEL_GAP` of one
 * another, one: the one drawn most often, where two shapes meet (a worktop's underside, the top of
 * the body under it too) rather than the edge of a front set a gap from it; else the lowest, the
 * top of the front under a gap, where a unit's sections meet (`splits`), not the bottom of the one
 * over it.
 */
export function levelsOf(prims: Primitive[], box: Bounds): number[] {
  const least = Math.max(1, (box.maxX - box.minX) * LEVEL_SHARE)
  const found: { y: number; times: number }[] = []
  for (const p of prims) {
    if (p.kind !== 'path') continue
    const n = p.points.length
    for (let i = 0; i < (p.closed ? n : n - 1); i++) {
      const [a, b] = [p.points[i], p.points[(i + 1) % n]]
      if (Math.abs(a.y - b.y) > 0.5 || Math.abs(a.x - b.x) < least) continue
      const y = (a.y + b.y) / 2
      if (y - box.minY < LEVEL_GAP || box.maxY - y < LEVEL_GAP) continue
      const same = found.find((one) => Math.abs(one.y - y) < 0.5)
      if (same) same.times++
      else found.push({ y, times: 1 })
    }
  }
  // The most drawn first, then from the lowest up: each kept unless one kept is within reach.
  const kept: { y: number; times: number }[] = []
  for (const line of found.sort((p, q) => q.times - p.times || q.y - p.y)) {
    if (kept.some((one) => Math.abs(one.y - line.y) < LEVEL_GAP)) continue
    kept.push(line)
  }
  return kept.map((one) => one.y).sort((a, b) => b - a)
}

/**
 * The shapes of one length (`run` on a closed path: the worktops of units side by side) drawn as
 * one: an edge of one that lies along an edge of another of the same key, the two on either side of
 * it, is left out where they share it, and what is left of its outline drawn as lines. Shapes of no
 * key, or with no neighbour, are drawn as they were.
 */
export function joinRuns(prims: Primitive[]): Primitive[] {
  const runs = prims.filter((p): p is PathPrim => p.kind === 'path' && !!p.closed && !!p.run && p.points.length >= 3)
  if (runs.length < 2) return prims
  const middle = (points: Vec2[]) => scale(points.reduce((sum, q) => add(sum, q), { x: 0, y: 0 }), 1 / points.length)
  const edgesOf = (p: PathPrim) => p.points.map((a, i) => [a, p.points[(i + 1) % p.points.length]] as [Vec2, Vec2])
  const joined = new Map<Primitive, Primitive[]>()
  for (const shape of runs) {
    const centre = middle(shape.points)
    const others = runs.filter((other) => other !== shape && other.run === shape.run)
    const kept: [Vec2, Vec2][] = []
    let changed = false
    for (const [a, b] of edgesOf(shape)) {
      const length = dist(a, b)
      if (length < 1e-6) continue
      const u = scale(sub(b, a), 1 / length)
      const side = (q: Vec2) => cross(u, sub(q, a))
      // The stretches of this edge, from 0 to its length, that an edge of another lies along, the other on the far side.
      const shared: [number, number][] = []
      for (const other of others) {
        if (Math.sign(side(middle(other.points))) === Math.sign(side(centre))) continue
        for (const [p, q] of edgesOf(other)) {
          if (Math.abs(side(p)) > RUN_NEAR || Math.abs(side(q)) > RUN_NEAR) continue
          const [t0, t1] = [dot(sub(p, a), u), dot(sub(q, a), u)].sort((x, y) => x - y)
          const [from, to] = [Math.max(0, t0), Math.min(length, t1)]
          if (to - from > RUN_NEAR) shared.push([from, to])
        }
      }
      if (shared.length === 0) {
        kept.push([a, b])
        continue
      }
      changed = true
      let at = 0
      for (const [from, to] of shared.sort((x, y) => x[0] - y[0])) {
        if (from - at > RUN_NEAR) kept.push([add(a, scale(u, at)), add(a, scale(u, from))])
        at = Math.max(at, to)
      }
      if (length - at > RUN_NEAR) kept.push([add(a, scale(u, at)), b])
    }
    if (!changed) continue
    // Its fill, if it has one, unstroked; then the edges left, each a line in its style.
    const { closed: _closed, run: _run, ...style } = shape
    joined.set(shape, [
      ...(shape.fill !== undefined && shape.fill !== 'none' ? [{ ...shape, stroke: 'none' } as Primitive] : []),
      ...kept.map(([p, q]): Primitive => ({ ...style, points: [p, q], fill: undefined })),
    ])
  }
  return joined.size === 0 ? prims : prims.flatMap((p) => joined.get(p) ?? [p])
}

/** How near, in mm, an edge of a shape of a run is to one of another to be shared. */
const RUN_NEAR = 0.5

/** What a view draws of something beyond its line: over which stretch of it, and how far it is along the line of sight at a point `s` of that stretch. */
interface Layer {
  from: number
  to: number
  depth: (s: number) => number
  prims: Primitive[]
}

/**
 * How far beyond the line of a view an outline on the plan is, along the line of sight `s` along
 * it: the nearest of the points where that line of sight crosses it (`along` and `off` place a point
 * of the plan in the view, `off` towards whoever looks). Outside the outline's stretch, its nearest
 * point's.
 */
function sightDepth(outline: Vec2[], s: number, along: (p: Vec2) => number, off: (p: Vec2) => number): number {
  let nearest = -Infinity
  for (let i = 0; i < outline.length; i++) {
    const [p, q] = [outline[i], outline[(i + 1) % outline.length]]
    const [sp, sq] = [along(p), along(q)]
    if ((s < sp && s < sq) || (s > sp && s > sq)) continue
    // An edge along the line of sight is crossed all along: its nearer end counts.
    nearest = Math.max(nearest, Math.abs(sq - sp) < 1e-9 ? Math.max(off(p), off(q)) : off(p) + (off(q) - off(p)) * ((s - sp) / (sq - sp)))
  }
  if (nearest === -Infinity) nearest = Math.max(...outline.map(off))
  return -nearest
}

/** Whether boxes cover all of `box`: over all its width, each of them as high as it is. */
function covers(over: Bounds[], box: Bounds): boolean {
  const spans = over
    .filter((b) => b.minY <= box.minY + ON_FACE && b.maxY >= box.maxY - ON_FACE)
    .map((b) => [b.minX, b.maxX])
    .sort((p, q) => p[0] - q[0])
  let reached = box.minX
  for (const [x0, x1] of spans) {
    if (x0 > reached + ON_FACE) break
    reached = Math.max(reached, x1)
  }
  return reached >= box.maxX - ON_FACE
}

/** A wall in the way over a stretch of a view: beyond where it is cut, or all of it. */
interface WayPiece {
  wall: Wall
  from: number
  to: number
  depth: (s: number) => number
  height: number
}

/** Whether two walls are joined: an end of one on the other. */
const joined = (one: Wall, other: Wall) => [one.a, one.b].some((p) => distToBody(p, other) <= ON_FACE) || [other.a, other.b].some((p) => distToBody(p, one) <= ON_FACE)

/**
 * Walls in the way taken together where they are joined and as high: each run of such walls side by
 * side, or one in front of the other, over the stretch they take together, as near as the nearest
 * of them along each line of sight.
 */
function joinedRuns(pieces: WayPiece[]): { from: number; to: number; height: number; depth: (s: number) => number }[] {
  // Which mass each wall is of: walls joined to one another, directly or through others.
  const parent = new Map(pieces.map((piece) => [piece.wall.id, piece.wall.id]))
  const mass = (id: string): string => {
    while (parent.get(id) !== id) id = parent.get(id)!
    return id
  }
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      if (pieces[i].wall.id !== pieces[j].wall.id && joined(pieces[i].wall, pieces[j].wall)) parent.set(mass(pieces[j].wall.id), mass(pieces[i].wall.id))
    }
  }
  const masses = new Map<string, WayPiece[]>()
  for (const piece of pieces) {
    const key = `${mass(piece.wall.id)} ${piece.height}`
    masses.set(key, [...(masses.get(key) ?? []), piece])
  }
  const runs: { from: number; to: number; height: number; depth: (s: number) => number }[] = []
  for (const together of masses.values()) {
    let run: WayPiece[] = []
    const close = () => {
      if (run.length === 0) return
      const members = run
      const from = Math.min(...members.map((m) => m.from))
      const to = Math.max(...members.map((m) => m.to))
      // At each point, the nearest of those there.
      const depth = (s: number) => {
        const there = members.filter((m) => s >= m.from - ON_FACE && s <= m.to + ON_FACE)
        return Math.min(...(there.length > 0 ? there : members).map((m) => m.depth(s)))
      }
      runs.push({ from, to, height: members[0].height, depth })
      run = []
    }
    for (const piece of [...together].sort((p, q) => p.from - q.from)) {
      if (run.length > 0 && piece.from > Math.max(...run.map((m) => m.to)) + ON_FACE) close()
      run.push(piece)
    }
    close()
  }
  return runs
}

/**
 * Layers in the order to paint them: of two that take some of the same stretch of the view, the one
 * further along the line of sight in the middle of what they share first, so that a nearer one
 * covers it there. Things on the plan do not pass through one another, so this is the same along
 * all they share. A loop (three things each partly in front of the next) is broken at the furthest.
 */
function paintOrder(layers: Layer[]): Layer[] {
  const n = layers.length
  const behind: number[][] = layers.map(() => [])
  const waiting = new Array<number>(n).fill(0)
  const middle = layers.map((layer) => layer.depth((layer.from + layer.to) / 2))
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const [lo, hi] = [Math.max(layers[i].from, layers[j].from), Math.min(layers[i].to, layers[j].to)]
      if (hi - lo < 1e-6) continue
      const s = (lo + hi) / 2
      const [di, dj] = [layers[i].depth(s), layers[j].depth(s)]
      if (Math.abs(di - dj) < 1e-9) continue
      // The further first: the nearer waits for it.
      const [far, near] = di > dj ? [i, j] : [j, i]
      behind[far].push(near)
      waiting[near]++
    }
  }
  const order: Layer[] = []
  const done = new Array<boolean>(n).fill(false)
  // Two as far away keep the order they came in: compared exactly, the rounding of where the plan is
  // decided it, and the plan moved with its view drew it otherwise.
  const further = (i: number, than: number) => than < 0 || middle[i] > middle[than] + 1e-6
  for (let k = 0; k < n; k++) {
    let next = -1
    for (let i = 0; i < n; i++) if (!done[i] && waiting[i] === 0 && further(i, next)) next = i
    if (next < 0) for (let i = 0; i < n; i++) if (!done[i] && further(i, next)) next = i
    done[next] = true
    order.push(layers[next])
    for (const near of behind[next]) waiting[near]--
  }
  return order
}

/** Seen from in front, the side or behind: as the way an object faces (`facing`) turns from the way to the viewer (`viewer`), by less than 45°, more than 135°, or in between. */
export function seenFrom(facing: Vec2, viewer: Vec2): 'front' | 'side' | 'back' {
  const length = Math.hypot(facing.x, facing.y)
  const c = length < 1e-9 ? 1 : dot(facing, viewer) / length
  return c >= Math.SQRT1_2 - 1e-9 ? 'front' : c <= -Math.SQRT1_2 + 1e-9 ? 'back' : 'side'
}

/** What stands on the floor is drawn lighter than the walls: its kind's lines given no weight of their own. */
const standingWeight = (p: Primitive): Primitive => ((p.kind === 'path' || p.kind === 'ellipse') && p.strokeWidth === undefined ? { ...p, strokeWidth: STANDING_WEIGHT } : p)

/**
 * Whether the plan shows `node`: it, its layer and every group it is in shown. What the plan does
 * not show, its views do not draw either: an object, a door, a wall hidden, or on a hidden layer;
 * but a view may set a layer otherwise (`layers`, from `viewLayers`), shown or hidden there only.
 */
export function shownOnPlan(doc: Document, node: Node, layers?: Readonly<Record<string, boolean>>): boolean {
  for (let at: Node | undefined = node, depth = 0; at && at.type !== 'page' && depth < 64; at = at.parent ? doc.nodes[at.parent] : undefined, depth++) {
    if (!isVisible(doc, at, layers)) return false
  }
  return true
}

/** How much larger than the plan a view is drawn (`scale`), within what is sensible. */
export const viewScale = (view: Pick<Elevation, 'scale'>): number => Math.min(20, Math.max(0.05, view.scale ?? 1))

/**
 * Where a view puts what it holds (its dimensions, its notes): at its (x, y), as large as it is
 * drawn. What it holds is in its own coordinates: along its line from its start, up from its floor
 * (Y negative), in mm of the plan, so that a dimension says the real length.
 */
export const viewPlacement = (view: Pick<Elevation, 'x' | 'y' | 'scale'>) => ({ x: view.x, y: view.y, scale: viewScale(view) })

/**
 * A wall a view sees the face of, where the view draws it: `box` from the face's left end to its
 * right end and from the floor to the wall's height. `ends` are the points of the plan the left and
 * the right of the face stand at, on the wall's own line (`a` or `b` side): dragged sideways in the
 * view, the wall's end there goes along the wall (`elevationWallSideOps`).
 */
export interface ElevationWall {
  wall: Wall
  box: Bounds
  height: number
  /** Which end of the wall is at the face's left (the start of the view) and which at its right. */
  left: 'a' | 'b'
  /** Seen from its end or cut through, in front of the faces: its sides there are its thickness, not its ends, and only its top is dragged. */
  across?: boolean
}

/** What a view draws, laid out in its own coordinates: as large as the plan, from its origin. */
interface Laid {
  prims: Primitive[]
  items: ElevationItem[]
  /** The walls whose faces it sees, each where it draws it (`ElevationWall`). */
  walls?: ElevationWall[]
  /** The faces seen, white, as boxes: as high as the highest, the face's height. */
  faces: Bounds[]
  /** How long its line is. */
  length: number
}

/**
 * Each view's layout in its own coordinates, kept with each state of the drawing and of the objects
 * known (the registry's `version`): its drawing and its automatic dimensions both read it. The
 * editor's registry is one object, refilled when an extension is added: what was laid out before
 * left out the objects it brought.
 */
const laidOut = new WeakMap<Registry, { version: number; byNodes: WeakMap<Document['nodes'], WeakMap<Elevation, Laid>> }>()
/**
 * Each view's last layout, by its id, with the drawing it was made from: kept across edits that
 * change nothing it can show (`unchangedFor`), so that drawing a wall across the plan does not lay
 * out again, at every move of the pointer, every view of a face far from it.
 */
const lastLaid = new Map<string, { doc: Document; registry: Registry; version: number; key: string; laid: Laid }>()

function laid(view: Elevation, doc: Document, registry: Registry): Laid {
  let known = laidOut.get(registry)
  if (!known || known.version !== registry.version) laidOut.set(registry, (known = { version: registry.version, byNodes: new WeakMap() }))
  let views = known.byNodes.get(doc.nodes)
  if (!views) known.byNodes.set(doc.nodes, (views = new WeakMap()))
  let found = views.get(view)
  if (found) return found
  // What of the view itself its layout depends on: all but where it is drawn, how large, and its name.
  const { x: _x, y: _y, scale: _scale, name: _name, order: _order, ...seeing } = view
  const key = JSON.stringify(seeing)
  const last = lastLaid.get(view.id)
  const keep = last && last.registry === registry && last.version === registry.version && last.key === key && span('view: unchanged?', () => unchangedFor(last.doc, doc, view, registry))
  count(keep ? 'view kept' : 'view laid out again')
  found = keep ? last.laid : span('view: lay out', () => layoutAtPlanScale({ ...view, x: 0, y: 0 }, doc, registry))
  views.set(view, found)
  lastLaid.set(view.id, { doc, registry, version: registry.version, key, laid: found })
  return found
}

/** What an elevation can show: walls, what is set in them or fixed on them, what stands in front; groups and components, which hold them. */
const SHOWN_IN_VIEWS = new Set(['wall', 'slab', 'parametric', 'instance', 'group', 'component'])
/** How far from where it is placed an object may reach, in mm, for a view to be told it changed: a run of kitchen units, a wide sofa. */
const OBJECT_REACH = 8000

/**
 * Whether going from `before` to `after` changes nothing `view` shows: the drawing's settings,
 * layers, materials and the rest as they were, and every node that changed of a kind views do not
 * show, on another page, or (a wall, an object) out of reach of what the view sees. A group or a
 * component that changed counts as near, as what it holds may be anywhere.
 */
/** How far past what it draws on its plan an object may be shown by a view, in mm: a wall's thickness and more. */
const DRAWN_MARGIN = 500

/**
 * Where each object is drawn on its plan, kept by its node (which every change of it replaces) while
 * the objects known stay the same: what a view is told it may show. One whose kind was not known yet draws nothing.
 */
const drawnBoxes = new WeakMap<Registry, { version: number; boxes: WeakMap<Node, Bounds | null> }>()

/** The box an object draws on its plan, or null when it draws nothing (or nothing can say). */
function drawnBox(node: Node, doc: Document, registry: Registry): Bounds | null {
  let known = drawnBoxes.get(registry)
  if (!known || known.version !== registry.version) drawnBoxes.set(registry, (known = { version: registry.version, boxes: new WeakMap() }))
  if (known.boxes.has(node)) return known.boxes.get(node)!
  const prims = drawnBy ? drawnBy(node, doc, registry) : []
  const box = prims.reduce<Bounds | null>((all, p) => unionBounds(all, primitiveBounds(p)), null)
  known.boxes.set(node, box)
  return box
}

/**
 * The plans a view draws, each at its floor over the floor of `plan` (`storeysOf`): `plan`, the one
 * its line is on, and of the other levels of its building only those its Visibility of other levels
 * names (`viewLevels`).
 */
function storeysSeen(doc: Document, view: Elevation, plan: string): { id: string; base: number }[] {
  const page = pageOf(doc, plan)
  const levels = page?.type === 'page' ? levelsOn(doc, page.id) : []
  if (levels.length === 0) return storeysOf(doc, plan)
  const shown = viewLevels(view)
  return storeysOf(doc, plan, Object.fromEntries(levels.filter((level) => level.id !== plan && !shown.has(level.id)).map((level) => [level.id, false])))
}

function unchangedFor(before: Document, after: Document, view: Elevation, registry: Registry): boolean {
  if (before === after) return true
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key !== 'nodes' && (before as Record<string, unknown>)[key] !== (after as Record<string, unknown>)[key]) return false
  }
  const looked = lookedAt(after, view)
  // The plans it draws: its own, and on a page that has levels the others it shows.
  const plans = new Set(looked ? [...storeysSeen(before, view, looked), ...storeysSeen(after, view, looked)].map(({ id }) => id) : [])
  // And those right under them, whose stairs come up through their floors (`slabCuts`).
  const under = new Set([...plans].flatMap((id) => [levelBelow(before, id)?.id, levelBelow(after, id)?.id]).filter((id) => id !== undefined && !plans.has(id)))
  const seen = boundsOfPoints(seenArea(view))
  if (!seen) return false
  const near = (box: Bounds) => box.minX <= seen.maxX && box.maxX >= seen.minX && box.minY <= seen.maxY && box.maxY >= seen.minY
  const shows = (node: Node | undefined, doc: Document): boolean => {
    if (!node || !SHOWN_IN_VIEWS.has(node.type)) return false
    const root = rootOf(doc, node.parent ?? node.id)
    if (root?.type === 'component' || node.type === 'component' || node.type === 'group') return true
    if (!root || !(plans.has(root.id) || (under.has(root.id) && node.type === 'parametric' && registry.parametric.get(node.kind)?.stairwell))) return false
    if (node.type === 'wall') {
      const reach = node.thickness + Math.abs(node.bulge ?? 0) + ON_FACE
      return near({ minX: Math.min(node.a.x, node.b.x) - reach, maxX: Math.max(node.a.x, node.b.x) + reach, minY: Math.min(node.a.y, node.b.y) - reach, maxY: Math.max(node.a.y, node.b.y) + reach })
    }
    if (node.type === 'slab') {
      const box = boundsOfPoints(node.points)
      return !!box && near(box)
    }
    // An object counts by what it draws on its plan (a lintel across one room is not near the view of
    // another), grown by `DRAWN_MARGIN` for what a view takes past what it sees (a door in the middle of its
    // wall, behind the face); one that draws nothing, by its reach.
    const box = node.type === 'parametric' || node.type === 'instance' ? drawnBox(node, doc, registry) : null
    if (box) return near({ minX: box.minX - DRAWN_MARGIN, maxX: box.maxX + DRAWN_MARGIN, minY: box.minY - DRAWN_MARGIN, maxY: box.maxY + DRAWN_MARGIN })
    const at = node as unknown as Vec2
    return near({ minX: at.x - OBJECT_REACH, maxX: at.x + OBJECT_REACH, minY: at.y - OBJECT_REACH, maxY: at.y + OBJECT_REACH })
  }
  for (const id of new Set([...Object.keys(before.nodes), ...Object.keys(after.nodes)])) {
    const [was, now] = [before.nodes[id], after.nodes[id]]
    // A level added, taken away, raised or hidden on the page moves what it draws; how the editor shows it, nothing.
    if (was !== now && (was?.type === 'level' || now?.type === 'level') && !onlyHowSeen(was, now)) return false
    if (was !== now && (shows(was, before) || shows(now, after))) return false
    // A room opened to the sky, or closed again, takes the slabs over it away or puts them back.
    if (was !== now && (was?.type === 'room' || now?.type === 'room') && !!(was?.type === 'room' && was.open) !== !!(now?.type === 'room' && now.open)) return false
  }
  return true
}

/**
 * What an elevation draws, and where in it each object of the plan is, at its place and scale:
 * laid out in its own coordinates (`laid`), then put at its (x, y) and made larger or smaller, what
 * it draws and the boxes of what it shows alike, so that what works with them in the drawing
 * (picking, dragging, lining up) needs no more than to turn a distance dragged back into one of the
 * plan (`viewScale`). Its dimensions are what it holds (`autoDimensionPrimitives`), drawn as it is.
 */
function layout(view: Elevation, doc: Document, registry: Registry): { prims: Primitive[]; items: ElevationItem[]; walls: ElevationWall[] } {
  const drawn = laid(view, doc, registry)
  const s = viewScale(view)
  const placing = viewPlacement(view)
  const y = (v: number) => view.y + v * s
  const x = (v: number) => view.x + v * s
  const placed = (box: Bounds): Bounds => ({ minX: x(box.minX), maxX: x(box.maxX), minY: y(box.minY), maxY: y(box.maxY) })
  return {
    prims: drawn.prims.map((p) => transformPrimitive(p, placing)),
    items: drawn.items.map((item) => ({ ...item, box: placed(item.box), levels: item.levels.map(y) })),
    walls: (drawn.walls ?? []).map((wall) => ({ ...wall, box: placed(wall.box) })),
  }
}

/** An edge of a wall's face a view draws that can be dragged: its top (its height) or one of its sides (an end of the wall). */
export type ElevationWallEdge = 'top' | 'left' | 'right'

/**
 * The edge of a wall's face near `p` (a point of the drawing, where the view is drawn), within
 * `reach`: its top, or its left or right side. The top first, where the two meet at a corner.
 */
export function elevationWallEdgeAt(view: Elevation, doc: Document, registry: Registry, p: Vec2, reach: number): { seen: ElevationWall; edge: ElevationWallEdge } | null {
  for (const seen of layout(view, doc, registry).walls) {
    const { box } = seen
    if (p.x < box.minX - reach || p.x > box.maxX + reach || p.y < box.minY - reach || p.y > box.maxY + reach) continue
    if (Math.abs(p.y - box.minY) <= reach) return { seen, edge: 'top' }
    if (seen.across) continue
    if (Math.abs(p.x - box.minX) <= reach) return { seen, edge: 'left' }
    if (Math.abs(p.x - box.maxX) <= reach) return { seen, edge: 'right' }
  }
  return null
}

/** The height a wall is given by the top of its face dragged up by `drawn` (in the drawing, where the view is drawn): by tens of millimetres, at least 100. */
export function elevationWallHeight(view: Elevation, seen: ElevationWall, drawn: number): number {
  return Math.max(100, Math.round((seen.height + drawn / viewScale(view)) / 10) * 10)
}

/**
 * What dragging a side of a wall's face in a view by `drawn` (across the view, + to the right, in
 * the drawing) does: the wall's end there goes along the wall, as far along the view as the side was
 * dragged, and every wall joined at that corner with it (`moveCornerOps`). Null for a wall that runs
 * nearly across the view, whose end would go far for a small drag.
 */
export function elevationWallSideOps(view: Elevation, doc: Document, seen: ElevationWall, side: 'left' | 'right', drawn: number): Op[] | null {
  const line = lineOf(doc, view)
  const d = norm(sub(line.b, line.a))
  const wall = seen.wall
  const end = side === 'left' ? seen.left : seen.left === 'a' ? 'b' : 'a'
  const [here, there] = end === 'a' ? [wall.a, wall.b] : [wall.b, wall.a]
  const way = norm(sub(here, there))
  const along = dot(way, d)
  if (Math.abs(along) < 0.3) return null
  const k = drawn / viewScale(view) / along
  const to = { x: Math.round((here.x + way.x * k) * 10) / 10, y: Math.round((here.y + way.y * k) * 10) / 10 }
  return moveCornerOps(doc, wall.parent, here, to)
}

/** What an elevation draws, as large as the plan, and where in it each object of the plan is. */
function layoutAtPlanScale(view: Elevation, doc: Document, registry: Registry): Laid {
  const line = lineOf(doc, view)
  if (!line) return { prims: [], items: [], faces: [], length: 0 }
  // On a page that has levels, the level it is on and the others it names (`storeysSeen`), each at its floor over its own;
  // what is on the others is drawn, but only what is on its own level is picked and dragged in it.
  const storeys = line.parent ? storeysSeen(doc, view, line.parent) : []
  if (storeys.length <= 1) return layoutOfPlan(view, doc, registry, storeys[0]?.id ?? line.parent, 0, true)
  // The line of the floor under the lowest level drawn, not under the building's ground when the levels below are left out.
  const lowest = storeys[doc.nodes[storeys[0].id]?.type === 'page' ? 1 : 0].id
  const laid = storeys.map(({ id, base }) => ({ id, laid: layoutOfPlan(view, doc, registry, id, base, id === lowest) }))
  const own = laid.find(({ id }) => id === line.parent)?.laid
  return {
    prims: laid.flatMap(({ laid }) => laid.prims),
    items: own?.items ?? [],
    walls: own?.walls ?? [],
    faces: own?.faces ?? [],
    length: laid[0].laid.length,
  }
}

/**
 * A wall's face as an elevation draws it over the stretch `from`..`to` of the view, up to its
 * height: a wall or a solid railing as a plain panel; a railing of glass as it is made, a glass
 * panel between posts, with a handrail across their tops; a railing of posts as its handrail,
 * lower rail, posts and upright bars. `cut` for one the view cuts
 * through or sees in front of the faces: its posts and handrail are grey as any wall cut is.
 * `along`, for a face the view sees, says where a point of the plan is along the view: its posts
 * are drawn where they stand, as on the plan and in 3D, however much of it the view takes in.
 */
function railingFace(wall: Wall, box: (s0: number, s1: number, h0: number, h1: number) => Vec2[], from: number, to: number, height: number, cut = false, along?: (p: Vec2) => number): Primitive[] {
  const style = railingStyle(wall)
  if (style === 'solid') return [{ kind: 'path', points: box(from, to, 0, height), closed: true, fill: cut ? WALL_GREY : WALL_SEEN, own: true }]
  const metal = cut ? WALL_GREY : RAILING_METAL
  if (style === 'posts') return postsRailingFace(wall, box, from, to, height, metal, along)
  const { glassBottom, glassTop, railBottom } = glassHeights(height)
  const out: Primitive[] = []
  // The glass panel: tinted as glass is seen on paper, full width between the posts.
  out.push({ kind: 'path', points: box(from, to, glassBottom, glassTop), closed: true, fill: cut ? WALL_GREY : GLASS_RAILING_FILL, own: true })
  // The handrail across the top, full length.
  out.push({ kind: 'path', points: box(from, to, railBottom, height), closed: true, fill: metal, own: true })
  // The posts, as wide as a post and from the floor to the handrail: one at each end, flush with
  // it as in 3D, and those between.
  const post = (x0: number, x1: number) => {
    const [lo, hi] = [Math.max(x0, from), Math.min(x1, to)]
    if (hi - lo > 1e-6) out.push({ kind: 'path', points: box(lo, hi, 0, railBottom), closed: true, fill: metal, own: true })
  }
  if (along) {
    const course = courseOf(wall)
    const half = Math.min(RAILING_POST, wall.thickness, course.length / 3) / 2
    const middle = middleAcross(wall)
    for (const s of railingPostSpots(course.length)) {
      const at = along(course.offset(Math.min(Math.max(s, half), course.length - half), middle))
      post(at - half, at + half)
    }
    return out
  }
  const half = Math.min(RAILING_POST, (to - from) / 3) / 2
  for (const s of railingPostSpots(to - from)) {
    const x0 = Math.min(Math.max(from + s - half, from), Math.max(from, to - 2 * half))
    post(x0, x0 + 2 * half)
  }
  return out
}

/**
 * A railing of posts seen from in front: its handrail across the top, a lower rail near the
 * floor, the posts (one at each end and those between) up to the handrail, and upright bars
 * between them.
 */
function postsRailingFace(wall: Wall, box: (s0: number, s1: number, h0: number, h1: number) => Vec2[], from: number, to: number, height: number, metal: string, along?: (p: Vec2) => number): Primitive[] {
  const { baseBottom, baseTop, barBottom, barTop, railBottom } = postsHeights(height)
  const out: Primitive[] = []
  out.push({ kind: 'path', points: box(from, to, railBottom, height), closed: true, fill: metal, own: true })
  if (baseTop - baseBottom > 1e-6) out.push({ kind: 'path', points: box(from, to, baseBottom, baseTop), closed: true, fill: metal, own: true })
  const add = (x0: number, x1: number, h0: number, h1: number) => {
    const [lo, hi] = [Math.max(x0, from), Math.min(x1, to)]
    if (hi - lo > 1e-6 && h1 - h0 > 1e-6) out.push({ kind: 'path', points: box(lo, hi, h0, h1), closed: true, fill: metal, own: true })
  }
  if (along) {
    const course = courseOf(wall)
    const half = Math.min(RAILING_POST, wall.thickness, course.length / 3) / 2
    const middle = middleAcross(wall)
    for (const s of railingPostSpots(course.length)) {
      const at = along(course.offset(Math.min(Math.max(s, half), course.length - half), middle))
      add(at - half, at + half, 0, railBottom)
    }
    const barHalf = Math.min(RAILING_BAR, wall.thickness) / 2
    for (const s of railingBarSpots(course.length, half)) {
      const at = along(course.offset(s, middle))
      add(at - barHalf, at + barHalf, barBottom, barTop)
    }
    return out
  }
  const half = Math.min(RAILING_POST, (to - from) / 3) / 2
  for (const s of railingPostSpots(to - from)) {
    const x0 = Math.min(Math.max(from + s - half, from), Math.max(from, to - 2 * half))
    add(x0, x0 + 2 * half, 0, railBottom)
  }
  const barHalf = Math.min(RAILING_BAR, (to - from) / 3) / 2
  for (const s of railingBarSpots(to - from, half)) {
    add(from + s - barHalf, from + s + barHalf, barBottom, barTop)
  }
  return out
}

/**
 * What a view draws of one plan (`plan`), its floor `base` mm over the view's own floor, and the
 * line of the floor under it when `floorLine`.
 */
function layoutOfPlan(view: Elevation, doc: Document, registry: Registry, plan: string | null, base: number, floorLine: boolean): Laid {
  const line = lineOf(doc, view)
  // What it sees from its line, drawn where it is: a plan of a floor higher up, that much higher.
  const node = { ...line, parent: plan, x: view.x, y: view.y - base, walls: view.walls }
  const length = dist(node.a, node.b)
  if (length < 1e-6) return { prims: [], items: [], faces: [], length }
  const d = norm(sub(node.b, node.a))
  const along = (p: Vec2) => dot(sub(p, node.a), d)
  const at = (s: number, h: number): Vec2 => ({ x: node.x + s, y: node.y - h })
  const box = (s0: number, s1: number, h0: number, h1: number): Vec2[] => [at(s0, h0), at(s1, h0), at(s1, h1), at(s0, h1)]
  const within = (s: number) => s >= -ON_FACE && s <= length + ON_FACE
  /** What a kind draws seen from in front, put at `s` along the view and `h` above the floor, the way its own X runs. */
  const placed = (object: NodeOf<'parametric'>, shapes: Primitive[], h: number): Primitive[] => {
    const origin = applyTransform({ x: 0, y: 0 }, object)
    const mirrored = dot(sub(applyTransform({ x: 1, y: 0 }, object), origin), d) < 0
    const s = along(origin)
    return shapes.map((p) => transformPrimitive(p, { x: node.x + s, y: node.y - h, flipX: mirrored }))
  }
  /**
   * What a kind draws of an object as the view sees it, put at `h` above the floor: its front, its
   * side or its back, as the way it faces (its own +Y, -Y for one that stands out of its wall the
   * other way) turns from the viewer by less than 45°, by more than 135°, or in between (`seenFrom`).
   * Null when its kind draws nothing for that, for the caller to draw something else.
   */
  const seenAs = (object: NodeOf<'parametric'>, props: Record<string, any>, h: number): Primitive[] | null => {
    const kind = registry.parametric.get(object.kind)
    if (!kind) return null
    const origin = applyTransform({ x: 0, y: 0 }, object)
    const ownX = sub(applyTransform({ x: 1, y: 0 }, object), origin)
    const ownY = sub(applyTransform({ x: 0, y: 1 }, object), origin)
    const facing = mountOf(object, registry)?.out === 'up' ? { x: -ownY.x, y: -ownY.y } : ownY
    const from = seenFrom(facing, front)
    // Its own point p is as far in front of the line as off(origin) + p.x * (ownX · front) + p.y * (ownY · front).
    const cut: ViewCut = { toward: { x: dot(ownX, front), y: dot(ownY, front) }, at: -off(origin) }
    const shapes = from === 'front' ? kind.front?.(props, cut) : from === 'side' ? kind.side?.(props, cut) : kind.back?.(props, cut)
    if (!shapes) return null
    // A side is drawn along the way it faces, from its own Y = 0; a front or a back along its own X.
    const mirrored = dot(from === 'side' ? facing : ownX, d) < 0
    return shapes.map((p) => transformPrimitive(p, { x: node.x + along(origin), y: node.y - h, flipX: mirrored }))
  }

  const items: ElevationItem[] = []
  // The first thing each item draws, to know in which layer it is painted.
  const drawnFirst = new Map<ElevationItem, Primitive>()
  const shown = (object: ElevationItem['node'], role: ElevationItem['role'], prims: Primitive[]) => {
    const box = prims.map(primitiveBounds).reduce<Bounds | null>((all, one) => (one ? (all ? unionBounds(all, one) : one) : all), null)
    const kind = object.type === 'parametric' ? registry.parametric.get(object.kind) : undefined
    if (box) {
      const item: ElevationItem = { node: object, role, box, raises: role !== 'opening' || !!kind?.sill, levels: levelsOf(prims, box) }
      items.push(item)
      if (prims[0]) drawnFirst.set(item, prims[0])
    }
    return prims
  }
  const deep = depthOf(node)
  const front = viewer(node.a, node.b)
  const off = (p: Vec2) => dot(sub(p, node.a), front)
  // What the plan shows, but for the layers the view sets otherwise.
  const layersSet = viewLayers(view)
  const shownHere = (one: Node) => shownOnPlan(doc, one, layersSet)
  const walls = wallsIn(doc, node.parent).filter(shownHere)

  // Everything seen beyond the line is drawn as layers, each over the stretch of the view it takes,
  // the furthest first where two take the same stretch (`paintOrder`): a face, filled, hides what
  // is behind it, a wall in the way too, and what stands only outlined is hidden by what is in front.
  // How far a layer is, along the line of sight at `s`, is how far its outline on the plan is there.
  const layers: Layer[] = []
  const depthOn = (outline: Vec2[]) => (s: number) => sightDepth(outline, s, along, off)
  // The part of an outline on the plan that the view sees, for knowing how far it is.
  const seenOf = (points: Vec2[]) => clipConvex(convexHull(points), seenArea(node))
  // Whether the view is taken from under what is over the walls (`overhead`: a roof), both ends of
  // its line inside it, as a view of a room's wall is: it does not see it.
  const under = (leaf: NodeOf<'parametric'>) => {
    const kind = registry.parametric.get(leaf.kind)
    if (!kind?.overhead) return false
    let outline: Vec2[]
    try {
      outline = kind.overhead(registry.resolveProps(kind, leaf.props)).map((p) => applyTransform(p, leaf))
    } catch {
      return false
    }
    return outline.length >= 3 && pointInPolygon(node.a, outline) && pointInPolygon(node.b, outline)
  }

  // The faces it sees, each with its doors and windows and what is fixed on it: every face turned
  // towards it beyond its line, up to its far side (the face of an elevation), as far as it is between
  // the two. A face at a slant to the line (a section not quite along a wall) is a face it looks at
  // still, drawn over the stretch it takes, so long as it is within `FACE_TURN` of the line's way; a
  // wall turned further is at the side of what it sees, and in the way (below).
  const seen = new Set<string>()
  // Those whose face lies along the line: never cut by it.
  const along0 = new Set<string>()
  const seenFaces: { wall: Wall; face: Face; ends: [Vec2, Vec2] }[] = []
  // Between the line and the far side, or `slack` past it (a door's place is the middle of its wall, behind the face).
  const between = (p: Vec2, slack = 0) => off(p) <= ON_FACE + slack && off(p) >= -deep - ON_FACE - slack
  for (const wall of walls) {
    if (wall.bulge || dist(wall.a, wall.b) < 1e-6) continue
    const course = courseOf(wall)
    const turn = Math.abs(cross(course.dir(0), d))
    if (turn > FACE_TURN) continue
    for (const face of ['right', 'left'] as Face[]) {
      const outward = perp(course.dir(0))
      if (dot(outward, front) * (face === 'right' ? 1 : -1) <= 0) continue
      const across = faceAcross(wall, face)
      const [p, q] = faceStretch(doc, wall, face).map((t) => course.offset(t, across))
      // The part of the face between the line and the far side.
      const [op, oq] = [off(p), off(q)]
      const [lo, hi] = [-deep - ON_FACE, ON_FACE]
      const at = (k: number) => ({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k })
      const kOf = (o: number) => (Math.abs(oq - op) < 1e-9 ? null : (o - op) / (oq - op))
      const ks = [0, 1, kOf(lo), kOf(hi)].filter((k): k is number => k !== null && k >= 0 && k <= 1).filter((k) => between(at(k)))
      if (ks.length === 0) continue
      seenFaces.push({ wall, face, ends: [at(Math.min(...ks)), at(Math.max(...ks))] })
      if (turn <= 1e-3) along0.add(wall.id)
    }
  }
  const seenWalls: ElevationWall[] = []
  for (const { wall, face, ends } of seenFaces) {
    const ss = ends.map(along)
    const from = Math.max(0, Math.min(...ss))
    const to = Math.min(length, Math.max(...ss))
    if (to - from < 1e-6) continue
    seen.add(wall.id)
    const height = heightOf(doc, wall)
    seenWalls.push({ wall, box: { minX: node.x + from, maxX: node.x + to, minY: node.y - height, maxY: node.y }, height, left: along(wall.a) <= along(wall.b) ? 'a' : 'b' })
    const faces: Primitive[] = []
    layers.push({ from, to, depth: depthOn(ends), prims: faces })
    faces.push(...railingFace(wall, box, from, to, height, false, along))
    for (const { node: opening } of wallOpenings(doc, wall, registry)) {
      if (!shownHere(opening)) continue
      const kind = registry.parametric.get(opening.kind)
      if (!kind) continue
      const props = registry.resolveProps(kind, opening.props)
      const span = openingSpan(opening, registry)
      if (!span || !span.some((p) => within(along(p)) && between(p, wall.thickness))) continue
      const own = kind.front?.(props)
      const [bottom, top] = heightsOf(kind, props, height)
      const [s0, s1] = span.map(along)
      faces.push(...shown(opening, 'opening', own ? placed(opening, own, 0) : [{ kind: 'path', points: box(Math.min(s0, s1), Math.max(s0, s1), bottom, top), closed: true }]))
    }
    for (const object of wallMounted(doc, wall, registry)) {
      if (!shownHere(object)) continue
      // What stands on the floor against the face is drawn as what stands in front of it, below.
      const origin = applyTransform({ x: 0, y: 0 }, object)
      if (mountOf(object, registry)?.on !== 'wall' || mountedOn(doc, object, registry)?.face !== face || !within(along(origin)) || !between(origin)) continue
      const kind = registry.parametric.get(object.kind)
      const own = kind?.front?.(propsInPlace(doc, object, registry))
      const half = PLATE / 2
      faces.push(...shown(object, 'fixed', placed(object, own ?? [{ kind: 'path', points: [{ x: -half, y: -half }, { x: half, y: -half }, { x: half, y: half }, { x: -half, y: half }], closed: true }], heightAboveFloor(object, registry) ?? 0)))
    }
  }

  // The walls in front of the faces, unless the view leaves them out (`walls: false`), all plain
  // grey: those its line cuts, and those in the way of what it sees (any other wall within what it
  // sees, `seenArea`, as a wall at an angle across a room, which hides from it what is behind).
  // Each is drawn over the width it takes along the view and its height, among the other layers.
  // In a room of square corners, the walls at the corners are outside what it sees.
  // A wall cut through is drawn so where it is cut; only what of it runs on beyond that is in the
  // way (a wall at an angle), not the stretch behind its cut (a window cut through stays open).
  // Cut along the line only, between its ends: nothing is drawn past them, so a wall an end stops
  // against is not drawn, and one it goes into is drawn as far as it goes (the owner's choice).
  const cutAt = new Map<string, { taken: [number, number] }>()
  for (const wall of node.walls === false ? [] : walls) {
    if (along0.has(wall.id) || wall.bulge) continue
    const course = courseOf(wall)
    const sides = wallSides(wall)
    const outline = [course.offset(0, -sides.left), course.offset(course.length, -sides.left), course.offset(course.length, sides.right), course.offset(0, sides.right)]
    const taken = clipLine(node.a, d, length, outline)
    if (taken) cutAt.set(wall.id, { taken })
  }
  const area = seenArea(node)
  const inWay: WayPiece[] = []
  for (const wall of node.walls === false ? [] : walls) {
    if (seen.has(wall.id) || wall.bulge) continue
    const inside = clipConvex(wallOutline(wall, doc), area)
    if (inside.length < 3) continue
    const ss = inside.map(along)
    const from = Math.max(0, Math.min(...ss))
    const to = Math.min(length, Math.max(...ss))
    const cutThere = cutAt.get(wall.id)?.taken
    const pieces: [number, number][] = cutThere ? [[from, Math.min(to, cutThere[0])], [Math.max(from, cutThere[1]), to]] : [[from, to]]
    for (const [s0, s1] of pieces) if (s1 - s0 >= 1) inWay.push({ wall, from: s0, to: s1, depth: depthOn(inside), height: heightOf(doc, wall) })
  }
  // Where each is cut, the full height it stands, on the line; but where the cut goes through a
  // door or a window, only above and below it, a layer of its own for each.
  for (const wall of walls) {
    const found = cutAt.get(wall.id)
    if (!found) continue
    const { taken } = found
    const course = courseOf(wall)
    const height = heightOf(doc, wall)
    // Where along the wall it is cut, and what opening is there.
    const middle = { x: node.a.x + d.x * ((taken[0] + taken[1]) / 2), y: node.a.y + d.y * ((taken[0] + taken[1]) / 2) }
    const t = course.project(middle).along
    const through = wallOpenings(doc, wall, registry).find(({ from, to }) => t > from && t < to)
    const kind = through && registry.parametric.get(through.node.kind)
    if (!kind) {
      if (railingStyle(wall) !== 'solid') layers.push({ from: taken[0], to: taken[1], depth: () => 0, prims: railingFace(wall, box, taken[0], taken[1], height, true) })
      else inWay.push({ wall, from: taken[0], to: taken[1], depth: () => 0, height })
      continue
    }
    seenWalls.push({ wall, box: { minX: node.x + taken[0], maxX: node.x + taken[1], minY: node.y - height, maxY: node.y }, height, left: 'a', across: true })
    const [bottom, top] = heightsOf(kind, registry.resolveProps(kind, through!.node.props), height)
    for (const [h0, h1] of ([[0, bottom], [top, height]] as [number, number][]).filter(([h0, h1]) => h1 - h0 > 1)) {
      layers.push({ from: taken[0], to: taken[1], depth: () => 0, prims: [{ kind: 'path', points: box(taken[0], taken[1], h0, h1), closed: true, fill: WALL_GREY, own: true }] })
    }
  }
  // Those in front of the faces, cut or in the way, can have their height set by their top, as a face can.
  for (const piece of inWay) seenWalls.push({ wall: piece.wall, box: { minX: node.x + piece.from, maxX: node.x + piece.to, minY: node.y - piece.height, maxY: node.y }, height: piece.height, left: 'a', across: true })
  // Walls joined to one another are one mass: where they are both in front of the faces, cut or in
  // the way, side by side or one in front of the other, they are drawn as one, with no line where they meet.
  const railingInWay = inWay.filter((piece) => railingStyle(piece.wall) !== 'solid')
  for (const piece of railingInWay) layers.push({ from: piece.from, to: piece.to, depth: piece.depth, prims: railingFace(piece.wall, box, piece.from, piece.to, piece.height, true) })
  for (const run of joinedRuns(inWay.filter((piece) => railingStyle(piece.wall) === 'solid'))) {
    layers.push({ from: run.from, to: run.to, depth: run.depth, prims: [{ kind: 'path', points: box(run.from, run.to, 0, run.height), closed: true, fill: WALL_GREY, own: true }] })
  }

  // The slabs, each a band from its top (`height` over the floor) down its thickness, over the
  // stretch of the view its outline takes in what it sees: seen beyond the line as a face is, and
  // where the line cuts it in its material (its colour and pattern), else as a wall cut is.
  // The level's own floor (`levelFloor`) among them, of no material; none is over a room open to the sky under it.
  const planLevel = plan ? doc.nodes[plan] : undefined
  const sky = planLevel?.type === 'level' ? openBelow(doc, planLevel.id) : []
  // What goes through the floor is cut out of them, as in 3D: a stair, an opening, those of the level under it too.
  const wells = plan ? slabCuts(doc, plan, registry, shownHere) : []
  const ownFloor = planLevel?.type === 'level' && (planLevel.slab ?? 0) > 0 ? levelFloor(doc, planLevel.id).flatMap((whole) => opened(whole, wells)).map((piece) => ({ points: piece.outline, holes: piece.holes, thick: planLevel.slab!, top: 0, material: undefined as string | undefined })) : []
  // A floor opening is none of them: it is cut out of the slabs drawn on the plan, as of its own floor.
  const openings = plan ? floorOpenings(doc, plan) : []
  const drawnSlabs = (plan ? leavesOf(doc, plan) : []).flatMap((slab) =>
    slab.type === 'slab' && !slab.hole && shownHere(slab)
      ? opened({ outline: slab.points, holes: [] }, [...openings, ...wells, ...sky]).map((piece) => ({ points: piece.outline, holes: piece.holes, thick: slabThickness(doc, slab), top: slab.height ?? 0, material: slab.material }))
      : [],
  )
  for (const slab of [...drawnSlabs, ...ownFloor]) {
    const thick = slab.thick
    if (slab.points.length > MOST_SLAB_POINTS || !(thick > 0)) continue
    const top = slab.top
    const bottom = top - thick
    const inside = clipConvex(slab.points, area)
    if (inside.length >= 3) {
      const ss = inside.map(along)
      const [from, to] = [Math.max(0, Math.min(...ss)), Math.min(length, Math.max(...ss))]
      // A hair nearer than its outline: its edge in line with the face of a wall over it is drawn over that face.
      const depth = depthOn(inside)
      if (to - from >= 1) layers.push({ from, to, depth: (s: number) => depth(s) - ON_FACE, prims: [{ kind: 'path', points: box(from, to, bottom, top), closed: true, fill: WALL_SEEN, own: true }] })
    }
    const made = slab.material ? doc.materials?.[slab.material] : undefined
    for (const [s0, s1] of crossings(slab.points, node.a, d, front, length, slab.holes)) {
      const band = box(s0, s1, bottom, top)
      const hatch = made?.pattern ? patternStrokes(band, made.pattern).map((points): Primitive => ({ kind: 'path', points, stroke: made.pattern!.stroke ?? HATCH_INK, strokeWidth: made.pattern!.strokeWidth ?? HATCH_WEIGHT, own: true, texture: true, clip: [band] })) : []
      // Nearer still than what of it is seen beyond the line, which it hides where it is cut.
      layers.push({ from: s0, to: s1, depth: () => -2 * ON_FACE, prims: [{ kind: 'path', points: band, closed: true, fill: made?.fill ?? WALL_GREY, own: true }, ...hatch] })
    }
  }

  // What stands on the floor in view, beyond its line (or across it) up to its depth: furniture,
  // appliances, as boxes of the width they take along the view and as tall as they say. Only
  // outlined, so that nothing fixed on a face behind is hidden; a wall in front of one hides it.
  for (const leaf of drawnBy ? everythingIn(doc, plan ?? '') : []) {
    if ((leaf.type !== 'instance' && leaf.type !== 'parametric') || !shownHere(leaf)) continue
    if (leaf.type === 'parametric' && (mountOf(leaf, registry)?.on === 'wall' || openingSpan(leaf, registry) || under(leaf))) continue
    let tall: number | undefined
    let looks: Primitive[] | null = null
    // On the floor, unless it is raised: its underside that high.
    const raised = heightAboveFloor(leaf, registry) ?? 0
    if (leaf.type === 'parametric') {
      const kind = registry.parametric.get(leaf.kind)
      const props = kind ? propsInPlace(doc, leaf, registry) : {}
      tall = kind?.height?.(props)
      // Drawn as its kind draws it from where it is seen, lighter than the walls; else as its box.
      looks = kind ? seenAs(leaf, props, raised) : null
    } else {
      const component = doc.nodes[leaf.component]
      tall = component?.type === 'component' && component.height ? component.height * (leaf.scale ?? 1) : undefined
    }
    if (!tall || !(tall > 0)) continue
    const points = drawnBy!(leaf, doc, registry).flatMap(outlineOf)
    if (points.length === 0) continue
    const offs = points.map(off)
    const [nearest, furthest] = [Math.max(...offs), Math.min(...offs)]
    if (nearest < -deep - ON_FACE || furthest > ON_FACE) continue
    const ss = points.map(along)
    const from = Math.max(0, Math.min(...ss))
    const to = Math.min(length, Math.max(...ss))
    if (to - from < 1) continue
    const drawn = looks ? looks.map(standingWeight) : [{ kind: 'path', points: box(from, to, raised, raised + tall), closed: true, strokeWidth: STANDING_WEIGHT, own: true } as Primitive]
    layers.push({ from, to, depth: depthOn(seenOf(points)), prims: shown(leaf, 'standing', drawn) })
  }

  // What is made to be fixed on a wall but stands in view on no face the view draws (a wall cabinet
  // put out in the room, a socket on a wall the view does not look at): drawn too, by its front at
  // its height, as what stands is.
  const onFaces = new Set(items.filter((item) => item.role === 'fixed').map((item) => item.node.id))
  for (const leaf of drawnBy ? everythingIn(doc, plan ?? '') : []) {
    if (leaf.type !== 'parametric' || onFaces.has(leaf.id) || mountOf(leaf, registry)?.on !== 'wall' || !shownHere(leaf)) continue
    const points = drawnBy!(leaf, doc, registry).flatMap(outlineOf)
    if (points.length === 0) continue
    const offs = points.map(off)
    const [nearest, furthest] = [Math.max(...offs), Math.min(...offs)]
    if (nearest < -deep - ON_FACE || furthest > ON_FACE) continue
    const ss = points.map(along)
    if (Math.max(...ss) < 0 || Math.min(...ss) > length) continue
    const kind = registry.parametric.get(leaf.kind)
    const props = kind ? propsInPlace(doc, leaf, registry) : {}
    const own = kind?.front?.(props)
    const half = PLATE / 2
    const h = heightAboveFloor(leaf, registry) ?? 0
    // As it is seen: a wall cabinet on a wall at the side of the view by its side. A kind that draws
    // nothing from there is drawn by its front still, as before there were sides.
    const prims = shown(leaf, 'fixed', seenAs(leaf, props, h) ?? placed(leaf, own ?? [{ kind: 'path', points: [{ x: -half, y: -half }, { x: half, y: -half }, { x: half, y: half }, { x: -half, y: half }], closed: true }], h))
    layers.push({ from: Math.max(0, Math.min(...ss)), to: Math.min(length, Math.max(...ss)), depth: depthOn(seenOf(points)), prims })
  }

  // Nothing is drawn past the ends of the line (the owner's choice): what crosses one, a window or
  // a cabinet partly in view, is clipped there, and can be taken only where it is drawn.
  const [x0, x1] = [node.x, node.x + length]
  const ends = box(0, length, -VIEW_HEIGHT, VIEW_HEIGHT)
  const clipped = (p: Primitive): Primitive => {
    const b = primitiveBounds(p)
    return b && (b.minX < x0 - ON_FACE || b.maxX > x1 + ON_FACE) ? { ...p, clip: [...(p.clip ?? []), ends] } : p
  }
  for (const item of items) item.box = { ...item.box, minX: Math.max(item.box.minX, x0), maxX: Math.min(item.box.maxX, x1) }
  const floor: Primitive = { kind: 'path', points: [at(0, 0), at(length, 0)], strokeWidth: FLOOR_WEIGHT }
  // What is painted after an item and filled hides it; one all hidden is neither dimensioned nor taken.
  const ordered = paintOrder(layers)
  const layerOf = new Map<Primitive, number>(ordered.flatMap((layer, i) => layer.prims.map((p) => [p, i] as [Primitive, number])))
  // Glass (a railing of glass) is seen through: it hides nothing behind it.
  const covering = ordered.map((layer) => layer.prims.flatMap((p) => (p.kind === 'path' && p.closed && p.fill !== undefined && p.fill !== 'none' && p.fill !== GLASS_RAILING_FILL ? [primitiveBounds(p)!] : [])))
  for (const item of items) {
    const at = layerOf.get(drawnFirst.get(item)!)
    if (at !== undefined) item.hidden = covers(covering.slice(at + 1).flat(), item.box)
  }
  const faces = ordered.flatMap((layer) => layer.prims.flatMap((p) => (p.kind === 'path' && p.own && p.closed && p.fill === WALL_SEEN ? [primitiveBounds(p)!] : [])))
  // Its name is not written: as for anything else, it names it in the Structure list. A title under
  // it is a text of its own, written where and as the person wants.
  // The worktops of units side by side are one length of worktop, with no line where they meet.
  return { prims: [...joinRuns(ordered.flatMap((layer) => layer.prims.map(clipped))), ...(floorLine ? [floor] : [])], items, faces, length, walls: seenWalls }
}

/** The most points of a slab's outline a view looks at: past them, it is left out. */
const MOST_SLAB_POINTS = 5000

/**
 * Where a line from `a` the way `d` (`front` square to it) is inside an outline, between 0 and
 * `length` along it: the stretches between where it crosses the outline's edges, in order.
 */
function crossings(outline: Vec2[], a: Vec2, d: Vec2, front: Vec2, length: number, holes: Vec2[][] = []): [number, number][] {
  const off = (p: Vec2) => dot(sub(p, a), front)
  const at: number[] = []
  // Its holes' edges counted with its own: in and out of the outline, out and in again of a hole.
  for (const ring of [outline, ...holes])
  for (let i = 0; i < ring.length; i++) {
    const [p, q] = [ring[i], ring[(i + 1) % ring.length]]
    const [op, oq] = [off(p), off(q)]
    // Each edge counted from the side it starts on, so that a corner on the line counts once.
    if ((op > 0) === (oq > 0)) continue
    const k = op / (op - oq)
    at.push(dot(sub({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k }, a), d))
  }
  at.sort((x, y) => x - y)
  const out: [number, number][] = []
  for (let i = 0; i + 1 < at.length; i += 2) {
    const [s0, s1] = [Math.max(0, at[i]), Math.min(length, at[i + 1])]
    if (s1 - s0 >= 1) out.push([s0, s1])
  }
  return out
}

/** Which rows a view's automatic dimensions draw (`autodimensions`): each unless it says false. */
export interface DimensionRows {
  fixed?: boolean
  pieces?: boolean
  overall?: boolean
  heights?: boolean
}

/** Stops of a chain nearer than this, in mm, are one: the few millimetres between two units are no dimension. */
const NEAREST_STOPS = 15

/**
 * The dimensions a view draws by itself (`autodimensions`, what it holds), in its own coordinates:
 * along its line from its start, up from its floor (Y negative). Rows, from the floor down: what is
 * fixed on the face (a socket, a switch, a wall cabinet), from the start of the view to each
 * (`fixed`), with its height above the floor beside it (`heights`); the sides of the doors, the
 * windows and what stands in front, one after the other, a kitchen's units (`pieces`), with a door's
 * or a window's sill and top beside it (`heights`); the face from end to end, and its height at its
 * start (`overall`). What a person setting them out on site measures. Stops nearer than
 * `NEAREST_STOPS` are one; what is hidden is not dimensioned.
 */
export function autoDimensionPrimitives(view: Elevation, doc: Document, registry: Registry, measure: Measure, rows: DimensionRows = {}): Primitive[] {
  const { items, faces, length } = laid(view, doc, registry)
  const line = lineOf(doc, view)
  if (length < 1e-6) return []
  const d = norm(sub(line.b, line.a))
  const along = (p: Vec2) => dot(sub(p, line.a), d)
  const at = (s: number, h: number): Vec2 => ({ x: s, y: -h })
  const dimensions: Primitive[] = []
  const chainAt = (stops: number[], below: number) => {
    const sorted = [0, ...stops, length].map((s) => Math.round(Math.min(length, Math.max(0, s)))).sort((p, q) => p - q)
    const chain = sorted.filter((s, i) => i === 0 || s - sorted[i - 1] >= NEAREST_STOPS || s === length)
    // The end of the view is a stop of its own: one nearer it before it goes.
    const kept = chain.filter((s, i) => !(i > 0 && i < chain.length - 1 && length - s < NEAREST_STOPS))
    for (let i = 1; i < kept.length; i++) dimensions.push(...measure(at(kept[i - 1], 0), at(kept[i], 0), below))
  }
  const heightsAt = (x: number, heights: number[]) => {
    const ups = [0, ...heights.filter((h) => h >= 1).map((h) => Math.round(h))].sort((p, q) => p - q).filter((h, i, all) => i === 0 || h - all[i - 1] >= 1)
    for (let i = 1; i < ups.length; i++) dimensions.push(...measure({ x, y: -ups[i - 1] }, { x, y: -ups[i] }, 0))
  }
  const fixed = items.filter((item) => item.role === 'fixed' && !item.hidden)
  const pieces = items.filter((item) => (item.role === 'opening' || item.role === 'standing') && !item.hidden)
  let below = CHAIN_BELOW
  if (rows.fixed !== false && fixed.length > 0) {
    chainAt(fixed.map((item) => along(applyTransform({ x: 0, y: 0 }, item.node))), below)
    below += CHAIN_BELOW
  }
  if (rows.heights !== false) for (const item of fixed) heightsAt(item.box.maxX + HEIGHT_BESIDE, [heightAboveFloor(item.node, registry) ?? 0])
  if (rows.pieces !== false && pieces.length > 0) {
    chainAt(pieces.flatMap((item) => [item.box.minX, item.box.maxX]), below)
    below += CHAIN_BELOW
  }
  // A door's or a window's sill and top; not the underside of what stands on the floor, which is the few centimetres of its plinth.
  if (rows.heights !== false) for (const item of pieces) if (item.role === 'opening') heightsAt(item.box.maxX + HEIGHT_BESIDE, [-item.box.maxY, -item.box.minY])
  if (rows.overall !== false && (faces.length > 0 || pieces.length > 0 || fixed.length > 0)) {
    chainAt([], below)
    const top = faces.reduce((most, face) => Math.max(most, -face.minY), 0)
    if (top >= 1) heightsAt(-FACE_HEIGHT_BESIDE, [top])
  }
  return dimensions
}

/** The object of the plan an elevation shows at `p` (within `margin` of its box), what is fixed on the face before the doors and windows. */
export function elevationItemAt(node: Elevation, doc: Document, registry: Registry, p: Vec2, margin = 0): ElevationItem | null {
  // What a wall in front hides all of is not there to be taken.
  const items = layout(node, doc, registry).items.filter((item) => !item.hidden)
  const inside = (item: ElevationItem) => p.x >= item.box.minX - margin && p.x <= item.box.maxX + margin && p.y >= item.box.minY - margin && p.y <= item.box.maxY + margin
  return items.find((item) => item.role === 'fixed' && inside(item)) ?? items.find(inside) ?? null
}

/** Whether a view shows any of `ids` (not hidden behind what is in front): read from its layout, kept for each state of the drawing. */
export function viewShows(view: Elevation, doc: Document, registry: Registry, ids: ReadonlySet<string>): boolean {
  return ids.size > 0 && laid(view, doc, registry).items.some((item) => !item.hidden && ids.has(item.node.id))
}

/** How `view` shows the object `id`, where it draws it, unless it shows none of it or all of it is hidden. */
export function elevationItemIn(view: Elevation, doc: Document, registry: Registry, id: string): ElevationItem | null {
  return layout(view, doc, registry).items.find((item) => item.node.id === id && !item.hidden) ?? null
}

/** Every elevation of the drawing that shows the object `id`, not all hidden there, with how it shows it. */
export function elevationItemsOf(doc: Document, registry: Registry, id: string): { view: Elevation; item: ElevationItem }[] {
  return Object.values(doc.nodes).flatMap((view) => (view.type === 'elevation' ? layout(view, doc, registry).items.filter((item) => item.node.id === id && !item.hidden).map((item) => ({ view, item })) : []))
}

/**
 * What something dragged in an elevation lines up with, in the drawing: the sides (`xs`), the tops
 * and bottoms (`ys`) and the middles across (`middles`) of everything else it shows of the plan, with
 * the level lines drawn across them (`levels`: under a door, the edges of an oven or a fridge, so that
 * the fronts of units side by side are made as high), the sides and tops of the walls it draws,
 * its floor and its two ends. `except` is the object dragged. With `seen` (the part of the drawing
 * on screen), only the lines that pass through it: what is lined up with is what can be seen, as on
 * the plan (`lineUp` in the editor), not a level of something scrolled out of sight.
 */
export function elevationEdges(view: Elevation, doc: Document, registry: Registry, except: string, seen?: Bounds | null): { xs: number[]; ys: number[]; middles: number[] } {
  const { prims, items } = layout(view, doc, registry)
  const others = items.filter((item) => !item.hidden && item.node.id !== except)
  const walls = prims.flatMap((p) => (p.kind === 'path' && p.own && p.closed && (p.fill === WALL_SEEN || p.fill === WALL_GREY) ? [primitiveBounds(p)!] : []))
  const line = lineOf(doc, view)
  const length = line ? dist(line.a, line.b) : 0
  const [left, right] = [view.x, view.x + length * viewScale(view)]
  const top = Math.min(view.y, ...others.map(({ box }) => box.minY), ...walls.map((b) => b.minY))
  // Each line as where it is and how far it runs the other way.
  type Edge = [at: number, from: number, to: number]
  const across = (at: number, from: number, to: number) => !seen || (at >= seen.minX && at <= seen.maxX && to >= seen.minY && from <= seen.maxY)
  const level = (at: number, from: number, to: number) => !seen || (at >= seen.minY && at <= seen.maxY && to >= seen.minX && from <= seen.maxX)
  const kept = (edges: Edge[], shown: (...edge: Edge) => boolean) => edges.filter((edge) => shown(...edge)).map(([at]) => at)
  return {
    xs: kept([...others.flatMap(({ box }): Edge[] => [[box.minX, box.minY, box.maxY], [box.maxX, box.minY, box.maxY]]), ...walls.flatMap((b): Edge[] => [[b.minX, b.minY, b.maxY], [b.maxX, b.minY, b.maxY]]), [left, top, view.y], [right, top, view.y]], across),
    ys: kept([...others.flatMap(({ box, levels }) => [box.minY, box.maxY, ...levels].map((y): Edge => [y, box.minX, box.maxX])), ...walls.map((b): Edge => [b.minY, b.minX, b.maxX]), [view.y, left, right]], level),
    middles: kept(others.map(({ box }): Edge => [(box.minX + box.maxX) / 2, box.minY, box.maxY]), across),
  }
}

/**
 * Where the elevations of the drawing show the objects of `ids`: each elevation, and the box of each
 * object in it. With `views`, only in those (a view gone into, as drawn inside it: `viewInside`).
 */
export function shownInElevations(doc: Document, registry: Registry, ids: string[], views?: Elevation[]): { view: Elevation; box: Bounds }[] {
  if (ids.length === 0) return []
  const wanted = new Set(ids)
  return (views ?? Object.values(doc.nodes)).flatMap((view) => {
    if (view.type !== 'elevation') return []
    const { items, walls } = layout(view, doc, registry)
    // The walls selected too, by the faces it sees of them and where it cuts them.
    return [...items.filter((item) => wanted.has(item.node.id)), ...walls.filter((seen) => wanted.has(seen.wall.id))].map(({ box }) => ({ view, box }))
  })
}

/**
 * The wall a view draws at `p` (a point of the drawing, where the view is drawn): one it cuts or
 * sees from its end first, as it is drawn in front of the faces, then a face it sees. Null where there is none.
 */
export function elevationWallAt(view: Elevation, doc: Document, registry: Registry, p: Vec2): ElevationWall | null {
  const walls = layout(view, doc, registry).walls
  const inside = (seen: ElevationWall) => p.x >= seen.box.minX && p.x <= seen.box.maxX && p.y >= seen.box.minY && p.y <= seen.box.maxY
  return walls.find((seen) => seen.across && inside(seen)) ?? walls.find(inside) ?? null
}

/**
 * What dragging an object shown in an elevation by `ds` mm across the view and `dh` mm up does to it
 * on the plan, as a patch: what is fixed on the face slides along it, staying on the wall, and
 * goes up or down, never below the floor; a door or window slides along its wall, and a window
 * (whose kind says its sill) goes up or down by its sill height; what stands in front of the face
 * moves across the view, as what is made to be fixed on a wall but is on none does, and up or down
 * by its height above the floor (`z`, left out back on the floor). Null when the view has no line, or one of no length.
 */
export function elevationMovePatch(view: Elevation, doc: Document, registry: Registry, object: ElevationItem['node'], drawnAlong: number, drawnUp: number): Record<string, unknown> | null {
  // Dragged in the drawing, where the view may be drawn larger or smaller than the plan.
  const [ds, dh] = [drawnAlong / viewScale(view), drawnUp / viewScale(view)]
  const node = lineOf(doc, view)
  if (!node) return null
  const length = dist(node.a, node.b)
  if (length < 1e-6) return null
  const d = norm(sub(node.b, node.a))
  const mount = mountOf(object, registry)
  if (mount?.on === 'wall' && object.type === 'parametric') {
    const on = mountedOn(doc, object, registry)
    // On no wall: across the view, and up or down.
    if (!on) return { x: tidy(object.x + d.x * ds), y: tidy(object.y + d.y * ds), z: Math.max(0, tidy((heightAboveFloor(object, registry) ?? 0) + dh)) }
    const course = courseOf(on.wall)
    const way = dot(faceFrame(on.wall, on.face, on.along).dir, d) >= 0 ? 1 : -1
    const [from, to] = on.wall.bulge ? [0, course.length] : faceStretch(doc, on.wall, on.face)
    const along = Math.max(from, Math.min(to, on.along + way * ds))
    const z = Math.max(0, tidy((heightAboveFloor(object, registry) ?? 0) + dh))
    return { ...mountAt(object, mount, on.wall, on.face, along, on.off), z }
  }
  const moved = { x: tidy(object.x + d.x * ds), y: tidy(object.y + d.y * ds) }
  if (dh === 0) return moved
  if (object.type === 'parametric' && openingSpan(object, registry)) {
    const kind = registry.parametric.get(object.kind)
    const sill = kind?.sill
    if (!kind || !sill) return moved
    return { ...moved, props: { ...object.props, [sill]: Math.max(0, tidy(Number(registry.resolveProps(kind, object.props)[sill]) + dh)) } }
  }
  const z = Math.max(0, tidy((heightAboveFloor(object, registry) ?? 0) + dh))
  return { ...moved, z: z > 0 ? z : null }
}

/** How far past the boxes of what a view draws a point still counts as in the view, in the drawing's mm. */
const IN_VIEW_MARGIN = 200

/**
 * Where copies just pasted where their originals are (`ids`) go when they were copied from what the
 * view draws, so that they are seen there rather than only on the plan: along the view, by what
 * `elevationMovePatch` does, at the same height. At `at`, a point of the drawing within the view
 * (where the pointer is, or the right-click a paste was chosen from), they are centred across on it;
 * else, and when `at` is on the originals themselves (just clicked), they go right beside them, on
 * their right as the view draws it, past the copies of them already pasted there, so that a unit
 * pasted again and again makes a run of units, but never past anything else: a radiator pasted
 * stays by the one it was copied from. Moved to a point, by whole steps of `step` (the grid's), as a
 * drag in a view is. Null when the view does not show them all.
 */
export function elevationPasteOps(view: Elevation, doc: Document, registry: Registry, ids: string[], at?: Vec2, step = 0): Op[] | null {
  const { items, walls } = layout(view, doc, registry)
  const wanted = new Set(ids)
  const pasted = ids.map((id) => items.find((item) => item.node.id === id))
  if (pasted.length === 0 || pasted.some((item) => !item)) return null
  const box = pasted.reduce<Bounds | null>((all, item) => unionBounds(all, item!.box), null)!
  const area = [...items, ...walls].reduce<Bounds | null>((all, seen) => unionBounds(all, seen.box), null)
  const within = (b: Bounds | null, p: Vec2, margin: number) => !!b && p.x >= b.minX - margin && p.x <= b.maxX + margin && p.y >= b.minY - margin && p.y <= b.maxY + margin
  let along = 0
  if (at && within(area, at, IN_VIEW_MARGIN) && !within(box, at, 0)) {
    along = at.x - (box.minX + box.maxX) / 2
    if (step > 0) along = Math.round(along / step) * step
  }
  else {
    // Beside them, then past each copy of them already there (the same thing, as large, at the same height).
    const width = box.maxX - box.minX
    const same = (a: ElevationItem, b: ElevationItem) =>
      (a.node.type === 'parametric' ? b.node.type === 'parametric' && a.node.kind === b.node.kind : b.node.type === 'instance' && a.node.component === (b.node as NodeOf<'instance'>).component) &&
      [a.box.minY - b.box.minY, a.box.maxY - b.box.maxY, a.box.maxX - a.box.minX - (b.box.maxX - b.box.minX)].every((d) => Math.abs(d) < 0.5)
    const copies = items.filter((item) => !wanted.has(item.node.id) && pasted.some((one) => same(one!, item)))
    const taken = (d: number) => pasted.every((one) => copies.some((item) => Math.abs(item.box.minX - (one!.box.minX + d)) < 0.5))
    along = width
    for (let tries = 0; tries < 50 && taken(along); tries++) along += width
  }
  if (Math.abs(along) < 1e-9) return []
  return pasted.flatMap((item): Op[] => {
    const patch = elevationMovePatch(view, doc, registry, item!.node, along, 0)
    return patch ? [{ op: 'update_node', id: item!.node.id, patch }] : []
  })
}

/**
 * What raising the top of an object shown in an elevation by `dh` mm does to it, its bottom staying
 * where it is: a parametric object whose kind has a `height` (a tall unit, a door, a wall cabinet)
 * is made that much taller, and what is fixed on a wall by its centre goes up half as much; one
 * whose height its kind works out from others is given what makes it so tall (`heightSet`: a range
 * hood's chimney); a placement of a component makes the component taller, and with it every
 * placement of it. Never less than 1 mm tall. Null for what has no height to change.
 */
export function elevationHeightOps(doc: Document, registry: Registry, object: ElevationItem['node'], dh: number): Op[] | null {
  if (object.type === 'instance') {
    const component = doc.nodes[object.component]
    if (component?.type !== 'component' || !component.height) return null
    const scale = object.scale ?? 1
    const height = Math.max(1, tidy(component.height * scale + dh)) / scale
    return [{ op: 'update_node', id: component.id, patch: { height: tidy(height) } }]
  }
  const kind = registry.parametric.get(object.kind)
  if (!kind) return null
  const mount = mountOf(object, registry)
  if (!kind.params.some((p) => p.key === 'height' && p.type === 'number')) {
    // Its height worked out from others: what makes it so tall, by what its kind says it then is.
    if (!kind.height || !kind.heightSet) return null
    const props = propsInPlace(doc, object, registry)
    const was = Number(kind.height(props)) || 0
    const set = kind.heightSet(props, Math.max(1, tidy(was + dh)))
    if (!set) return null
    const patch: Record<string, unknown> = { props: { ...object.props, ...set } }
    const now = Number(kind.height({ ...props, ...set })) || was
    if (mount?.on === 'wall' && mount.measured !== 'bottom') patch.z = tidy((heightAboveFloor(object, registry) ?? 0) + (now - was) / 2)
    return [{ op: 'update_node', id: object.id, patch }]
  }
  const was = Number(propsInPlace(doc, object, registry).height) || 0
  const height = Math.max(1, tidy(was + dh))
  // Where its height is worked out, what its kind says makes it that high (a wall cabinet no longer
  // up to the ceiling), or nothing: a tall unit of sections is as high as they are.
  const set = heightInPlace(doc, object, registry) === null ? { height } : kind.heightSet?.(registry.resolveProps(kind, object.props), height)
  if (!set) return null
  const patch: Record<string, unknown> = { props: { ...object.props, ...set } }
  if (mount?.on === 'wall' && mount.measured !== 'bottom') patch.z = tidy((heightAboveFloor(object, registry) ?? 0) + (height - was) / 2)
  return [{ op: 'update_node', id: object.id, patch }]
}

/** The faces of walls that a line lies on (the far side of an elevation), each with where it ends as drawn (`faceStretch`), along its wall and as points. */
function carriers(doc: Document, node: Pick<ViewLine, 'a' | 'b' | 'parent'>): { wall: Wall; face: Face; stretch: [number, number]; ends: [Vec2, Vec2] }[] {
  return wallsIn(doc, node.parent).flatMap((wall) => {
    const face = faceUnder(wall, node.a, node.b)
    if (!face) return []
    const course = courseOf(wall)
    const across = faceAcross(wall, face)
    const stretch = faceStretch(doc, wall, face)
    return [{ wall, face, stretch, ends: [course.offset(stretch[0], across), course.offset(stretch[1], across)] as [Vec2, Vec2] }]
  })
}

/**
 * The operations that keep the lines of views where they belong after an edit (`applyEdit`).
 *
 * A view moved with the walls it looks at (its `x`, `y` moved by as much as a wall of the plan it
 * looks at, in the same edit, its line left as it was) has its line moved with them: the plan and
 * its views were moved together, as a selection of both is. So has a view whose plan was moved
 * whole, every wall of it by as much, the view staying where it is drawn: a section goes with the
 * plan it cuts, as an elevation does with its face. A viewpoint is a view as well: its frame is
 * where it is drawn, its eye its line, carried the same way.
 *
 * An elevation whose face the edit changed, as `mountFollowOps` does for what is fixed on it: its
 * far side is put back on the face, and its line kept its depth in front of it. Each end of the far
 * side is seen to alone. One that was at an end of the face as drawn (a corner of the room) stays
 * at an end of a face: where a face still ends there (the wall turned round, or cut in two there)
 * it is left, else it goes to that end of the face, so that the view of a whole face stays of the
 * whole face as the wall gets longer or shorter. One that was along the wall is left while it is still on a face, else keeps its place
 * along the wall as a door does (`followAlong`). Both go on the same face, wherever it now is. Left
 * alone: a line the edit changed itself, and one on a wall that is curved or was taken away.
 */
/** A view's line (a viewpoint's eye) moved by `d`. */
const shifted = (view: Pick<Elevation, 'a' | 'b'>, d: Vec2) => ({ a: { x: tidy(view.a.x + d.x), y: tidy(view.a.y + d.y) }, b: { x: tidy(view.b.x + d.x), y: tidy(view.b.y + d.y) } })

export function elevationFollowOps(before: Document, after: Document, changed: Iterable<string>): Op[] {
  const ids = [...changed]
  const walls = new Map<string, { old: Wall; now: Wall }>()
  const views: ({ old: Elevation; now: Elevation } | { old: NodeOf<'camera'>; now: NodeOf<'camera'> })[] = []
  for (const id of ids) {
    const old = before.nodes[id]
    const now = after.nodes[id]
    // A wall that left its page (made into a component, in that component's coordinates) did not move on it.
    if (old?.type === 'wall' && now?.type === 'wall' && old !== now && rootOf(before, old.parent)?.id === rootOf(after, now.parent)?.id) walls.set(id, { old, now })
    if (old?.type === 'elevation' && now?.type === 'elevation' && old !== now) views.push({ old, now })
    // A viewpoint, as a view: its frame where it is shown, its eye what it sees from.
    if (old?.type === 'camera' && now?.type === 'camera' && old !== now && old.frame && now.frame) views.push({ old, now })
  }
  if (walls.size === 0) return []
  const ops: Op[] = []
  // By value: every node an operation touches is parsed again, its points new objects.
  const same = (p: Vec2, q: Vec2) => p.x === q.x && p.y === q.y
  const lineKept = (old: Elevation | NodeOf<'camera'>, now: Elevation | NodeOf<'camera'>) => same(old.a, now.a) && same(old.b, now.b) && (old.type === 'camera' || now.type === 'camera' || old.depth === now.depth)
  // Moved with the plan: the line goes as far as the view and the walls went.
  const carried = new Set<string>()
  for (const { old, now } of views) {
    if (!lineKept(old, now)) continue
    const d = old.type === 'camera' && now.type === 'camera' ? { x: now.frame!.x - old.frame!.x, y: now.frame!.y - old.frame!.y } : old.type === 'elevation' && now.type === 'elevation' ? { x: now.x - old.x, y: now.y - old.y } : { x: 0, y: 0 }
    if (Math.hypot(d.x, d.y) < 1e-9) continue
    const page = lookedAt(before, old)
    const along = [...walls.values()].some(({ old: was, now: is }) => rootOf(before, was.parent)?.id === page && Math.abs(is.a.x - was.a.x - d.x) < 1e-6 && Math.abs(is.a.y - was.a.y - d.y) < 1e-6 && Math.abs(is.b.x - was.b.x - d.x) < 1e-6 && Math.abs(is.b.y - was.b.y - d.y) < 1e-6)
    if (!along) continue
    carried.add(now.id)
    ops.push({ op: 'update_node', id: now.id, patch: shifted(old, d) })
  }
  // The plan moved whole: every wall of a page by the same, the views of it left where they are drawn.
  const wholly = new Map<string, Vec2 | null>()
  const movedBy = (page: string): Vec2 | null => {
    if (wholly.has(page)) return wholly.get(page)!
    let d: Vec2 | null = null
    for (const wall of wallsIn(before, page)) {
      const now = walls.get(wall.id)?.now
      const by = now && { x: now.a.x - wall.a.x, y: now.a.y - wall.a.y }
      const same = by && Math.abs(now.b.x - wall.b.x - by.x) < 1e-6 && Math.abs(now.b.y - wall.b.y - by.y) < 1e-6 && (!d || (Math.abs(by.x - d.x) < 1e-6 && Math.abs(by.y - d.y) < 1e-6))
      if (!same) {
        d = null
        break
      }
      d = by
    }
    const found = d && Math.hypot(d.x, d.y) > 1e-9 ? d : null
    wholly.set(page, found)
    return found
  }
  for (const node of Object.values(before.nodes)) {
    if ((node.type !== 'elevation' && node.type !== 'camera') || carried.has(node.id) || after.nodes[node.id] !== node) continue
    const page = lookedAt(before, node)
    const d = page ? movedBy(page) : null
    if (!d) continue
    carried.add(node.id)
    ops.push({ op: 'update_node', id: node.id, patch: shifted(node, d) })
  }
  // On the face of a wall the edit changed: back on it.
  const straight = new Map([...walls].filter(([, { old, now }]) => !old.bulge && !now.bulge))
  if (straight.size === 0) return ops
  const roots = new Set([...straight.values()].map(({ old }) => rootOf(before, old.parent)?.id).filter((id): id is string => !!id))
  for (const node of Object.values(before.nodes)) {
    if (node.type !== 'elevation' || carried.has(node.id)) continue
    const now = after.nodes[node.id]
    // A view the edit set itself (but for moving where it is drawn) is left as it was set.
    if (now?.type !== 'elevation' || !lineKept(node, now) || (now !== node && now.x === node.x && now.y === node.y)) continue
    const line = lineOf(before, node)
    if (!line.parent || !roots.has(line.parent)) continue
    const [farA, farB] = farSide(line)
    const far = { a: farA, b: farB, parent: line.parent }
    const on = carriers(before, far).find((carrier) => straight.has(carrier.wall.id))
    if (!on) continue
    const { old, now: wall } = straight.get(on.wall.id)!
    const [was, is] = [courseOf(old), courseOf(wall)]
    const across = faceAcross(wall, on.face)
    const still = carriers(after, far)
    const stretch = faceStretch(after, wall, on.face)
    const d = norm(sub(far.b, far.a))
    const follow = (p: Vec2): Vec2 => {
      const s = was.project(p).along
      const atEnd = Math.abs(s - on.stretch[0]) <= ON_FACE ? stretch[0] : Math.abs(s - on.stretch[1]) <= ON_FACE ? stretch[1] : null
      if (atEnd !== null ? still.some(({ ends }) => ends.some((end) => dist(end, p) <= ON_FACE)) : still.some(({ ends }) => (dot(sub(p, ends[0]), d) + ON_FACE) * (dot(sub(p, ends[1]), d) - ON_FACE) <= 0)) return p
      const q = is.offset(atEnd ?? followAlong(old, wall, s, 0), across)
      return { x: tidy(q.x), y: tidy(q.y) }
    }
    const [a, b] = [follow(far.a), follow(far.b)]
    if (a === far.a && b === far.b) continue
    // The line back in front of the face, as far as it was.
    const moved = viewOfFace({ a, b }, depthOf(line))
    ops.push({ op: 'update_node', id: node.id, patch: { a: moved.a, b: moved.b } })
  }
  return ops
}
