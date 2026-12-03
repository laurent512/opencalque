import ClipperLib from 'clipper-lib'
import type { Vec2 } from './geometry'
import { span } from './perf'
import type { Primitive } from './primitives'

/*
 * The area a click is in among what is drawn, as CAD programs hatch by a point picked inside (the
 * Fill area tool): the space the lines, shapes, walls and objects around it leave closed, with what
 * stands inside it (an island: a window in a façade, a table in a room) left out. Each line is
 * thickened by `gap` on either side and all of them are made one (`areaFinder`), so that ends
 * coming within twice `gap` of each other close it; the space round the point is then grown back
 * by `gap`, to the lines themselves, and its islands shrunk by as much.
 *
 * A shape of the drawing has no holes: an area with islands is given as one ring that goes into
 * each island and back along the same edge (`bridged`), which fills as a ring with holes would.
 */

/** Clipper works in whole numbers: hundredths of a millimetre. */
const SCALE = 100
/** How many points of what is drawn are looked at, at most: a DXF imported can hold millions. */
export const MOST_FILL_POINTS = 200_000
/** How many sides an ellipse is taken as. */
const ELLIPSE_SIDES = 64

type IntPoint = { X: number; Y: number }
type IntPath = IntPoint[]

/** An area found: its outline, islands bridged in (`bridged`), and how large it is in mm², islands left out. */
export interface FoundArea {
  points: Vec2[]
  area: number
}

/**
 * Where the area round a point is, among what was given to `areaFinder`: null on a line or outside
 * everything; 'further' when asked to be `quick` and it would take looking further than is quick.
 */
export type AreaFinder = (p: Vec2, quick?: boolean) => FoundArea | 'further' | null

const toInt = (p: Vec2): IntPoint => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) })
const toMm = (p: IntPoint): Vec2 => ({ x: p.X / SCALE, y: p.Y / SCALE })

/** The points of an ellipse, turned by its rotation in degrees. */
function ellipsePoints(cx: number, cy: number, rx: number, ry: number, rotation = 0): Vec2[] {
  const turn = (rotation * Math.PI) / 180
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  return Array.from({ length: ELLIPSE_SIDES }, (_, i) => {
    const a = (i / ELLIPSE_SIDES) * 2 * Math.PI
    const [x, y] = [rx * Math.cos(a), ry * Math.sin(a)]
    return { x: cx + x * c - y * s, y: cy + x * s + y * c }
  })
}

/** What of a primitive bounds an area: its line, open or closed. Words, hatches, papers, floors and what is drawn only on the screen do not. */
function boundary(p: Primitive): { points: Vec2[]; closed: boolean } | null {
  if (p.screen || p.texture || p.backdrop) return null
  if (p.kind === 'path') return p.points.length >= 2 && !p.endless ? { points: p.points, closed: !!p.closed && p.points.length >= 3 } : null
  if (p.kind === 'ellipse') return p.rx > 0 && p.ry > 0 ? { points: ellipsePoints(p.cx, p.cy, p.rx, p.ry, p.rotation), closed: true } : null
  return null
}

/** A line that bounds areas, with its box. */
interface Bound {
  path: IntPath
  closed: boolean
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/**
 * How many points the lines of a window may hold for the area to be looked for in it while the
 * pointer only moves (`quick`): making them one takes about a second for every 20 000 on a laptop.
 */
export const QUICK_FILL_POINTS = 8000
/** How many windows' lines are kept made one, at most. */
const KEPT_WINDOWS = 32

/**
 * Prepares the areas that what `prims` draws leaves closed, lines closer than twice `gap` (mm)
 * taken as meeting, for finding the one round a point, as often as asked. Making thousands of
 * lines one is slow, and an area needs only those round it: it is looked for in a window round the
 * point, `reach` mm (a cell of a grid) every way at least, with the lines that come into it, and
 * found there when it lies all inside it; else in a window four times larger, and so on until one
 * holds every line. Each window's lines, made one, are kept for the next point in it. Asked to be
 * `quick` (the pointer moving over the drawing), it looks no further than a window of
 * `QUICK_FILL_POINTS`, and says 'further' when the area was not found by then.
 */
export function areaFinder(prims: readonly Primitive[], gap: number, reach = 5000): AreaFinder {
  const r = Math.max(0.01, gap) * SCALE
  const bounds: Bound[] = []
  let points = 0
  for (const prim of prims) {
    const line = boundary(prim)
    if (!line) continue
    points += line.points.length
    if (points > MOST_FILL_POINTS) break
    const path = line.points.map(toInt)
    const xs = path.map((q) => q.X)
    const ys = path.map((q) => q.Y)
    bounds.push({ path, closed: line.closed, minX: Math.min(...xs) - r, minY: Math.min(...ys) - r, maxX: Math.max(...xs) + r, maxY: Math.max(...ys) + r })
  }
  const all = bounds.reduce((box, b) => ({ minX: Math.min(box.minX, b.minX), minY: Math.min(box.minY, b.minY), maxX: Math.max(box.maxX, b.maxX), maxY: Math.max(box.maxY, b.maxY) }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity })
  const windows = new Map<string, ClipperLib.PolyTree>()
  /** The lines of a window made one, each thickened by `gap` every way. */
  const united = (key: string, lines: Bound[]) => {
    let tree = windows.get(key)
    if (tree) return tree
    tree = span('fill area: lines', () => {
      const offset = new ClipperLib.ClipperOffset(2, 0.25 * SCALE)
      for (const line of lines) offset.AddPath(line.path, ClipperLib.JoinType.jtMiter, line.closed ? ClipperLib.EndType.etClosedLine : ClipperLib.EndType.etOpenSquare)
      const out = new ClipperLib.PolyTree()
      offset.Execute(out, r)
      return out
    })
    if (windows.size >= KEPT_WINDOWS) windows.delete(windows.keys().next().value!)
    windows.set(key, tree)
    return tree
  }
  const inside = (node: ClipperLib.PolyNode, p: IntPoint) => ClipperLib.Clipper.PointInPolygon(p, node.Contour()) === 1
  /** The space without lines round `p`, among the lines `outers` and what they hold: a hole of one of them, 'line' on one, null outside all. */
  const locate = (outers: ClipperLib.PolyNode[], p: IntPoint): ClipperLib.PolyNode | 'line' | null => {
    for (const outer of outers) {
      if (!inside(outer, p)) continue
      for (const hole of outer.Childs()) {
        if (!inside(hole, p)) continue
        const deeper = locate(hole.Childs(), p)
        return deeper === null ? hole : deeper
      }
      return 'line'
    }
    return null
  }
  return (at, quick = false) =>
    span('fill area', () => {
      const p = toInt(at)
      if (bounds.length === 0 || p.X < all.minX || p.X > all.maxX || p.Y < all.minY || p.Y > all.maxY) return null
      for (let level = 0; level < 24; level++) {
        // A window of three cells by three, the point in the middle one.
        const cell = Math.max(1, reach * SCALE * 4 ** level)
        const [ix, iy] = [Math.floor(p.X / cell), Math.floor(p.Y / cell)]
        const w = { minX: (ix - 1) * cell, minY: (iy - 1) * cell, maxX: (ix + 2) * cell, maxY: (iy + 2) * cell }
        const whole = w.minX <= all.minX && w.minY <= all.minY && w.maxX >= all.maxX && w.maxY >= all.maxY
        const lines = whole ? bounds : bounds.filter((b) => b.maxX >= w.minX && b.minX <= w.maxX && b.maxY >= w.minY && b.minY <= w.maxY)
        if (quick && level > 0 && lines.reduce((n, b) => n + b.path.length, 0) > QUICK_FILL_POINTS) return 'further'
        const hole = locate(united(whole ? 'all' : `${level}:${ix}:${iy}`, lines).Childs(), p)
        if (hole === 'line') return null
        if (hole !== null) {
          const ring = hole.Contour()
          const fits = ring.every((q) => q.X > w.minX && q.X < w.maxX && q.Y > w.minY && q.Y < w.maxY)
          // All inside the window: lines beyond it cannot cut it.
          if (fits || whole) return found(hole, p)
        } else if (whole) return null
      }
      return null
    })
  /** The space round `p`, `hole`, grown back to the lines, less its islands shrunk back to theirs. */
  function found(hole: ClipperLib.PolyNode, p: IntPoint): FoundArea | null {
    const space = hole.Contour().slice()
    if (!ClipperLib.Clipper.Orientation(space)) space.reverse()
    const grow = new ClipperLib.ClipperOffset(2, 0.25 * SCALE)
    grow.AddPath(space, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon)
    const grown: IntPath[] = []
    grow.Execute(grown, r)
    const shrink = new ClipperLib.ClipperOffset(2, 0.25 * SCALE)
    for (const island of hole.Childs()) {
      const ring = island.Contour().slice()
      if (!ClipperLib.Clipper.Orientation(ring)) ring.reverse()
      shrink.AddPath(ring, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon)
    }
    const islands: IntPath[] = []
    shrink.Execute(islands, -r)
    const clipper = new ClipperLib.Clipper()
    clipper.AddPaths(grown, ClipperLib.PolyType.ptSubject, true)
    clipper.AddPaths(islands, ClipperLib.PolyType.ptClip, true)
    const result = new ClipperLib.PolyTree()
    clipper.Execute(ClipperLib.ClipType.ctDifference, result, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero)
    const outer = result.Childs().find((node) => inside(node, p)) ?? result.Childs()[0]
    if (!outer) return null
    const rings = [outer.Contour(), ...outer.Childs().map((child) => child.Contour())]
    const area = rings.reduce((total, ring, i) => total + (i === 0 ? 1 : -1) * Math.abs(ClipperLib.Clipper.Area(ring)), 0) / (SCALE * SCALE)
    return { points: bridged(rings[0].map(toMm), rings.slice(1).map((ring) => ring.map(toMm))), area }
  }
}

const signedArea = (ring: Vec2[]) => ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0) / 2

/**
 * One ring for an outline with holes: each hole joined to what is already the ring by a cut from
 * its leftmost point straight to the left, to the first edge it meets, the ring going in along the
 * cut, round the hole the other way, and back. Holes are taken from the leftmost, so that the cut
 * of each meets the outline or a hole joined before it, and crosses nothing.
 */
export function bridged(outer: Vec2[], holes: Vec2[][]): Vec2[] {
  let ring = outer.slice()
  const way = Math.sign(signedArea(ring))
  const leftmost = (hole: Vec2[]) => hole.reduce((best, p, i) => (p.x < hole[best].x || (p.x === hole[best].x && p.y < hole[best].y) ? i : best), 0)
  const ordered = holes.filter((hole) => hole.length >= 3).map((hole) => ({ hole, at: leftmost(hole) })).sort((a, b) => a.hole[a.at].x - b.hole[b.at].x)
  for (const { hole, at } of ordered) {
    // Round the hole the other way from the outline, so that it is left empty.
    const round = Math.sign(signedArea(hole)) === way ? hole.slice().reverse() : hole
    const start = Math.sign(signedArea(hole)) === way ? hole.length - 1 - at : at
    const m = round[start]
    let best = -Infinity
    let edge = -1
    for (let i = 0; i < ring.length; i++) {
      const [a, b] = [ring[i], ring[(i + 1) % ring.length]]
      if (a.y > m.y === b.y > m.y) continue
      const x = a.x + ((m.y - a.y) * (b.x - a.x)) / (b.y - a.y)
      if (x <= m.x && x > best) {
        best = x
        edge = i
      }
    }
    if (edge < 0) continue
    const cut = { x: best, y: m.y }
    const around = [...round.slice(start), ...round.slice(0, start), m]
    ring = [...ring.slice(0, edge + 1), cut, ...around, cut, ...ring.slice(edge + 1)]
  }
  return ring
}
