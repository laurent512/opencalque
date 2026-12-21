import { count, span } from './perf'
import ClipperLib from 'clipper-lib'
import { holdersChanged, leavesOf, levelsOn, rootOf } from './document'
import { boundsOfPoints, distToSegment, pointInPolygon, type Bounds, type Vec2 } from './geometry'
import { footprintOf } from './derive/footprint'
import { derivedChecked } from './derive/shared'
import type { Op } from './ops'
import type { Document, Node, NodeOf } from './schema'
import { dividerLine } from './divider'
import { distToBody, isRailing, wallPoints } from './walls/course'
import { wallOutline } from './walls/outline'
import { drawnWith, wallIndex, wallsOver } from './walls/spatial'

/**
 * Rooms are found, not stored. A `room` node is only a point with a name; the space it stands for
 * is whatever the walls and dividers around that point enclose, worked out again each time the
 * drawing changes. So a room follows its walls when they move, and cannot go stale.
 *
 * The space is the one seen on the drawing: what the walls, as they are drawn (their outlines,
 * mitred where they meet, doors and windows left out), leave empty around the point. So a room
 * closes exactly when its walls touch all round, and its floor runs along their faces whatever
 * their thicknesses, the faces they are drawn by, the way they meet or the order they were drawn
 * in. Walls closer than `GAP` are taken as touching: a corner drawn a hair short still closes. A
 * divider is a wall of no thickness. Rooms used to be traced along the walls' lines, then drawn in
 * by their thicknesses, with rules for what nearly met; those rules met in ways nobody foresaw.
 */
export interface Region {
  /** The floor: the faces of the walls around it. */
  outline: Vec2[]
  /** What stands inside it, cut out of it: a free-standing column, the walls of a room within it. */
  holes: Vec2[][]
  /** Floor area in square millimetres, less the holes. */
  area: number
}

/** How far it is round a floor, in mm: along the faces of its walls, doors included, not round what stands inside it. */
export const regionPerimeter = (region: Pick<Region, 'outline'>): number =>
  region.outline.reduce((total, p, i) => total + Math.hypot(region.outline[(i + 1) % region.outline.length].x - p.x, region.outline[(i + 1) % region.outline.length].y - p.y), 0)

/** Walls closer than this, in mm, are taken as touching. */
export const GAP = 50
/** Clipper works in whole numbers: hundredths of a millimetre. */
const SCALE = 100
/** Walls thinner than this, in mm, are taken as lines, as dividers are. */
const THIN = 1

type Path = ClipperLib.Path
const toPath = (points: Vec2[]): Path => points.map((p) => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }))
const fromPath = (path: Path): Vec2[] => path.map((p) => ({ x: p.X / SCALE, y: p.Y / SCALE }))

/** Outlines grown by `by` mm all round, as one group: the first (lowest) decides which way round counts as outside. */
function grown(paths: Path[], by: number, ends: ClipperLib.EndType): Path[] {
  const offset = new ClipperLib.ClipperOffset(4, 0.25)
  offset.AddPaths(paths, ClipperLib.JoinType.jtMiter, ends)
  const out: Path[] = []
  offset.Execute(out, by * SCALE)
  return out
}

/** Every space the walls and dividers of a page or component leave enclosed. */
function regionsFrom(shapes: Vec2[][], lines: Vec2[][]): Region[] {
  // Each wall grown by half the gap taken as touching, so walls that close enough now overlap, then
  // all of them as one: what they enclose are the rooms, each shrunk by that half all round. Each
  // outline is turned the same way round first, so that all of them grow.
  const half = GAP / 2
  const outlines = shapes.map(toPath).filter((path) => path.length > 2).map((path) => (ClipperLib.Clipper.Orientation(path) ? path : path.reverse()))
  const solid = [
    ...grown(outlines, half, ClipperLib.EndType.etClosedPolygon),
    ...grown(lines.map(toPath).filter((path) => path.length > 1), half, ClipperLib.EndType.etOpenSquare),
  ]
  if (solid.length === 0) return []
  const clipper = new ClipperLib.Clipper()
  clipper.AddPaths(solid, ClipperLib.PolyType.ptSubject, true)
  const tree = new ClipperLib.PolyTree()
  clipper.Execute(ClipperLib.ClipType.ctUnion, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero)

  const regions: Region[] = []
  // Each hole of the walls is a room; what is inside it in turn (a column, the walls of a room in a
  // room) is an island in it, whose own holes are rooms again.
  const visit = (node: ClipperLib.PolyNode) => {
    for (const child of node.Childs()) {
      if (child.IsHole()) {
        // The room grown back by that half: out to the faces of its walls, its islands back to theirs.
        const floor = grown([child.Contour(), ...child.Childs().map((island) => island.Contour())], half, ClipperLib.EndType.etClosedPolygon)
        const areas = floor.map((path) => ClipperLib.Clipper.Area(path))
        const outer = areas.reduce((best, area, i) => (Math.abs(area) > Math.abs(areas[best]) ? i : best), 0)
        const area = Math.abs(areas.reduce((total, a) => total + a, 0)) / (SCALE * SCALE)
        if (floor.length > 0 && area > 0) regions.push({ outline: fromPath(floor[outer]), holes: floor.filter((_, i) => i !== outer).map(fromPath), area })
      }
      visit(child)
    }
  }
  visit(tree)
  return regions
}

const cache = new WeakMap<Document['nodes'], Map<string, Region[]>>()

/** Every space enclosed by the walls and dividers drawn on the same page or component as `parentId`, whatever groups they are in. */
export function roomRegions(doc: Document, parentId: string | null): Region[] {
  const root = rootOf(doc, parentId)
  if (!root) return []
  let byRoot = cache.get(doc.nodes)
  if (!byRoot) cache.set(doc.nodes, (byRoot = new Map()))
  let regions = byRoot.get(root.id)
  if (!regions) {
    const leaves = leavesOf(doc, root.id)
    const walls = leaves.filter((n): n is NodeOf<'wall'> => n.type === 'wall' && !isRailing(n))
    const dividers = leaves.filter((n): n is NodeOf<'divider'> => n.type === 'divider')
    // The spaces are made of the walls and dividers alone, in their order, and of the materials (which
    // say how walls of two meet): those the very same objects, they are the spaces found last. A
    // table dragged made a drawing at each step, and the rooms of the plan were found again for each.
    const last = lastFound.get(root.id)
    if (last && last.materials === doc.materials && sameObjects(last.walls, walls) && sameObjects(last.dividers, dividers)) regions = last.regions
    else {
      // A divider, or a wall too thin to have an outline, bounds rooms as a line, along its curve when it has one.
      const lines = [...dividers.map(dividerLine), ...walls.filter((w) => w.thickness < THIN).map(wallPoints)]
      const outlines = span('rooms: outlines of the walls', () => outlinesOf(doc, walls.filter((w) => w.thickness >= THIN), last))
      regions = regionsFrom([...outlines.values()], lines)
      // Kept with the drawing its outlines were worked out in, which the next drawing is told from.
      lastFound.set(root.id, { nodes: doc.nodes, layers: doc.layers, walls, dividers, materials: doc.materials, regions, outlines })
    }
    byRoot.set(root.id, regions)
  }
  return regions
}

/** How far a floor reaches past the outer faces of its walls, in mm: enough to leave no crack along them, not to stand out. */
const FLOOR_REACH = 10

/**
 * The floor the walls of a plan stand on: each building's walls and every space they close, as one
 * outline apiece, a little past their outer faces (`FLOOR_REACH`); none for a plan with no walls. A
 * 3D view lays a level's plan on it (#99): over a rectangle round the building, it was a board.
 */
export function floorOutlines(doc: Document, rootId: string, reach = FLOOR_REACH): Vec2[][] {
  const walls = leavesOf(doc, rootId).filter((n): n is NodeOf<'wall'> => n.type === 'wall' && !isRailing(n) && n.thickness >= THIN)
  const outlines = walls
    .map((wall) => toPath(wallOutline(wall, doc)))
    .filter((path) => path.length > 2)
    .map((path) => (ClipperLib.Clipper.Orientation(path) ? path : path.reverse()))
  if (outlines.length === 0) return []
  // Grown by the gap taken as touching first, so that walls nearly meeting close their rooms as they
  // do on the plan; round, since the mitred tips of walls meeting at a corner, grown mitred, stuck out
  // past it as spikes.
  const round = new ClipperLib.ClipperOffset(4, 0.25 * SCALE)
  round.AddPaths(outlines, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon)
  const solid: Path[] = []
  round.Execute(solid, (GAP / 2) * SCALE)
  const clipper = new ClipperLib.Clipper()
  clipper.AddPaths(solid, ClipperLib.PolyType.ptSubject, true)
  const tree = new ClipperLib.PolyTree()
  clipper.Execute(ClipperLib.ClipType.ctUnion, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero)
  // The outer outline of each piece alone (its rooms are its floor, not holes in it), shrunk back to
  // sharp corners, then out past the faces.
  const outer = tree.Childs().filter((child) => !child.IsHole()).map((child) => child.Contour())
  const sharp = grown(outer, -GAP / 2, ClipperLib.EndType.etClosedPolygon)
  return (reach > 0 ? grown(sharp, reach, ClipperLib.EndType.etClosedPolygon) : sharp).map(fromPath)
}

/** A level's floor, by the spaces of its plan, which stay the same objects while its walls do (`roomRegions`). */
const keptFloors = new WeakMap<Region[], Vec2[][]>()

/** The most slabs drawn and rooms open below taken out of a level's own floor: past them, the rest are not. */
const MOST_FLOOR_CUTS = 500

/**
 * The floor slab a level makes by itself, as thick as its `slab` (none when it has none): under
 * its walls and every space they close, out to their outer faces; but where a slab drawn on the
 * level lies (it is the floor there, terraces, balconies, a floor of another thickness or
 * material; or a floor opening, where there is none) and over each room of the level under it open to the sky (a courtyard is open all
 * the way up). Each piece an outline and its holes. Worked out each time it is drawn, never stored.
 */
export function levelFloor(doc: Document, levelId: string): { outline: Vec2[]; holes: Vec2[][] }[] {
  const level = doc.nodes[levelId]
  if (level?.type !== 'level' || !((level.slab ?? 0) > 0)) return []
  return span('rooms: the floor of a level', () => {
    const regions = roomRegions(doc, levelId)
    let floor = keptFloors.get(regions)
    if (!floor) {
      floor = floorOutlines(doc, levelId, 0)
      if (regions.length > 0) keptFloors.set(regions, floor)
    }
    if (floor.length === 0) return []
    const cuts = [...leavesOf(doc, levelId).flatMap((leaf) => (leaf.type === 'slab' && leaf.points.length >= 3 ? [leaf.points] : [])), ...openBelow(doc, levelId)].slice(0, MOST_FLOOR_CUTS)
    const oriented = (path: Path) => (ClipperLib.Clipper.Orientation(path) ? path : path.reverse())
    const clipper = new ClipperLib.Clipper()
    clipper.AddPaths(floor.map(toPath).filter((path) => path.length > 2).map(oriented), ClipperLib.PolyType.ptSubject, true)
    clipper.AddPaths(cuts.map(toPath).filter((path) => path.length > 2).map(oriented), ClipperLib.PolyType.ptClip, true)
    const tree = new ClipperLib.PolyTree()
    clipper.Execute(ClipperLib.ClipType.ctDifference, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero)
    const pieces: { outline: Vec2[]; holes: Vec2[][] }[] = []
    const visit = (node: ClipperLib.PolyNode) => {
      for (const child of node.Childs()) {
        if (!child.IsHole()) pieces.push({ outline: fromPath(child.Contour()), holes: child.Childs().map((hole) => fromPath(hole.Contour())) })
        visit(child)
      }
    }
    visit(tree)
    return pieces.filter((piece) => piece.outline.length >= 3)
  })
}

/**
 * The floors of the rooms of the level under `levelId` that are open to the sky (`open`): no slab
 * is over them, neither the level's own floor nor one drawn there.
 */
export function openBelow(doc: Document, levelId: string): Vec2[][] {
  const level = doc.nodes[levelId]
  if (level?.type !== 'level' || !level.parent) return []
  const levels = levelsOn(doc, level.parent)
  const under = levels[levels.findIndex((one) => one.id === levelId) - 1]
  if (!under) return []
  const open: Vec2[][] = []
  for (const leaf of leavesOf(doc, under.id)) {
    if (leaf.type !== 'room' || !leaf.open) continue
    const region = roomAt(doc, leaf.parent, leaf)
    if (region && !open.includes(region.outline)) open.push(region.outline)
  }
  return open.slice(0, MOST_FLOOR_CUTS)
}

/** A floor: an outline and the holes in it. */
export interface Piece {
  outline: Vec2[]
  holes: Vec2[][]
}

/**
 * The floor openings drawn on the plan `rootId` (slabs with `hole`): their outlines, where its floor
 * is open to the level under it (a stairwell, a double-height space).
 */
export function floorOpenings(doc: Document, rootId: string): Vec2[][] {
  return leavesOf(doc, rootId)
    .flatMap((leaf) => (leaf.type === 'slab' && leaf.hole && leaf.points.length >= 3 ? [leaf.points] : []))
    .slice(0, MOST_FLOOR_CUTS)
}

/**
 * What is left of `pieces` (each an outline and its holes, apart from one another) once `cuts` are
 * taken out of them: each piece left an outline and its holes. A cut over the edge of a piece takes
 * that part of its edge away; one across it leaves two pieces. `pieces` themselves when no cut
 * reaches them.
 */
export function cutOut(pieces: Piece[], cuts: Vec2[][]): Piece[] {
  const box = boundsOfPoints(pieces.flatMap((piece) => piece.outline))
  const near = (cut: Vec2[]) => {
    const b = boundsOfPoints(cut)
    return !!box && !!b && b.minX <= box.maxX && box.minX <= b.maxX && b.minY <= box.maxY && box.minY <= b.maxY
  }
  const clip = cuts.filter(near).map(toPath).filter((path) => path.length > 2)
  if (clip.length === 0) return pieces
  const clipper = new ClipperLib.Clipper()
  // The pieces even-odd, so that their holes are holes whichever way round they run; the cuts all one way, as one.
  clipper.AddPaths(pieces.flatMap((piece) => [piece.outline, ...piece.holes]).map(toPath).filter((path) => path.length > 2), ClipperLib.PolyType.ptSubject, true)
  clipper.AddPaths(clip.map((path) => (ClipperLib.Clipper.Orientation(path) ? path : path.reverse())), ClipperLib.PolyType.ptClip, true)
  const tree = new ClipperLib.PolyTree()
  clipper.Execute(ClipperLib.ClipType.ctDifference, tree, ClipperLib.PolyFillType.pftEvenOdd, ClipperLib.PolyFillType.pftNonZero)
  const left: Piece[] = []
  const visit = (node: ClipperLib.PolyNode) => {
    for (const child of node.Childs()) {
      if (!child.IsHole()) left.push({ outline: fromPath(child.Contour()), holes: child.Childs().map((hole) => fromPath(hole.Contour())) })
      visit(child)
    }
  }
  visit(tree)
  return left.filter((piece) => piece.outline.length >= 3)
}

/** What of `pieces` (each an outline and its holes) lies inside `within`, each part left an outline and its holes. */
export function keptIn(pieces: Piece[], within: Vec2[]): Piece[] {
  const clip = toPath(within)
  if (clip.length < 3) return []
  const clipper = new ClipperLib.Clipper()
  clipper.AddPaths(pieces.flatMap((piece) => [piece.outline, ...piece.holes]).map(toPath).filter((path) => path.length > 2), ClipperLib.PolyType.ptSubject, true)
  clipper.AddPath(clip, ClipperLib.PolyType.ptClip, true)
  const tree = new ClipperLib.PolyTree()
  clipper.Execute(ClipperLib.ClipType.ctIntersection, tree, ClipperLib.PolyFillType.pftEvenOdd, ClipperLib.PolyFillType.pftNonZero)
  const kept: Piece[] = []
  const visit = (node: ClipperLib.PolyNode) => {
    for (const child of node.Childs()) {
      if (!child.IsHole()) kept.push({ outline: fromPath(child.Contour()), holes: child.Childs().map((hole) => fromPath(hole.Contour())) })
      visit(child)
    }
  }
  visit(tree)
  return kept.filter((piece) => piece.outline.length >= 3)
}

/**
 * A piece of floor or of ceiling with `cuts` taken out of it (`cutOut`), one over another or not,
 * across its edge or not. Its outline is the very same one while no cut reaches it: the shade it
 * casts is kept by it.
 */
export function opened(piece: Piece, cuts: Vec2[][]): Piece[] {
  const left = cutOut([piece], cuts)
  if (left.length !== 1 || left[0] === piece) return left
  const same = Math.abs(Math.abs(turning(left[0].outline)) - Math.abs(turning(piece.outline))) < 1
  return [same ? { outline: piece.outline, holes: left[0].holes } : left[0]]
}

/** Twice the area `ring` goes round, positive one way, negative the other. */
const turning = (ring: Vec2[]): number => ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0)

/**
 * A floor with holes as one outline, for what draws an outline alone (a path has no holes): the
 * outline, gone into each hole and round it the other way, and back, along a slit of no width, so
 * that it fills as the floor does, the holes empty. Each hole is reached from its rightmost corner
 * straight to the right, to the nearest edge there, the holes furthest right first: nothing then
 * stands between the two.
 */
export function oneRing(piece: Piece): Vec2[] {
  const ring = [...piece.outline]
  const way = Math.sign(turning(ring))
  const holes = piece.holes.filter((hole) => hole.length >= 3).map((hole) => (Math.sign(turning(hole)) === way ? [...hole].reverse() : hole))
  const rightmost = (hole: Vec2[]) => hole.reduce((best, p, i) => (p.x > hole[best].x ? i : best), 0)
  holes.sort((a, b) => b[rightmost(b)].x - a[rightmost(a)].x)
  for (const hole of holes) {
    const m = hole[rightmost(hole)]
    // The nearest edge straight to the right of it.
    let edge = -1
    let reach = Infinity
    for (let i = 0; i < ring.length; i++) {
      const [a, b] = [ring[i], ring[(i + 1) % ring.length]]
      if ((a.y > m.y) === (b.y > m.y)) continue
      const x = a.x + ((m.y - a.y) / (b.y - a.y)) * (b.x - a.x)
      if (x >= m.x && x - m.x < reach) [edge, reach] = [i, x - m.x]
    }
    if (edge < 0) continue
    const at = { x: m.x + reach, y: m.y }
    const start = hole.indexOf(m)
    const round = [...hole.slice(start), ...hole.slice(0, start), m]
    ring.splice(edge + 1, 0, at, ...round, at)
  }
  return ring
}

/** The area of `pieces`, less their holes, in mm². */
const areaOf = (pieces: Piece[]): number =>
  pieces.reduce((total, piece) => total + Math.abs(ClipperLib.Clipper.Area(toPath(piece.outline))) - piece.holes.reduce((holes, hole) => holes + Math.abs(ClipperLib.Clipper.Area(toPath(hole))), 0), 0) / (SCALE * SCALE)

/**
 * The area of the floor of a room, `region`, found on the plan of `parentId` (`roomAt`), in mm²:
 * its own, less where a floor opening of that plan lies over it (`floorOpenings`), which is no
 * floor. Its outline and how far round it is stay those of its walls.
 */
export function floorArea(doc: Document, parentId: string | null, region: Region): number {
  const root = rootOf(doc, parentId)
  if (!root) return region.area
  const left = cutOut([region], floorOpenings(doc, root.id))
  return left.length === 1 && left[0] === region ? region.area : areaOf(left)
}

/** The spaces last found on each page or component, with what they were found from (`roomRegions`). */
const lastFound = new Map<string, Found>()
interface Found {
  nodes: Document['nodes']
  layers: Document['layers']
  materials: Document['materials']
  walls: Node[]
  dividers: Node[]
  regions: Region[]
  /** The outline of each wall the spaces were found from, by the wall as it was. */
  outlines: Map<Node, Vec2[]>
}

/**
 * The outline of each wall (`wallOutline`), in their order, those of the spaces found last
 * (`last`) kept where nothing they are drawn from changed: the wall itself, the walls whose
 * footprints meet its own (which it is mitred into or stops against), the groups and pages that
 * say which is over which and which show, the layers and the materials, as the outline drawn reads
 * them (`readWallAndNear`). A wall dragged across a plan of a thousand walls worked out every
 * outline of the plan again at each step, three quarters of finding its spaces (#97).
 */
function outlinesOf(doc: Document, walls: NodeOf<'wall'>[], last: Found | undefined): Map<Node, Vec2[]> {
  const out = new Map<Node, Vec2[]>()
  const kept = last && last.layers === doc.layers && last.materials === doc.materials && !holdersChanged(last.nodes, doc.nodes) ? last : undefined
  // Where walls changed: where each was and is. One of no footprint (modifiers) may be anywhere.
  const changed: Bounds[] = []
  let anywhere = !kept
  if (kept) {
    const now = new Set<Node>(walls)
    const moved = [...walls.filter((wall) => !kept.outlines.has(wall)), ...[...kept.outlines.keys()].filter((wall) => !now.has(wall))]
    for (const wall of moved) {
      const box = footprintOf(wall)
      if (box) changed.push(box)
      else anywhere = true
    }
  }
  // Two boxes for each wall changed: where it was and where it is.
  const reuse = !anywhere && changed.length / 2 <= walls.length / 2
  for (const wall of walls) {
    const known = reuse ? kept!.outlines.get(wall) : undefined
    const box = known && footprintOf(wall)
    if (known && box) {
      if (!changed.some((b) => b.minX <= box.maxX && b.maxX >= box.minX && b.minY <= box.maxY && b.maxY >= box.minY)) {
        if (derivedChecked() && !samePoints(known, wallOutline(wall, doc))) throw new Error(`rooms: the outline kept for wall ${wall.id} is not the one it has`)
        count('rooms: outline kept')
        out.set(wall, known)
        continue
      }
    }
    out.set(wall, wallOutline(wall, doc))
  }
  return out
}

const samePoints = (a: Vec2[], b: Vec2[]) => a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y)


const sameObjects = (a: Node[], b: Node[]) => a.length === b.length && a.every((node, i) => node === b[i])

/** The enclosed space a point is in, or null when it is in none (outside every room, or in a wall). Of spaces inside one another, the smallest. */
export function roomAt(doc: Document, parentId: string | null, p: Vec2): Region | null {
  const regions = roomRegions(doc, parentId)
  // Kept by the spaces asked of, which stay the same objects while the walls do (`lastFound`): the
  // scene asks for the floor of every room at each step of a drag that moves no wall.
  let known = spacesAt.get(regions)
  if (!known) spacesAt.set(regions, (known = new Map()))
  const key = `${p.x},${p.y}`
  const kept = known.get(key)
  if (kept !== undefined) return kept
  let found: Region | null = null
  for (const region of regions) {
    if (!inRegion(p, region)) continue
    if (!found || region.area < found.area) found = region
  }
  if (known.size < SPACES_AT_KEPT) known.set(key, found)
  return found
}

/** At most so many edges of a room looked at for the slab under it: past them, the walls of the rest are not taken in. */
const MOST_SLAB_EDGES = 2000

/**
 * The outline of a slab under the room at `p` on the plan of `parentId` (the Slab tool, a
 * double-click in a room): its floor, out to the outer faces of the walls round it, each edge of
 * the floor taken out across the thickness of the wall along it (the thickest within `GAP`), the
 * corners between two walls filled, and nothing past the walls. Null outside every room. What stands in the room (a column)
 * is not cut out: the slab runs under it.
 */
export function slabUnderRoom(doc: Document, parentId: string, p: Vec2): Vec2[] | null {
  const region = roomAt(doc, parentId, p)
  if (!region) return null
  const ring = region.outline.slice(0, MOST_SLAB_EDGES)
  const index = wallIndex(doc, parentId)
  // Which way is out: the floor's outline runs either way round.
  const turning = ring.reduce((sum, q, i) => sum + (q.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * q.y), 0) > 0 ? 1 : -1
  // The wall along each edge of the floor, the thickest within `GAP` of its middle; none along a divider.
  const along = ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    return wallsOver(index, middle, GAP)
      .filter((wall) => distToBody(middle, wall) < GAP)
      .reduce<NodeOf<'wall'> | null>((best, wall) => (!best || wall.thickness > best.thickness ? wall : best), null)
  })
  const pieces: Path[] = [toPath(ring)]
  const walls = new Set<NodeOf<'wall'>>()
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    const wall = along[i]
    if (length < 1 || !wall) continue
    walls.add(wall)
    const thickness = wall.thickness
    const dir = { x: (b.x - a.x) / length, y: (b.y - a.y) / length }
    // Square to the edge, away from the floor.
    const out = { x: dir.y * turning, y: -dir.x * turning }
    // Its band across the wall, carried on past each end by the thickness of the wall along the
    // next edge, which fills the corner the two walls make round the outside of the room; what
    // that takes past the walls is cut off below.
    const [before, after] = [along[(i - 1 + ring.length) % ring.length]?.thickness ?? 0, along[(i + 1) % ring.length]?.thickness ?? 0]
    const from = { x: a.x - dir.x * before, y: a.y - dir.y * before }
    const to = { x: b.x + dir.x * after, y: b.y + dir.y * after }
    const far = (q: Vec2) => ({ x: q.x + out.x * thickness, y: q.y + out.y * thickness })
    pieces.push(toPath([from, to, far(to), far(from)]))
  }
  // Only on the floor and in the walls round it, those bands as one.
  const clipper = new ClipperLib.Clipper()
  const oriented = (path: Path) => (ClipperLib.Clipper.Orientation(path) ? path : path.reverse())
  clipper.AddPaths(pieces.map(oriented), ClipperLib.PolyType.ptSubject, true)
  clipper.AddPaths([toPath(ring), ...[...walls].map((wall) => toPath(wallOutline(wall, doc)))].filter((path) => path.length > 2).map(oriented), ClipperLib.PolyType.ptClip, true)
  const kept: Path[] = []
  clipper.Execute(ClipperLib.ClipType.ctIntersection, kept, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero)
  const union = new ClipperLib.Clipper()
  union.AddPaths(kept, ClipperLib.PolyType.ptSubject, true)
  const whole: Path[] = []
  union.Execute(ClipperLib.ClipType.ctUnion, whole, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero)
  const outer = whole.filter((path) => ClipperLib.Clipper.Orientation(path)).sort((x, y) => Math.abs(ClipperLib.Clipper.Area(y)) - Math.abs(ClipperLib.Clipper.Area(x)))[0]
  if (!outer) return null
  const clean = ClipperLib.Clipper.CleanPolygon(outer, 0.5 * SCALE)
  return clean.length >= 3 ? fromPath(clean) : null
}

/** The space found at each point asked of, by the spaces it was found among (`roomAt`). */
const spacesAt = new WeakMap<Region[], Map<string, Region | null>>()
/** At most so many points kept for one list of spaces: a pointer moved over a plan asks of a new one each time. */
const SPACES_AT_KEPT = 20_000

/** The box round each space's outline, worked out once: most spaces of a plan are far from a point, and a box says so at once. */
const boxes = new WeakMap<Region, { minX: number; maxX: number; minY: number; maxY: number }>()
const boxOf = (region: Region) => {
  let box = boxes.get(region)
  if (!box) {
    box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }
    for (const q of region.outline) {
      if (q.x < box.minX) box.minX = q.x
      if (q.x > box.maxX) box.maxX = q.x
      if (q.y < box.minY) box.minY = q.y
      if (q.y > box.maxY) box.maxY = q.y
    }
    boxes.set(region, box)
  }
  return box
}

/** How near the edge of its space a room's point is on it, in mm: its name and area would be drawn across a wall or a divider. */
const EDGE = 100

const nearEdge = (p: Vec2, region: Region) => [region.outline, ...region.holes].some((ring) => ring.some((q, i) => distToSegment(p, q, ring[(i + 1) % ring.length]) < EDGE))

/** Spaces smaller than this, in square millimetres (a shaft, the gap between two walls), get no room of themselves. */
export const LEAST_ROOM = 1_000_000

function inRegion(p: Vec2, region: Region): boolean {
  const box = boxOf(region)
  if (p.x < box.minX || p.x > box.maxX || p.y < box.minY || p.y > box.maxY) return false
  return pointInPolygon(p, region.outline) && !region.holes.some((hole) => pointInPolygon(p, hole))
}

/** Points a grid of so many per side looks among for the middle of a space. */
const SEARCH = 24

/**
 * A point well inside a space, where its name and area are written: of a grid over it, the point
 * inside farthest from its outline and its holes (the middle of a rectangle, the wider arm of an L).
 */
export function middleOf(region: Region): Vec2 {
  // Worked out from the space's shape alone, which an edit nearly always leaves as it was: kept by
  // that shape, as a step of a drag finds again every space of the plan (the ground round a building
  // holes and all), and grid points times edges took a fifth of a step on a plan of a hundred flats.
  const key = [region.outline, ...region.holes].map((ring) => ring.map((p) => `${p.x},${p.y}`).join(' ')).join('|')
  const known = middles.get(key)
  if (known) return { ...known }
  const found = middleFound(region)
  if (middles.size >= MIDDLES_KEPT) middles.delete(middles.keys().next().value!)
  middles.set(key, found)
  return { ...found }
}

/** The middles of spaces worked out, by their shape (`middleOf`); the oldest let go past `MIDDLES_KEPT`. */
const middles = new Map<string, Vec2>()
const MIDDLES_KEPT = 4096

function middleFound(region: Region): Vec2 {
  const edges = [region.outline, ...region.holes].flatMap((ring) => ring.map((p, i) => [p, ring[(i + 1) % ring.length]] as const))
  const xs = region.outline.map((p) => p.x)
  const ys = region.outline.map((p) => p.y)
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const found: { p: Vec2; clear: number }[] = []
  for (let i = 0; i <= SEARCH; i++) {
    for (let j = 0; j <= SEARCH; j++) {
      const p = { x: minX + ((maxX - minX) * i) / SEARCH, y: minY + ((maxY - minY) * j) / SEARCH }
      if (inRegion(p, region)) found.push({ p, clear: Math.min(...edges.map(([a, b]) => distToSegment(p, a, b))) })
    }
  }
  if (found.length === 0) return { x: Math.round(region.outline[0].x), y: Math.round(region.outline[0].y) }
  // Of the points nearly as far from every side as the farthest, the one nearest the middle of the box:
  // in a rectangle, its middle, not the first point of the line across it that is as far from its long sides.
  const most = Math.max(...found.map((f) => f.clear))
  const middle = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }
  const best = found.filter((f) => f.clear >= most * 0.95).reduce((a, b) => (Math.hypot(b.p.x - middle.x, b.p.y - middle.y) < Math.hypot(a.p.x - middle.x, a.p.y - middle.y) ? b : a)).p
  return { x: Math.round(best.x), y: Math.round(best.y) }
}

const roomsIn = (doc: Document, parentId: string): NodeOf<'room'>[] => {
  const root = rootOf(doc, parentId)
  return root ? leavesOf(doc, root.id).filter((n): n is NodeOf<'room'> => n.type === 'room') : []
}

/** How far apart, in mm, the points looked at along the edge of a space are, to find what bounds it. */
const SAMPLE = 250
/** At most so many points looked at along one edge of a space. */
const SAMPLES_PER_EDGE = 200

/**
 * The walls and dividers that bound a space of the plan of `parentId` (`roomRegions`), round its
 * outline and its holes (a column standing in it, the walls of a room inside it): those within
 * `GAP` of its edge, looked at every `SAMPLE` mm along it, in the order of the drawing.
 */
export function spaceBounds(doc: Document, parentId: string, region: Region): Node[] {
  return span('rooms: what bounds a space', () => {
    const index = wallIndex(doc, parentId)
    const dividers = drawnWith(doc, parentId).filter((n): n is NodeOf<'divider'> => n.type === 'divider')
    const lines = dividers.map((divider) => [divider, dividerLine(divider)] as const)
    const found = new Set<Node>()
    for (const ring of [region.outline, ...region.holes]) {
      for (let i = 0; i < ring.length; i++) {
        const [a, b] = [ring[i], ring[(i + 1) % ring.length]]
        const steps = Math.min(SAMPLES_PER_EDGE, Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / SAMPLE)))
        for (let k = 0; k < steps; k++) {
          const t = (k + 0.5) / steps
          const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
          for (const wall of wallsOver(index, p, GAP)) if (distToBody(p, wall) < GAP) found.add(wall)
          for (const [divider, line] of lines) if (line.some((q, j) => j > 0 && distToSegment(p, line[j - 1], q) < GAP)) found.add(divider)
        }
      }
    }
    return [...found]
  })
}

/** The walls and dividers round a room's space (`spaceBounds`), in the order of the drawing; none when its walls do not close. */
export function roomBounds(doc: Document, room: NodeOf<'room'>): Node[] {
  const region = room.parent ? roomAt(doc, room.parent, room) : null
  return region && room.parent ? spaceBounds(doc, room.parent, region) : []
}

/**
 * The rooms that go with nodes moved by `d` (`moved`, groups taken apart): a room not moved itself
 * whose space is bounded only by walls and dividers that are (`spaceBounds`), so that the space
 * goes whole and its name goes with it rather than being left behind in no space. A room whose
 * space is bounded by anything else as well (a wall that stays, one stretched to follow, a column
 * standing in it) stays where it is: its space changes shape rather than moving. `doc` is the
 * drawing before the move.
 */
export function roomFollowOps(doc: Document, moved: Node[], d: Vec2): Op[] {
  if (Math.hypot(d.x, d.y) < 1e-9) return []
  const going = new Set(moved.map((n) => n.id))
  const bounding = moved.filter((n): n is NodeOf<'wall'> | NodeOf<'divider'> => (n.type === 'wall' && !isRailing(n)) || n.type === 'divider')
  if (bounding.length === 0) return []
  return span('rooms follow', () => {
    const ops: Op[] = []
    const roots = new Map<string, string>()
    for (const node of bounding) {
      const root = rootOf(doc, node.parent)
      if (root && node.parent && !roots.has(root.id)) roots.set(root.id, node.parent)
    }
    // The boxes of what moves, grown by the gap taken as touching: a space none of them reaches is not looked at.
    const boxes = bounding.map((n) => {
      const pad = (n.type === 'wall' ? n.thickness + Math.abs(n.bulge ?? 0) : 0) + GAP
      const box = boundsOfPoints(n.type === 'divider' ? dividerLine(n) : [n.a, n.b])!
      return { x0: box.minX - pad, x1: box.maxX + pad, y0: box.minY - pad, y1: box.maxY + pad }
    })
    for (const parentId of roots.values()) {
      for (const room of roomsIn(doc, parentId)) {
        if (going.has(room.id)) continue
        const region = roomAt(doc, room.parent, room)
        if (!region) continue
        const xs = region.outline.map((p) => p.x)
        const ys = region.outline.map((p) => p.y)
        const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
        if (!boxes.some((b) => b.x0 <= x1 && b.x1 >= x0 && b.y0 <= y1 && b.y1 >= y0)) continue
        const bounds = spaceBounds(doc, parentId, region)
        if (bounds.length > 0 && bounds.every((n) => going.has(n.id))) ops.push({ op: 'update_node', id: room.id, patch: { x: room.x + d.x, y: room.y + d.y } })
      }
    }
    return ops
  })
}

/** Whether an edit made by `ops` touched what bounds spaces: walls and dividers. */
function reshapesSpaces(before: Document, after: Document, ops: Op[]): boolean {
  const bounding = (node: Node | undefined) => (node?.type === 'wall' && !isRailing(node)) || node?.type === 'divider'
  return ops.some((op) => {
    if (op.op === 'add_node') return bounding(op.node as Node)
    const id = 'id' in op && typeof op.id === 'string' ? op.id : null
    return id !== null && (bounding(before.nodes[id]) || bounding(after.nodes[id]))
  })
}

/**
 * What follows for rooms from an edit (`ops`, from `before` to `after`) on the plan of `parentId`,
 * when rooms are put in by themselves:
 * - `moved`: a room the edit covered (its point now on a wall or a divider, in no space, or within
 *   `EDGE` of the edge of its space, where it was clear of it before) goes to the middle
 *   (`middleOf`) of the largest space without another room that its space now holds; so does a
 *   room the edit carried into the space of another, when it had its space to itself before (a
 *   divider dragged past its name), so that its name stays on its side;
 * - `spots`: a room goes in each space of at least `LEAST_ROOM` that holds none and that the edit
 *   closed (no space was there before), or split off a space whose room is now in another one (a
 *   wall or a divider drawn across a room).
 * A space left without a room otherwise (its room deleted) stays so. Nothing when the edit touched
 * no wall or divider.
 */
export function roomsAfterEdit(before: Document, after: Document, parentId: string, ops: Op[]): { moved: { id: string; x: number; y: number }[]; spots: Vec2[] } {
  if (!reshapesSpaces(before, after, ops)) return { moved: [], spots: [] }
  return span('rooms put in by themselves', () => roomsFollowing(before, after, parentId))
}

function roomsFollowing(before: Document, after: Document, parentId: string): { moved: { id: string; x: number; y: number }[]; spots: Vec2[] } {
  const spaces = roomRegions(after, parentId).filter((region) => region.area >= LEAST_ROOM)
  // The middle of a space is found only for the spaces looked at, at most once each.
  const found = new Map<Region, Vec2>()
  const middles = { get: (region: Region) => found.get(region) ?? found.set(region, middleOf(region)).get(region) }
  // A point is a space's when that is the smallest space it is in: a space with another inside it is not that one's.
  const spaceOf = (p: Vec2) => roomAt(after, parentId, p)
  const rooms = roomsIn(after, parentId)
  const at = new Map(rooms.map((room) => [room.id, { x: room.x, y: room.y } as Vec2]))
  // The space each room is in, looked up once, and again for a room moved.
  const inside = new Map(rooms.map((room) => [room.id, spaceOf(room)]))
  // How many rooms each space holds, kept with `inside`: asking each room's space of every room went through the plan once a room.
  const held = new Map<Region | null, number>()
  for (const space of inside.values()) held.set(space, (held.get(space) ?? 0) + 1)
  const roomed = (region: Region) => (held.get(region) ?? 0) > 0

  const roomsBefore = roomsIn(before, parentId)
  const moved: { id: string; x: number; y: number }[] = []
  for (const room of rooms) {
    const now = inside.get(room.id) ?? null
    const then = (before.nodes[room.id] as NodeOf<'room'> | undefined) ?? room
    const was = roomAt(before, parentId, then)
    const others = (region: Region) => (held.get(region) ?? 0) - (inside.get(room.id) === region ? 1 : 0) > 0
    // A room the edit carried into the space of another (a divider dragged past its name), when it
    // had its space to itself, goes back to what is left of its own: its name keeps its side.
    const crowded = !!now && !!was && others(now) && !roomsBefore.some((other) => other.id !== room.id && inRegion(other, was))
    if (!was || (now && !crowded && (!nearEdge(room, now) || nearEdge(then, was)))) continue
    const free = spaces.filter((region) => inRegion(middles.get(region)!, was) && spaceOf(middles.get(region)!) === region && !others(region))
    if (free.length === 0) continue
    const largest = free.reduce((a, b) => (b.area > a.area ? b : a))
    const p = middles.get(largest)!
    at.set(room.id, p)
    const left = inside.get(room.id) ?? null
    held.set(left, (held.get(left) ?? 1) - 1)
    held.set(largest, (held.get(largest) ?? 0) + 1)
    inside.set(room.id, largest)
    moved.push({ id: room.id, x: p.x, y: p.y })
  }

  const spots: Vec2[] = []
  for (const region of spaces) {
    // A space that holds a room is done with before its middle is looked for.
    if (roomed(region)) continue
    const p = middles.get(region)!
    if (spaceOf(p) !== region) continue
    const was = roomAt(before, parentId, p)
    const split = was && roomsBefore.some((room) => inRegion(room, was) && inside.has(room.id) && inside.get(room.id) !== null)
    if (!was || split) spots.push(p)
  }
  return { moved, spots }
}
