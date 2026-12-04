import { dist, type Vec2 } from './geometry'

/*
 * Circles, ellipses and arcs of them, as snapping uses them: worked out on the curve itself, not
 * on the short straight lines it is drawn with (one every 4°, which left a crossing on a circle of
 * a metre more than half a millimetre inside it).
 *
 * A point of a round is found by its angle θ (radians) as an ellipse is drawn (`ellipseArc`):
 * (rx cos θ, ry sin θ), turned by `rotation` and put at the centre. A line, its crossings and its
 * tangents keep to what they are when the round is squashed back into a circle of radius 1 (any
 * stretch keeps a line a line, and one touching a curve touching it), so those are found exactly
 * there; what is square to the curve does not keep, and is found by its angle along the curve.
 */

/** A circle or an ellipse, or an arc of one from `from` to `to` (degrees, as an ellipse node has them). */
export interface Round {
  cx: number
  cy: number
  rx: number
  ry: number
  /** Degrees. */
  rotation?: number
  from?: number
  to?: number
}

/** A place on a round: the point, and its angle along it. */
export interface OnRound {
  p: Vec2
  angle: number
}

const TURN = Math.PI * 2
/** How many steps a round is gone round in, looking for where something changes sign along it. */
const STEPS = 120
/** How many steps the part of a round near the pointer is gone along in, looking for where it crosses another. */
const NEAR_STEPS = 24
/** How close to the end of an arc an angle still counts as on it, in radians. */
const ARC_SLACK = 1e-9

/** What is worked out once for a round: the cosine and sine of its turn, where its arc starts and how far it goes round (radians). */
interface Frame {
  cos: number
  sin: number
  start: number
  sweep: number
}

const frames = new WeakMap<Round, Frame>()

function frameOf(r: Round): Frame {
  let frame = frames.get(r)
  if (!frame) {
    const { cos, sin } = turning(r)
    let [start, sweep] = [0, TURN]
    if (r.from !== undefined || r.to !== undefined) {
      const from = r.from ?? 0
      const to = r.to ?? 360
      start = (from * Math.PI) / 180
      sweep = (((((to - from) % 360) + 360) % 360 || 360) * Math.PI) / 180
    }
    frame = { cos, sin, start, sweep }
    frames.set(r, frame)
  }
  return frame
}

/** Where the arc starts and how far it goes round, in radians; all the way round for a whole round. */
const span = (r: Round): { start: number; sweep: number } => frameOf(r)

const whole = (r: Round) => span(r).sweep >= TURN - 1e-12
const isCircle = (r: Round) => Math.abs(r.rx - r.ry) <= 1e-9 * Math.max(r.rx, r.ry)

/** Whether the angle `angle` is on the round (always, for a whole one). */
export function onArc(r: Round, angle: number): boolean {
  const { start, sweep } = span(r)
  if (sweep >= TURN - 1e-12) return true
  const d = (((angle - start) % TURN) + TURN) % TURN
  return d <= sweep + ARC_SLACK || d >= TURN - ARC_SLACK
}

/** The cosine and sine of its turn, exact when it is turned by quarters, as most are. */
function turning(r: Round): { cos: number; sin: number } {
  const degrees = r.rotation ?? 0
  const quarter = (((degrees / 90) % 4) + 4) % 4
  if (Number.isInteger(quarter)) return [{ cos: 1, sin: 0 }, { cos: 0, sin: 1 }, { cos: -1, sin: 0 }, { cos: 0, sin: -1 }][quarter]
  const a = (degrees * Math.PI) / 180
  return { cos: Math.cos(a), sin: Math.sin(a) }
}

/** The point of the round at `angle`. */
export function roundPoint(r: Round, angle: number): Vec2 {
  const { cos, sin } = frameOf(r)
  const x = r.rx * Math.cos(angle)
  const y = r.ry * Math.sin(angle)
  return { x: r.cx + x * cos - y * sin, y: r.cy + x * sin + y * cos }
}

/** The way the round goes at `angle`, as fast as the angle turns (not of length 1). */
function roundHeading(r: Round, angle: number): Vec2 {
  const { cos, sin } = frameOf(r)
  const x = -r.rx * Math.sin(angle)
  const y = r.ry * Math.cos(angle)
  return { x: x * cos - y * sin, y: x * sin + y * cos }
}

/** A point (or, `along`, a way) as it is once the round is squashed back into a circle of radius 1 at the origin. */
function squashed(r: Round, p: Vec2, along = false): Vec2 {
  const { cos, sin } = frameOf(r)
  const x = along ? p.x : p.x - r.cx
  const y = along ? p.y : p.y - r.cy
  return { x: (x * cos + y * sin) / r.rx, y: (-x * sin + y * cos) / r.ry }
}

const at = (r: Round, angle: number): OnRound => ({ p: roundPoint(r, angle), angle })

/** The ends of an arc; none for a whole round. */
export function arcEnds(r: Round): OnRound[] {
  if (whole(r)) return []
  const { start, sweep } = span(r)
  return [at(r, start), at(r, start + sweep)]
}

/** The ends of its axes (its quadrant points, a circle's top, bottom, left and right), those on the arc. */
export function quadrantsOf(r: Round): Vec2[] {
  const { cos, sin } = frameOf(r)
  // The ends of the axes as they are, rather than by the cosine of a right angle, which is not quite nought.
  const ends: [number, number][] = [[r.rx, 0], [0, r.ry], [-r.rx, 0], [0, -r.ry]]
  return ends.filter((_, k) => onArc(r, (k * Math.PI) / 2)).map(([x, y]) => ({ x: r.cx + x * cos - y * sin, y: r.cy + x * sin + y * cos }))
}

/**
 * The angles where `f` is nought along the round (or along `part` of it, those on the arc), found
 * where it changes sign between steps and closed in on by halving. A place where `f` only touches
 * nought without crossing it is missed; the callers use it for what crosses.
 */
function zeros(r: Round, f: (angle: number) => number, part?: { start: number; sweep: number }): number[] {
  if (part) return zerosAlong(f, part.start, part.sweep, NEAR_STEPS).filter((angle) => onArc(r, angle))
  const { start, sweep } = span(r)
  return zerosAlong(f, start, sweep, STEPS)
}

function zerosAlong(f: (angle: number) => number, start: number, sweep: number, steps: number): number[] {
  const out: number[] = []
  let a = start
  let fa = f(a)
  for (let i = 1; i <= steps; i++) {
    const b = start + (sweep * i) / steps
    const fb = f(b)
    if (fa === 0) out.push(a)
    else if (fa * fb < 0) {
      let [lo, hi, flo] = [a, b, fa]
      for (let k = 0; k < 60 && hi - lo > 1e-15; k++) {
        const m = (lo + hi) / 2
        const fm = f(m)
        if (fm === 0) [lo, hi] = [m, m]
        else if (fm * flo < 0) hi = m
        else [lo, flo] = [m, fm]
      }
      out.push((lo + hi) / 2)
    }
    a = b
    fa = fb
  }
  // The end of an arc, which no step after it looks at.
  if (fa === 0 && sweep < TURN - 1e-12) out.push(a)
  return out
}

/**
 * Where the round is square to the line from `q` (the feet of the perpendiculars from `q`): the
 * nearest place on it from `q` is one of them. On a circle, the two ends of the diameter through `q`.
 */
export function normalFeet(r: Round, q: Vec2): OnRound[] {
  if (isCircle(r)) {
    const s = squashed(r, q)
    if (Math.hypot(s.x, s.y) < 1e-12) return []
    const angle = Math.atan2(s.y, s.x)
    return [angle, angle + Math.PI].filter((a) => onArc(r, a)).map((a) => at(r, a))
  }
  return zeros(r, (angle) => {
    const p = roundPoint(r, angle)
    const h = roundHeading(r, angle)
    return (p.x - q.x) * h.x + (p.y - q.y) * h.y
  }).map((angle) => at(r, angle))
}

/** The place on the round nearest to `q`: the foot of a perpendicular, or an end of the arc. */
export function nearestOnRound(r: Round, q: Vec2): OnRound {
  let best: OnRound | null = null
  for (const one of [...normalFeet(r, q), ...arcEnds(r)]) if (!best || dist(one.p, q) < dist(best.p, q)) best = one
  // Only at the very centre of a whole circle is no place nearer than another.
  return best ?? at(r, span(r).start)
}

/** Where a line from `q` touches the round, `q` being outside it: two places on a whole round. */
export function tangentPoints(r: Round, q: Vec2): OnRound[] {
  const s = squashed(r, q)
  const out = Math.hypot(s.x, s.y)
  if (out <= 1 + 1e-12) return []
  const towards = Math.atan2(s.y, s.x)
  const aside = Math.acos(1 / out)
  return [towards - aside, towards + aside].filter((a) => onArc(r, a)).map((a) => at(r, a))
}

/**
 * Where the line through `a` going `d` meets the round: each place, with how far along the line
 * it is (`t`, in lengths of `d`). A line that only touches it meets it once.
 */
export function lineMeetsRound(r: Round, a: Vec2, d: Vec2): (OnRound & { t: number })[] {
  const s = squashed(r, a)
  const e = squashed(r, d, true)
  const k2 = e.x * e.x + e.y * e.y
  if (k2 < 1e-24) return []
  const k1 = s.x * e.x + s.y * e.y
  const k0 = s.x * s.x + s.y * s.y - 1
  const disc = k1 * k1 - k2 * k0
  // A line touching the round, by a hair either side of it.
  if (disc < -1e-12 * k2) return []
  const root = Math.sqrt(Math.max(0, disc))
  const ts = root < 1e-12 ? [-k1 / k2] : [(-k1 - root) / k2, (-k1 + root) / k2]
  return ts.flatMap((t) => {
    const angle = Math.atan2(s.y + e.y * t, s.x + e.x * t)
    // Taken along the line, which keeps a level or upright line's own y or x exactly.
    return onArc(r, angle) ? [{ p: { x: a.x + d.x * t, y: a.y + d.y * t }, angle, t }] : []
  })
}

/**
 * Where two rounds cross, on both of them. With `near`, only those within `reach` of a point are
 * needed, the place on the first nearest to it being at `angle`: two ellipses are then looked at
 * only along that part of the first.
 */
export function roundsCross(r: Round, other: Round, near?: { angle: number; reach: number }): Vec2[] {
  if (isCircle(r) && isCircle(other)) {
    const c1 = { x: r.cx, y: r.cy }
    const c2 = { x: other.cx, y: other.cy }
    const d = dist(c1, c2)
    const [r1, r2] = [r.rx, other.rx]
    const slack = 1e-9 * Math.max(r1, r2)
    if (d < 1e-12 || d > r1 + r2 + slack || d < Math.abs(r1 - r2) - slack) return []
    const along = (r1 * r1 - r2 * r2 + d * d) / (2 * d)
    const across = Math.sqrt(Math.max(0, r1 * r1 - along * along))
    const u = { x: (c2.x - c1.x) / d, y: (c2.y - c1.y) / d }
    const base = { x: c1.x + u.x * along, y: c1.y + u.y * along }
    const points = across < 1e-9 ? [base] : [{ x: base.x - u.y * across, y: base.y + u.x * across }, { x: base.x + u.y * across, y: base.y - u.x * across }]
    return points.filter((p) => onArc(r, angleOf(r, p)) && onArc(other, angleOf(other, p)))
  }
  // Ellipses: along the first, where it goes from inside the other to outside. A place within
  // reach of the point is within twice that of the nearest, and the ellipse goes at least its
  // smaller radius for each radian: a little more is looked along, for a tight curve.
  let part: { start: number; sweep: number } | undefined
  if (near) {
    const half = Math.min(Math.PI, (3 * near.reach) / Math.min(r.rx, r.ry))
    part = { start: near.angle - half, sweep: 2 * half }
  }
  return zeros(
    r,
    (angle) => {
      const s = squashed(other, roundPoint(r, angle))
      return s.x * s.x + s.y * s.y - 1
    },
    part,
  )
    .map((angle) => roundPoint(r, angle))
    .filter((p) => onArc(other, angleOf(other, p)))
}

/** The angle of a point of the round (or, of any other point, of the place on it seen from its centre as squashed). */
export function angleOf(r: Round, p: Vec2): number {
  const s = squashed(r, p)
  return Math.atan2(s.y, s.x)
}
