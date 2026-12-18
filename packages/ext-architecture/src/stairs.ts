import { add, arcPoints, CUT_FILL, distToSegment, norm, perp, pointInPolygon, scale, sub, transformPrimitive, type KindSolid, type ParamDef, type ParametricKind, type Primitive, type Stairwell, type Vec2, type ViewCut } from '@opencalque/core'
import { atLeast, clamp, count, HEIGHT, line, mirrorAlong, outline, pt, STEPS, TREAD, TURN, WIDTH } from './shared'
import { buildOf, NOSING, plainStair, SEEN, SLAB, spiralRun, stairStructureSolids, stairStructureView, straightRun, STRUCTURE, TREAD_THICKNESS, type Stair } from './stair-structure'

/** The narrowest a stair is made by pulling its side, in mm. */
const MIN_FLIGHT = 300
/**
 * How high a stair climbs, from the floor it starts on to the floor above (a ceiling of 2.50 m and
 * its floor): its treads share it, one rise more than there are treads, the last onto that floor.
 * Nothing of the plan is drawn with it: the 3D view, sections and elevations use it. On a level, one
 * given no height climbs from floor to floor, the slab between them included (`climbs`).
 */
const RISE = HEIGHT(2700)
/**
 * Which way a stair goes from the floor it is drawn on, as plans say it: 'Up' (Monte), from here to
 * the floor above, its foot here; or 'Down' (Descend), from the floor below, which its foot is on,
 * arriving here at its top. On the plan its walking line starts on this floor, as plans of each
 * floor draw it: going up, from the dot at its foot to the arrow at its top, its treads numbered
 * from the foot; going down, from the top to the foot, numbered from the top. In 3D, it goes
 * through the ceiling or through the floor (`stairwell`).
 */
const GOES: ParamDef = { key: 'goes', label: 'Goes', type: 'string', default: 'Up', options: ['Up', 'Down'] }

/** Whether its treads are numbered on the plan, from where its walking line starts (`GOES`), the landing left out. */
const NUMBERED: ParamDef = { key: 'numbered', label: 'Number the steps', type: 'boolean', default: false }
/**
 * After which tread the plan cuts it (0: none), as plans of a floor draw a stair going up: a break
 * line across the flight there, what is beyond it dashed, as what is above the cut is. Within the
 * first flight of a stair that turns: what comes after the landing is all above the cut.
 */
const CUT: ParamDef = { key: 'cut', label: 'Break line after step', type: 'number', default: 0 }
/** What is above the plane a plan is cut at is drawn dashed. */
const ABOVE = [6, 4]

/** A break line across a stair, and the two parts of the plan it leaves: below it (drawn whole) and above it (dashed). */
interface Break {
  line: Vec2[]
  below: Vec2[]
  above: Vec2[]
}

/**
 * The break line from `from` to `to`, past the stair's sides by `past` at each end, with its zig-zag
 * in the middle, `z` long: from the first end along the line, a step aside one way, then the other.
 */
function breakLine(from: Vec2, to: Vec2, past: [number, number], z: number): Vec2[] {
  const u = norm(sub(to, from))
  const n = perp(u)
  const mid = scale(add(from, to), 0.5)
  return [
    sub(from, scale(u, past[0])),
    sub(mid, scale(u, z)),
    add(sub(mid, scale(u, z * 0.25)), scale(n, z)),
    sub(add(mid, scale(u, z * 0.25)), scale(n, z)),
    add(mid, scale(u, z)),
    add(to, scale(u, past[1])),
  ]
}

/** As far as a part of the plan reaches past a stair: further than anything of it. */
const FAR = 100_000

/**
 * The break line across a flight climbing up the sheet from y = 0, `w` wide, after its `k`-th tread
 * of `t`: slanting across it, down on the left, a tread's depth from side to side; below it what
 * is between it and the foot, above it everything else (`past`: how far it reaches past each side).
 */
function flightBreak(w: number, t: number, k: number, past: [number, number]): Break {
  const y = -k * t
  const d = Math.min(t, w * 0.3) / 2
  const line = breakLine(pt(0, y + d), pt(w, y - d), past, Math.min(w, t) * 0.35)
  const [first, last] = [line[0], line[line.length - 1]]
  return {
    line,
    below: [...line, pt(last.x, FAR), pt(first.x, FAR)],
    // All the rest: the sheet, a notch taken out of it from below up to the line.
    above: [pt(-FAR, -FAR), pt(FAR, -FAR), pt(FAR, FAR), pt(last.x, FAR), ...[...line].reverse(), pt(first.x, FAR), pt(-FAR, FAR)],
  }
}

/** Mirrors a break about the middle of the first flight, `w` wide, for a stair turning left. */
const mirroredBreak = (cut: Break, turn: unknown, w: number): Break => {
  const mirror = turned(turn, w)
  return turn === 'Left' ? { line: cut.line.map((p) => pt(w - p.x, p.y)), below: mirror(cut.below), above: mirror(cut.above) } : cut
}

/** After which tread a stair is cut, within `most` (the treads of its first flight, but the last), or null. */
const cutAfter = (cut: unknown, most: number): number | null => {
  const k = Math.round(Number(cut) || 0)
  return k >= 1 && most >= 1 ? Math.min(k, most) : null
}

/** How far a break line reaches past the sides of a flight `w` wide. */
const pastSide = (w: number) => Math.min(150, w * 0.2)
/** How high the numbers of the treads of a flight are written: within the tread and away from the walking line. */
const numberSize = (w: number, t: number) => Math.min(w * 0.2, t * 0.45)

/**
 * The break line across a spiral stair, along the radius at `angle` degrees from its column to past
 * its edge: below it, round from where the stair starts (`from`); above, the rest of the turn. A
 * stair turning the other way is mirrored, as `build` mirrors it.
 */
function spiralBreak(column: number, outer: number, angle: number, from: number, clockwise: unknown): Break {
  const centre = pt(0, 0)
  const reach = outer + Math.min(150, outer * 0.15)
  const along = (r: number) => arcPoints(centre, r, angle, angle, 1)[0]
  const line = breakLine(along(column), along(outer), [0, reach - outer], (outer - column) * 0.15)
  // From a little before the start, so that the stair's first edge is drawn whole.
  const start = from - 3
  const segments = (a0: number, a1: number) => Math.max(2, Math.ceil(Math.abs(a1 - a0) / 4))
  const below = [centre, ...arcPoints(centre, reach, start, angle, segments(start, angle)), ...[...line].reverse()]
  const above = [centre, ...line, ...arcPoints(centre, reach, angle, start + 360, segments(angle, start + 360))]
  const mirror = (ring: Vec2[]) => (clockwise ? ring : ring.map((p) => pt(-p.x, p.y)).reverse())
  return { line: clockwise ? line : line.map((p) => pt(-p.x, p.y)), below: tidy(mirror(below)), above: tidy(mirror(above)) }
}

/**
 * The plan of a stair: what `build` drew of it, whole, or with a break line across it, solid below
 * and dashed above (`kept` stays whole either way: a spiral's column); then the number of each
 * tread, written `size` high, `aside` to the left of where it climbs, from the foot going up and
 * from the top going down.
 */
function plan(props: Record<string, any>, drawn: Primitive[], kept: Primitive[], cut: Break | null, treads: Flights['treads'], size: number, aside: number): Primitive[] {
  const prims = cut
    ? [
        ...drawn.map((p) => ({ ...p, clip: [...(p.clip ?? []), cut.below] })),
        ...drawn.map((p) => ({ ...p, dash: ABOVE, clip: [...(p.clip ?? []), cut.above] })),
        line(cut.line),
      ]
    : drawn
  if (!props.numbered) return [...prims, ...kept]
  const steps = treads.filter((tread) => !tread.landing)
  const numbers = steps.map((tread, i): Primitive => {
      const ring = tread.outline
      const centre = scale(ring.reduce((sum, p) => add(sum, p), pt(0, 0)), 1 / ring.length)
      // To the walker's left, facing the way it climbs.
      const at = add(centre, scale(pt(tread.climb.y, -tread.climb.x), aside))
      return { kind: 'text', x: at.x, y: at.y + size * 0.35, text: String(props.goes === 'Down' ? steps.length - i : i + 1), size, align: 'center' }
    })
  return [...prims, ...kept, ...numbers]
}

/**
 * The walking line of a stair, `along` from its foot to its top: a dot where it starts and an
 * arrow where it ends, up the flight, or down it from the top for a stair that goes down (`GOES`).
 */
function walkLine(along: Vec2[], size: number, goes: unknown): Primitive[] {
  const points = goes === 'Down' ? [...along].reverse() : along
  const tip = points[points.length - 1]
  const back = scale(norm(sub(tip, points[points.length - 2])), -size)
  const side = scale(perp(back), 0.6)
  return [
    line(points),
    line([add(add(tip, back), side), tip, sub(add(tip, back), side)]),
    { kind: 'ellipse', cx: points[0].x, cy: points[0].y, rx: size * 0.25, ry: size * 0.25 },
  ]
}

/**
 * A stair in 3D and in views, worked out from what is walked on: each tread and landing (`treads`),
 * in the stair's own coordinates, with how high its top is over the stair's foot, from the lowest
 * up; and the stair as `layers` a rise thick, each the outline of every tread over it, from its
 * tread to the top of the flight. Each layer reaches a little down into the one under it: where
 * they only touched, along an edge longer on one than on the other, the view showed specks through
 * the join. Going down, the stair is the same a height lower: its top arrives at this floor (`foot`).
 */
interface Flights {
  /** Each with the way it climbs, on the plan, and whether it is a landing. */
  treads: { outline: Vec2[]; top: number; climb: Vec2; landing?: boolean }[]
  layers: Vec2[][]
  /** Where its foot is, from the floor it is drawn on: 0, or minus its height going down. */
  foot: number
  /** What it cuts out of the ceiling or the floor. */
  well: Vec2[]
  height: number
  /** The radius of the column a spiral stair turns round, standing from its foot to the floor above; none when 0 or left out. */
  column?: number
}

/** The treads of `n` surfaces one rise apart, climbing `height` in `n + 1` rises. */
const rises = (height: number, n: number) => atLeast(1, height) / (n + 1)
const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]
/** Without a point repeated after itself: a gap of nothing between two flights adds none. */
const tidy = (ring: Vec2[]) => ring.filter((p, i) => Math.hypot(p.x - ring[(i + 1) % ring.length].x, p.y - ring[(i + 1) % ring.length].y) > 1e-6)

/** The solids of a stair from its layers: each from its tread to the top of the flight, reaching 10 into the one under it. */
function stairSolids({ layers, foot, height }: Flights): KindSolid[] {
  const rise = height / (layers.length + 1)
  const into = Math.min(10, rise / 4)
  return layers.map((ring, k) => ({ outline: ring, bottom: foot + Math.max(0, k * rise - into), top: foot + (k + 1) * rise }))
}

function stairwell({ well, foot, height }: Flights): Stairwell {
  return foot < 0 ? { outline: well, way: 'down', depth: height } : { outline: well, way: 'up' }
}

/** What a tread (or a spiral's column) takes of a view: where it is across it, how high its top is, how near the viewer, and whether its edge is drawn; `ring`, its outline on the plan, as far as the view sees it. */
interface Span {
  from: number
  to: number
  top: number
  depth: number
  edge: boolean
  ring: Vec2[]
}

/** The points of a ring where it turns by more than 20°: its corners, not the points along an arc (a spiral's treads). */
const corners = (ring: Vec2[]) =>
  ring.filter((p, i) => {
    const [a, b] = [norm(sub(p, ring[(i + ring.length - 1) % ring.length])), norm(sub(ring[(i + 1) % ring.length], p))]
    return a.x * b.x + a.y * b.y < Math.cos((20 * Math.PI) / 180)
  })

/** Whether a point is on a ring or inside it, within a millimetre. */
const touches = (ring: Vec2[], p: Vec2) => pointInPolygon(p, ring) || ring.some((a, i) => distToSegment(p, a, ring[(i + 1) % ring.length]) < 1)

/** The highest of `spans` at each point across the view, down to the floor (at height 0, `y`): a ring for each run of the view they take without a break. */
function silhouette(spans: Span[], y: (h: number) => number): Vec2[][] {
  const marks = [...new Set(spans.flatMap((s) => [s.from, s.to]))].sort((a, b) => a - b)
  const rings: Vec2[][] = []
  let run: Vec2[] = []
  let last: number | null = null
  const close = (s: number) => {
    if (run.length === 0) return
    run.push(pt(s, y(last!)), pt(s, y(0)))
    rings.push(tidy(run))
    run = []
    last = null
  }
  for (let i = 0; i + 1 < marks.length; i++) {
    const [a, b] = [marks[i], marks[i + 1]]
    const m = (a + b) / 2
    const over = spans.filter((s) => s.from <= m && s.to >= m)
    if (over.length === 0) {
      close(a)
      continue
    }
    const h = Math.max(...over.map((s) => s.top))
    if (last === null) run.push(pt(a, y(0)), pt(a, y(h)))
    else if (h !== last) run.push(pt(a, y(last)), pt(a, y(h)))
    last = h
  }
  close(marks[marks.length - 1])
  return rings
}

/** The part of a ring where `f` is not above 0, cut along where it is 0. */
function behind(ring: Vec2[], f: (p: Vec2) => number): Vec2[] {
  const out: Vec2[] = []
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]
    const [fp, fq] = [f(p), f(q)]
    if (fp <= 0) out.push(p)
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) out.push(pt(p.x + ((q.x - p.x) * fp) / (fp - fq), p.y + ((q.y - p.y) * fp) / (fp - fq)))
  })
  return out
}

/** The stretches across the view, `across`, of where `f` is 0 inside a ring: between where it crosses the ring's edges, in pairs. */
function crossings(ring: Vec2[], f: (p: Vec2) => number, across: (p: Vec2) => number): [number, number][] {
  const hits: number[] = []
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]
    const [fp, fq] = [f(p), f(q)]
    if (fp > 0 !== fq > 0) hits.push(across(pt(p.x + ((q.x - p.x) * fp) / (fp - fq), p.y + ((q.y - p.y) * fp) / (fp - fq))))
  })
  hits.sort((a, b) => a - b)
  const out: [number, number][] = []
  for (let i = 0; i + 1 < hits.length; i += 2) if (hits[i + 1] - hits[i] > 1) out.push([hits[i], hits[i + 1]])
  return out
}

const area = (ring: Vec2[]) => Math.abs(ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0)) / 2

/**
 * A stair seen in an elevation or a section: what its treads make seen from in front (its own X
 * across, looked at from its own +Y), from behind, or from the side (its own Y across). It is
 * solid, as in 3D: under each tread from its top down to the stair's foot. Its outline is the
 * highest of its treads at each point along the view, filled so that it hides what is behind it;
 * inside it, the edge of each tread, a line at its height, where no tread nearer the viewer and
 * higher hides it. Where the view's line crosses it (`cut`), what is in front of the line is not
 * drawn, and where the line goes through its treads, it is cut: grey from the foot up to each
 * tread, as a wall cut is. Without a cut, from the side (which an elevation draws from either end)
 * every edge is drawn. Y goes down from the floor.
 */
function profile({ treads, foot, column, height }: Flights, view: 'front' | 'back' | 'side', cut?: ViewCut): Primitive[] {
  const across = (p: Vec2) => (view === 'side' ? p.y : p.x)
  // How far in front of the line, and how near the viewer.
  const ahead = cut ? (p: Vec2) => cut.toward.x * p.x + cut.toward.y * p.y - cut.at : () => -1
  const near = (p: Vec2) => (cut ? cut.toward.x * p.x + cut.toward.y * p.y : view === 'front' ? p.y : -p.y)
  const solids: { ring: Vec2[]; top: number; edge: boolean }[] = [
    ...treads.map(({ outline: ring, top }) => ({ ring, top, edge: true })),
    ...(column ? [{ ring: arcPoints(pt(0, 0), column, 0, 360, 24).slice(0, 24), top: height, edge: false }] : []),
  ]
  const spans: Span[] = []
  const cuts: Span[] = []
  for (const { ring, top, edge } of solids) {
    // Cut where the line goes through it, or runs along its back edge (between two treads).
    if (cut) for (const [from, to] of crossings(ring, ahead, across)) cuts.push({ from, to, top, depth: 0, edge: false, ring: [] })
    const seen = cut ? behind(ring, ahead) : ring
    if (seen.length < 3 || area(seen) < 1) continue
    const ss = seen.map(across)
    const middle = seen.reduce((sum, p) => add(sum, p), pt(0, 0))
    spans.push({ from: Math.min(...ss), to: Math.max(...ss), top, depth: near(scale(middle, 1 / seen.length)), edge, ring: seen })
  }
  // Plus 0, so that the floor is at 0 and not at -0.
  const y = (h: number) => -(foot + h) + 0
  const prims: Primitive[] = silhouette(spans, y).map((ring) => ({ ...outline(ring), fill: SEEN }))
  const hiding = view !== 'side' || !!cut
  // The edge of each tread, less where one nearer and higher stands in front of it.
  for (const tread of spans) {
    if (!tread.edge) continue
    let pieces: [number, number][] = [[tread.from, tread.to]]
    if (hiding) {
      for (const other of spans) {
        if (other === tread || other.top <= tread.top || other.depth <= tread.depth) continue
        pieces = pieces.flatMap(([s0, s1]): [number, number][] => {
          if (other.to <= s0 || other.from >= s1) return [[s0, s1]]
          return [
            [s0, Math.min(s1, other.from)],
            [Math.max(s0, other.to), s1],
          ].filter(([p0, p1]) => p1 - p0 > 1) as [number, number][]
        })
      }
    }
    for (const [s0, s1] of pieces) prims.push(line([pt(s0, y(tread.top)), pt(s1, y(tread.top))]))
  }
  // The upright edges of the solid, at the corners of its treads: each from the top of the highest
  // other tread touching that corner (the floor where none does) up to its own top, none where one
  // as high touches it: below that, the two make one flat side. Seen from the side, those are the
  // steps of a flight, which the outline does not draw where a flight behind it is higher (the near
  // flight of a U-shaped stair); in front, the side of each flight along the gap of a U-shaped
  // stair. Only below the outline on both sides of the corner (above it, the outline draws it), and
  // less where something nearer and higher stands in front of it: a tread hides its own corners at
  // the back.
  const highest = (s: number) => Math.max(0, ...spans.filter((span) => span.from < s && span.to > s).map((span) => span.top))
  const uprights = new Map<number, [number, number][]>()
  for (const tread of spans) {
    if (!tread.edge) continue
    for (const corner of corners(tread.ring)) {
      const touching = spans.filter((other) => other !== tread && other.edge && touches(other.ring, corner))
      const low = Math.max(0, ...touching.map((other) => Math.min(other.top, tread.top)))
      const s = across(corner)
      const high = Math.min(tread.top, highest(s - 1), highest(s + 1))
      if (high - low <= 1) continue
      const depth = near(corner)
      let pieces: [number, number][] = [[low, high]]
      if (hiding) {
        for (const other of spans) {
          if (other.depth <= depth + 1 || other.from > s + 1 || other.to < s - 1 || other.top <= low) continue
          pieces = pieces.flatMap(([h0, h1]): [number, number][] => [[Math.max(h0, Math.min(h1, other.top)), h1]]).filter(([h0, h1]) => h1 - h0 > 1)
        }
      }
      const at = Math.round(s)
      uprights.set(at, [...(uprights.get(at) ?? []), ...pieces])
    }
  }
  // At each place across, one line for each run of them that meet or overlap.
  for (const [at, pieces] of uprights) {
    const runs: [number, number][] = []
    for (const [h0, h1] of pieces.sort((a, b) => a[0] - b[0])) {
      const last = runs[runs.length - 1]
      if (last && h0 <= last[1] + 1) last[1] = Math.max(last[1], h1)
      else runs.push([h0, h1])
    }
    for (const [h0, h1] of runs) prims.push(line([pt(at, y(h0)), pt(at, y(h1))]))
  }
  // Where the line cuts through it, over all of that.
  for (const ring of silhouette(cuts, y)) prims.push({ ...outline(ring, { strokeWidth: 1 }), fill: CUT_FILL })
  return prims
}

/**
 * What a stair's kind gives of it in 3D and in views: from its flights when it is solid with no
 * nosing, as it always was; otherwise as it is built (`built`, `stair-structure.ts`).
 */
function inViews(flights: (props: Record<string, any>) => Flights, built: (props: Record<string, any>) => Stair): Pick<ParametricKind, 'climbs' | 'heightSet' | 'height' | 'solids' | 'stairwell' | 'front' | 'back' | 'side'> {
  const seen = (view: 'front' | 'back' | 'side'): ParametricKind['front'] => (props, cut) => (plainStair(props) ? profile(flights(props), view, cut) : stairStructureView(built(props), footOf(props), view, cut))
  return {
    climbs: ({ goes }) => (goes === 'Down' ? 'down' : 'up'),
    heightSet: (_, height) => ({ height }),
    height: ({ height }) => atLeast(1, height),
    solids: (props) => (plainStair(props) ? stairSolids(flights(props)) : stairStructureSolids(built(props), footOf(props))),
    stairwell: (props) => stairwell(flights(props)),
    front: seen('front'),
    back: seen('back'),
    side: seen('side'),
  }
}

/** What a stair is built of in 3D and in views, after where it goes (`GOES`): its structure, how thick its slab or its treads are, and its nosing. */
const BUILT = [STRUCTURE, SLAB, TREAD_THICKNESS, NOSING]

/** Up the sheet, the way a first flight climbs. */
const UP = pt(0, -1)

const footOf = ({ height, goes }: Record<string, any>) => (goes === 'Down' ? -atLeast(1, height) : 0)

function straightFlights(props: Record<string, any>): Flights {
  const [w, t, n] = [atLeast(1, props.width), atLeast(1, props.tread), count(props.steps)]
  const rise = rises(props.height, n)
  return {
    treads: Array.from({ length: n }, (_, k) => ({ outline: rect(0, -k * t, w, -(k + 1) * t), top: (k + 1) * rise, climb: UP })),
    layers: Array.from({ length: n }, (_, k) => rect(0, -k * t, w, -n * t)),
    foot: footOf(props),
    well: rect(0, 0, w, -n * t),
    height: atLeast(1, props.height),
  }
}

function straightBuilt(props: Record<string, any>): Stair {
  const [w, t, n] = [atLeast(1, props.width), atLeast(1, props.tread), count(props.steps)]
  return { flights: [{ run: straightRun(pt(0, 0), UP, pt(1, 0), t), n, base: 0, width: w }], build: buildOf(props, rises(props.height, n)) }
}

export const straightStair: ParametricKind = {
  kind: 'arch.stair',
  category: 'architecture',
  label: 'Stair, straight',
  description: 'Starts at the insertion point and climbs upward on the sheet.',
  params: [WIDTH, STEPS(12), TREAD, RISE, GOES, ...BUILT, NUMBERED, CUT],
  // Up and down, it gains or loses whole steps; across, it is as wide as it is pulled.
  box: {
    bounds: ({ width, steps, tread }) => ({ left: 0, top: -count(steps) * atLeast(1, tread), right: atLeast(1, width), bottom: 0 }),
    resize: ({ tread }, { width, height }) => ({
      ...(width === undefined ? {} : { width: Math.round(atLeast(MIN_FLIGHT, width)) }),
      ...(height === undefined ? {} : { steps: count(height / atLeast(1, tread)) }),
    }),
  },
  build(props) {
    const w = atLeast(1, props.width)
    const t = atLeast(1, props.tread)
    const n = count(props.steps)
    const prims: Primitive[] = [outline([pt(0, 0), pt(w, 0), pt(w, -n * t), pt(0, -n * t)])]
    for (let i = 1; i < n; i++) prims.push(line([pt(0, -i * t), pt(w, -i * t)]))
    const drawn = [...prims, ...walkLine([pt(w / 2, -t / 2), pt(w / 2, -n * t + t / 2)], Math.min(w, t) * 0.35, props.goes)]
    const k = cutAfter(props.cut, n - 1)
    const cut = k === null ? null : flightBreak(w, t, k, [pastSide(w), pastSide(w)])
    return plan(props, drawn, [], cut, props.numbered ? straightFlights(props).treads : [], numberSize(w, t), w / 4)
  },
  ...inViews(straightFlights, straightBuilt),
}

/** A tread or a landing of a stair that turns, before it is mirrored for a turn to the left. */
type Tread = { ring: Vec2[]; climb: Vec2; landing?: boolean }

/** Mirrors the points of a stair turning left about the middle of its first flight, `w` wide, as `build` does. */
const turned = (turn: unknown, w: number) => (ring: Vec2[]) => (turn === 'Left' ? ring.map((p) => pt(w - p.x, p.y)).reverse() : ring)

/**
 * An L-shaped stair: its first flight up the sheet, `before` treads; a square landing; then the
 * rest across, to the right (or the left). Its treads, landing included, share the height in one
 * rise more than there are of them.
 */
function lFlights(props: Record<string, any>): Flights {
  const [w, t] = [atLeast(1, props.width), atLeast(1, props.tread)]
  const n1 = count(props.before)
  const n2 = count(props.steps - n1)
  const top = -n1 * t
  const end = w + n2 * t
  const rise = rises(props.height, n1 + 1 + n2)
  const mirror = turned(props.turn, w)
  const treads: Tread[] = [
    ...Array.from({ length: n1 }, (_, k) => ({ ring: rect(0, -k * t, w, -(k + 1) * t), climb: UP })),
    { ring: rect(0, top, w, top - w), climb: UP, landing: true },
    ...Array.from({ length: n2 }, (_, i) => ({ ring: rect(w + i * t, top, w + (i + 1) * t, top - w), climb: pt(1, 0) })),
  ]
  const layers = [
    ...Array.from({ length: n1 }, (_, k) => [pt(0, -k * t), pt(w, -k * t), pt(w, top), pt(end, top), pt(end, top - w), pt(0, top - w)]),
    rect(0, top, end, top - w),
    ...Array.from({ length: n2 }, (_, i) => rect(w + i * t, top, end, top - w)),
  ]
  return {
    treads: treads.map(({ ring, climb, landing }, j) => ({ outline: mirror(ring), top: (j + 1) * rise, climb: props.turn === 'Left' ? pt(-climb.x, climb.y) : climb, ...(landing ? { landing } : {}) })),
    layers: layers.map((ring) => mirror(tidy(ring))),
    foot: footOf(props),
    well: mirror(layers[0]),
    height: atLeast(1, props.height),
  }
}

/** An L-shaped stair as it is built: its first flight up to a square landing, its second across from it. */
function lBuilt(props: Record<string, any>): Stair {
  const [w, t] = [atLeast(1, props.width), atLeast(1, props.tread)]
  const n1 = count(props.before)
  const n2 = count(props.steps - n1)
  const rise = rises(props.height, n1 + 1 + n2)
  const place = props.turn === 'Left' ? (p: Vec2) => pt(w - p.x, p.y) : undefined
  return {
    flights: [
      { run: straightRun(pt(0, 0), UP, pt(1, 0), t, place), n: n1, base: 0, width: w, landing: { depth: w / t, width: w } },
      { run: straightRun(pt(w, -n1 * t), pt(1, 0), pt(0, -1), t, place), n: n2, base: (n1 + 1) * rise, width: w, after: true },
    ],
    build: buildOf(props, rise),
  }
}

export const lStair: ParametricKind = {
  kind: 'arch.stair.l',
  category: 'architecture',
  label: 'Stair, L-shaped',
  description: 'Climbs upward on the sheet, then turns a quarter on a landing.',
  params: [WIDTH, STEPS(14), { key: 'before', label: 'Steps before turn', type: 'number', default: 7 }, TREAD, TURN, RISE, GOES, ...BUILT, NUMBERED, CUT],
  // Up and down, the first flight gains or loses steps; across, the second.
  box: {
    bounds: ({ width, steps, before, tread, turn }) => {
      const [w, t, n1] = [atLeast(1, width), atLeast(1, tread), count(before)]
      const end = w + count(steps - n1) * t
      return { left: turn === 'Left' ? w - end : 0, top: -n1 * t - w, right: turn === 'Left' ? w : end, bottom: 0 }
    },
    resize: ({ width, steps, before, tread }, size) => {
      const [w, t] = [atLeast(1, width), atLeast(1, tread)]
      const n1 = size.height === undefined ? count(before) : count((size.height - w) / t)
      const n2 = size.width === undefined ? count(steps - count(before)) : count((size.width - w) / t)
      return { before: n1, steps: n1 + n2 }
    },
  },
  build(props) {
    const { width, steps, before, tread, turn } = props
    const w = atLeast(1, width)
    const t = atLeast(1, tread)
    const n1 = count(before)
    const n2 = count(steps - n1)
    const top = -n1 * t
    const end = w + n2 * t
    const prims: Primitive[] = [outline([pt(0, 0), pt(w, 0), pt(w, top), pt(end, top), pt(end, top - w), pt(0, top - w)])]
    for (let i = 1; i <= n1; i++) prims.push(line([pt(0, -i * t), pt(w, -i * t)]))
    for (let i = 0; i < n2; i++) prims.push(line([pt(w + i * t, top - w), pt(w + i * t, top)]))
    prims.push(...walkLine([pt(w / 2, -t / 2), pt(w / 2, top - w / 2), pt(end - t / 2, top - w / 2)], Math.min(w, t) * 0.35, props.goes))
    const drawn = turn === 'Left' ? mirrorAlong(prims, w) : prims
    const k = cutAfter(props.cut, n1 - 1)
    const cut = k === null ? null : mirroredBreak(flightBreak(w, t, k, [pastSide(w), pastSide(w)]), turn, w)
    return plan(props, drawn, [], cut, props.numbered ? lFlights(props).treads : [], numberSize(w, t), w / 4)
  },
  ...inViews(lFlights, lBuilt),
}

/**
 * A U-shaped stair: its first flight up the sheet, half its treads; a landing across both flights
 * and the gap between them; then the rest back down the sheet, beside the first.
 */
function uFlights(props: Record<string, any>): Flights {
  const [w, t, g] = [atLeast(1, props.width), atLeast(1, props.tread), atLeast(0, props.gap)]
  const n1 = count(props.steps / 2)
  const n2 = count(props.steps - n1)
  const top = -n1 * t
  const back = top + n2 * t
  const far = 2 * w + g
  const rise = rises(props.height, n1 + 1 + n2)
  const mirror = turned(props.turn, w)
  const treads: Tread[] = [
    ...Array.from({ length: n1 }, (_, k) => ({ ring: rect(0, -k * t, w, -(k + 1) * t), climb: UP })),
    { ring: rect(0, top, far, top - w), climb: pt(1, 0), landing: true },
    ...Array.from({ length: n2 }, (_, i) => ({ ring: rect(w + g, top + i * t, far, top + (i + 1) * t), climb: pt(0, 1) })),
  ]
  const layers = [
    ...Array.from({ length: n1 }, (_, k) => [pt(0, -k * t), pt(w, -k * t), pt(w, top), pt(w + g, top), pt(w + g, back), pt(far, back), pt(far, top - w), pt(0, top - w)]),
    [pt(0, top), pt(w + g, top), pt(w + g, back), pt(far, back), pt(far, top - w), pt(0, top - w)],
    ...Array.from({ length: n2 }, (_, i) => [pt(w + g, back), pt(far, back), pt(far, top + i * t), pt(w + g, top + i * t)]),
  ]
  return {
    treads: treads.map(({ ring, climb, landing }, j) => ({ outline: mirror(ring), top: (j + 1) * rise, climb: props.turn === 'Left' ? pt(-climb.x, climb.y) : climb, ...(landing ? { landing } : {}) })),
    layers: layers.map((ring) => mirror(tidy(ring))),
    foot: footOf(props),
    well: mirror(tidy(layers[0])),
    height: atLeast(1, props.height),
  }
}

/** A U-shaped stair as it is built: its first flight up to a landing across both, its second back down beside it. */
function uBuilt(props: Record<string, any>): Stair {
  const [w, t, g] = [atLeast(1, props.width), atLeast(1, props.tread), atLeast(0, props.gap)]
  const n1 = count(props.steps / 2)
  const n2 = count(props.steps - n1)
  const rise = rises(props.height, n1 + 1 + n2)
  const place = props.turn === 'Left' ? (p: Vec2) => pt(w - p.x, p.y) : undefined
  return {
    flights: [
      { run: straightRun(pt(0, 0), UP, pt(1, 0), t, place), n: n1, base: 0, width: w, landing: { depth: w / t, width: 2 * w + g } },
      { run: straightRun(pt(w + g, -n1 * t), pt(0, 1), pt(1, 0), t, place), n: n2, base: (n1 + 1) * rise, width: w, after: true },
    ],
    build: buildOf(props, rise),
  }
}

export const uStair: ParametricKind = {
  kind: 'arch.stair.u',
  category: 'architecture',
  label: 'Stair, U-shaped',
  description: 'Climbs upward on the sheet, turns half on a landing and comes back.',
  params: [WIDTH, STEPS(16), TREAD, { key: 'gap', label: 'Gap between flights', type: 'number', default: 100, unit: 'length' }, TURN, RISE, GOES, ...BUILT, NUMBERED, CUT],
  // Up and down, both flights gain or lose a step for each tread; across, the gap between them changes.
  box: {
    bounds: ({ width, steps, tread, gap, turn }) => {
      const [w, t] = [atLeast(1, width), atLeast(1, tread)]
      const far = 2 * w + atLeast(0, gap)
      return { left: turn === 'Left' ? w - far : 0, top: -count(steps / 2) * t - w, right: turn === 'Left' ? w : far, bottom: 0 }
    },
    resize: ({ width, steps, tread }, size) => {
      const [w, t] = [atLeast(1, width), atLeast(1, tread)]
      const more = size.height === undefined ? 0 : count((size.height - w) / t) - count(steps / 2)
      return {
        ...(size.height === undefined ? {} : { steps: Math.max(2, Math.round(steps) + 2 * more) }),
        ...(size.width === undefined ? {} : { gap: Math.round(atLeast(0, size.width - 2 * w)) }),
      }
    },
  },
  build(props) {
    const { width, steps, tread, gap, turn } = props
    const w = atLeast(1, width)
    const t = atLeast(1, tread)
    const g = atLeast(0, gap)
    const n1 = count(steps / 2)
    const n2 = count(steps - n1)
    const top = -n1 * t
    const back = top + n2 * t
    const far = 2 * w + g
    const prims: Primitive[] = [
      outline([pt(0, 0), pt(w, 0), pt(w, top), pt(w + g, top), pt(w + g, back), pt(far, back), pt(far, top - w), pt(0, top - w)]),
    ]
    for (let i = 1; i <= n1; i++) prims.push(line([pt(0, -i * t), pt(w, -i * t)]))
    for (let i = 0; i < n2; i++) prims.push(line([pt(w + g, top + i * t), pt(far, top + i * t)]))
    const walk = [pt(w / 2, -t / 2), pt(w / 2, top - w / 2), pt(far - w / 2, top - w / 2), pt(far - w / 2, back - t / 2)]
    prims.push(...walkLine(walk, Math.min(w, t) * 0.35, props.goes))
    const drawn = turn === 'Left' ? mirrorAlong(prims, w) : prims
    // Past the first flight's inner side no further than half the gap: the second flight is there, all above the cut.
    const k = cutAfter(props.cut, n1 - 1)
    const cut = k === null ? null : mirroredBreak(flightBreak(w, t, k, [pastSide(w), Math.min(pastSide(w), g / 2)]), turn, w)
    return plan(props, drawn, [], cut, props.numbered ? uFlights(props).treads : [], numberSize(w, t), w / 4)
  },
  ...inViews(uFlights, uBuilt),
}

/** The points round a slice of a ring, from `a0` to `a1` degrees, between the radii `inner` (0: from the centre) and `outer`. */
function slice(inner: number, outer: number, a0: number, a1: number): Vec2[] {
  const segments = Math.max(2, Math.ceil(Math.abs(a1 - a0) / 6))
  const centre = pt(0, 0)
  return [...arcPoints(centre, outer, a0, a1, segments), ...(inner > 0 ? arcPoints(centre, inner, a1, a0, segments) : [centre])]
}

/**
 * A spiral stair about its centre: its treads slices of the ring between its column and its edge,
 * from the bottom of the circle round by its sweep; its column standing the whole height.
 */
function spiralFlights(props: Record<string, any>): Flights & { column: number } {
  const outer = atLeast(1, props.radius)
  const column = clamp(props.inner, 0, outer * 0.9)
  const n = count(props.steps)
  const sweep = clamp(props.sweep, 10, 360)
  const from = 90
  const rise = rises(props.height, n)
  const at = (k: number) => from + (sweep * k) / n
  // Counter-clockwise, mirrored as `build` mirrors it.
  const flip = (ring: Vec2[]) => (props.clockwise ? ring : ring.map((p) => pt(-p.x, p.y)).reverse())
  return {
    treads: Array.from({ length: n }, (_, k) => {
      // Round the circle, the way the angle grows, at the middle of the tread.
      const a = ((at(k) + at(k + 1)) / 2) * (Math.PI / 180)
      return { outline: flip(slice(column, outer, at(k), at(k + 1))), top: (k + 1) * rise, climb: pt(props.clockwise ? -Math.sin(a) : Math.sin(a), Math.cos(a)) }
    }),
    layers: Array.from({ length: n }, (_, k) => flip(slice(column, outer, at(k), at(n)))),
    foot: footOf(props),
    well: arcPoints(pt(0, 0), outer, 0, 360, 48).slice(0, 48),
    height: atLeast(1, props.height),
    column,
  }
}

/** A spiral stair as it is built: one flight round its column, walked where its walking line is drawn. */
function spiralBuilt(props: Record<string, any>): Stair {
  const outer = atLeast(1, props.radius)
  const column = clamp(props.inner, 0, outer * 0.9)
  const n = count(props.steps)
  const per = clamp(props.sweep, 10, 360) / n
  const going = ((per * Math.PI) / 180) * (column + (outer - column) * 0.6)
  return {
    flights: [{ run: spiralRun(column, per, going, !!props.clockwise), n, base: 0, width: outer - column }],
    build: buildOf(props, rises(props.height, n)),
    column: { radius: column, height: atLeast(1, props.height) },
  }
}

export const spiralStair: ParametricKind = {
  kind: 'arch.stair.spiral',
  category: 'architecture',
  label: 'Stair, spiral',
  description: 'The insertion point is the centre. Starts at the bottom of the circle.',
  params: [
    { key: 'radius', label: 'Radius', type: 'number', default: 1000, unit: 'length' },
    { key: 'inner', label: 'Column radius', type: 'number', default: 150, unit: 'length' },
    STEPS(14),
    { key: 'sweep', label: 'Sweep angle', type: 'number', default: 300 },
    { key: 'clockwise', label: 'Clockwise', type: 'boolean', default: true },
    RISE,
    GOES,
    ...BUILT,
    NUMBERED,
    CUT,
  ],
  // Whichever way it is pulled, its radius follows: it stays round.
  box: {
    bounds: ({ radius }) => ({ left: -atLeast(1, radius), top: -atLeast(1, radius), right: atLeast(1, radius), bottom: atLeast(1, radius) }),
    resize: (_, { width, height }) => ({ radius: Math.round(atLeast(MIN_FLIGHT, Math.max(width ?? 0, height ?? 0) / 2)) }),
  },
  build(props) {
    const { radius, inner, steps, sweep, clockwise } = props
    const outer = atLeast(1, radius)
    const column = clamp(inner, 0, outer * 0.9)
    const n = count(steps)
    const turn = clamp(sweep, 10, 360)
    const from = 90
    const to = from + turn
    const centre = pt(0, 0)
    const prims: Primitive[] =
      turn >= 360
        ? [{ kind: 'ellipse', cx: 0, cy: 0, rx: outer, ry: outer }]
        : [outline([...arcPoints(centre, outer, from, to, 64), ...arcPoints(centre, column, to, from, 32)])]
    const kept: Primitive[] = column > 0 ? [{ kind: 'ellipse', cx: 0, cy: 0, rx: column, ry: column }] : []
    for (let i = turn >= 360 ? 0 : 1; i < n; i++) {
      const angle = from + (turn * i) / n
      prims.push(line([arcPoints(centre, column, angle, angle, 1)[0], arcPoints(centre, outer, angle, angle, 1)[0]]))
    }
    const half = turn / n / 2
    const walk = arcPoints(centre, column + (outer - column) * 0.6, from + half, to - half, 64)
    prims.push(...walkLine(walk, (outer - column) * 0.12, props.goes))
    const flip = (all: Primitive[]) => (clockwise ? all : all.map((p) => transformPrimitive(p, { x: 0, y: 0, flipX: true })))
    const k = cutAfter(props.cut, n - 1)
    const cut = k === null ? null : spiralBreak(column, outer, from + (turn * k) / n, from, clockwise)
    // Its numbers as high as a tenth of the tread at its middle, and as its width allows.
    const size = Math.min((outer - column) * 0.25, (((column + outer) / 2) * ((turn / n) * Math.PI)) / 180 * 0.45)
    // Towards its edge, where its treads are widest: the walker's left going round one way, the right the other.
    return plan(props, flip(prims), flip(kept), cut, props.numbered ? spiralFlights(props).treads : [], size, (outer - column) * (clockwise ? 0.3 : -0.3))
  },
  ...inViews(spiralFlights, spiralBuilt),
  // Its treads round its column, which stands from its foot to the floor above.
  solids: (props) => {
    if (!plainStair(props)) return stairStructureSolids(spiralBuilt(props), footOf(props))
    const flights = spiralFlights(props)
    const column = flights.column > 0 ? [{ outline: arcPoints(pt(0, 0), flights.column, 0, 360, 24).slice(0, 24), bottom: flights.foot, top: flights.foot + flights.height }] : []
    return [...stairSolids(flights), ...column]
  },
}
