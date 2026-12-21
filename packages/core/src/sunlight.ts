import ClipperLib from 'clipper-lib'
import { boundsContainPoint, boundsOfPoints, boundsTouch, pointInPolygon, type Vec2 } from './geometry'
import { leavesOf, pageOf, rootOf } from './document'
import { lookedAt } from './elevation'
import { massing, type Solid } from './massing'
import { heightOn, planeThrough, slopeOf, type Plane } from './underroofs'
import { openingSpan } from './walls/openings'
import { count, span } from './perf'
import type { Registry } from './registry'
import type { Document, Node, NodeOf } from './schema'
import { shadowReach, sunAt, towardsSun, type Site, type SunPosition } from './sun'

/*
 * The shade the sun casts on a plan, and the floors it lights (ARCHITECTURE, "The sun").
 *
 * Everything raised (`massing`: each stretch of wall, each object, each ceiling) is an outline
 * standing from a bottom to a top. A point of the ground is in the shade of one when the line from
 * it to the sun goes through it: the outline pushed away from the sun by its bottom and by its top,
 * and everything in between, which is the outline swept along a segment (a Minkowski sum). The
 * union of those sweeps is all the shade on the ground, with no ray cast. Inside a room, the ceiling
 * shades the whole floor but where the light comes in under it, through a door or a window: there the
 * wall above and below the opening casts nothing, and the patch of sun on the floor is what is left,
 * cut by the reveals of the wall, by the furniture in the way, by another wing of the building. The
 * glass of windows casts nothing.
 */

/** The default site, where a drawing says none (`settings.site`). */
export const DEFAULT_SITE: Site = { latitude: 48.857, longitude: 2.352, timeZone: 'Europe/Paris' }

/** How large a sun's circle of the sky is drawn, in mm, when it says nothing (`radius`). */
export const SUN_RADIUS = 2000

/** Under this height, in degrees, the sun is taken as this high: lower, a wall's shade runs for hundreds of metres. */
const LOWEST = 3

/** The most solids whose shade is worked out for one sun: past them, the rest cast none. */
export const MOST_SHADING = 20_000

/** Where the building of a drawing is. */
export function siteOf(doc: Document): Site {
  return doc.settings?.site ?? DEFAULT_SITE
}

/** Which way true north is on the plan of the page `id` is on, in degrees clockwise from up. */
export function northOf(doc: Document, id: string | null): number {
  const page = id ? pageOf(doc, id) : null
  return page?.type === 'page' ? (page.north ?? 0) : 0
}

/** Where a sun node's sun is in the sky, and the way to it on its page's plan; null for a moment that is not one. */
export function sunOf(doc: Document, sun: NodeOf<'sun'>): { position: SunPosition; towards: Vec2 } | null {
  const position = sunAt(siteOf(doc), sun.date, sun.time)
  return position && { position, towards: towardsSun(position.azimuth, northOf(doc, sun.parent)) }
}

/** The suns of a page, in the order of the drawing. */
export function sunsOf(doc: Document, pageId: string): NodeOf<'sun'>[] {
  return leavesOf(doc, pageId).filter((n): n is NodeOf<'sun'> => n.type === 'sun')
}

/** The sun a viewpoint's view is lit by: the one it names on the plan it looks at, else the first there; null with none. */
export function sunFor(doc: Document, camera: NodeOf<'camera'>, pageId: string): NodeOf<'sun'> | null {
  const suns = sunsOf(doc, pageId)
  return suns.find((sun) => sun.id === camera.sun) ?? suns[0] ?? null
}

/** Where the light of a viewpoint's view comes from: the way to its sun on the plan and how high it is drawn (`drawnAltitude`); null with no sun on the plan it looks at, or one at a moment that is not one. */
export function cameraSun(doc: Document, camera: NodeOf<'camera'>): { towards: Vec2; altitude: number } | null {
  const page = rootOf(doc, lookedAt(doc, camera))
  const sun = page ? sunFor(doc, camera, page.id) : null
  const at = sun && sunOf(doc, sun)
  return at && { towards: towardsSun(at.position.azimuth, northOf(doc, page!.id)), altitude: drawnAltitude(at.position.altitude, sun!.reach) }
}

/**
 * The shade on the ground, and the floors lit under ceilings, as outlines with no holes (each hole
 * joined to its outline by a cut of no width); and in `layers`, each again from a little wider to a
 * little narrower (`SOFT_LAYERS` of them, across `SOFT_EDGE`), whose colours laid one over the other
 * fade their edges: what is drawn.
 */
export interface Sunlight {
  shade: Vec2[][]
  lit: Vec2[][]
  layers: { shade: Vec2[][]; lit: Vec2[][] }[]
}

/**
 * How much the shade and the sunlit floors are smoothed, in mm: slivers and gaps narrower than
 * twice this go, and corners are rounded as much. Light from a sun, which is not a point, has no
 * hairline shadows nor sharp corners; drawn exactly, the plan showed specks and stripes.
 */
const SMOOTH = 60
/**
 * How wide the soft edge of the shade and the sunlit floors is, in mm, drawn in so many layers: a
 * third of it outside their edge and the rest inside, so that a small patch of sun keeps its colour
 * in its middle (all inside, one 20 cm wide had almost none), and its halo does not go through a wall
 * of 10 cm into the room beyond.
 */
export const SOFT_EDGE = 150
export const SOFT_LAYERS = 4

/**
 * How high the sun is drawn for its shade to reach `reach` times as far as the sun's own (a sun's
 * `reach`, Shade length in Properties), in degrees: lower for a longer shade, overhead for none.
 */
export function drawnAltitude(altitude: number, reach = 1): number {
  if (altitude <= 0 || reach === 1) return altitude
  // No shade at all: the sun overhead, each shadow under what casts it.
  if (reach <= 0) return 90
  return (Math.atan(Math.tan((altitude * Math.PI) / 180) / reach) * 180) / Math.PI
}

type Path = ClipperLib.Path
const SCALE = 10
const toPath = (points: Vec2[]): Path => points.map((p) => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }))
const fromPath = (path: Path): Vec2[] => path.map((p) => ({ x: p.X / SCALE, y: p.Y / SCALE }))
const moved = (path: Path, d: Vec2): Path => path.map((p) => ({ X: p.X + Math.round(d.x * SCALE), Y: p.Y + Math.round(d.y * SCALE) }))

/** Whether a closed outline turns the same way at every corner. */
function convex(path: Path): boolean {
  let sign = 0
  for (let i = 0; i < path.length; i++) {
    const [a, b, c] = [path[i], path[(i + 1) % path.length], path[(i + 2) % path.length]]
    const cross = (b.X - a.X) * (c.Y - b.Y) - (b.Y - a.Y) * (c.X - b.X)
    if (cross === 0) continue
    if (sign === 0) sign = Math.sign(cross)
    else if (Math.sign(cross) !== sign) return false
  }
  return true
}

/** The convex hull of points (Andrew's monotone chain). */
function hull(points: Path): Path {
  const sorted = [...points].sort((a, b) => a.X - b.X || a.Y - b.Y)
  const cross = (o: ClipperLib.IntPoint, a: ClipperLib.IntPoint, b: ClipperLib.IntPoint) => (a.X - o.X) * (b.Y - o.Y) - (a.Y - o.Y) * (b.X - o.X)
  const half = (list: Path) => {
    const out: Path = []
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop()
      out.push(p)
    }
    out.pop()
    return out
  }
  return [...half(sorted), ...half([...sorted].reverse())]
}

/**
 * The ground a solid shades: its outline swept from where its bottom's shade falls to where its
 * top's does. One that narrows as it goes up (`upper`: a roof's slopes, a hood's canopy) from a
 * convex outline is the hull of its foot and its top, and so is its shade: the hull of where each
 * falls. Sweeping its foot to the top's height would cast a gable's eaves as high as its ridge.
 */
function sweep(solid: Caster, push: Vec2): Path[] {
  // A convex stack: the hull of where each of its rings falls, as for one slab that narrows.
  if (solid.rings) return [hull(solid.rings.flatMap(({ at, z }) => moved(toPath(at), { x: push.x * Math.max(0, z), y: push.y * Math.max(0, z) })))]
  const bottom = Math.max(0, solid.bottom)
  const low = { x: push.x * bottom, y: push.y * bottom }
  const high = { x: push.x * solid.top, y: push.y * solid.top }
  const foot = toPath(solid.outline)
  // One that slopes (a roof's slope, a wall under it) from a convex outline: the hull of where each of its corners falls, from its foot and from its top.
  if ((solid.bottoms || solid.tops) && foot.length >= 3 && convex(foot)) {
    const n = solid.outline.length
    const at = (p: Vec2, z: number) => ({ x: p.x + push.x * Math.max(0, z), y: p.y + push.y * Math.max(0, z) })
    const lows = solid.bottoms?.length && solid.bottoms.length >= n ? solid.bottoms : null
    const highs = solid.tops?.length && solid.tops.length >= n ? solid.tops : null
    return [hull(toPath(solid.outline.flatMap((p, i) => [at(p, lows ? lows[i] : solid.bottom), at(p, highs ? highs[i] : solid.top)])))]
  }
  if (solid.upper && solid.upper.length === solid.outline.length && foot.length >= 3 && convex(foot)) return [hull([...moved(foot, low), ...moved(toPath(solid.upper), high)])]
  const outlines = [solid.outline, ...(solid.upper ? [solid.upper] : [])].map(toPath).filter((path) => path.length >= 3)
  return outlines.flatMap((path) => {
    if (convex(path)) return [hull([...moved(path, low), ...moved(path, high)])]
    const segment = [moved([{ X: 0, Y: 0 }], low)[0], moved([{ X: 0, Y: 0 }], high)[0]]
    return [moved(path, low), ...ClipperLib.Clipper.MinkowskiSum(path, segment, false)]
  })
}

const unite = (paths: Path[]): Path[] => {
  const clipper = new ClipperLib.Clipper()
  for (const path of paths) clipper.AddPath(ClipperLib.Clipper.Orientation(path) ? path : [...path].reverse(), ClipperLib.PolyType.ptSubject, true)
  const out: Path[] = []
  clipper.Execute(ClipperLib.ClipType.ctUnion, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero)
  return out
}

/** `subject` with what `clip` covers taken out (`ctDifference`) or kept only (`ctIntersection`), as a tree of outlines and holes. */
function clipped(subject: Path[], clip: Path[], type: ClipperLib.ClipType): ClipperLib.PolyTree {
  const clipper = new ClipperLib.Clipper()
  clipper.AddPaths(subject, ClipperLib.PolyType.ptSubject, true)
  clipper.AddPaths(clip, ClipperLib.PolyType.ptClip, true)
  const tree = new ClipperLib.PolyTree()
  clipper.Execute(type, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero)
  return tree
}

/**
 * Outlines grown by `by` mm, or shrunk when it is negative, their corners rounded (`round`), each
 * arc within 3 mm of a circle, or mitred: what is already round stays so.
 */
function grown(paths: Path[], by: number, round = true): Path[] {
  if (paths.length === 0) return []
  const offset = new ClipperLib.ClipperOffset(2, 3 * SCALE)
  offset.AddPaths(paths, round ? ClipperLib.JoinType.jtRound : ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon)
  const out: Path[] = []
  offset.Execute(out, by * SCALE)
  return out
}

/** Outlines with what is narrower than twice `SMOOTH` taken out, and the gaps as narrow filled, every corner rounded. */
const smoothed = (paths: Path[]): Path[] => grown(grown(grown(paths, SMOOTH), -2 * SMOOTH), SMOOTH)

/** The same as `clipped`, as plain outlines and holes, to clip again. */
function clippedPaths(subject: Path[], clip: Path[], type: ClipperLib.ClipType): Path[] {
  const clipper = new ClipperLib.Clipper()
  clipper.AddPaths(subject, ClipperLib.PolyType.ptSubject, true)
  clipper.AddPaths(clip, ClipperLib.PolyType.ptClip, true)
  const out: Path[] = []
  clipper.Execute(type, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero)
  return out
}

const middleOf = (points: Vec2[]): Vec2 => ({ x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length })

/**
 * Each outline of a tree with its holes, as one outline with no holes: each hole joined to it by a
 * cut there and back from its nearest point, which has no width, so that it fills as it should with
 * nothing but simple paths, which every renderer draws.
 */
function keyholed(tree: ClipperLib.PolyTree): Vec2[][] {
  const out: Vec2[][] = []
  const outline = (node: ClipperLib.PolyNode) => {
    let ring = fromPath(node.Contour())
    for (const hole of node.Childs()) {
      const inner = fromPath(hole.Contour())
      if (inner.length >= 3 && ring.length >= 3) {
        const [at, from] = nearestPair(ring, inner)
        ring = [...ring.slice(0, at + 1), ...inner.slice(from), ...inner.slice(0, from + 1), ...ring.slice(at)]
      }
      // What lies inside a hole is an outline again.
      for (const island of hole.Childs()) outline(island)
    }
    if (ring.length >= 3) out.push(ring)
  }
  for (const node of tree.Childs()) outline(node)
  return out
}

/**
 * The point of `ring` and the point of `inner` nearest each other, as their indices: the nearest
 * pair, and of pairs as near, the one with the first point of `ring`, then the first of `inner`, as
 * trying every pair in that order finds it. The points of `ring` are filed in squares, and each of
 * `inner` looks in the squares round it, farther out until nothing nearer can be left: a shade of a
 * thousand objects has outlines of thousands of points and hundreds of holes, and trying every pair
 * took a quarter of the time of working it out.
 */
export function nearestPair(ring: Vec2[], inner: Vec2[]): [number, number] {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const p of ring) [minX, minY, maxX, maxY] = [Math.min(minX, p.x), Math.min(minY, p.y), Math.max(maxX, p.x), Math.max(maxY, p.y)]
  const size = Math.max(maxX - minX, maxY - minY, 1e-9) / Math.max(1, Math.sqrt(ring.length))
  const [columns, rows] = [Math.floor((maxX - minX) / size) + 1, Math.floor((maxY - minY) / size) + 1]
  const cells = new Map<number, number[]>()
  ring.forEach((p, i) => {
    const key = Math.floor((p.y - minY) / size) * columns + Math.floor((p.x - minX) / size)
    const list = cells.get(key)
    if (list) list.push(i)
    else cells.set(key, [i])
  })
  let [best, at, from] = [Infinity, 0, 0]
  for (let j = 0; j < inner.length; j++) {
    const q = inner[j]
    const [cx, cy] = [Math.floor((q.x - minX) / size), Math.floor((q.y - minY) / size)]
    let [near, index] = [Infinity, -1]
    // Squares at k steps from the one the point is in hold nothing nearer than (k - 1) squares.
    const reach = Math.max(columns, rows) + Math.abs(cx) + Math.abs(cy) + 1
    for (let k = 0; k <= reach; k++) {
      if (index >= 0 && ((k - 1) * size) ** 2 > near) break
      for (let y = cy - k; y <= cy + k; y++) {
        if (y < 0 || y >= rows) continue
        for (let x = cx - k; x <= cx + k; x++) {
          if (x < 0 || x >= columns || (Math.abs(x - cx) !== k && Math.abs(y - cy) !== k)) continue
          for (const i of cells.get(y * columns + x) ?? []) {
            const d = (ring[i].x - q.x) ** 2 + (ring[i].y - q.y) ** 2
            if (d < near || (d === near && i < index)) [near, index] = [d, i]
          }
        }
      }
    }
    if (near < best || (near === best && index < at)) [best, at, from] = [near, index, j]
  }
  return [at, from]
}

/** The plan of a page raised, kept while nothing but suns and viewpoints change: moving a sun does not raise the plan again. */
let raised: { nodes: Document['nodes']; layers: Document['layers']; page: string; registry: Registry; version: number; solids: Solid[] } | null = null

function solidsOf(doc: Document, pageId: string, registry: Registry): Solid[] {
  const last = raised
  const same = last && last.page === pageId && last.registry === registry && last.version === registry.version && last.layers === doc.layers
  if (same && (onlySunsMoved(last.nodes, doc.nodes) || nothingRaised(last.nodes, doc.nodes))) {
    last.nodes = doc.nodes
    return last.solids
  }
  let solids = massing(doc, pageId, registry)
  // Raised again the same as before (a dimension or a text moved, something renamed): the solids
  // before are kept, and with them the shade worked out from them (`lights`).
  if (same && sameShading(last.solids, last.nodes, solids, doc.nodes, registry)) solids = last.solids
  raised = { nodes: doc.nodes, layers: doc.layers, page: pageId, registry, version: registry.version, solids }
  return solids
}

/**
 * Whether two lists of solids cast the same shade: each the same as the other in all the shade
 * is worked out from (where it stands, how high, what it is, what is cut out of it, and whether
 * it is a door or a window, which casts none), in the same order.
 */
function sameShading(a: Solid[], aNodes: Document['nodes'], b: Solid[], bNodes: Document['nodes'], registry: Registry): boolean {
  if (a.length !== b.length) return false
  const points = (p: Vec2[] | undefined, q: Vec2[] | undefined) => {
    if (p === q) return true
    if (!p || !q || p.length !== q.length) return false
    for (let i = 0; i < p.length; i++) if (p[i].x !== q[i].x || p[i].y !== q[i].y) return false
    return true
  }
  for (let i = 0; i < a.length; i++) {
    const [s, t] = [a[i], b[i]]
    if (s.node !== t.node || s.role !== t.role || s.bottom !== t.bottom || s.top !== t.top || !points(s.outline, t.outline) || !points(s.upper, t.upper)) return false
    if (!sameHeights(s.bottoms, t.bottoms) || !sameHeights(s.tops, t.tops)) return false
    if ((s.holes?.length ?? 0) !== (t.holes?.length ?? 0) || (s.holes ?? []).some((hole, j) => !points(hole, t.holes![j]))) return false
    const [was, now] = [aNodes[s.node], bNodes[t.node]]
    if (was !== now && (!was || !now || (openingSpan(was, registry) !== null) !== (openingSpan(now, registry) !== null))) return false
  }
  return true
}

const sameHeights = (p: number[] | undefined, q: number[] | undefined) => p === q || (!!p && !!q && p.length === q.length && p.every((z, i) => z === q[i]))

/** What the plan is raised from (`massing`): walls and dividers, objects placed, rooms, and what holds or shows them. */
const RAISED = new Set(['wall', 'divider', 'parametric', 'instance', 'room', 'group', 'page', 'component'])

/**
 * Whether only what is never raised changed between two sets of nodes, on a page: a dimension, a
 * text, a line. Inside a component anything counts, as what it holds is what its placements raise.
 * Each step of a drag of a dimension raised the whole plan again to find it the same.
 */
function nothingRaised(before: Document['nodes'], after: Document['nodes']): boolean {
  const onPage = (nodes: Document['nodes'], node: Node) => rootOf({ nodes } as Document, node.parent)?.type !== 'component'
  const unraised = (nodes: Document['nodes'], node: Node | undefined) => !node || (!RAISED.has(node.type) && onPage(nodes, node))
  for (const id of Object.keys(after)) if (before[id] !== after[id] && !(unraised(before, before[id]) && unraised(after, after[id]))) return false
  for (const id of Object.keys(before)) if (!after[id] && !unraised(before, before[id])) return false
  return true
}

/** Whether nothing but suns and viewpoints changed between two sets of nodes, which leaves what is raised as it was. */
export function onlySunsMoved(before: Document['nodes'], after: Document['nodes']): boolean {
  if (before === after) return true
  const keys = Object.keys(after)
  if (keys.length !== Object.keys(before).length) return false
  const free = (type: string | undefined) => type === 'sun' || type === 'camera'
  return keys.every((id) => before[id] === after[id] || (free(after[id].type) && free(before[id]?.type)))
}

/**
 * What casts shade, as the shade needs it: where it stands, how high, and what it is. `rings`, for
 * slabs of one object stacked into a convex whole (a round crown in slices, `stacked`): each ring
 * of the stack and its height, cast as one.
 */
export type Caster = Pick<Solid, 'outline' | 'upper' | 'bottom' | 'top' | 'role' | 'bottoms' | 'tops'> & { rings?: { at: Vec2[]; z: number }[] }

/**
 * All the shade of a plan is worked out from, as plain numbers: what casts it (no glass, nothing
 * at the ground, no door or window, which are clean openings for the light: their frames and bars
 * cut the patch of sun under them into stripes that only looked wrong), and the ceilings, under
 * which is inside. With a way to the sun, it is all `shadeOf` needs: no drawing, no kinds, so that
 * a worker can be handed it as it is.
 */
export interface ShadeInput {
  casting: Caster[]
  /** Each with its underside's plane where it slopes (under a roof). */
  ceilings: { outline: Vec2[]; bottom: number; under?: Plane }[]
}

/** Whether `solid` starts below the ceiling `around`, both where `at` is: a roof's slope over a ceiling that follows it does not. */
function startsUnder(solid: Caster, around: ShadeInput['ceilings'][number], at: Vec2): boolean {
  const n = solid.outline.length
  const own = solid.bottoms && solid.bottoms.length >= n ? heightOn(planeThrough(solid.outline, solid.bottoms.slice(0, n)), at) : solid.bottom
  return own < (around.under ? heightOn(around.under, at) : around.bottom)
}

/** The input of each list of solids raised, made once for it. */
const inputs = new WeakMap<Solid[], ShadeInput>()

/** Whether each object is a door or a window, by the object (`inputOf`), while the objects known stay the same. */
const openings = new WeakMap<Node, { registry: Registry; version: number; is: boolean }>()

function inputOf(solids: Solid[], doc: Document, registry: Registry): ShadeInput {
  let input = inputs.get(solids)
  if (!input) {
    const opening = (id: string) => {
      const node = doc.nodes[id]
      if (!node) return false
      let known = openings.get(node)
      if (known?.registry !== registry || known.version !== registry.version) openings.set(node, (known = { registry, version: registry.version, is: openingSpan(node, registry) !== null }))
      return known.is
    }
    input = {
      casting: stacked(solids.filter((solid) => solid.role !== 'glass' && solid.top > 0 && !opening(solid.node)).slice(0, MOST_SHADING)),
      ceilings: solids.filter((solid) => solid.role === 'ceiling').map((solid) => ({ outline: solid.outline, bottom: solid.bottom, ...(solid.bottoms ? { under: slopeOf(solid).bottom } : {}) })),
    }
    inputs.set(solids, input)
  }
  return input
}

const pick = ({ outline, upper, bottom, top, role, bottoms, tops }: Solid): Caster => ({ outline, ...(upper ? { upper } : {}), bottom, top, role, ...(bottoms ? { bottoms } : {}), ...(tops ? { tops } : {}) })

/** How far apart, in mm, the top of a slab and the foot of the next may be and still be one stack. */
const STACKED = 0.5

/** Whether `next` stands on `slab` as the next slice of one object: its foot the top of the one under it, point for point. */
function continues(slab: Solid, next: Solid): boolean {
  const top = slab.upper ?? slab.outline
  if (slab.node !== next.node || slab.role !== 'object' || next.role !== 'object' || slab.holes?.length || next.holes?.length) return false
  if (slab.bottoms || slab.tops || next.bottoms || next.tops) return false
  if (Math.abs(slab.top - next.bottom) > STACKED || top.length !== next.outline.length || top.length < 3) return false
  return top.every((p, i) => Math.abs(p.x - next.outline[i].x) <= STACKED && Math.abs(p.y - next.outline[i].y) <= STACKED)
}

/**
 * Whether the rings of a stack, each at its height, make a convex whole: each ring convex, and each
 * one, point for point, as far out from its middle as the line from the ring under it to the ring
 * over it, or further (it bulges, it has no waist). The shade of a convex whole is the hull of
 * where its rings fall.
 */
function convexStack(rings: { at: Vec2[]; z: number }[]): boolean {
  if (!rings.every((ring) => convex(toPath(ring.at)))) return false
  for (let k = 1; k < rings.length - 1; k++) {
    const [below, ring, above] = [rings[k - 1], rings[k], rings[k + 1]]
    const t = above.z > below.z ? (ring.z - below.z) / (above.z - below.z) : 0
    const middle = middleOf(ring.at)
    for (let i = 0; i < ring.at.length; i++) {
      const [p, q] = [below.at[i], above.at[i]]
      const between = { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }
      if (Math.hypot(ring.at[i].x - middle.x, ring.at[i].y - middle.y) < Math.hypot(between.x - middle.x, between.y - middle.y) - STACKED) return false
    }
  }
  return true
}

/**
 * What casts shade, the slabs of one object stacked each on the last (a round crown in slices, a
 * column narrowing) cast as one where together they are convex: one outline swept instead of one
 * for each slice, for the same shade. A tree's crown of nine clumps in eight slices each was 72
 * outlines to unite, and a garden of trees took four times as long to shade.
 */
function stacked(solids: Solid[]): Caster[] {
  const out: Caster[] = []
  let run: Solid[] = []
  const flush = () => {
    const rings = run.length > 1 ? [{ at: run[0].outline, z: run[0].bottom }, ...run.map((slab) => ({ at: slab.upper ?? slab.outline, z: slab.top }))] : null
    if (rings && convexStack(rings)) {
      const [first, last] = [run[0], run[run.length - 1]]
      out.push({ outline: first.outline, upper: last.upper ?? last.outline, bottom: first.bottom, top: last.top, role: first.role, rings })
    } else out.push(...run.map(pick))
    run = []
  }
  for (const solid of solids) {
    if (run.length > 0 && !continues(run[run.length - 1], solid)) flush()
    run.push(solid)
  }
  flush()
  return out
}

/** The shades worked out from each input, by the way to the sun (`shadeKey`); the latest few. */
const lights = new WeakMap<ShadeInput, Map<string, Sunlight>>()

const shadeKey = (towards: Vec2, altitude: number) => `${towards.x.toFixed(5)} ${towards.y.toFixed(5)} ${altitude.toFixed(4)}`

function keep(input: ShadeInput, key: string, light: Sunlight): void {
  let kept = lights.get(input)
  if (!kept) lights.set(input, (kept = new Map()))
  // A sun dragged through the day asks for a new hour at each step: only the latest few are kept.
  if (kept.size > 16) kept.delete(kept.keys().next().value!)
  kept.set(key, light)
}

/**
 * The shade the sun casts on the ground of a page's plan, coming from `towards` (on the plan) at
 * `altitude` degrees, and the floors it lights under the ceilings of its rooms; null when it is
 * down. Walls, objects and ceilings cast shade; the glass of windows none. Exact, smoothed and with
 * its edge faded in layers, as it is printed and exported; the screen paints `shadeShapes`.
 */
export function sunlight(doc: Document, pageId: string, registry: Registry, towards: Vec2, altitude: number): Sunlight | null {
  if (altitude <= 0) return null
  return span('sunlight', () => {
    const input = inputOf(solidsOf(doc, pageId, registry), doc, registry)
    const key = shadeKey(towards, altitude)
    const known = lights.get(input)?.get(key)
    if (known) return known
    count('sun: shade worked out')
    const light = shadeOf(input, towards, altitude)
    keep(input, key, light)
    return light
  })
}

/**
 * The shade as the screen paints it (`shadeShapes`): the shadow of each thing that casts one, and
 * the ceilings, under which is inside. Each is a ring of points, all turning the same way, so that
 * painted together they cover what any of them covers. The shade is `outside` less `inside`; the
 * floors the sun lights are `inside` less `every` shadow, those of what stands indoors too. Working
 * them out is a few milliseconds where the exact outlines (`sunlight`) are half a second on a plan
 * of a thousand objects: merging, smoothing and fading them is left to the canvas.
 */
export interface ShadeShapes {
  outside: Vec2[][]
  every: Vec2[][]
  inside: Vec2[][]
  /**
   * The ceilings grown by `SMOOTH`, which the shade is cut by: the gap of a doorway between two
   * rooms, narrower than twice that, is inside too, as smoothing the exact shade makes it. What it
   * takes beyond a room lies under its walls.
   */
  under: Vec2[][]
}

/**
 * The ceilings grown (`ShadeShapes.under`), once for each plan raised, and the last ones kept while
 * the ceilings are the same: a table dragged raises the plan again at every step, its rooms as they were.
 */
const unders = new WeakMap<ShadeInput, Vec2[][]>()
let lastUnder: { ceilings: Vec2[][]; under: Vec2[][] } | null = null
function underOf(input: ShadeInput): Vec2[][] {
  let under = unders.get(input)
  if (!under) {
    const outlines = input.ceilings.map((ceiling) => ceiling.outline)
    const same = lastUnder && lastUnder.ceilings.length === outlines.length && lastUnder.ceilings.every((outline, i) => outline === outlines[i] || (outline.length === outlines[i].length && outline.every((p, k) => p.x === outlines[i][k].x && p.y === outlines[i][k].y)))
    under = same ? lastUnder!.under : keyholed(clipped(grown(unite(outlines.map(toPath)), SMOOTH), [], ClipperLib.ClipType.ctUnion)).map(turnedOneWay)
    lastUnder = { ceilings: outlines, under }
    unders.set(input, under)
  }
  return under
}

const shapes = new WeakMap<ShadeInput, Map<string, ShadeShapes>>()

/** The shade of a page's plan from `towards` at `altitude` degrees, as the screen paints it (`ShadeShapes`); null when the sun is down. */
export function shadeShapes(doc: Document, pageId: string, registry: Registry, towards: Vec2, altitude: number): ShadeShapes | null {
  if (altitude <= 0) return null
  return span('sun: shapes of the shade', () => {
    const input = inputOf(solidsOf(doc, pageId, registry), doc, registry)
    const key = shadeKey(towards, altitude)
    let kept = shapes.get(input)
    if (!kept) shapes.set(input, (kept = new Map()))
    const known = kept.get(key)
    if (known) return known
    const reach = shadowReach(Math.max(LOWEST, altitude))
    const push = { x: -towards.x * reach, y: -towards.y * reach }
    const indoors = indoorsOf(input)
    const outside: Vec2[][] = []
    const every: Vec2[][] = []
    for (const caster of input.casting) {
      const rings = sweepRings(caster, push)
      every.push(...rings)
      if (!indoors(caster)) outside.push(...rings)
    }
    const found = { outside, every, inside: input.ceilings.map((ceiling) => turnedOneWay(ceiling.outline)), under: underOf(input) }
    if (kept.size > 16) kept.delete(kept.keys().next().value!)
    kept.set(key, found)
    return found
  })
}

/**
 * The shadows worked out, by the outline that casts them (the same object from one state of the
 * drawing to the next while what it is the outline of is the same), then by its heights and the
 * way of the sun: a drag works out the shadow of what moved, not of the three thousand other things.
 */
const shadows = new WeakMap<Vec2[], Map<string, Vec2[][]>>()

/** The shadow of one thing as simple rings turning one way: its sweep, merged when it is made of several (an outline that is not convex). */
function sweepRings(caster: Caster, push: Vec2): Vec2[][] {
  // What narrows as it rises is cast from its top too, another outline: not kept.
  if (caster.upper || caster.bottoms || caster.tops) return sweptRings(caster, push)
  let byWay = shadows.get(caster.outline)
  if (!byWay) shadows.set(caster.outline, (byWay = new Map()))
  const key = `${push.x} ${push.y} ${caster.bottom} ${caster.top}`
  let rings = byWay.get(key)
  if (!rings) {
    if (byWay.size > 8) byWay.delete(byWay.keys().next().value!)
    byWay.set(key, (rings = sweptRings(caster, push)))
  }
  return rings
}

function sweptRings(caster: Caster, push: Vec2): Vec2[][] {
  const paths = sweep(caster, push)
  if (paths.length === 1) return [turnedOneWay(fromPath(paths[0]))]
  return keyholed(clipped(paths, [], ClipperLib.ClipType.ctUnion)).map(turnedOneWay)
}

/** A ring turning the way of positive area, so that rings painted together as one path all add; the same ring for the same outline. */
const turned = new WeakMap<Vec2[], Vec2[]>()
function turnedOneWay(ring: Vec2[]): Vec2[] {
  let out = turned.get(ring)
  if (!out) turned.set(ring, (out = turnRing(ring)))
  return out
}

function turnRing(ring: Vec2[]): Vec2[] {
  let area = 0
  for (let i = 0; i < ring.length; i++) {
    const [p, q] = [ring[i], ring[(i + 1) % ring.length]]
    area += p.x * q.y - q.x * p.y
  }
  return area < 0 ? [...ring].reverse() : ring
}

/**
 * What stands under a ceiling: an object whose middle is under one that is above where it starts.
 * Its shadow falls only on the floor the sun lights in there, never on the ground outside.
 */
function indoorsOf(input: ShadeInput): (solid: Caster) => boolean {
  const boxes = input.ceilings.map((solid) => boundsOfPoints(solid.outline)!)
  return (solid) => {
    if (solid.role !== 'object') return false
    const centre = middleOf(solid.outline)
    return input.ceilings.some((around, i) => boundsContainPoint(boxes[i], centre) && pointInPolygon(centre, around.outline) && startsUnder(solid, around, centre))
  }
}

/** The shade worked out from what casts it (`ShadeInput`), from `towards` at `altitude` degrees: plain geometry, on any thread. */
export function shadeOf(input: ShadeInput, towards: Vec2, altitude: number): Sunlight {
  const reach = shadowReach(Math.max(LOWEST, altitude))
  const push = { x: -towards.x * reach, y: -towards.y * reach }
  const casting = input.casting
  // Under a ceiling is inside: there the floor is in the shade but for what the sun lights.
  const ceilings = input.ceilings
  const inside = unite(ceilings.map((solid) => toPath(solid.outline)))
  // What stands under a ceiling shades only the floor the sun lights in there, never the ground
  // outside, which the walls and the ceiling round it already shade from any sun that could reach
  // it: it is cut out of the sunlit floors, and only where its shade reaches one. A plan of
  // furnished rooms has many more of those than of walls. (The frames of windows, in the walls,
  // could be taken so too, but testing which are made it slower.)
  const enclosing = ceilings
  const boxes = enclosing.map((solid) => boundsOfPoints(solid.outline)!)
  // Only what starts below the ceiling over it: a roof over the rooms shades the ground outside.
  const indoors = (solid: Caster) => {
    if (solid.role !== 'object') return false
    const centre = middleOf(solid.outline)
    return enclosing.some((around, i) => boundsContainPoint(boxes[i], centre) && pointInPolygon(centre, around.outline) && startsUnder(solid, around, centre))
  }
  const shade = unite(casting.filter((solid) => !indoors(solid)).flatMap((solid) => sweep(solid, push)))
  let lit = inside.length > 0 ? clippedPaths(inside, shade, ClipperLib.ClipType.ctDifference) : []
  if (lit.length > 0) {
    const patches = lit.map((path) => boundsOfPoints(fromPath(path))!)
    const inWay = casting
      .filter(indoors)
      .flatMap((solid) => sweep(solid, push))
      .filter((path) => {
        const box = boundsOfPoints(fromPath(path))!
        return patches.some((patch) => boundsTouch(patch, box))
      })
    if (inWay.length > 0) lit = clippedPaths(lit, unite(inWay), ClipperLib.ClipType.ctDifference)
  }
  const outside = smoothed(clippedPaths(shade, inside, ClipperLib.ClipType.ctDifference))
  const sunlit = smoothed(lit)
  // From a third of the soft edge outside to the rest inside; the shade kept out from under the
  // ceilings, the sunlit floors under them.
  const layers = Array.from({ length: SOFT_LAYERS }, (_, i) => {
    const by = SOFT_EDGE / 3 - (SOFT_EDGE * i) / (SOFT_LAYERS - 1)
    return {
      shade: keyholed(clipped(by === 0 ? outside : grown(outside, by, false), by > 0 ? inside : [], by > 0 ? ClipperLib.ClipType.ctDifference : ClipperLib.ClipType.ctUnion)),
      lit: keyholed(clipped(by === 0 ? sunlit : grown(sunlit, by, false), by > 0 ? inside : [], by > 0 ? ClipperLib.ClipType.ctIntersection : ClipperLib.ClipType.ctUnion)),
    }
  })
  return { shade: keyholed(clipped(outside, [], ClipperLib.ClipType.ctUnion)), lit: keyholed(clipped(sunlit, [], ClipperLib.ClipType.ctUnion)), layers }
}
