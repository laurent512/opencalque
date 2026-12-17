import { convexHull, levelCeiling, levelFloors, levelsOn, levelTotal, type Camera, type Document, type NodeOf, type Vec2 } from '@opencalque/core'
import { projected, type BuildingBox } from './eye'

/*
 * How the levels are stacked, as a dimension line standing in the 3D beside the building (3D
 * settings › Show height ladder; the owner's choice, after a panel along the edge of the view, which
 * read as apart from the building): worked out here from the drawing and the eye, in pixels of the
 * view, for `LevelLadder` to draw. It stands a little way out from the corner of the building furthest
 * to the right of the picture, on its outline (the owner's choice; else, that one out of the picture,
 * the furthest to the left), its numbers outside it where there is room for them, else over the
 * building, from the underside of the lowest slab to the slab over the highest
 * level, the levels spread apart as the 3D spreads them; each level in three stretches, the slab it
 * stands on, its ceiling height and the void over it, each with its number beside it, the numbers
 * pushed apart where their stretches are too short to hold them, a leader to each. Only the level
 * shown, and those opened by pointing at them, have their numbers written: the others, their name and
 * total (the owner's choice: with many levels, the whole of it was a column too tall to read). The
 * levels the 3D leaves out are not on it.
 */

/** How far out from the corner of the building it stands, in mm: a tenth of the building's reach, between these. */
const OUT = { least: 300, most: 1000 }
/** How tall a number is on the screen, with the gap under it, in pixels. */
export const LABEL_HEIGHT = 24
/** Under this many pixels from top to bottom, it is not drawn (seen from above); over twice as many, wholly. */
const SHORTEST = 60
/** How much room its numbers take beside it, in pixels, kept inside the picture. */
const ROOM = 150
/** How far from the line its numbers are written, in pixels. */
const ASIDE = 14

export type LadderPart = 'slab' | 'ceiling' | 'void'

/** A stretch of the ladder: what it measures, from where to where on the screen. */
export interface LadderBand {
  key: string
  level: NodeOf<'level'>
  part: LadderPart
  mm: number
  from: Vec2
  to: Vec2
}

/**
 * What a stretch, or a whole level, measures, laid over the building as it is pointed at: the
 * outline of the building's box at its foot and at its top, and the hull of both, in the picture.
 */
export interface LadderZone {
  foot: Vec2[]
  top: Vec2[]
  hull: Vec2[]
}

/** What is written beside it: a stretch's number, or a level's name and total; where it points, and where it is written. */
export interface LadderLabel {
  key: string
  level: NodeOf<'level'>
  part: LadderPart | 'name'
  /** Where it comes in the ladder read from the top: each level from the highest, its name, its void, its ceiling, its slab. */
  rank: number
  mm: number
  at: Vec2
  /** Where it is written: the edge of it nearest the line, and its middle up and down. */
  x: number
  y: number
}

export interface Ladder {
  bands: LadderBand[]
  /** Where the stretches meet, for the ticks. */
  ticks: Vec2[]
  labels: LadderLabel[]
  /** What each stretch (by its key) and each level (by its name's key) measures, laid over the building. */
  zones: Map<string, LadderZone>
  /** Which side of the line the numbers are on. */
  side: 'left' | 'right'
  /** How much it is drawn, 0 to 1: less seen from nearly above. */
  opacity: number
}

/** Which levels the ladder leaves out (those the 3D does not draw), and which it writes the numbers of besides the level shown. */
export interface LadderLevels {
  hidden?: ReadonlySet<string>
  open?: ReadonlySet<string>
}

/**
 * The ladder of the levels of `page`, the level `current` shown, seen by `camera` in a picture of
 * `width` by `height` pixels beside `box`, the building it shows; null where there is nothing to
 * measure or it cannot be seen.
 */
export function ladderOf(doc: Document, page: string, current: string, spread: number, box: BuildingBox, camera: Camera, width: number, height: number, { hidden, open }: LadderLevels = {}): Ladder | null {
  const levels = levelsOn(doc, page)
  if (levels.length === 0 || width < 1 || height < 1 || box.corners.length === 0) return null
  const aspect = width / height
  const floors = levelFloors(doc, page)
  const at = Math.max(0, levels.findIndex((level) => level.id === current))
  const from = floors.get(levels[at].id) ?? 0
  const bases = levels.map((level, i) => (floors.get(level.id) ?? 0) - from + (i - at) * spread)
  const screen = (p: Vec2, z: number) => {
    const seen = projected(camera, { x: p.x, y: p.y, z }, aspect)
    return seen ? { x: seen.u * width, y: seen.v * height } : null
  }
  // Where it stands by each corner, a little way out from it, and where that is in the picture halfway up.
  const out = Math.min(OUT.most, Math.max(OUT.least, box.reach / 10))
  const middle = (bases[0] + bases[bases.length - 1] + levels[levels.length - 1].height) / 2
  const feet = box.corners.flatMap((corner) => {
    const way = { x: corner.x - box.centre.x, y: corner.y - box.centre.y }
    const length = Math.hypot(way.x, way.y) || 1
    const foot = { x: corner.x + (way.x / length) * out, y: corner.y + (way.y / length) * out }
    const seen = screen(foot, middle)
    return seen ? [{ foot, x: seen.x }] : []
  })
  if (feet.length === 0) return null
  feet.sort((a, b) => a.x - b.x)
  // At the right of the building, its numbers on its right where they fit, else over it; at its left
  // when its right is out of the picture, its numbers on its left where they fit.
  const leftmost = feet[0]
  const rightmost = feet[feet.length - 1]
  const chosen = rightmost.x <= width - 10 ? rightmost : leftmost.x >= 10 ? leftmost : null
  if (!chosen) return null
  const side: Ladder['side'] = chosen === rightmost ? (chosen.x <= width - ROOM ? 'right' : 'left') : chosen.x >= ROOM ? 'left' : 'right'
  const foot = chosen.foot

  const bands: LadderBand[] = []
  const labels: LadderLabel[] = []
  const ticks: Vec2[] = []
  const zones = new Map<string, LadderZone>()
  // The building's box from `bottom` to `top`, in the picture; none where a corner is behind the eye.
  const zone = (bottom: number, top: number): LadderZone | null => {
    const foot = box.corners.map((corner) => screen(corner, bottom))
    const over = box.corners.map((corner) => screen(corner, top))
    if (foot.some((p) => !p) || over.some((p) => !p)) return null
    return { foot: foot as Vec2[], top: over as Vec2[], hull: convexHull([...(foot as Vec2[]), ...(over as Vec2[])]) }
  }
  const PARTS = ['name', 'void', 'ceiling', 'slab'] as const
  const rank = (i: number, part: (typeof PARTS)[number]) => (levels.length - 1 - i) * PARTS.length + PARTS.indexOf(part)
  for (const [i, level] of levels.entries()) {
    if (level.id !== current && hidden?.has(level.id)) continue
    // Its numbers written only when it is the level shown or opened; else its ends ticked, its name and total beside it.
    const written = level.id === current || open?.has(level.id) === true
    const base = bases[i]
    const slab = level.slab ?? 0
    const ceiling = levelCeiling(level)
    const heights: [LadderPart, number, number][] = [
      ['slab', base - slab, base],
      ['ceiling', base, base + ceiling],
      ['void', base + ceiling, base + level.height],
    ]
    for (const [part, bottom, top] of heights) {
      const a = screen(foot, bottom)
      const b = screen(foot, top)
      if (!a || !b) return null
      const key = `${level.id} ${part}`
      bands.push({ key, level, part, mm: top - bottom, from: a, to: b })
      if (written) {
        labels.push({ key, level, part, rank: rank(i, part), mm: top - bottom, at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, x: 0, y: 0 })
        ticks.push(a, b)
      } else if (part === 'slab') ticks.push(a)
      else if (part === 'void') ticks.push(b)
      const seen = zone(bottom, top)
      if (seen) zones.set(key, seen)
    }
    // Its name and total over its void, at the underside of the slab above; the whole level its zone.
    const top = screen(foot, base + level.height)!
    labels.push({ key: `${level.id} name`, level, part: 'name', rank: rank(i, 'name'), mm: levelTotal(level), at: top, x: 0, y: 0 })
    const whole = zone(base - slab, base + level.height)
    if (whole) zones.set(`${level.id} name`, whole)
  }
  const ys = ticks.map((tick) => tick.y)
  const tall = Math.max(...ys) - Math.min(...ys)
  if (!(tall >= SHORTEST)) return null
  spaced(labels, height)
  for (const label of labels) label.x = side === 'left' ? Math.max(ROOM, label.at.x - ASIDE) : Math.max(4, Math.min(width - ROOM, label.at.x + ASIDE))
  return { bands, ticks, labels, zones, side, opacity: Math.min(1, (tall - SHORTEST) / SHORTEST) }
}

/**
 * Puts the labels where they are read one under the other, each as near as it can be to what it
 * points at (`at`), none over another: in the order of the ladder (`rank`), never of where they
 * point, which is the same for a stretch of nothing and the name beside it, pushed down where they would
 * overlap and from the top of the picture, then back up from its foot as far as they can be, so that
 * those of a level out of the picture are still there to type in, their leader pointing out of it.
 */
export function spaced(labels: LadderLabel[], height: number): void {
  labels.sort((a, b) => a.rank - b.rank)
  let last = -Infinity
  for (const label of labels) {
    label.y = Math.max(label.at.y, last + LABEL_HEIGHT, LABEL_HEIGHT / 2 + 4)
    last = label.y
  }
  // Pushed back up from the foot of the picture, and from each other as they come back.
  let next = height - LABEL_HEIGHT / 2
  for (const label of [...labels].reverse()) {
    if (label.y <= next) break
    label.y = next
    next -= LABEL_HEIGHT
  }
}
