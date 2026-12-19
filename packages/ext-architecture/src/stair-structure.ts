import { convexHull, CUT_FILL, scale, sub, unionRings, type KindSolid, type ParamDef, type Primitive, type Vec2, type ViewCut } from '@opencalque/core'
import { atLeast, clamp, line, outline, pt } from './shared'

/*
 * What a stair is built of under its treads, in 3D and in views: solid down to the floor, a sloping
 * slab, treads on two stringers or on one under their middle, or treads fixed into the wall with
 * nothing under them; and the nosing of its treads, over the riser below. A stair solid and with no
 * nosing is drawn as it always was (`stairs.ts`); every other is drawn here.
 *
 * Each part of a stair (a flight's slab, a stringer, a tread, a landing) is a profile, a height
 * against how far along its flight, swept across the flight: in 3D, that profile cut into slabs one
 * over the other, each from its outline at its bottom to its outline at its top; in views, those
 * slabs seen from the side, the nearest over the furthest, with the profile's edges drawn on them.
 */

export const STRUCTURE: ParamDef = {
  key: 'structure',
  label: 'Structure',
  type: 'string',
  default: 'Solid',
  options: ['Solid', 'Slab', 'Stringers', 'Centre stringer', 'Cantilevered'],
}
/** Treads with nothing under them but what holds them: no risers. */
const open = (structure: unknown) => structure === 'Stringers' || structure === 'Centre stringer' || structure === 'Cantilevered'
/** How thick a sloping slab is, square to its slope. */
export const SLAB: ParamDef = { key: 'slab', label: 'Slab thickness', type: 'number', default: 150, unit: 'length', under: 'structure', shown: (props) => props.structure === 'Slab' }
export const TREAD_THICKNESS: ParamDef = {
  key: 'treadThickness',
  label: 'Tread thickness',
  type: 'number',
  default: 40,
  unit: 'length',
  under: 'structure',
  shown: (props) => open(props.structure),
}
/** How far each tread reaches past the riser under it, in 3D and in views. The plan draws the edges of the treads, where the nosing is. */
export const NOSING: ParamDef = { key: 'nosing', label: 'Nosing', type: 'number', default: 0, unit: 'length' }

/** The most a nosing reaches, of the depth of a tread: past it, a riser would stand nearer the back of its tread than its edge. */
export const MOST_NOSING = 0.5

/** Whether a stair is drawn as it always was: solid, with no nosing. */
export const plainStair = (props: Record<string, any>) => (props.structure ?? 'Solid') === 'Solid' && !(Number(props.nosing) > 0)

/** The stair is white where it is seen, so that it hides what is behind it, as its 3D solid does. */
export const SEEN = '#ffffff'

/** How a nosing ends under its tread, on a stair with risers: as deep as a tread board, at most a third of a rise. */
const LIP = 40
/** A stringer: how thick across, and how deep square to its slope. */
const STRINGER = { thick: 50, deep: 250 }
/** How far the side stringers rise over the edges of the treads. */
const OVER = 30
/** The furthest a slab of a spiral turns from its bottom to its top, in degrees: more, and the line view creases it. */
const MOST_TWIST = 20
/** The longest straight stretch round a spiral, in degrees. */
const ARC_STEP = 6

/**
 * Where a flight is on the plan: the point `u` treads along it and `v` across it, in the stair's
 * own coordinates; how far it turns for each tread (0 straight); and how long a tread is along it,
 * in mm, where it is walked.
 */
export interface Run {
  at(u: number, v: number): Vec2
  turn: number
  going: number
}

/** A straight flight from `origin`, climbing along `climb`, its width along `side`, its treads `going` deep. */
export function straightRun(origin: Vec2, climb: Vec2, side: Vec2, going: number, place: (p: Vec2) => Vec2 = (p) => p): Run {
  return { at: (u, v) => place(pt(origin.x + climb.x * u * going + side.x * v, origin.y + climb.y * u * going + side.y * v)), turn: 0, going }
}

/** A spiral round the origin, from the bottom of the circle by `perTread` degrees a tread, its width from `column` out; mirrored when it turns the other way. */
export function spiralRun(column: number, perTread: number, going: number, clockwise: boolean): Run {
  return {
    at: (u, v) => {
      const a = ((90 + perTread * u) * Math.PI) / 180
      const r = column + v
      return pt((clockwise ? 1 : -1) * r * Math.cos(a), r * Math.sin(a))
    },
    turn: perTread,
    going,
  }
}

/** A flight of a stair: where it is, its treads, how high it starts, how wide it is, whether it starts from a landing, and the landing it arrives on. */
export interface Flight {
  run: Run
  n: number
  /** How high it starts over the stair's foot. */
  base: number
  width: number
  after?: boolean
  /** Past its last tread along its run: how deep (in treads of it) and how wide from its side at v = 0. */
  landing?: { depth: number; width: number }
}

/** What a stair is built of, from its parameters: its structure, its rise, its nosing and how thick its slab and treads are, in mm. */
export interface Build {
  structure: string
  rise: number
  nosing: number
  slab: number
  tread: number
}

export const buildOf = (props: Record<string, any>, rise: number): Build => ({
  structure: String(props.structure ?? 'Solid'),
  rise,
  nosing: atLeast(0, Number(props.nosing) || 0),
  slab: atLeast(1, Number(props.slab) || 150),
  tread: atLeast(1, Number(props.treadThickness) || 40),
})

type P = [number, number]

/** A part of a stair: a profile, [u, height over the stair's foot], swept across its run from v[0] to v[1]; cut across at `cuts` for views to know what is nearer. */
interface Part {
  run: Run
  profile: P[]
  v: [number, number]
  cuts?: number[]
}

/** A slab of a stair in 3D: from its outline at height `z0` to its outline, point for point, at `z1`. */
interface Slab {
  ring0: Vec2[]
  ring1: Vec2[]
  z0: number
  z1: number
}
/**
 * A line of a stair in 3D, where two of its faces meet: for each stretch of it, which way on the
 * plan those faces look out of it (a level face looks nowhere). A view draws the stretches where
 * one of them looks its way.
 */
interface Edge {
  points: { at: Vec2; z: number }[]
  faces: Vec2[][]
}
/** What views draw as one: a part, or the stretch of it between two cuts. */
interface Element {
  slabs: Slab[]
  edges: Edge[]
  /** Drawn round as views see it, rather than by its edges: a spiral's column, round, whose sides are not edges. */
  outlined?: boolean
}

const rect = (u0: number, u1: number, z0: number, z1: number): P[] => [
  [u0, z0],
  [u1, z0],
  [u1, z1],
  [u0, z1],
]
const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i)

/** The part of a polygon on one side of a level: above `z` (`keep` 1) or below it (-1). */
function clipLevel(poly: P[], z: number, keep: 1 | -1): P[] {
  const out: P[] = []
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length]
    const [fp, fq] = [(p[1] - z) * keep, (q[1] - z) * keep]
    if (fp >= 0) out.push(p)
    if ((fp > 0 && fq < 0) || (fp < 0 && fq > 0)) out.push([p[0] + ((q[0] - p[0]) * fp) / (fp - fq), z])
  })
  return out
}

/** A profile without a point repeated after itself, nor one in the middle of a straight stretch. */
function tidy(profile: P[]): P[] {
  const kept = profile.filter((p, i) => {
    const q = profile[(i + 1) % profile.length]
    return Math.abs(p[0] - q[0]) > 1e-9 || Math.abs(p[1] - q[1]) > 1e-6
  })
  return kept.filter((p, i) => {
    const o = kept[(i + kept.length - 1) % kept.length]
    const q = kept[(i + 1) % kept.length]
    // In u and in mm alike: a straight stretch is straight in both.
    return Math.abs((p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0])) > 1e-9
  })
}

/**
 * The parts of a flight. Solid: down to the floor under each tread. Slab: a slab under the treads,
 * `slab` thick square to the slope, level under a landing, its underside meeting the floor and
 * the landings. Open: the treads alone, `tread` thick, each reaching over the one below by the
 * nosing, on two stringers housing their ends, on one under their back edges, or on nothing; a
 * landing as deep as the stringers, or as a tread on nothing.
 */
function flightParts(flight: Flight, build: Build): Part[] {
  const { run, n, base, width, landing } = flight
  const r = build.rise
  const t = run.going
  const nu = clamp(build.nosing / t, 0, MOST_NOSING)
  const cos = t / Math.hypot(t, r)
  const top = (k: number) => base + (k + 1) * r
  const arrival = top(n)
  const end = n + (landing?.depth ?? 0)
  const parts: Part[] = []
  if (!open(build.structure)) {
    const lip = Math.min(LIP, r / 3)
    const steps = n + (landing ? 1 : 0)
    // From the foot of its first riser up its treads, the landing the last of them.
    const saw: P[] = []
    for (let k = 0; k < steps; k++) {
      saw.push([k + nu, k === 0 ? base : top(k - 1)])
      if (nu > 0) saw.push([k + nu, top(k) - lip], [k, top(k) - lip])
      saw.push([k, top(k)])
    }
    saw.push([end, top(steps - 1)])
    let profile: P[]
    if (build.structure === 'Slab') {
      const dv = build.slab / cos
      const lo = flight.after ? base - dv : 0
      const hi = landing ? arrival - dv : Infinity
      const under = (u: number) => clamp(base + (u - nu) * r - dv, lo, hi)
      const start = flight.after ? 0 : nu
      const bends = [nu + (hi - base + dv) / r, nu + (lo - base + dv) / r].filter((u) => u > start && u < end)
      profile = [...(flight.after ? [[0, base] as P] : []), ...saw, ...[end, ...bends, start].map((u): P => [u, under(u)])]
    } else profile = [...(flight.after ? [[0, 0] as P, [0, base] as P] : []), ...saw, [end, 0]]
    parts.push({ run, profile: tidy(profile), v: [0, width], cuts: range(1, steps) })
    // What of a landing is past this flight's side: over the gap and the next flight.
    if (landing && landing.width > width + 1) {
      const bottom = build.structure === 'Slab' ? arrival - build.slab / cos : 0
      parts.push({ run, profile: rect(n, end, bottom, arrival), v: [width, landing.width] })
    }
    return parts
  }
  const tt = clamp(build.tread, 1, r * 0.9)
  const deep = STRINGER.deep / cos
  const floor = build.structure === 'Cantilevered' ? tt : deep
  const lo = flight.after ? base - floor : 0
  const thick = Math.min(STRINGER.thick, width / 4)
  const [v0, v1] = build.structure === 'Stringers' ? [thick, width - thick] : [0, width]
  for (let k = 0; k < n; k++) parts.push({ run, profile: rect(k, Math.min(k + 1 + nu, n), top(k) - tt, top(k)), v: [v0, v1] })
  if (landing) parts.push({ run, profile: rect(n, end, arrival - floor, arrival), v: [0, landing.width] })
  /** A beam along the flight, its top `from` high at its start and rising a rise a tread, `deep` deep, between the levels `lo` and `hi`. */
  const beam = (from: number, hi: number, v: [number, number]) => {
    const poly: P[] = [
      [0, from - deep],
      [n, from + n * r - deep],
      [n, from + n * r],
      [0, from],
    ]
    const profile = clipLevel(clipLevel(poly, lo, 1), hi, -1)
    if (profile.length >= 3) parts.push({ run, profile: tidy(profile), v, cuts: range(1, n) })
  }
  if (build.structure === 'Stringers') {
    // Over the front edges of the treads, by a little.
    beam(base + r + OVER, arrival, [0, thick])
    beam(base + r + OVER, arrival, [width - thick, width])
  } else if (build.structure === 'Centre stringer') {
    // Under the back edges of the treads.
    const wide = clamp(width * 0.15, 80, 200)
    beam(base - nu * r - tt, arrival - tt, [width / 2 - wide / 2, width / 2 + wide / 2])
  }
  return parts
}

/** A slab's outline round a stretch of a run, from `a` to `b` along it and `v0` to `v1` across, `segments` straight pieces along it; never less than a millimetre long. */
function around(run: Run, a: number, b: number, v0: number, v1: number, segments: number): Vec2[] {
  const least = 1 / run.going
  if (b - a < least) [a, b] = [(a + b) / 2 - least / 2, (a + b) / 2 + least / 2]
  const us = Array.from({ length: segments + 1 }, (_, i) => a + ((b - a) * i) / segments)
  const ring = [...us.map((u) => run.at(u, v0)), ...[...us].reverse().map((u) => run.at(u, v1))]
  // Round a spiral with no column, its inner side is the centre, once.
  return ring.filter((p, i) => i === 0 || p.x !== ring[i - 1].x || p.y !== ring[i - 1].y)
}

const segmentsOf = (run: Run, du: number) => (run.turn ? Math.max(1, Math.ceil((Math.abs(du) * run.turn) / ARC_STEP)) : 1)

/**
 * A profile cut into pieces one over the other between the heights of its corners, each from u =
 * a0 to b0 at z0 to a1 to b1 at z1, its sides straight between them; and across, at each of `cuts`.
 */
function pieces(profile: P[], cuts: number[]) {
  const edges = profile.map((p, i): [P, P] => [p, profile[(i + 1) % profile.length]])
  const levels = new Set(profile.map((p) => p[1]))
  for (const c of cuts) for (const [p, q] of edges) if ((p[0] - c) * (q[0] - c) < 0 && p[1] !== q[1]) levels.add(p[1] + ((q[1] - p[1]) * (c - p[0])) / (q[0] - p[0]))
  const zs = [...levels].sort((a, b) => a - b)
  const uAt = ([p, q]: [P, P], z: number) => p[0] + ((q[0] - p[0]) * (z - p[1])) / (q[1] - p[1])
  const out: { z0: number; z1: number; a0: number; b0: number; a1: number; b1: number }[] = []
  for (let i = 0; i + 1 < zs.length; i++) {
    const [z0, z1] = [zs[i], zs[i + 1]]
    if (z1 - z0 < 1e-6) continue
    const zm = (z0 + z1) / 2
    const across = edges.filter(([p, q]) => (p[1] - zm) * (q[1] - zm) < 0).sort((e, f) => uAt(e, zm) - uAt(f, zm))
    for (let j = 0; j + 1 < across.length; j += 2) {
      const [left, right] = [across[j], across[j + 1]]
      const [a0, a1, b0, b1] = [uAt(left, z0), uAt(left, z1), uAt(right, z0), uAt(right, z1)]
      const inside = cuts.filter((c) => c > Math.max(a0, a1) + 1e-9 && c < Math.min(b0, b1) - 1e-9)
      const lefts: P[] = [[a0, a1], ...inside.map((c): P => [c, c])]
      const rights: P[] = [...inside.map((c): P => [c, c]), [b0, b1]]
      lefts.forEach(([la0, la1], k) => out.push({ z0, z1, a0: la0, a1: la1, b0: rights[k][0], b1: rights[k][1] }))
    }
  }
  return out
}

/** The slabs of a stretch of a part's profile, from u = a0 to b0 at z0 to a1 to b1 at z1: round a spiral, as many as keep each from turning too much. */
function slabsOf(run: Run, v: [number, number], { z0, z1, a0, a1, b0, b1 }: ReturnType<typeof pieces>[number]): Slab[] {
  const m = run.turn ? Math.max(1, Math.ceil((Math.max(Math.abs(a1 - a0), Math.abs(b1 - b0)) * run.turn) / MOST_TWIST)) : 1
  return range(0, m).map((j) => {
    const at = (f: number) => ({ a: a0 + (a1 - a0) * f, b: b0 + (b1 - b0) * f, z: z0 + (z1 - z0) * f })
    const [lo, hi] = [at(j / m), at((j + 1) / m)]
    const segments = Math.max(segmentsOf(run, lo.b - lo.a), segmentsOf(run, hi.b - hi.a))
    return { ring0: around(run, lo.a, lo.b, v[0], v[1], segments), ring1: around(run, hi.a, hi.b, v[0], v[1], segments), z0: lo.z, z1: hi.z }
  })
}

/** A part as views draw it: one element for each stretch between its cuts, each with its slabs and the edges of its profile on it. */
function elementsOf(part: Part): Element[] {
  const { run, profile, v } = part
  const cuts = [...(part.cuts ?? [])].sort((a, b) => a - b)
  const bounds = [-Infinity, ...cuts, Infinity]
  const elements: Element[] = bounds.slice(1).map(() => ({ slabs: [], edges: [] }))
  const bandOf = (u: number) => Math.max(0, bounds.findIndex((b, i) => u >= b && u < bounds[i + 1]))
  for (const piece of pieces(profile, cuts)) elements[bandOf((piece.a0 + piece.a1 + piece.b0 + piece.b1) / 4)].slabs.push(...slabsOf(run, v, piece))
  // Its edges: the profile on both its sides, and across at each corner, each with the faces it is
  // between: the side and the face the profile's edge sweeps across, or the faces of the two
  // edges at the corner. Which way each looks, out of the part, on the plan.
  const turning = profile.reduce((sum, p, i) => sum + p[0] * profile[(i + 1) % profile.length][1] - profile[(i + 1) % profile.length][0] * p[1], 0) > 0 ? 1 : -1
  const unit = (d: Vec2) => {
    const l = Math.hypot(d.x, d.y)
    return l < 1e-12 ? pt(0, 0) : pt(d.x / l, d.y / l)
  }
  const climbing = (u: number, side: number) => unit(sub(run.at(u + 1e-3, side), run.at(u - 1e-3, side)))
  const outward = (u: number, side: number) => unit(sub(run.at(u, side + 1e-3), run.at(u, side)))
  /** The way out of the face the profile's edge from p to q sweeps, at u along it: away from the inside of the profile. */
  const swept = (p: P, q: P, u: number, side: number) => scale(climbing(u, side), (q[1] - p[1]) * turning)
  const middle = (v[0] + v[1]) / 2
  profile.forEach((p, i) => {
    const q = profile[(i + 1) % profile.length]
    const o = profile[(i + profile.length - 1) % profile.length]
    elements[bandOf(p[0])].edges.push({
      points: [
        { at: run.at(p[0], v[0]), z: p[1] },
        { at: run.at(p[0], v[1]), z: p[1] },
      ],
      faces: [[swept(o, p, p[0], middle), swept(p, q, p[0], middle)]],
    })
    for (let k = 0; k + 1 < bounds.length; k++) {
      const [lo, hi] = [bounds[k], bounds[k + 1]]
      let [s0, s1] = [0, 1]
      if (p[0] === q[0]) {
        if (!(p[0] >= lo && p[0] < hi)) continue
      } else {
        const tOf = (u: number) => (u - p[0]) / (q[0] - p[0])
        const [t0, t1] = [tOf(lo), tOf(hi)].sort((x, y) => x - y)
        ;[s0, s1] = [Math.max(0, t0), Math.min(1, t1)]
        if (s1 - s0 < 1e-9) continue
      }
      const [u0, u1] = [p[0] + (q[0] - p[0]) * s0, p[0] + (q[0] - p[0]) * s1]
      const [h0, h1] = [p[1] + (q[1] - p[1]) * s0, p[1] + (q[1] - p[1]) * s1]
      const segments = segmentsOf(run, u1 - u0)
      const us = range(0, segments + 1).map((j) => u0 + ((u1 - u0) * j) / segments)
      v.forEach((side, end) => {
        const away = end === 0 ? -1 : 1
        elements[k].edges.push({
          points: us.map((u, j) => ({ at: run.at(u, side), z: h0 + ((h1 - h0) * j) / segments })),
          faces: us.slice(1).map((u, j) => {
            const at = (us[j] + u) / 2
            return [scale(outward(at, side), away), swept(p, q, at, side)]
          }),
        })
      })
    }
  })
  return elements.filter((e) => e.slabs.length > 0)
}

/** A stair built as `build` says: its flights, and a spiral's column, `radius` round and as high as the stair. */
export interface Stair {
  flights: Flight[]
  build: Build
  column?: { radius: number; height: number }
  /** How high its last riser goes, from its last tread, over the stair's foot (`riserTo`). */
  riser?: number
}

/** How thick a last riser is, along the flight, in mm: taken out of the back of the last tread. */
const RISER = 20

/**
 * How high the last riser of a stair goes, over its foot: the last rise is onto the floor it comes
 * up to, whose slab closes it when it is as thick as that rise. Higher, the rise left a gap under
 * the slab, through which one saw (the owner's drawing, December 2026): a stair with risers has its
 * last up to the slab's underside. Undefined where there is none to draw, or no floor is known.
 */
export function riserTo(props: Record<string, any>, rise: number): number | undefined {
  const slab = props.arrivalSlab
  if (typeof slab !== 'number' || open(props.structure) || rise - slab <= 1) return undefined
  return atLeast(1, props.height) - Math.max(0, slab)
}

/** The last riser of a stair (`riserTo`): across the back of its last tread, up from it. */
function riserPart({ flights, build, riser }: Stair): Part | null {
  const { run, n, base, width } = flights[flights.length - 1]
  const from = base + n * build.rise
  if (riser === undefined || riser - from <= 1) return null
  return { run, profile: rect(n - Math.min(0.5, RISER / run.going), n, from, riser), v: [0, width] }
}

/** The last riser of a stair as a solid on the plan, its heights over the stair's foot; null for none. */
export function lastRiser(stair: Stair): { outline: Vec2[]; bottom: number; top: number } | null {
  const part = riserPart(stair)
  if (!part) return null
  const [[u0, bottom], [u1], [, top]] = part.profile
  return { outline: around(part.run, u0, u1, part.v[0], part.v[1], segmentsOf(part.run, u1 - u0)), bottom, top }
}

function partsOf(stair: Stair): Part[] {
  const riser = riserPart(stair)
  return [...stair.flights.flatMap((flight) => flightParts(flight, stair.build)), ...(riser ? [riser] : [])]
}

/** A spiral's column, standing from the stair's foot. */
function columnSlab(column: Stair['column']): Slab | null {
  if (!column || column.radius <= 0) return null
  const ring = range(0, 24).map((i) => pt(column.radius * Math.cos((i * Math.PI) / 12), column.radius * Math.sin((i * Math.PI) / 12)))
  return { ring0: ring, ring1: ring, z0: 0, z1: column.height }
}

/** The solids of a stair, its foot `foot` from the floor it is drawn on: its parts cut only where their profiles bend. */
export function stairStructureSolids(stair: Stair, foot: number): KindSolid[] {
  const parts = partsOf(stair)
  const slabs = parts.flatMap((part) => pieces(part.profile, []).flatMap((piece) => slabsOf(part.run, part.v, piece)))
  const column = columnSlab(stair.column)
  return [...slabs, ...(column ? [column] : [])].map((s): KindSolid => ({ outline: s.ring0, bottom: foot + s.z0, top: foot + s.z1, ...(s.ring1 === s.ring0 ? {} : { upper: s.ring1 }) }))
}

/** A stair seen in an elevation or a section (`elementsView`). */
export function stairStructureView(stair: Stair, foot: number, view: 'front' | 'back' | 'side', cut?: ViewCut): Primitive[] {
  const elements = partsOf(stair).flatMap(elementsOf)
  const column = columnSlab(stair.column)
  if (column) elements.push({ slabs: [column], edges: [], outlined: true })
  return elementsView(elements, foot, view, cut)
}

const area = (ring: Vec2[]) => Math.abs(ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0)) / 2

/**
 * A stair seen in an elevation or a section, from its elements: in front (its own X across, seen
 * from its own +Y), behind, or from the side (its own Y across, seen from its own +X when nothing
 * says from where). Each element is filled white, so that it hides what is behind it, and the
 * stretches of its edges where a face looks towards the viewer are drawn on it, the furthest
 * element first. Where the view's line crosses it (`cut`), what is in front of the line is left
 * out, and where the line goes through it, it is cut, in grey, over all of that. Y goes down from
 * the floor.
 */
function elementsView(elements: Element[], foot: number, view: 'front' | 'back' | 'side', cut?: ViewCut): Primitive[] {
  const across = (p: Vec2) => (view === 'side' ? p.y : p.x)
  const toward = cut ? cut.toward : view === 'front' ? pt(0, 1) : view === 'back' ? pt(0, -1) : pt(1, 0)
  const near = (p: Vec2) => toward.x * p.x + toward.y * p.y
  const ahead = cut ? (p: Vec2) => near(p) - cut.at : null
  // Plus 0, so that the floor is at 0 and not at -0.
  const seen = (p: Vec2, z: number) => pt(across(p), -(foot + z) + 0)
  type Point = { at: Vec2; z: number }
  /** Where the line of the view crosses from a to b, if it does. */
  const crossing = (a: Point, b: Point): Point | null => {
    const [fa, fb] = [ahead!(a.at), ahead!(b.at)]
    if (!((fa < 0 && fb > 0) || (fa > 0 && fb < 0))) return null
    const s = fa / (fa - fb)
    return { at: pt(a.at.x + (b.at.x - a.at.x) * s, a.at.y + (b.at.y - a.at.y) * s), z: a.z + (b.z - a.z) * s }
  }
  const drawn: { depth: number; rings: Vec2[][]; lines: Vec2[][]; outlined?: boolean }[] = []
  const sections: Vec2[][] = []
  for (const element of elements) {
    const rings: Vec2[][] = []
    let [depth, counted] = [0, 0]
    for (const slab of element.slabs) {
      const n = slab.ring0.length
      const corners: Point[] = [...slab.ring0.map((at) => ({ at, z: slab.z0 })), ...slab.ring1.map((at) => ({ at, z: slab.z1 }))]
      let kept = corners
      if (ahead) {
        const sides: [Point, Point][] = range(0, n).flatMap((i) => [
          [corners[i], corners[(i + 1) % n]],
          [corners[n + i], corners[n + ((i + 1) % n)]],
          [corners[i], corners[n + i]],
        ])
        const on = [...corners.filter((c) => Math.abs(ahead(c.at)) < 1e-6), ...sides.flatMap(([a, b]) => crossing(a, b) ?? [])]
        if (on.length >= 3) {
          const section = convexHull(on.map((c) => seen(c.at, c.z)))
          if (area(section) > 1) sections.push(section)
        }
        kept = [...corners.filter((c) => ahead(c.at) <= 0), ...on]
      }
      if (kept.length < 3) continue
      const hull = convexHull(kept.map((c) => seen(c.at, c.z)))
      if (area(hull) < 1) continue
      rings.push(hull)
      for (const c of kept) [depth, counted] = [depth + near(c.at), counted + 1]
    }
    if (rings.length === 0) continue
    const lines: Vec2[][] = []
    for (const { points, faces } of element.edges) {
      let run: Vec2[] = []
      const flush = () => {
        if (run.length >= 2) lines.push(run)
        run = []
      }
      for (let j = 0; j + 1 < points.length; j++) {
        let [a, b] = [points[j], points[j + 1]]
        if (!faces[j].some((f) => near(f) > 1e-6)) {
          flush()
          continue
        }
        if (ahead) {
          const [fa, fb] = [ahead(a.at), ahead(b.at)]
          if (fa > 1e-6 && fb > 1e-6) {
            flush()
            continue
          }
          const x = crossing(a, b)
          if (x && fa > 0) [a, run] = [x, []]
          else if (x) b = x
        }
        const [pa, pb] = [seen(a.at, a.z), seen(b.at, b.z)]
        if (run.length === 0) run.push(pa)
        run.push(pb)
        if (ahead && ahead(points[j + 1].at) > 1e-6) flush()
      }
      flush()
    }
    drawn.push({ depth: depth / counted, rings, lines: lines.filter((points) => points.some((p) => Math.hypot(p.x - points[0].x, p.y - points[0].y) > 0.5)), outlined: element.outlined })
  }
  drawn.sort((a, b) => a.depth - b.depth)
  const prims: Primitive[] = []
  for (const { rings, lines, outlined } of drawn) {
    for (const { ring, hole } of unionRings(rings)) if (!hole) prims.push(outlined ? { ...outline(ring), fill: SEEN } : { kind: 'path', points: ring, closed: true, fill: SEEN, stroke: 'none', over: true })
    for (const points of lines) prims.push(line(points))
  }
  for (const { ring, hole } of unionRings(sections)) if (!hole) prims.push({ ...outline(ring, { strokeWidth: 1 }), fill: CUT_FILL })
  return prims
}
