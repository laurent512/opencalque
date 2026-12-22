import { isPlanRoot, isVisible } from '../document'
import { dist, mid, scale, type Vec2 } from '../geometry'
import type { Op } from '../ops'
import type { Registry } from '../registry'
import { derivedFor, footprintOf, query, type Reader } from '../derive'
import type { Document, Node, WallEdge } from '../schema'
import { courseOf, wallSides, type Wall } from './course'
import { cap, cornerJoin, wallEndsAt, wallEndsOf, type Stop } from './joints'
import { openingIndex, openingSpan, overlap } from './openings'
import { current, drawnWith } from './spatial'

/* What a wall draws: its outline in solid stretches, the lines across its ends, and which of its lines are shown. */

/** One solid stretch of a wall, between its ends and the doors and windows set in it. */
export interface WallPiece {
  /** Across its start, from the left face to the right face as the wall runs from `a` to `b`. */
  start: Vec2[]
  /** Across its end, from the right face to the left face. */
  end: Vec2[]
  /** Where along the wall's line it starts and stops: 0 and the wall's length at the wall's own ends. */
  from: number
  to: number
  /** Its outline: the start, the right face, the end, and back along the left face. */
  outline: Vec2[]
}

/** A wall in solid stretches, and what each of its ends stops against, if anything (`Stop`). */
export interface WallParts {
  pieces: WallPiece[]
  stops: { a?: Stop; b?: Stop }
}

/** The doors and windows of a wall, as the stretches of its line they take (distances from `a`), in order. */
function openingCuts(wall: Wall, doc: Document, registry: Registry): [number, number][] {
  const cuts: [number, number][] = []
  if (current(doc, wall)) {
    for (const cut of openingIndex(doc, wall.parent, registry).cuts.get(wall.id) ?? []) if (cut.visible) cuts.push([cut.from, cut.to])
  } else {
    for (const node of drawnWith(doc, wall.parent)) {
      const span = isVisible(doc, node) ? openingSpan(node, registry) : null
      const cut = span && overlap(wall, span)
      if (cut) cuts.push(cut)
    }
  }
  return cuts.sort((x, y) => x[0] - y[0])
}

/**
 * The outline of a wall as one polygon per solid stretch: ends mitred into the walls they meet,
 * and gaps left for the doors and windows placed on it.
 */
export function wallPolygons(wall: Wall, doc: Document, registry: Registry): Vec2[][] {
  // A wall of the drawing as it is is kept while nothing it is drawn from changes: the lines between
  // materials ask again for the outlines of the walls around each wall. Not to be changed in place.
  if (!current(doc, wall)) return wallParts(wall, doc, registry).pieces.map((piece) => piece.outline)
  return derivedFor(doc, registry).get(outlineOfWall, wall.id)
}

/**
 * The outline of a wall's stretch drawn as a band `band` wide centred on the middle of its thickness, its ends but
 * mitred into the walls it meets at that width: the glass, the handrail or a post of a railing of
 * glass raised in 3D, so that they meet at corners as the railing itself does.
 */
export function wallBandPolygons(wall: Wall, doc: Document, registry: Registry, band: number): Vec2[][] {
  if (dist(wall.a, wall.b) < 1e-6) return []
  return wallPieces(wall, doc, openingCuts(wall, doc, registry), band).pieces.map((piece) => piece.outline)
}

export const EVERYWHERE = { minX: -Infinity, minY: -Infinity, maxX: Infinity, maxY: Infinity }

/**
 * The page or component a node is drawn on, its groups read on the way, which says whether it shows
 * (one of them hidden) and where it is; null when it is on none.
 */
export function rootThrough(r: Reader<Registry>, node: Node): string | null {
  let parent = node.parent
  for (let hops = 0; parent !== null && hops < 1000; hops++) {
    const holder = r.node(parent)
    if (!holder) return null
    if (isPlanRoot(holder)) return holder.id
    parent = holder.parent
  }
  return null
}

/**
 * The outline of a wall of the drawing in solid stretches (`wallParts`), worked out again only when
 * something it is drawn from changed: what stands where it does (the walls at its ends, those laid
 * against it, the doors and windows set in it) and whether those show (their groups, the layers),
 * their order and that of their groups, which say which wall is over which and which wall a door
 * is set in, and the
 * drawing's materials: a wall is of the material it names only when the drawing has that material.
 */
const outlineOfWall = query<string, Vec2[][], Registry>('wall outline', (r, id) => {
  const wall = readWallAndNear(r, id)
  return wallParts(wall, r.untracked(), r.env).pieces.map((piece) => piece.outline)
})

/**
 * Reads, through `r`, all a wall is drawn from (`outlineOfWall`) and returns it: the wall; its page
 * and its groups; what stands where it does, with the groups of each, whose order keys and those of
 * the walls say which wall is over which (the rank of a wall far away does not matter, only the
 * order of those near) and whether each shows; the layers (which doors and windows show) and the
 * materials (a wall is of the material it names when the drawing has it).
 */
export function readWallAndNear(r: Reader<Registry>, id: string): Wall {
  const wall = r.node(id) as Wall
  r.part('layers')
  r.part('materials')
  const root = rootThrough(r, wall)
  if (root) for (const near of r.region(root, footprintOf(wall) ?? EVERYWHERE, NEAR_WALLS)) rootThrough(r, r.node(near)!)
  return wall
}

/** What a wall is drawn from, of what stands near it: the walls it meets or is laid against, and the doors and windows set in it. */
const NEAR_WALLS: Node['type'][] = ['wall', 'parametric']

/** A wall in solid stretches, with the ends of each, as `wallPolygons` draws it. */
export function wallParts(wall: Wall, doc: Document, registry: Registry): WallParts {
  if (dist(wall.a, wall.b) < 1e-6) return { pieces: [], stops: {} }
  return wallPieces(wall, doc, openingCuts(wall, doc, registry))
}

/**
 * The whole outline of a wall as it is drawn, its ends mitred into the walls it meets, with no
 * gaps for its doors and windows: what bounds a room. Empty for a wall of no length.
 */
export function wallOutline(wall: Wall, doc: Document): Vec2[] {
  return dist(wall.a, wall.b) < 1e-6 ? [] : (wallPieces(wall, doc, []).pieces[0]?.outline ?? [])
}

/**
 * A closed outline without the points where it goes back on itself, and without points repeated.
 * Two walls making an L whose outer faces run on from one another (the line of one along the
 * outer face of the other) are mitred with the whole corner in one of them: the other's face runs
 * out to the outer corner and straight back to the joint. That stretch has no area and changes
 * nothing that is filled, but it was drawn wherever the outline is (a selection, a hatch cut to
 * it, the export), as a line running on under the other wall.
 */
function withoutSpikes(points: Vec2[]): Vec2[] {
  let out = points
  for (let changed = true; changed && out.length > 3; ) {
    changed = false
    const n = out.length
    for (let i = 0; i < n; i++) {
      const a = out[(i + n - 1) % n]
      const b = out[i]
      const c = out[(i + 1) % n]
      const u = { x: b.x - a.x, y: b.y - a.y }
      const v = { x: c.x - b.x, y: c.y - b.y }
      const lu = Math.hypot(u.x, u.y)
      const lv = Math.hypot(v.x, v.y)
      // A point on top of the one before, or one where the outline turns right back.
      const back = lu > 1e-6 && lv > 1e-6 && Math.abs(u.x * v.y - u.y * v.x) < 1e-6 * lu * lv && u.x * v.x + u.y * v.y < 0
      if (lu <= 1e-6 || back) {
        out = [...out.slice(0, i), ...out.slice(i + 1)]
        changed = true
        break
      }
    }
  }
  return out
}

/**
 * The outline of a wall in solid stretches, between the given cuts (distances along it, in order).
 * `band` is how wide the stretch is drawn, centred on the middle of the wall's thickness (a railing of glass draws
 * its glass, handrail and posts as bands of the wall's thickness); left out, the whole thickness.
 */
function wallPieces(wall: Wall, doc: Document, cuts: [number, number][], band?: number): WallParts {
  const course = courseOf(wall)
  const length = course.length
  const { left, right } = wallSides(wall)
  const across = (right - left) / 2
  const lo = band === undefined ? -left : across - band / 2
  const hi = band === undefined ? right : across + band / 2
  const stopA: { stop?: Stop } = {}
  const stopB: { stop?: Stop } = {}
  const capA = cap(wall.a, wall, course.dir(0), doc, undefined, stopA, band)
  const capB = cap(wall.b, wall, scale(course.dir(length), -1), doc, undefined, stopB, band)

  const pieces: WallPiece[] = []
  const piece = (from: number, to: number) => {
    const start = from <= 0 ? capA : [course.offset(from, lo), course.offset(from, hi)]
    const end = to >= length ? capB : [course.offset(to, hi), course.offset(to, lo)]
    // Between its two ends a curved wall follows its curve, along one face and back along the
    // other. Each face starts where the end before it left off, which at a mitred corner is some
    // way along the wall, or behind its end.
    const face = (side: 1 | -1, begin: Vec2, stop: Vec2): Vec2[] => {
      const low = from <= 0 ? course.project(begin).along : from
      const high = to >= length ? course.project(stop).along : to
      return course.stops.filter((s) => s > low + 1e-3 && s < high - 1e-3).map((s) => course.offset(s, side > 0 ? hi : lo))
    }
    pieces.push({ start, end, from, to, outline: withoutSpikes([...start, ...face(1, start[start.length - 1], end[0]), ...end, ...face(-1, start[0], end[end.length - 1]).reverse()]) })
  }
  let start = 0
  for (const [from, to] of cuts) {
    if (from > start + 1e-6) piece(start, from)
    start = Math.max(start, to)
  }
  if (start < length - 1e-6) piece(start, length)
  return { pieces, stops: { ...(stopA.stop ? { a: stopA.stop } : {}), ...(stopB.stop ? { b: stopB.stop } : {}) } }
}

/**
 * The lines to draw across a wall where it stops against another that runs through: the one place
 * where two joined walls show the line between them.
 */
export function wallSeams(wall: Wall, doc: Document): { points: [Vec2, Vec2]; end: 'a' | 'b' }[] {
  // Asked of every wall: the line at a joint may be wanted by the other wall alone.
  if (dist(wall.a, wall.b) < 1e-6) return []
  const course = courseOf(wall)
  const atA: [Vec2, Vec2][] = []
  const atB: [Vec2, Vec2][] = []
  cap(wall.a, wall, course.dir(0), doc, atA)
  cap(wall.b, wall, scale(course.dir(course.length), -1), doc, atB)
  return [...atA.map((points) => ({ points, end: 'a' as const })), ...atB.map((points) => ({ points, end: 'b' as const }))]
}

/**
 * The outline of a wall as the lines of it that are drawn, when some are not: null for a wall
 * that shows all its edges, and is then drawn as the outline of its pieces. Each run is a string
 * of edges that follow one another. A face is told from an end by where an edge lies: along the
 * wall at half its thickness to one side, or across it at one of its two ends. The sides of an
 * opening are always drawn.
 */
export function wallOutlineRuns(wall: Wall, pieces: Vec2[][]): { points: Vec2[]; edge: 'left' | 'right' | 'a' | 'b' | 'opening' }[] | null {
  const edges = wall.edges
  const set = (edge: WallEdge | undefined) => !!edge && (edge.show === false || edge.stroke !== undefined || edge.strokeWidth !== undefined || edge.dash !== undefined)
  if (!edges || ![edges.left, edges.right, edges.a, edges.b].some(set)) return null
  const course = courseOf(wall)
  const { left, right } = wallSides(wall)
  const near = Math.max(0.5, wall.thickness * 0.01)
  /** Which edge of the wall the stretch from `from` to `to` belongs to. */
  const edgeOf = (from: Vec2, to: Vec2): 'left' | 'right' | 'a' | 'b' | 'opening' => {
    const points = [from, mid(from, to), to]
    const places = points.map((q) => course.project(q))
    // Along a face: both ends and the middle are where that face is across the line (to the right as the wall runs from a to b is positive).
    if (places.every((place) => Math.abs(place.across - right) < near)) return 'right'
    if (places.every((place) => Math.abs(place.across + left) < near)) return 'left'
    // Across an end: at the very start or the very end of the wall. Anything else is the side of an opening.
    if (places[1].along < near) return 'a'
    if (places[1].along > course.length - near) return 'b'
    return 'opening'
  }
  const hidden = (edge: ReturnType<typeof edgeOf>) => edge !== 'opening' && edges[edge]?.show === false
  const runs: { points: Vec2[]; edge: ReturnType<typeof edgeOf> }[] = []
  for (const piece of pieces) {
    const count = piece.length
    const kinds = Array.from({ length: count }, (_, i) => edgeOf(piece[i], piece[(i + 1) % count]))
    // Start going round where the edge changes, so that no run is cut in two by where the outline begins.
    const first = kinds.findIndex((kind, i) => kind !== kinds[(i + count - 1) % count])
    const start = first < 0 ? 0 : first
    let run: { points: Vec2[]; edge: ReturnType<typeof edgeOf> } | null = null
    for (let k = 0; k < count; k++) {
      const i = (start + k) % count
      const [from, to, kind] = [piece[i], piece[(i + 1) % count], kinds[i]]
      if (hidden(kind)) {
        if (run) runs.push(run)
        run = null
      } else if (run && run.edge === kind) run.points.push(to)
      else {
        if (run) runs.push(run)
        run = { points: [from, to], edge: kind }
      }
    }
    if (run) runs.push(run)
  }
  return runs
}

/**
 * Where one line of a wall lies, to point it out: a face as the stretches of the wall's outline
 * along it (between openings), an end as the wall's outline there, as it is drawn: square at a
 * free end, along the joint where it meets other walls.
 */
export function wallEdgeLines(wall: Wall, doc: Document, registry: Registry, edge: 'left' | 'right' | 'a' | 'b'): Vec2[][] {
  if (dist(wall.a, wall.b) < 1e-6) return []
  const course = courseOf(wall)
  if (edge === 'a' || edge === 'b') {
    return [edge === 'a' ? cap(wall.a, wall, course.dir(0), doc) : cap(wall.b, wall, scale(course.dir(course.length), -1), doc)]
  }
  // A face: the outline of the wall drawn edge by edge, as if every edge had a look of its own, keeping this face's runs.
  const marked = { ...wall, edges: { ...wall.edges, [edge]: { ...wall.edges?.[edge], show: true, strokeWidth: 1 } } }
  return (wallOutlineRuns(marked, wallPolygons(wall, doc, registry)) ?? []).filter((run) => run.edge === edge).map((run) => run.points)
}

/** Whether the line across an end of a wall is drawn, as things stand: at a free end, and at a joint with one other wall, by what the two ask and how they are joined. */
export function endLineShown(doc: Document, wall: Wall, end: 'a' | 'b'): boolean {
  const ends = wallEndsOf(doc, wall, end)
  if (ends.length === 1) return wall.edges?.[end]?.show !== false
  if (ends.length !== 2) return false
  const asked = ends.map((other) => other.wall.edges?.[other.end]?.show)
  return asked.includes(true) ? true : asked.includes(false) ? false : cornerJoin(ends) === 'butt'
}

/** Whether the line across an end of a wall is drawn when nobody has said: at a free end, and where the wall stops against another. */
export function endLineUsual(doc: Document, wall: Wall, end: 'a' | 'b'): boolean {
  const ends = wallEndsOf(doc, wall, end)
  return ends.length === 1 ? true : ends.length === 2 && cornerJoin(ends) === 'butt'
}

/**
 * The operations that draw or hide the line across an end of a wall. At a joint with another
 * wall both are told, so that they cannot disagree; what is the usual for the joint is said by
 * saying nothing.
 */
export function endLineOps(doc: Document, wall: Wall, end: 'a' | 'b', shown: boolean): Op[] {
  const ends = wallEndsOf(doc, wall, end)
  const usual = endLineUsual(doc, wall, end)
  return (ends.length <= 2 ? ends : []).map((other): Op => {
    // The end keeps its look; only whether it is drawn changes.
    const { show: _, ...look } = other.wall.edges?.[other.end] ?? {}
    const edge = shown === usual ? look : { ...look, show: shown }
    return { op: 'update_node', id: other.wall.id, patch: { edges: withEdge(other.wall.edges, other.end, edge) } }
  })
}

/** The edges of a wall with one of them replaced, null when none is left saying anything. */
export function withEdge(edges: Wall['edges'], key: 'left' | 'right' | 'a' | 'b', edge: WallEdge): Wall['edges'] | null {
  const next: Record<string, WallEdge> = { ...edges }
  if (Object.keys(edge).length > 0) next[key] = edge
  else delete next[key]
  return Object.keys(next).length > 0 ? next : null
}

/** The edges of a wall without what it says of one end. */
export function withoutEnd(edges: Wall['edges'], end: 'a' | 'b'): NonNullable<Wall['edges']> {
  const { [end]: _, ...rest } = edges ?? {}
  return rest
}
