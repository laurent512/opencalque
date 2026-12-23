import { add, perp, scale, sub, type Vec2 } from '../geometry'
import type { Document } from '../schema'
import { courseOf, cross, middleAcross, railingStyle, wallSides, type Wall } from './course'
import { wallEndsOf } from './joints'

/*
 * Railings of glass and of posts: how each is made in all the views that draw it. It is a wall
 * marked `railing` and `railingStyle` (`railingStyle` in `course.ts`): its line, thickness and
 * height are a railing's, and what stands on that line is a glass panel between metal posts with
 * a handrail on top (`'glass'`), or a handrail over a lower rail on posts, with upright bars
 * between them (`'posts'`). The plan, an elevation and 3D each build from the sizes here, so that
 * they agree.
 */

/** The tint a railing of glass is drawn in, on the plan and in an elevation, as thin as glass is seen: what is behind it shows through. */
export const GLASS_RAILING_FILL = '#b9cfe099'
/** How the handrail and the posts of a glass railing are drawn: a dark metal. */
export const RAILING_METAL = '#5a636e'

/** How wide a post of a glass railing stands, in mm. */
export const RAILING_POST = 50
/** How high the handrail across the top of a glass railing is, in mm. */
export const RAILING_HANDRAIL = 60
/** How thick the glass panel is, in mm: centred in the railing's thickness. */
export const RAILING_GLASS = 12
/** The most a glass railing's posts stand apart, in mm: a metre at most, or more narrow the railing. */
export const RAILING_POST_GAP = 1000
/** The most posts a glass railing of any length is given: a railing typed with a length by mistake makes no more. */
export const MOST_RAILING_POSTS = 64
/** How far the glass stops above the floor and below the handrail, in mm. */
export const RAILING_GLASS_GAP = 100

/** How thick an upright bar of a railing of posts is, in mm. */
export const RAILING_BAR = 12
/** How far apart the upright bars of a railing of posts stand, about, in mm. */
export const RAILING_BAR_GAP = 100
/** The most upright bars a railing of posts is drawn with: past it, the spacing widens. */
export const MOST_RAILING_BARS = 240
/** The lower rail of a railing of posts: how high it starts above the floor, and how high it is, in mm. */
export const RAILING_BASE_GAP = 60
export const RAILING_BASE_RAIL = 40

/** Where the posts of a glass railing stand along it, in mm from its start: one at each end, and those between evenly spaced. */
export function railingPostSpots(length: number): number[] {
  if (!(length > 0)) return []
  const gaps = Math.max(1, Math.min(MOST_RAILING_POSTS - 1, Math.round(length / RAILING_POST_GAP)))
  return Array.from({ length: gaps + 1 }, (_, i) => (length * i) / gaps)
}

/** How a glass railing is made across its thickness, as distances each way from the middle of it: half the glass panel, and half the handrail over it. */
export function glassAcross(wall: Pick<Wall, 'thickness'>): { glass: number; rail: number } {
  const half = wall.thickness / 2
  return { glass: Math.min(half, RAILING_GLASS / 2), rail: Math.min(half, Math.max(RAILING_POST, wall.thickness * 0.6) / 2) }
}

/** The heights a glass railing of `height` is made of, from the floor up: where the glass starts, where it stops, and where the handrail starts. */
export function glassHeights(height: number): { glassBottom: number; glassTop: number; railBottom: number } {
  const rail = Math.min(RAILING_HANDRAIL, height * 0.5)
  const railBottom = height - rail
  const gap = Math.min(RAILING_GLASS_GAP, railBottom * 0.25)
  return { glassBottom: gap, glassTop: Math.max(gap, railBottom - gap), railBottom }
}

/** A rectangle from `from` to `to` along the middle of the wall's thickness, `half` each way across it, in the plan. */
export function railingStrip(wall: Pick<Wall, 'a' | 'b' | 'bulge' | 'thickness' | 'justify'>, half: number, from = 0, to?: number): Vec2[] {
  const course = courseOf(wall)
  const end = to ?? course.length
  const { left, right } = wallSides(wall)
  const across = (right - left) / 2
  return [course.offset(from, across - half), course.offset(end, across - half), course.offset(end, across + half), course.offset(from, across + half)]
}

/** The heights a railing of posts of `height` is made of, from the floor up: the lower rail's underside and top, the upright bars' bottom and top, and the handrail's underside. */
export function postsHeights(height: number): { baseBottom: number; baseTop: number; barBottom: number; barTop: number; railBottom: number } {
  const rail = Math.min(RAILING_HANDRAIL, height * 0.5)
  const railBottom = height - rail
  const baseTop = Math.max(0, Math.min(railBottom * 0.4, RAILING_BASE_GAP + RAILING_BASE_RAIL))
  const baseBottom = Math.max(0, baseTop - RAILING_BASE_RAIL)
  return { baseBottom, baseTop, barBottom: baseTop, barTop: railBottom, railBottom }
}

/**
 * Where the upright bars of a railing of posts stand along it, in mm from its start: bay by bay,
 * evenly between each two posts (`railingPostSpots`, `edge` their half-width, the end posts flush
 * with the ends), one about every `RAILING_BAR_GAP`, so that no bar falls against a post; no more
 * than `MOST_RAILING_BARS` of them in all.
 */
export function railingBarSpots(length: number, edge = 0): number[] {
  if (!(length > 2 * edge)) return []
  const posts = railingPostSpots(length).map((s) => Math.min(Math.max(s, edge), length - edge))
  const most = Math.max(1, Math.floor(MOST_RAILING_BARS / Math.max(1, posts.length - 1)))
  const out: number[] = []
  for (let i = 0; i + 1 < posts.length; i++) {
    const start = posts[i] + edge
    const span = posts[i + 1] - edge - start
    if (!(span > 0)) continue
    const n = Math.max(1, Math.min(most, Math.round(span / RAILING_BAR_GAP) - 1))
    for (let k = 1; k <= n; k++) out.push(start + (span * k) / (n + 1))
  }
  return out
}

/** The square a post of a glass railing stands on at `s` along it, in the plan. */
export function railingPostSquare(wall: Pick<Wall, 'a' | 'b' | 'bulge' | 'thickness' | 'justify'>, s: number, half: number): Vec2[] {
  const course = courseOf(wall)
  const { left, right } = wallSides(wall)
  const across = (right - left) / 2
  return [course.offset(s - half, across - half), course.offset(s + half, across - half), course.offset(s + half, across + half), course.offset(s - half, across + half)]
}

/** The way a wall leaves the joint at `end`, along its line. */
function awayFrom(wall: Wall, end: 'a' | 'b'): Vec2 {
  const course = courseOf(wall)
  return end === 'a' ? course.dir(0) : scale(course.dir(course.length), -1)
}

/**
 * The square the one post at a corner of two railings of the same style (glass or posts) stands on, turned along the line
 * that halves the angle between them, centred on the joint; null where the end is not joined
 * to exactly one other railing of the same style (a free end, one stopping against a wall, or a joint of
 * more than two). `owns` is whether this wall is the one to draw it: the first drawn of the two
 * (`id`), so that the corner has one post and not two.
 */
export function railingCornerPost(doc: Document, wall: Wall, end: 'a' | 'b', half: number): { outline: Vec2[]; owns: boolean } | null {
  const ends = wallEndsOf(doc, wall, end).filter((other) => other.wall.id !== wall.id && railingStyle(other.wall) === railingStyle(wall))
  if (ends.length !== 1) return null
  const other = ends[0]
  // Two walls folded back along the same line have no corner to halve: each keeps its own post.
  const [a, b] = [awayFrom(wall, end), awayFrom(other.wall, other.end)]
  const sum = add(a, b)
  const length = Math.hypot(sum.x, sum.y)
  if (length < 1e-6) return null
  const u = scale(sum, 1 / length)
  const v = perp(u)
  // It stands where the middles of the two railings' thicknesses meet: their line is a face of a
  // railing drawn by one (`justify`), and the glass and the handrail run along the middle.
  const middleAt = (w: Wall, e: 'a' | 'b'): Vec2 => {
    const course = courseOf(w)
    return course.offset(e === 'a' ? 0 : course.length, middleAcross(w))
  }
  const mine = middleAt(wall, end)
  const theirs = middleAt(other.wall, other.end)
  const turn = cross(a, b)
  const p = Math.abs(turn) < 1e-9 ? mine : add(mine, scale(a, cross(sub(theirs, mine), b) / turn))
  const outline = [
    add(add(p, scale(u, half)), scale(v, half)),
    add(add(p, scale(u, -half)), scale(v, half)),
    add(add(p, scale(u, -half)), scale(v, -half)),
    add(add(p, scale(u, half)), scale(v, -half)),
  ]
  return { outline, owns: wall.id < other.wall.id }
}
