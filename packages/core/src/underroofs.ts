import { applyTransform, boundsOfPoints, boundsTouch, norm, pointInPolygon, sub, type Bounds, type Transform, type Vec2 } from './geometry'
import type { Solid } from './massing'
import type { BuildEnv } from './registry'
import { cutOut, keptIn, type Piece } from './rooms'

/*
 * Under a roof (#91, #93; ARCHITECTURE, "Roofs"). In 3D a roof is a shell over its slopes, each a
 * slab whose underside slopes (`roof.ts`), and the space under it is open: the walls under it stop
 * at its underside, following its slope, and those as high as its eaves or higher (the walls it
 * stands on, the gable ends, the partitions of an attic) rise to it, so that a gable end is closed
 * up to the ridge and the windows in it show. A ceiling under it is its slopes, up to the ridge;
 * a room with a false ceiling (`ceilingKind` 'lowered') keeps it flat at its height wherever the
 * roof is higher, and follows the slope where it is lower (the owner's choices). The roofs of the
 * plan raised are those taken (`massing`). Worked out each time the plan is raised, never stored.
 */

/** A plane over the plan: how high it is over (x, y) is a x + b y + c. */
export interface Plane {
  a: number
  b: number
  c: number
}

export const heightOn = (plane: Plane, p: Vec2): number => plane.a * p.x + plane.b * p.y + plane.c

/** The plane through `heights` over `points`, from three of them far apart; level at the lowest when they are all in a line. */
export function planeThrough(points: Vec2[], heights: number[]): Plane {
  const low = Math.min(...heights)
  if (points.length < 3 || heights.every((h) => Math.abs(h - heights[0]) < 1e-9)) return { a: 0, b: 0, c: points.length ? low : 0 }
  const p0 = points[0]
  // The furthest from the first, then the furthest from the line between them.
  let j = 0
  for (let i = 1; i < points.length; i++) if (Math.hypot(points[i].x - p0.x, points[i].y - p0.y) > Math.hypot(points[j].x - p0.x, points[j].y - p0.y)) j = i
  const cross = (i: number) => (points[j].x - p0.x) * (points[i].y - p0.y) - (points[j].y - p0.y) * (points[i].x - p0.x)
  let k = -1
  for (let i = 1; i < points.length; i++) if (i !== j && (k < 0 || Math.abs(cross(i)) > Math.abs(cross(k)))) k = i
  const det = k < 0 ? 0 : cross(k)
  if (Math.abs(det) < 1e-6) return { a: 0, b: 0, c: low }
  const [dxj, dyj, dhj] = [points[j].x - p0.x, points[j].y - p0.y, heights[j] - heights[0]]
  const [dxk, dyk, dhk] = [points[k].x - p0.x, points[k].y - p0.y, heights[k] - heights[0]]
  const a = (dhj * dyk - dyj * dhk) / det
  const b = (dxj * dhk - dhj * dxk) / det
  return { a, b, c: heights[0] - a * p0.x - b * p0.y }
}

/** The planes of a solid's underside and of its top (`Solid.bottoms`, `tops`), kept with it. */
const planes = new WeakMap<Solid, { bottom: Plane; top: Plane }>()
export function slopeOf(solid: Solid): { bottom: Plane; top: Plane } {
  let known = planes.get(solid)
  if (!known) {
    const points = [solid.outline, ...(solid.holes ?? [])].flat()
    const level = (z: number): Plane => ({ a: 0, b: 0, c: z })
    known = {
      bottom: solid.bottoms?.length === points.length ? planeThrough(points, solid.bottoms) : level(solid.bottom),
      top: solid.tops?.length === points.length ? planeThrough(points, solid.tops) : level(solid.top),
    }
    planes.set(solid, known)
  }
  return known
}

/** A slope of a roof on the plan: where it is (convex), its underside, and how high its roof's eaves are. */
export interface RoofFace {
  outline: Vec2[]
  box: Bounds
  under: Plane
  /** Its top: over `under` by the roof's thickness, measured upright. */
  top: Plane
  /** The lowest of its roof's underside: a wall as high or higher rises to the roof. */
  eaves: number
}

/** The slopes of roofs from their solids, each slope the same object while its solid is. */
const facesOf = new WeakMap<Solid, RoofFace>()
export function roofFaces(roofSolids: Solid[]): RoofFace[] {
  const eaves = new Map<string, number>()
  for (const solid of roofSolids) eaves.set(solid.node, Math.min(eaves.get(solid.node) ?? Infinity, solid.bottom))
  const faces: RoofFace[] = []
  for (const solid of roofSolids) {
    if (solid.outline.length < 3 || solid.holes?.length) continue
    let face = facesOf.get(solid)
    if (!face || face.eaves !== eaves.get(solid.node)) {
      const { bottom: under, top } = slopeOf(solid)
      face = { outline: solid.outline, box: boundsOfPoints(solid.outline)!, under, top, eaves: eaves.get(solid.node)! }
      facesOf.set(solid, face)
    }
    faces.push(face)
  }
  return faces
}

/** Below this, in mm, a piece is a sliver left by cutting, and dropped; and a stretch of wall over its underside. */
const SLIVER = 1

/** What of a convex `ring` is where `f` is 0 or more, `f` linear over the plan. */
function halfOf(ring: Vec2[], f: (p: Vec2) => number): Vec2[] {
  const out: Vec2[] = []
  for (let i = 0; i < ring.length; i++) {
    const [p, q] = [ring[i], ring[(i + 1) % ring.length]]
    const [fp, fq] = [f(p), f(q)]
    if (fp >= 0) out.push(p)
    if (fp >= 0 !== fq >= 0) {
      const t = fp / (fp - fq)
      out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t })
    }
  }
  return out
}

/** A slope cut into bands by the heights its underside passes (`levels`): where it is under the first, between each two, over the last. */
function bands(face: RoofFace, levels: number[]): Vec2[][] {
  const sorted = [...new Set(levels)].sort((a, b) => a - b)
  const cuts = [-Infinity, ...sorted, Infinity]
  const out: Vec2[][] = []
  for (let i = 0; i + 1 < cuts.length; i++) {
    let ring = face.outline
    if (cuts[i] > -Infinity) ring = halfOf(ring, (p) => heightOn(face.under, p) - cuts[i])
    if (cuts[i + 1] < Infinity) ring = halfOf(ring, (p) => cuts[i + 1] - heightOn(face.under, p))
    if (ring.length >= 3 && !thin(ring)) out.push(ring)
  }
  return out
}

const area = (ring: Vec2[]) => Math.abs(ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0)) / 2
const perimeter = (ring: Vec2[]) => ring.reduce((sum, p, i) => sum + Math.hypot(ring[(i + 1) % ring.length].x - p.x, ring[(i + 1) % ring.length].y - p.y), 0)
/** Narrower than `SLIVER` across: what is left along an edge cut where it nearly ran. */
const thin = (ring: Vec2[]) => (4 * area(ring)) / Math.max(1e-9, perimeter(ring)) < SLIVER

/** Whether `p` is inside the convex `ring`, or on its edge. */
function inConvex(ring: Vec2[], p: Vec2): boolean {
  let sign = 0
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]]
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length < 1e-9) continue
    const side = ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / length
    if (Math.abs(side) < 0.01) continue
    if (sign === 0) sign = Math.sign(side)
    else if (Math.sign(side) !== sign) return false
  }
  return true
}

/**
 * `piece` cut where the slopes over it are, each part with its slope, and where no roof is: each
 * slope cut again by the heights `levels` gives for it, so that over a part its underside is all
 * under, between or over each two of them. A part under two roofs (where those of an L meet) is
 * given once for each.
 */
function underFaces(piece: Piece, faces: RoofFace[], levels: (face: RoofFace) => number[], open: Vec2[][] = []): { piece: Piece; face: RoofFace | null }[] {
  const box = boundsOfPoints(piece.outline)
  const over = box ? faces.filter((face) => boundsTouch(face.box, box)) : []
  if (over.length === 0) return [{ piece, face: null }]
  // Where a roof opening takes the roofs away (`RoofCut.open`), as where no roof is.
  const away = box ? open.filter((cut) => cut.length >= 3 && boundsTouch(boundsOfPoints(cut)!, box)) : []
  const parts: { piece: Piece; face: RoofFace | null }[] = []
  for (const face of over)
    for (const cell of bands(face, levels(face))) {
      // Wholly in it, as most walls are in one slope: the same piece.
      if (away.length === 0 && piece.holes.length === 0 && piece.outline.every((p) => inConvex(cell, p))) parts.push({ piece, face })
      else for (const part of cutOut(keptIn([piece], cell), away)) if (!thin(part.outline)) parts.push({ piece: part, face })
    }
  for (const part of cutOut([piece], over.map((face) => face.outline))) if (!thin(part.outline)) parts.push({ piece: part, face: null })
  // What of it is under a slope and in an opening, once: each opening but where those before it are, each slope but where those before it are.
  away.forEach((cut, i) => {
    const inCut = cutOut(keptIn([piece], cut), away.slice(0, i))
    over.forEach((face, j) => {
      for (const part of cutOut(keptIn(inCut, face.outline), over.slice(0, j).map((one) => one.outline))) if (!thin(part.outline)) parts.push({ piece: part, face: null })
    })
  })
  return parts
}

/** A wall's solid no higher than its wall: under a door or a window set higher (`wallSolids`), where no roof raises it. */
export const stopped = (solid: Solid, height: number): Solid => (solid.top > height ? { ...solid, top: height } : solid)

const pointsOf = (piece: Piece) => [piece.outline, ...piece.holes].flat()
const shaped = (solid: Solid, piece: Piece): Solid => {
  if (piece.outline === solid.outline) return solid
  // Cut, it no longer narrows point for point as it rises.
  const { holes: _, upper: __, ...rest } = solid
  return { ...rest, outline: piece.outline, ...(piece.holes.length > 0 ? { holes: piece.holes } : {}) }
}

/**
 * A wall's solid under roofs (`massing`), `height` being its wall's: where a roof is over it,
 * stopped at its underside where that is lower, and risen to it when the wall is as high as the
 * roof's eaves or higher and the solid goes up to the wall's top (not under a door or a window, as
 * high as its sill, which comes up to the sill even above the wall's top). Where no roof is over
 * it, no higher than its wall; with no roof over it at all, the very same. What is left under the
 * underside of a stretch over a door or a window (`bottom`) is dropped. A door's or a window's
 * own solids are cut so, given a `height` of `Infinity`: they never rise.
 */
export function wallUnderRoofs(solid: Solid, faces: RoofFace[], height: number, open: Vec2[][] = []): Solid[] {
  const reaches = Math.abs(solid.top - height) < 0.5
  const tall = (face: RoofFace) => height >= face.eaves - SLIVER
  const rises = (face: RoofFace) => reaches && tall(face)
  // How high it goes where the roof is higher: the wall's top, or the sill over it in a wall that rises.
  const cap = (face: RoofFace) => (tall(face) ? solid.top : Math.min(solid.top, height))
  const parts = underFaces({ outline: solid.outline, holes: solid.holes ?? [] }, faces, (face) => (rises(face) ? [solid.bottom] : [solid.bottom, cap(face)]), open)
  if (parts.length === 1 && parts[0].face === null && parts[0].piece.outline === solid.outline) return [stopped(solid, height)]
  const out: Solid[] = []
  for (const { piece, face } of parts) {
    if (!face) {
      out.push(stopped(shaped(solid, piece), height))
      continue
    }
    const tops = pointsOf(piece).map((p) => (rises(face) ? heightOn(face.under, p) : Math.min(cap(face), heightOn(face.under, p))))
    const top = Math.max(...tops)
    if (top <= solid.bottom + SLIVER) continue
    const { tops: _, ...level } = shaped(solid, piece)
    out.push(tops.every((t) => Math.abs(t - top) < 0.01) ? { ...level, top } : { ...level, top, tops })
  }
  return out
}

/**
 * The ceiling over `piece` under roofs (`massing`): at `height` where no roof is over it, else their
 * slopes, but flat at its `height` where the roof is higher when it is `lowered` (a false ceiling).
 * `thickness` thick. Where a roof opening takes the roofs away (`open`), as where no roof is; where a
 * roof window goes through the roof (`lined`), the slopes are cut too, and the light comes in.
 */
export function ceilingUnderRoofs(piece: Piece, faces: RoofFace[], height: number, lowered: boolean, thickness: number, open: Vec2[][] = [], lined: Vec2[][] = []): Pick<Solid, 'outline' | 'holes' | 'bottom' | 'top' | 'bottoms' | 'tops'>[] {
  const out: Pick<Solid, 'outline' | 'holes' | 'bottom' | 'top' | 'bottoms' | 'tops'>[] = []
  for (const { piece: whole, face } of underFaces(piece, faces, () => (lowered ? [height + thickness] : []), open)) {
    const flat = (part: Piece) => out.push({ outline: part.outline, ...(part.holes.length > 0 ? { holes: part.holes } : {}), bottom: height, top: height + thickness })
    if (!face || (lowered && Math.min(...pointsOf(whole).map((p) => heightOn(face.under, p))) >= height + thickness - 0.01)) {
      flat(whole)
      continue
    }
    for (const part of lined.length > 0 ? cutOut([whole], lined) : [whole]) {
      if (thin(part.outline)) continue
      const under = pointsOf(part).map((p) => heightOn(face.under, p))
      const bottoms = under.map((z) => z - thickness)
      out.push({ outline: part.outline, ...(part.holes.length > 0 ? { holes: part.holes } : {}), bottom: Math.min(...bottoms), top: Math.max(...under), bottoms, tops: under })
    }
  }
  return out
}

/** The slope of a roof over `p`, the one whose underside is highest there when two roofs overlap; null where no roof is. */
export function faceAt(faces: RoofFace[], p: Vec2): RoofFace | null {
  let best: RoofFace | null = null
  for (const face of faces) {
    if (p.x < face.box.minX - 0.01 || p.x > face.box.maxX + 0.01 || p.y < face.box.minY - 0.01 || p.y > face.box.maxY + 0.01) continue
    if (!inConvex(face.outline, p) && !pointInPolygon(p, face.outline)) continue
    if (!best || heightOn(face.under, p) > heightOn(best.under, p)) best = face
  }
  return best
}

/** Which way is down a slope on the plan, a length of 1; null on a level one. */
export function downSlope(face: Pick<RoofFace, 'under'>): Vec2 | null {
  const steep = Math.hypot(face.under.a, face.under.b)
  return steep < 1e-9 ? null : { x: -face.under.a / steep, y: -face.under.b / steep }
}

/** What an object set in a roof is told of the slope it is in (`BuildEnv`): how steep it is along the object's own Y, and how thick the roof is at its insertion point. */
export function slopeEnv(face: Pick<RoofFace, 'under' | 'top'>, node: Transform): BuildEnv {
  const origin = applyTransform({ x: 0, y: 0 }, node)
  const ownY = norm(sub(applyTransform({ x: 0, y: 1 }, node), origin))
  const along = face.under.a * ownY.x + face.under.b * ownY.y
  const pitch = (Math.atan(Math.abs(along)) * 180) / Math.PI
  return { pitch, roofThickness: Math.max(0, heightOn(face.top, origin) - heightOn(face.under, origin)) }
}
