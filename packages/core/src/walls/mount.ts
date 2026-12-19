import { arrivalSlab, leavesOf, levelCeiling, pageOf, rootOf, storeyClimb } from '../document'
import { add, applyTransform, inverseTransform, perp, scale, sub, unionBounds, type Bounds, type Vec2 } from '../geometry'
import { primitiveBounds } from '../primitives'
import { alignCandidates, alignMove, type AlignCandidate, type Alignable, type SkipCandidate } from '../snap'
import type { Mount, ParametricKind, Registry } from '../registry'
import type { Document, Node, NodeOf } from '../schema'
import { courseOf, cross, distToBody, dot, middleAcross, tidy, wallContains, wallSides, type Wall } from './course'
import { wallEndsOf } from './joints'
import { wallOutline } from './outline'
import { wallIndex, wallsIn, wallsOver } from './spatial'

/*
 * Objects fixed on the face of a wall: sockets, switches, wall lights (ARCHITECTURE §4, "Fixed on
 * walls"). As with doors, nothing ties one to its wall but where it is. An object whose kind says
 * it mounts on walls (`mount`) is on a wall when its back lies along one of the wall's faces, and it
 * stands out of the wall: found again each time, never stored. A wall's faces are its two sides and,
 * where a straight wall ends free (`endIsFace`), that end: a pier drawn the short way has a socket
 * on its end.
 */

/** How far, in mm, the back of an object may be off a face, along it or across it, and still be on it. */
const ON_FACE = 1
/** How far its back may turn from the face and still lie along it: the sine of the angle. */
const ALONG_FACE = 1e-3

/** A face of a wall: one of its sides, left or right of its line as it runs from `a` to `b`, or one of its ends. */
export type MountFace = 'left' | 'right' | 'a' | 'b'

/** Whether a face is an end of its wall rather than one of its sides. */
export const isEndFace = (face: MountFace): face is 'a' | 'b' => face === 'a' || face === 'b'

/**
 * Where an object fixed on a wall is: the wall, which face, how far along the face, and how far its
 * back stands out of the face. Along a side, from `a` along the wall's line; across an end, from the
 * wall's line, to its right when positive (as `across` is everywhere).
 */
export interface Mounting {
  wall: Wall
  face: MountFace
  along: number
  /** How far its back stands out of the face, in mm: 0 on it, up to its kind's `standOff` (a unit set off the wall for the pipes behind it). */
  off: number
}

/** The way the kind of `node` goes against walls, fixed on them or standing against them, if it does. */
export function mountOf(node: Node, registry: Registry): Mount | null {
  if (node.type !== 'parametric') return null
  const mount = registry.parametric.get(node.kind)?.mount
  return mount?.on === 'wall' || mount?.on === 'floor' ? mount : null
}

/** Whether `node` is fixed on a wall at a height (a socket), rather than standing against it. */
export const fixedOnWall = (node: Node, registry: Registry): boolean => mountOf(node, registry)?.on === 'wall'

/**
 * How high above the floor an object is, in mm: its own `z` (a placement of a component's too), else
 * its kind's usual height when it is fixed on walls, or the height its kind stands at (`standsAt`: a
 * roof), else null: on the floor.
 */
export function heightAboveFloor(node: Node, registry: Registry): number | null {
  if (node.type === 'instance') return node.z ?? null
  if (node.type !== 'parametric') return null
  const mount = mountOf(node, registry)
  return node.z ?? (mount?.on === 'wall' ? (mount.height ?? null) : (registry.parametric.get(node.kind)?.standsAt ?? null))
}

/** How high a wall stands when neither it nor its page says, in mm. */
export const DEFAULT_WALL_HEIGHT = 2500

/** How high a wall stands: its own height, else its level's, else its page's, else `DEFAULT_WALL_HEIGHT`. */
export function heightOf(doc: Document, wall: Wall): number {
  return wall.height ?? planWallHeight(doc, wall.parent)
}

/**
 * How high walls stand on the plan of `id` when they give no height of their own: on a level, from
 * its floor to the underside of the slab above, its `height` (the owner's choice, December 2026:
 * through the slab, their height matched nothing the level showed, and they stood in the slab in
 * 3D; the level's own floor now fills the facade between storeys); else its page's `wallHeight`,
 * else `DEFAULT_WALL_HEIGHT`.
 */
export function planWallHeight(doc: Document, id: string | null): number {
  const root = rootOf(doc, id)
  if (root?.type === 'level') return root.height
  const page = pageOf(doc, id)
  return (page?.type === 'page' ? page.wallHeight : undefined) ?? DEFAULT_WALL_HEIGHT
}

/** How high what `climbs` goes from its floor to the other, in mm, less what it is raised by going up, or more going down; null on no level. */
function climbOf(doc: Document, node: NodeOf<'parametric'>, registry: Registry, kind: ParametricKind): number | null {
  const way = kind.climbs!(registry.resolveProps(kind, node.props))
  const climb = storeyClimb(doc, node.parent, way)
  const raised = heightAboveFloor(node, registry) ?? 0
  return climb === null ? null : Math.max(1, tidy(way === 'down' ? climb + raised : climb - raised))
}

/**
 * How thick the slab is, in mm, of the floor that what `climbs` (a stair) comes up to: null for one
 * given a height that stops short of that floor, or goes past it, and where no floor is.
 */
export function slabArrivedAt(doc: Document, node: Node, registry: Registry): number | null {
  const kind = node.type === 'parametric' ? registry.parametric.get(node.kind) : undefined
  if (node.type !== 'parametric' || !kind?.climbs) return null
  const props = registry.resolveProps(kind, node.props)
  if (node.props.height !== undefined && Math.abs(Number(props.height) - (climbOf(doc, node, registry, kind) ?? Infinity)) > 1) return null
  return arrivalSlab(doc, node.parent, kind.climbs(props))
}

/**
 * How tall an object is where it stands when its kind works it out (`heightIn`: a wall cabinet up
 * to the ceiling, a tall unit of sections), given how high the top of the wall it is against is
 * over its underside, or of its page's walls when it is against none, and never over the ceiling of
 * its level (`levelCeiling`): walls go on up to the slab above; or a stair of no height of its own,
 * which climbs from floor to floor (`climbs`). Never less than 1 mm. Null
 * when its own `height` stands.
 */
export function heightInPlace(doc: Document, node: Node, registry: Registry): number | null {
  const kind = node.type === 'parametric' ? registry.parametric.get(node.kind) : undefined
  if (node.type !== 'parametric' || !kind) return null
  // What climbs from floor to floor, given no height of its own: less, or more, what it is raised by.
  if (kind.climbs && node.props.height === undefined) return climbOf(doc, node, registry, kind)
  if (!kind.heightIn) return null
  const on = mountedOn(doc, node, registry)
  const level = rootOf(doc, node.parent)
  const top = Math.min(on ? heightOf(doc, on.wall) : planWallHeight(doc, node.parent), level?.type === 'level' ? levelCeiling(level) : Infinity)
  let tall: number | null = null
  try {
    tall = kind.heightIn(registry.resolveProps(kind, node.props), Math.max(1, top - (heightAboveFloor(node, registry) ?? 0)))
  } catch {
    return null
  }
  return tall === null || !Number.isFinite(tall) ? null : Math.max(1, tidy(tall))
}

/**
 * The parameters of a parametric object as it is drawn where it stands: its own, its kind's
 * defaults filled in, and its `height` as its kind works it out there, when it does (`heightInPlace`);
 * for a stair that comes up to a floor, how thick that floor's slab is too (`arrivalSlab`).
 * What draws an object in its place (an elevation, a view in 3D) reads these.
 */
export function propsInPlace(doc: Document, node: NodeOf<'parametric'>, registry: Registry): Record<string, any> {
  const kind = registry.parametric.get(node.kind)
  if (!kind) return node.props
  const props = registry.resolveProps(kind, node.props)
  const tall = heightInPlace(doc, node, registry)
  const slab = slabArrivedAt(doc, node, registry)
  return { ...props, ...(tall === null ? {} : { height: tall }), ...(slab === null ? {} : { arrivalSlab: slab }) }
}

/** The middle of its back, the way its own X runs and the way it stands out, in the drawing. */
function backOf(node: { x: number; y: number; rotation?: number; flipX?: boolean }, mount: Mount): { at: Vec2; along: Vec2; out: Vec2 } {
  const back = mount.back ?? 0
  const at = applyTransform({ x: 0, y: back }, node)
  return {
    at,
    along: sub(applyTransform({ x: 1, y: back }, node), at),
    out: sub(applyTransform({ x: 0, y: back + (mount.out === 'up' ? -1 : 1) }, node), at),
  }
}

/** The across of a side of a wall, from its line: positive to the right. */
export const faceAcross = (wall: Wall, face: 'left' | 'right') => (face === 'right' ? wallSides(wall).right : -wallSides(wall).left)

/**
 * A face of a wall as a line: the point `along` it (`Mounting`), the way `along` grows there, and
 * the way out of the wall.
 */
export function faceFrame(wall: Wall, face: MountFace, along: number): { at: Vec2; dir: Vec2; out: Vec2 } {
  const course = courseOf(wall)
  if (isEndFace(face)) {
    const s = face === 'a' ? 0 : course.length
    const d = course.dir(s)
    return { at: course.offset(s, along), dir: perp(d), out: face === 'a' ? scale(d, -1) : d }
  }
  const d = course.dir(along)
  // Out of the wall: the right of its line is the way `perp` turns its direction.
  return { at: course.offset(along, faceAcross(wall, face)), dir: d, out: face === 'right' ? perp(d) : scale(perp(d), -1) }
}

/**
 * Whether an end of a wall is a face things can be fixed on: the end of a straight wall that ends
 * free, no other wall ending there nor covering it, so that it is drawn square across the wall (a
 * pier drawn the short way, the end of a partition).
 */
export function endIsFace(doc: Document, wall: Wall, end: 'a' | 'b'): boolean {
  if (wall.bulge || wallEndsOf(doc, wall, end).length > 1) return false
  const course = courseOf(wall)
  if (course.length < 1e-6) return false
  // Just past the middle of the end: in another wall, it is covered.
  const past = course.offset(end === 'a' ? -2 * ON_FACE : course.length + 2 * ON_FACE, middleAcross(wall))
  return !wallsOver(wallIndex(doc, wall.parent), past).some((other) => other.id !== wall.id && wallContains(other, past))
}

/**
 * The face of `wall` a point is in front of: an end that is a face (`endIsFace`) when the point is
 * past it and between the wall's sides, else the side on the point's side of the wall's middle.
 */
function faceToward(doc: Document, wall: Wall, p: Vec2): MountFace {
  const course = courseOf(wall)
  const { along, across } = course.project(p)
  const { left, right } = wallSides(wall)
  if (!wall.bulge && across >= -left && across <= right) {
    if (along < 0 && endIsFace(doc, wall, 'a')) return 'a'
    if (along > course.length && endIsFace(doc, wall, 'b')) return 'b'
  }
  return across >= middleAcross(wall) ? 'right' : 'left'
}

/**
 * Where a face of a straight wall is as it is drawn, as distances along the wall's line from `a`:
 * not the wall's line from end to end, but from corner to corner of its outline, mitred into the
 * walls it meets. An inside face stops where the wall it meets begins, an outside face runs on to
 * the outer corner. The wall's line from end to end when its outline says nothing of that face. An
 * end runs across the wall from its left side to its right (`Mounting`).
 */
export function faceStretch(doc: Document, wall: Wall, face: MountFace): [number, number] {
  if (isEndFace(face)) return [-wallSides(wall).left, wallSides(wall).right]
  const course = courseOf(wall)
  const across = faceAcross(wall, face)
  const on = wallOutline(wall, doc)
    .map((p) => course.project(p))
    .filter((p) => Math.abs(p.across - across) <= 0.5)
    .map((p) => p.along)
  return on.length >= 2 ? [Math.min(...on), Math.max(...on)] : [0, course.length]
}

/** Whether `node`, fixed on walls, is laid on a face of `wall`, or stands out of it by `standOff` at most, and which face. */
function onFace(wall: Wall, back: { at: Vec2; along: Vec2; out: Vec2 }, standOff: number): Mounting | null {
  const course = courseOf(wall)
  const { along, across } = course.project(back.at)
  if (along < -ON_FACE || along > course.length + ON_FACE) return null
  const d = course.dir(Math.max(0, Math.min(course.length, along)))
  if (Math.abs(cross(d, back.along)) > ALONG_FACE) return null
  // It stands out of the wall: to the right of its line on its right face, to the left on its left.
  const face = cross(d, back.out) > 0 ? 'right' : 'left'
  const out = (across - faceAcross(wall, face)) * (face === 'right' ? 1 : -1)
  if (out < -ON_FACE || out > standOff + ON_FACE) return null
  return { wall, face, along, off: out <= ON_FACE ? 0 : tidy(out) }
}

/** Whether `node`, fixed on walls, is laid on an end of `wall` that is a face (`endIsFace`), or stands out of it by `standOff` at most, and which end. */
function onEnd(doc: Document, wall: Wall, back: { at: Vec2; along: Vec2; out: Vec2 }, standOff: number): Mounting | null {
  if (wall.bulge) return null
  const course = courseOf(wall)
  const { along, across } = course.project(back.at)
  const { left, right } = wallSides(wall)
  if (across < -left - ON_FACE || across > right + ON_FACE) return null
  const d = course.dir(0)
  // Its back across the wall, standing out of the end it is past.
  if (Math.abs(dot(d, back.along)) > ALONG_FACE) return null
  const end = dot(d, back.out) > 0 ? 'b' : 'a'
  const out = end === 'a' ? -along : along - course.length
  if (out < -ON_FACE || out > standOff + ON_FACE || !endIsFace(doc, wall, end)) return null
  return { wall, face: end, along: across, off: out <= ON_FACE ? 0 : tidy(out) }
}

/** How far out of a face the back of what `mount` says may stand and still be against it, in mm. */
const standOffOf = (mount: Mount) => Math.max(0, Math.min(MOST_STAND_OFF, mount.standOff ?? 0))

/** The most a kind may say its back stands out of a face (`standOff`), in mm: further is no longer against the wall. */
const MOST_STAND_OFF = 200

/**
 * The wall face an object fixed on walls is laid on, if any: the first wall in the drawing's order
 * whose face its back is on, else the face it stands out of by the least, within its kind's
 * `standOff`, its back in no wall.
 */
export function mountedOn(doc: Document, node: Node, registry: Registry): Mounting | null {
  const mount = mountOf(node, registry)
  if (!mount || node.type !== 'parametric') return null
  const back = backOf(node, mount)
  const standOff = standOffOf(mount)
  const walls = wallsOver(wallIndex(doc, node.parent), back.at, ON_FACE + standOff)
  let best: Mounting | null = null
  for (const wall of walls) {
    const found = onFace(wall, back, standOff) ?? onEnd(doc, wall, back, standOff)
    if (found?.off === 0) return found
    if (found && (!best || found.off < best.off)) best = found
  }
  // Standing off a face, it is against it only from in front: a back inside a lining laid on the face is in a wall.
  return best && !walls.some((wall) => distToBody(back.at, wall) < 1e-6) ? best : null
}

const mountIndexes = new WeakMap<Registry, WeakMap<Document['nodes'], { version: number; byRoot: Map<string, Map<string, NodeOf<'parametric'>[]>> }>>()

/** What is fixed on each wall of the page or component of `parentId`, by wall id. Made once for each state of the drawing. */
function mountIndex(doc: Document, parentId: string | null, registry: Registry): Map<string, NodeOf<'parametric'>[]> {
  let byNodes = mountIndexes.get(registry)
  if (!byNodes) mountIndexes.set(registry, (byNodes = new WeakMap()))
  let entry = byNodes.get(doc.nodes)
  if (!entry || entry.version !== registry.version) byNodes.set(doc.nodes, (entry = { version: registry.version, byRoot: new Map() }))
  const root = rootOf(doc, parentId)
  const key = root?.id ?? ''
  const known = entry.byRoot.get(key)
  if (known) return known
  const index = new Map<string, NodeOf<'parametric'>[]>()
  for (const node of root ? leavesOf(doc, root.id) : []) {
    if (node.type !== 'parametric' || !mountOf(node, registry)) continue
    const on = mountedOn(doc, node, registry)
    if (!on) continue
    const list = index.get(on.wall.id)
    if (list) list.push(node)
    else index.set(on.wall.id, [node])
  }
  entry.byRoot.set(key, index)
  return index
}

/** The objects fixed on a face of `wall`. */
export function wallMounted(doc: Document, wall: Wall, registry: Registry): NodeOf<'parametric'>[] {
  return mountIndex(doc, wall.parent, registry).get(wall.id) ?? []
}

/** Where an object fixed on walls goes so that its back lies on `face` of `wall`, `along` mm along it (`Mounting`), or stands `off` mm out of it. */
export function mountAt(node: { kind: string; props: Record<string, unknown>; flipX?: boolean }, mount: Mount, wall: Wall, face: MountFace, along: number, off = 0): { x: number; y: number; rotation: number } {
  const { at, out: outward } = faceFrame(wall, face, along)
  const on = add(at, scale(outward, off))
  // Its own +Y, or -Y when it stands out upwards, turned to point out of the wall.
  const own = mount.out === 'up' ? { x: -outward.x, y: -outward.y } : outward
  const rotation = ((((Math.atan2(-own.x, own.y) * 180) / Math.PI) % 360) + 360) % 360
  const back = applyTransform({ x: 0, y: mount.back ?? 0 }, { x: 0, y: 0, rotation, flipX: node.flipX })
  return { x: tidy(on.x - back.x), y: tidy(on.y - back.y), rotation: tidy(rotation) }
}

/**
 * Where to put an object fixed on walls so that it lies on the wall nearest to `p`: on the face on
 * the pointer's side, at the pointer along it (rounded to `step`, within the wall), turned to
 * stand out of the wall. Returns null when no wall is within `reach` of `p`, or the kind is not
 * one fixed on walls.
 *
 * Given `extent`, the half sizes of an upright box around `p`, the reach is from that box rather
 * than from `p`: what is moved goes against a wall when its side nears it, whichever way it faces.
 * Two walls as near (in a corner), it keeps to the one it stands against as it is turned.
 *
 * A wall in `refused` (by id), offered and pulled away from during the drag, is not offered again:
 * nearest, it goes on no wall.
 */
export function snapMountToWall(
  doc: Document,
  containerId: string,
  registry: Registry,
  node: { kind: string; props: Record<string, unknown>; flipX?: boolean; rotation?: number },
  p: Vec2,
  reach: number,
  step: number,
  extent?: Vec2,
  refused?: ReadonlySet<string>,
): { x: number; y: number; rotation: number } | null {
  return toWall(doc, containerId, registry, node, p, reach, step, extent, refused)?.at ?? null
}

/** `snapMountToWall`, with the wall it went against. */
function toWall(
  doc: Document,
  containerId: string,
  registry: Registry,
  node: { kind: string; props: Record<string, unknown>; flipX?: boolean; rotation?: number },
  p: Vec2,
  reach: number,
  step: number,
  extent?: Vec2,
  refused?: ReadonlySet<string>,
): { at: { x: number; y: number; rotation: number }; wall: Wall } | null {
  const kind = registry.parametric.get(node.kind)
  const mount = kind?.mount
  if (mount?.on !== 'wall' && mount?.on !== 'floor') return null
  let wall: Wall | null = null
  let nearest = Infinity
  for (const w of wallsIn(doc, containerId)) {
    let distance = distToBody(p, w)
    if (extent && distance < Infinity) {
      const course = courseOf(w)
      const { along } = course.project(p)
      const dir = course.dir(Math.max(0, Math.min(course.length, along)))
      // How far the box reaches across the wall from its middle.
      distance = Math.max(0, distance - (Math.abs(dir.y) * extent.x + Math.abs(dir.x) * extent.y))
      // Turning to stand against this wall costs a millimetre: against two, it keeps to the one it faces from.
      const turn = mountAt(node, mount, w, faceToward(doc, w, p), 0).rotation
      if (Math.abs((((turn - (node.rotation ?? 0)) % 360) + 360) % 360) > 1e-6) distance += 1
    }
    if (distance <= reach && distance < nearest) {
      wall = w
      nearest = distance
    }
  }
  if (!wall || refused?.has(wall.id)) return null
  const course = courseOf(wall)
  const face = faceToward(doc, wall, p)
  const projected = course.project(p)
  // How far along the face the pointer is: along a side, along the wall; across an end, across it.
  const along = isEndFace(face) ? projected.across : projected.along
  // Its middle under the pointer, by the grid: what is as wide as a kitchen unit is put by its middle.
  // What has no box is put by the middle of what it draws (a television, resized by its ends), but
  // kept on the face only by that middle: a socket's symbol is drawn larger than the socket, which
  // goes right into a corner.
  const box = ownBox(registry, node)
  const middle = box ? (box.minX + box.maxX) / 2 : 0
  const half = box && kind!.box ? Math.abs(box.maxX - box.minX) / 2 : 0
  const first = mountAt(node, mount, wall, face, 0)
  // Which way its own X runs along the face, once turned to stand out of it.
  const ownX = sub(applyTransform({ x: 1, y: 0 }, { ...first, flipX: node.flipX }), applyTransform({ x: 0, y: 0 }, { ...first, flipX: node.flipX }))
  const way = dot(faceFrame(wall, face, 0).dir, ownX) > 0 ? 1 : -1
  // On the face as it is drawn, not inside a wall it meets at a corner, and all of it on the face
  // when the face is long enough: pushed towards a corner, it stops in it.
  const [from, to] = wall.bulge ? [0, course.length] : faceStretch(doc, wall, face)
  const centre = Math.max(from + half, Math.min(to - half, step > 0 ? Math.round(along / step) * step : along))
  const s = to - from >= 2 * half ? centre : (from + to) / 2
  // On an end, its own point stays on it too, or it would be on no face: the end is short.
  const own = isEndFace(face) ? Math.max(from, Math.min(to, s - way * middle)) : s - way * middle
  return { at: mountAt(node, mount, wall, face, own), wall }
}

/**
 * A wall standing across the one what is moved stands against, which its box `placed` has been
 * pushed into along `axis`: it stays against it, on the side of the wall its middle is on, as a
 * wardrobe stops against the wall at the end of a room. The deepest such wall wins; null when none.
 */
function wallStop(doc: Document, placed: Alignable, row: Alignable[], axis: 'x' | 'y', way: Vec2): AlignCandidate | null {
  const across = axis === 'x' ? 'y' : 'x'
  const [lo, hi] = axis === 'x' ? [placed.bounds.minX, placed.bounds.maxX] : [placed.bounds.minY, placed.bounds.maxY]
  const [from, to] = across === 'x' ? [placed.bounds.minX, placed.bounds.maxX] : [placed.bounds.minY, placed.bounds.maxY]
  const [low, high] = axis === 'x' ? (['left', 'right'] as const) : (['top', 'bottom'] as const)
  let stop: AlignCandidate | null = null
  row.forEach((other, i) => {
    const wall = other.id ? doc.nodes[other.id] : undefined
    if (wall?.type !== 'wall') return
    const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y)
    // Only a wall running across: one along it, carrying on its line, is no stop.
    if (length < 1e-6 || Math.abs(((wall.b.x - wall.a.x) * way.x + (wall.b.y - wall.a.y) * way.y) / length) > NEARLY_LEVEL) return
    const [olo, ohi] = axis === 'x' ? [other.bounds.minX, other.bounds.maxX] : [other.bounds.minY, other.bounds.maxY]
    const [ofrom, oto] = across === 'x' ? [other.bounds.minX, other.bounds.maxX] : [other.bounds.minY, other.bounds.maxY]
    if (!(lo < ohi && hi > olo && from < oto && to > ofrom)) return
    const before = (lo + hi) / 2 < (olo + ohi) / 2
    const change = before ? olo - hi : ohi - lo
    if (!stop || Math.abs(change) > Math.abs(stop.change)) stop = { rule: 'touch', axis, change, own: before ? high : low, target: before ? low : high, other: i }
  })
  return stop
}

/** How far from level (or upright) a wall may be, as the sine of the angle (2°), for what stands against it to be set against what is beside it. */
const NEARLY_LEVEL = Math.sin((2 * Math.PI) / 180)

/** Where `moveAgainstWall` puts what is moved, and what it went against along the wall. */
export interface AgainstWall {
  patch: { x: number; y: number; rotation: number }
  /** What it went against along the wall, an index into `row`; null when nothing was near enough. */
  why: AlignCandidate | null
  /** What it could go against along the wall: what stands against walls as it does, the units of its family over or under it, and the walls. */
  row: Alignable[]
  /** The wall it went against, by id. */
  wall: string
  /** How far out of the face its back stands in line with the units of its family over or under it, in mm; 0 when it is on the face, or in line with a unit beside it. */
  off: number
  /**
   * How far the pointer has it out of the wall from where it stands, in mm: the middle of its box
   * moved by `d`, from the middle of its box there, out of the wall (into it, less than 0). The
   * editor lets go of the wall when it is pulled out (`refusals.ts`).
   */
  pull: number
}

/**
 * What a drag has been pulled away from, again and again (the editor's `refusals.ts`): it is not
 * offered again until the drag ends. Each is left out, and the next best is taken instead.
 */
export interface Refused {
  /** Walls not to go against, by id: nearest, what is moved goes on no wall. */
  walls?: ReadonlySet<string>
  /** Lines not to stand on in line with the units over or under it: how far out of the face of a wall (by id), in whole mm. */
  lines?: (wall: string, off: number) => boolean
  /** Ways of lining up not to take along the wall, given what they line up with. */
  skip?: SkipCandidate
}

/**
 * Where an object that goes against walls goes when it is moved by `d`, `moving` being its box as
 * it was taken and `others` what is around it (`alignables`). It goes against the wall its box
 * comes within `reach` of, whichever way it faced: on the face on the side of the box's middle, its
 * back on that face, turned to stand out of it, its middle where the box's middle has been moved
 * to along the wall. So it does not matter where it was taken, nor which way it was turned. Then,
 * along a wall upright or level, it goes against what is beside it within `touch`: what stands
 * against walls as it does (a unit against the next unit, a socket against the next socket) and
 * the walls standing across (a pillar, the wall of a corner). The units of its family (its kind's
 * `category`: the kitchen) that go against walls the other way, over or under it, line it up too,
 * side with the same side or middles (a wall cabinet over a base unit, a hood centred over the
 * hob). Nothing else pulls it, so between those it follows the pointer.
 *
 * Across the wall, its back is on the face, or in line with a unit beside it standing out of the
 * wall (`inLineWith`); with none beside, in line with the unit of its family it is most over or
 * under, as far out as its kind's `standOff` allows: a hood over base units set a few centimetres
 * off the wall carries on their back. What `refused` names is left out, the next best taken.
 * Null when no wall is near, or the kind goes against none.
 */
export function moveAgainstWall(
  doc: Document,
  containerId: string,
  registry: Registry,
  node: NodeOf<'parametric'>,
  moving: Alignable,
  others: Alignable[],
  d: Vec2,
  reach: number,
  touch: number,
  step: number,
  refused: Refused = {},
): AgainstWall | null {
  const mount = mountOf(node, registry)
  if (!mount) return null
  const b = moving.bounds
  const half = { x: (b.maxX - b.minX) / 2, y: (b.maxY - b.minY) / 2 }
  const middle = { x: (b.minX + b.maxX) / 2 + d.x, y: (b.minY + b.maxY) / 2 + d.y }
  // Where the pointer has it, exactly: what is beside it is looked for from there, and the grid
  // has its say only where nothing is (rounded first, a unit could stay a part of a step short of
  // its neighbour at every place the grid allowed, past reach of it).
  const on = toWall(doc, containerId, registry, node, middle, reach, 0, half, refused.walls)
  if (!on) return null
  let patch = on.at
  const wall = on.wall.id
  const gridded = step > 0 ? snapMountToWall(doc, containerId, registry, node, middle, reach, step, half, refused.walls) : null
  // Along the wall, its own X: lined up along X or Y when the wall is within a few degrees of level
  // or upright, as walls traced from a scan are (one 0.00003° off level once stopped it all).
  const r = (patch.rotation * Math.PI) / 180
  const way = { x: Math.cos(r), y: Math.sin(r) }
  const axis = Math.abs(way.y) <= NEARLY_LEVEL ? 'x' : Math.abs(way.x) <= NEARLY_LEVEL ? 'y' : null
  // The middle of its box in its own space, to say where it is wherever it stands.
  const own = inverseTransform({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }, { x: node.x, y: node.y, rotation: node.rotation ?? 0, flipX: node.flipX })
  const pulled = (at: { x: number; y: number; rotation: number }) => {
    const there = applyTransform(own, { ...at, flipX: node.flipX })
    const out = outward(at, mount)
    return (middle.x - there.x) * out.x + (middle.y - there.y) * out.y
  }
  if (!axis) return { patch: gridded ?? patch, why: null, row: [], wall, off: 0, pull: pulled(gridded ?? patch) }
  // Its box where it now stands: the middle of its box carried along with it, as wide as it was deep when turned a quarter.
  const there = applyTransform(own, { ...patch, flipX: node.flipX })
  const quarter = Math.abs(((((patch.rotation - (node.rotation ?? 0)) % 180) + 180) % 180) - 90) < 45
  const [hx, hy] = quarter ? [half.y, half.x] : [half.x, half.y]
  // A hair smaller across the wall, so that the wall it stands against, which it only touches, is not in its row.
  const [ix, iy] = axis === 'x' ? [0, 0.5] : [0.5, 0]
  const placed: Alignable = { bounds: { minX: there.x - hx + ix, maxX: there.x + hx - ix, minY: there.y - hy + iy, maxY: there.y + hy - iy }, points: [] }
  // Beside it, what stands against walls as it does, and the walls; over or under it, the units of its family that go against walls the other way.
  const family = registry.parametric.get(node.kind)?.category
  const row: Alignable[] = []
  const stacked = new Set<number>()
  for (const other of others) {
    const at = other.id ? doc.nodes[other.id] : undefined
    if (at?.type === 'wall') row.push(other)
    if (at?.type !== 'parametric' || at.id === node.id) continue
    const theirs = mountOf(at, registry)
    if (theirs?.on === mount.on) row.push(other)
    else if (theirs && family && registry.parametric.get(at.kind)?.category === family) {
      stacked.add(row.length)
      row.push(other)
    }
  }
  // A wall standing across stops it whatever was refused; else the nearest within `touch` of what is beside, over or under it.
  let why = wallStop(doc, placed, row, axis, way)
  const takes = (c: AlignCandidate) =>
    Math.abs(c.change) <= touch && (c.rule === 'touch' || (stacked.has(c.other) && c.rule === 'line' && c.own === c.target && c.own !== 'point')) && !refused.skip?.(c, row[c.other])
  if (!why) for (const c of alignCandidates(placed, row, { x: 0, y: 0 }, axis, 0)) if (takes(c) && (!why || Math.abs(c.change) < Math.abs(why.change))) why = c
  const start = patch
  let beside = false
  // Slid along the wall by as much as it takes along the axis, so that it stays on a face a little off level.
  if (why) {
    patch = { ...patch, x: tidy(patch.x + (why.change / way[axis]) * way.x), y: tidy(patch.y + (why.change / way[axis]) * way.y) }
    if (why.rule === 'touch' && !stacked.has(why.other) && doc.nodes[row[why.other]?.id ?? '']?.type === 'parametric') {
      patch = inLineWith(patch, mount, row[why.other], doc, registry, node.flipX)
      beside = true
    }
  } else if (gridded) patch = gridded
  // With no unit beside it to carry on, in line with the one of its family it is most over or under,
  // as far out as its kind allows; on the face when that one is, or the line it stands on was refused.
  let off = 0
  if (!beside) {
    const moved = axis === 'x' ? patch.x - start.x : patch.y - start.y
    const [lo, hi] = axis === 'x' ? [placed.bounds.minX + moved, placed.bounds.maxX + moved] : [placed.bounds.minY + moved, placed.bounds.maxY + moved]
    const over = [...stacked]
      .map((i) => {
        const [olo, ohi] = axis === 'x' ? [row[i].bounds.minX, row[i].bounds.maxX] : [row[i].bounds.minY, row[i].bounds.maxY]
        return { other: row[i], shared: Math.min(hi, ohi) - Math.max(lo, olo), out: outFrom(patch, mount, row[i], doc, registry, node.flipX) }
      })
      .filter(({ shared, out }) => shared > 1 && out !== null && out > -ON_FACE && out <= standOffOf(mount) + ON_FACE)
      .sort((p, q) => q.shared - p.shared)
    const under = over.find(({ out }) => out! < 0.01 || !refused.lines?.(wall, Math.round(out!)))
    if (under && under.out! >= 0.01) [patch, off] = [standOut(patch, mount, under.out!), tidy(under.out!)]
  }
  return { patch, why, row, wall, off, pull: pulled(patch) }
}

/**
 * Set against `beside`, what stands against walls stands in line with it: as far out of the wall
 * as its back is, when it faces the same way, as a unit beside one standing a few centimetres off
 * the wall (a pipe behind it, a wall out of true) carries on its front. Against one on the wall,
 * nothing changes.
 */
function inLineWith(patch: { x: number; y: number; rotation: number }, mount: Mount, beside: Alignable | undefined, doc: Document, registry: Registry, flipX?: boolean): { x: number; y: number; rotation: number } {
  const out = beside ? outFrom(patch, mount, beside, doc, registry, flipX) : null
  return out === null || out < 0.01 ? patch : standOut(patch, mount, out)
}

/** Out of the wall, for what is at `patch`: its own +Y, or -Y when it stands out upwards. */
function outward(patch: { rotation: number }, mount: Mount): Vec2 {
  const r = (patch.rotation * Math.PI) / 180
  const sign = mount.out === 'up' ? -1 : 1
  return { x: -Math.sin(r) * sign, y: Math.cos(r) * sign }
}

/** How far the back of `unit`, which goes against walls and faces the same way, is out of the wall from the back of what is at `patch`, in mm; null when it is no such unit. */
function outFrom(patch: { x: number; y: number; rotation: number }, mount: Mount, unit: Alignable, doc: Document, registry: Registry, flipX?: boolean): number | null {
  const other = unit.id ? doc.nodes[unit.id] : undefined
  const theirs = other ? mountOf(other, registry) : null
  if (other?.type !== 'parametric' || !theirs) return null
  const turn = ((((other.rotation ?? 0) - patch.rotation) % 360) + 360) % 360
  if (Math.min(turn, 360 - turn) > 0.5) return null
  const ownBack = applyTransform({ x: 0, y: mount.back ?? 0 }, { ...patch, flipX })
  const theirBack = applyTransform({ x: 0, y: theirs.back ?? 0 }, { x: other.x, y: other.y, rotation: other.rotation ?? 0, flipX: other.flipX })
  const across = outward(patch, mount)
  return (theirBack.x - ownBack.x) * across.x + (theirBack.y - ownBack.y) * across.y
}

/** What is at `patch` moved `out` mm out of the wall. */
function standOut(patch: { x: number; y: number; rotation: number }, mount: Mount, out: number): { x: number; y: number; rotation: number } {
  const across = outward(patch, mount)
  return { ...patch, x: tidy(patch.x + out * across.x), y: tidy(patch.y + out * across.y) }
}

/**
 * Where an object that goes against walls goes as it is placed (from the library, at the pointer
 * `p`): against the wall the pointer is within `reach` of, its middle under the pointer, then, as
 * when it is moved (`moveAgainstWall`), along the wall against a unit or a wall beside it within
 * `touch`, else by the grid's `step`. So a unit placed beside another ends up against it. `others`
 * is what is around (`alignables`); none, and it only goes on the wall. Null when no wall is near,
 * or the kind goes against none.
 */
export function placeAgainstWall(
  doc: Document,
  containerId: string,
  registry: Registry,
  node: { kind: string; props: Record<string, unknown>; flipX?: boolean; rotation?: number },
  p: Vec2,
  others: Alignable[],
  reach: number,
  touch: number,
  step: number,
): { x: number; y: number; rotation: number } | null {
  const exact = snapMountToWall(doc, containerId, registry, node, p, reach, 0)
  if (!exact) return null
  const gridded = () => (step > 0 ? snapMountToWall(doc, containerId, registry, node, p, reach, step) : exact)
  const moving = others.length > 0 ? boxAt(registry, node, exact) : null
  if (!moving) return gridded()
  // The object where it would stand, and its box there, to be set against what is beside it.
  const placed = { type: 'parametric', id: '', parent: containerId, order: 'a0', ...node, ...exact } as NodeOf<'parametric'>
  return moveAgainstWall(doc, containerId, registry, placed, moving, others, { x: 0, y: 0 }, reach, touch, step)?.patch ?? gridded()
}

/**
 * Where an object placed away from any wall goes, put down at `at` (its own origin there): against
 * what is beside it within `touch`, and in line with that, or lined up with what is around within
 * `reach`, as when it is moved (`alignMove`), so that a unit of an island is set beside the next.
 * Where nothing is near, or its kind has no box, `at` itself.
 */
export function placeBeside(registry: Registry, node: { kind: string; props: Record<string, unknown>; flipX?: boolean; rotation?: number }, at: Vec2, others: Alignable[], reach: number, touch: number): Vec2 {
  const moving = others.length > 0 ? boxAt(registry, node, { ...at, rotation: node.rotation ?? 0 }) : null
  if (!moving) return at
  const fit = alignMove(moving, others, { x: 0, y: 0 }, reach, touch)
  return { x: tidy(at.x + fit.d.x), y: tidy(at.y + fit.d.y) }
}

/**
 * The box of a parametric object in its own space: its kind's `box`, else what it draws, its words
 * left out (a television resized by its two ends, a socket). Null when it draws nothing.
 */
function ownBox(registry: Registry, node: { kind: string; props: Record<string, unknown> }): Bounds | null {
  const kind = registry.parametric.get(node.kind)
  if (!kind) return null
  const props = registry.resolveProps(kind, node.props)
  const box = kind.box?.bounds(props)
  if (box) return { minX: Math.min(box.left, box.right), maxX: Math.max(box.left, box.right), minY: Math.min(box.top, box.bottom), maxY: Math.max(box.top, box.bottom) }
  try {
    return kind.build(props, {}).reduce<Bounds | null>((b, p) => (p.kind === 'text' ? b : unionBounds(b, primitiveBounds(p))), null)
  } catch {
    return null
  }
}

/** The upright box around a parametric object put at `place`, from its kind's box; null when its kind has none. */
function boxAt(registry: Registry, node: { kind: string; props: Record<string, unknown>; flipX?: boolean }, place: { x: number; y: number; rotation: number }): Alignable | null {
  const kind = registry.parametric.get(node.kind)
  const box = kind?.box?.bounds(registry.resolveProps(kind, node.props))
  if (!box) return null
  const corners = [
    { x: box.left, y: box.top },
    { x: box.right, y: box.top },
    { x: box.right, y: box.bottom },
    { x: box.left, y: box.bottom },
  ].map((corner) => applyTransform(corner, { ...place, flipX: node.flipX }))
  const xs = corners.map((c) => c.x)
  const ys = corners.map((c) => c.y)
  return { bounds: { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }, points: [] }
}
