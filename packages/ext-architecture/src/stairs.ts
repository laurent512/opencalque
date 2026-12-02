import { add, arcPoints, norm, perp, scale, sub, transformPrimitive, type KindSolid, type ParamDef, type ParametricKind, type Primitive, type Stairwell, type Vec2 } from '@opencalque/core'
import { atLeast, clamp, count, HEIGHT, line, mirrorAlong, outline, pt, STEPS, TREAD, TURN, WIDTH } from './shared'

/** The narrowest a stair is made by pulling its side, in mm. */
const MIN_FLIGHT = 300
/**
 * How high a stair climbs, from the floor it starts on to the floor above (a ceiling of 2.50 m and
 * its floor): its treads share it, one rise more than there are treads, the last onto that floor.
 * Nothing of the plan is drawn with it: the 3D view, sections and elevations use it.
 */
const RISE = HEIGHT(2700)
/**
 * Which way a stair goes from the floor it is drawn on, as plans say it: 'Up' (Monte), from here to
 * the floor above, its foot here; or 'Down' (Descend), from the floor below, which its foot is on,
 * arriving here at its top. Drawn alike on the plan, its arrow to its top; in 3D, it goes through
 * the ceiling or through the floor (`stairwell`).
 */
const GOES: ParamDef = { key: 'goes', label: 'Goes', type: 'string', default: 'Up', options: ['Up', 'Down'] }

/** The walking line of a stair: a dot where it starts and an arrow pointing up the flight. */
function walkLine(points: Vec2[], size: number): Primitive[] {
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
  treads: { outline: Vec2[]; top: number }[]
  layers: Vec2[][]
  /** Where its foot is, from the floor it is drawn on: 0, or minus its height going down. */
  foot: number
  /** What it cuts out of the ceiling or the floor. */
  well: Vec2[]
  height: number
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

/**
 * A stair seen in an elevation or a section: what its treads make seen from in front (its own X
 * across, looked at from its own +Y), from behind, or from the side (its own Y across). Its outline
 * is the highest of its treads at each point along the view, down to its foot; inside it, the edge
 * of each tread, a line at its height, where no tread nearer the viewer and higher hides it (from
 * the side, which an elevation draws from either end, all of them). Y goes down from the floor.
 */
function profile({ treads, foot }: Flights, view: 'front' | 'back' | 'side'): Primitive[] {
  const across = (p: Vec2) => (view === 'side' ? p.y : p.x)
  const spans = treads.map(({ outline: ring, top }) => {
    const ss = ring.map(across)
    const ys = ring.map((p) => p.y)
    return { from: Math.min(...ss), to: Math.max(...ss), top, depth: (Math.min(...ys) + Math.max(...ys)) / 2 }
  })
  // Plus 0, so that the floor is at 0 and not at -0.
  const y = (h: number) => -(foot + h) + 0
  const marks = [...new Set(spans.flatMap((s) => [s.from, s.to]))].sort((a, b) => a - b)
  const prims: Primitive[] = []
  // The outline, a closed shape for each run of the view the stair takes without a break.
  let run: Vec2[] = []
  let last: number | null = null
  const close = (s: number) => {
    if (run.length === 0) return
    run.push(pt(s, y(last!)), pt(s, y(0)))
    prims.push(outline(tidy(run)))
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
  // The edge of each tread, less where one nearer and higher stands in front of it.
  const nearer = (a: (typeof spans)[number], b: (typeof spans)[number]) => (view === 'front' ? b.depth > a.depth : b.depth < a.depth)
  for (const tread of spans) {
    let pieces: [number, number][] = [[tread.from, tread.to]]
    if (view !== 'side') {
      for (const other of spans) {
        if (other === tread || other.top <= tread.top || !nearer(tread, other)) continue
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
  return prims
}

/** What a stair's kind gives of it in 3D and in views, from its flights. */
function inViews(flights: (props: Record<string, any>) => Flights): Pick<ParametricKind, 'height' | 'solids' | 'stairwell' | 'front' | 'back' | 'side'> {
  return {
    height: ({ height }) => atLeast(1, height),
    solids: (props) => stairSolids(flights(props)),
    stairwell: (props) => stairwell(flights(props)),
    front: (props) => profile(flights(props), 'front'),
    back: (props) => profile(flights(props), 'back'),
    side: (props) => profile(flights(props), 'side'),
  }
}

const footOf = ({ height, goes }: Record<string, any>) => (goes === 'Down' ? -atLeast(1, height) : 0)

function straightFlights(props: Record<string, any>): Flights {
  const [w, t, n] = [atLeast(1, props.width), atLeast(1, props.tread), count(props.steps)]
  const rise = rises(props.height, n)
  return {
    treads: Array.from({ length: n }, (_, k) => ({ outline: rect(0, -k * t, w, -(k + 1) * t), top: (k + 1) * rise })),
    layers: Array.from({ length: n }, (_, k) => rect(0, -k * t, w, -n * t)),
    foot: footOf(props),
    well: rect(0, 0, w, -n * t),
    height: atLeast(1, props.height),
  }
}

export const straightStair: ParametricKind = {
  kind: 'arch.stair',
  category: 'architecture',
  label: 'Stair, straight',
  description: 'Starts at the insertion point and climbs upward on the sheet.',
  params: [WIDTH, STEPS(12), TREAD, RISE, GOES],
  // Up and down, it gains or loses whole steps; across, it is as wide as it is pulled.
  box: {
    bounds: ({ width, steps, tread }) => ({ left: 0, top: -count(steps) * atLeast(1, tread), right: atLeast(1, width), bottom: 0 }),
    resize: ({ tread }, { width, height }) => ({
      ...(width === undefined ? {} : { width: Math.round(atLeast(MIN_FLIGHT, width)) }),
      ...(height === undefined ? {} : { steps: count(height / atLeast(1, tread)) }),
    }),
  },
  build({ width, steps, tread }) {
    const w = atLeast(1, width)
    const t = atLeast(1, tread)
    const n = count(steps)
    const prims: Primitive[] = [outline([pt(0, 0), pt(w, 0), pt(w, -n * t), pt(0, -n * t)])]
    for (let i = 1; i < n; i++) prims.push(line([pt(0, -i * t), pt(w, -i * t)]))
    return [...prims, ...walkLine([pt(w / 2, -t / 2), pt(w / 2, -n * t + t / 2)], Math.min(w, t) * 0.35)]
  },
  ...inViews(straightFlights),
}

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
  const treads = [
    ...Array.from({ length: n1 }, (_, k) => rect(0, -k * t, w, -(k + 1) * t)),
    rect(0, top, w, top - w),
    ...Array.from({ length: n2 }, (_, i) => rect(w + i * t, top, w + (i + 1) * t, top - w)),
  ]
  const layers = [
    ...Array.from({ length: n1 }, (_, k) => [pt(0, -k * t), pt(w, -k * t), pt(w, top), pt(end, top), pt(end, top - w), pt(0, top - w)]),
    rect(0, top, end, top - w),
    ...Array.from({ length: n2 }, (_, i) => rect(w + i * t, top, end, top - w)),
  ]
  return {
    treads: treads.map((ring, j) => ({ outline: mirror(ring), top: (j + 1) * rise })),
    layers: layers.map((ring) => mirror(tidy(ring))),
    foot: footOf(props),
    well: mirror(layers[0]),
    height: atLeast(1, props.height),
  }
}

export const lStair: ParametricKind = {
  kind: 'arch.stair.l',
  category: 'architecture',
  label: 'Stair, L-shaped',
  description: 'Climbs upward on the sheet, then turns a quarter on a landing.',
  params: [WIDTH, STEPS(14), { key: 'before', label: 'Steps before turn', type: 'number', default: 7 }, TREAD, TURN, RISE, GOES],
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
  build({ width, steps, before, tread, turn }) {
    const w = atLeast(1, width)
    const t = atLeast(1, tread)
    const n1 = count(before)
    const n2 = count(steps - n1)
    const top = -n1 * t
    const end = w + n2 * t
    const prims: Primitive[] = [outline([pt(0, 0), pt(w, 0), pt(w, top), pt(end, top), pt(end, top - w), pt(0, top - w)])]
    for (let i = 1; i <= n1; i++) prims.push(line([pt(0, -i * t), pt(w, -i * t)]))
    for (let i = 0; i < n2; i++) prims.push(line([pt(w + i * t, top - w), pt(w + i * t, top)]))
    prims.push(...walkLine([pt(w / 2, -t / 2), pt(w / 2, top - w / 2), pt(end - t / 2, top - w / 2)], Math.min(w, t) * 0.35))
    return turn === 'Left' ? mirrorAlong(prims, w) : prims
  },
  ...inViews(lFlights),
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
  const treads = [
    ...Array.from({ length: n1 }, (_, k) => rect(0, -k * t, w, -(k + 1) * t)),
    rect(0, top, far, top - w),
    ...Array.from({ length: n2 }, (_, i) => rect(w + g, top + i * t, far, top + (i + 1) * t)),
  ]
  const layers = [
    ...Array.from({ length: n1 }, (_, k) => [pt(0, -k * t), pt(w, -k * t), pt(w, top), pt(w + g, top), pt(w + g, back), pt(far, back), pt(far, top - w), pt(0, top - w)]),
    [pt(0, top), pt(w + g, top), pt(w + g, back), pt(far, back), pt(far, top - w), pt(0, top - w)],
    ...Array.from({ length: n2 }, (_, i) => [pt(w + g, back), pt(far, back), pt(far, top + i * t), pt(w + g, top + i * t)]),
  ]
  return {
    treads: treads.map((ring, j) => ({ outline: mirror(ring), top: (j + 1) * rise })),
    layers: layers.map((ring) => mirror(tidy(ring))),
    foot: footOf(props),
    well: mirror(tidy(layers[0])),
    height: atLeast(1, props.height),
  }
}

export const uStair: ParametricKind = {
  kind: 'arch.stair.u',
  category: 'architecture',
  label: 'Stair, U-shaped',
  description: 'Climbs upward on the sheet, turns half on a landing and comes back.',
  params: [WIDTH, STEPS(16), TREAD, { key: 'gap', label: 'Gap between flights', type: 'number', default: 100, unit: 'length' }, TURN, RISE, GOES],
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
  build({ width, steps, tread, gap, turn }) {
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
    prims.push(...walkLine(walk, Math.min(w, t) * 0.35))
    return turn === 'Left' ? mirrorAlong(prims, w) : prims
  },
  ...inViews(uFlights),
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
    treads: Array.from({ length: n }, (_, k) => ({ outline: flip(slice(column, outer, at(k), at(k + 1))), top: (k + 1) * rise })),
    layers: Array.from({ length: n }, (_, k) => flip(slice(column, outer, at(k), at(n)))),
    foot: footOf(props),
    well: arcPoints(pt(0, 0), outer, 0, 360, 48).slice(0, 48),
    height: atLeast(1, props.height),
    column,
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
  ],
  // Whichever way it is pulled, its radius follows: it stays round.
  box: {
    bounds: ({ radius }) => ({ left: -atLeast(1, radius), top: -atLeast(1, radius), right: atLeast(1, radius), bottom: atLeast(1, radius) }),
    resize: (_, { width, height }) => ({ radius: Math.round(atLeast(MIN_FLIGHT, Math.max(width ?? 0, height ?? 0) / 2)) }),
  },
  build({ radius, inner, steps, sweep, clockwise }) {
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
    if (column > 0) prims.push({ kind: 'ellipse', cx: 0, cy: 0, rx: column, ry: column })
    for (let i = turn >= 360 ? 0 : 1; i < n; i++) {
      const angle = from + (turn * i) / n
      prims.push(line([arcPoints(centre, column, angle, angle, 1)[0], arcPoints(centre, outer, angle, angle, 1)[0]]))
    }
    const half = turn / n / 2
    const walk = arcPoints(centre, column + (outer - column) * 0.6, from + half, to - half, 64)
    prims.push(...walkLine(walk, (outer - column) * 0.12))
    return clockwise ? prims : prims.map((p) => transformPrimitive(p, { x: 0, y: 0, flipX: true }))
  },
  ...inViews(spiralFlights),
  // Its treads round its column, which stands from its foot to the floor above.
  solids: (props) => {
    const flights = spiralFlights(props)
    const column = flights.column > 0 ? [{ outline: arcPoints(pt(0, 0), flights.column, 0, 360, 24).slice(0, 24), bottom: flights.foot, top: flights.foot + flights.height }] : []
    return [...stairSolids(flights), ...column]
  },
}
