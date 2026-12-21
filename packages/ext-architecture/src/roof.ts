import type { KindSolid, ParametricKind, Primitive, Vec2 } from '@opencalque/core'
import { atLeast, clamp, DEPTH, pt, THIN, WIDTH } from './shared'

/*
 * A roof over a rectangle of walls (ARCHITECTURE, "Roofs"): flat, sloping one way (shed), with two
 * slopes and a gable at each end, or four slopes (hip). Its insertion point is a corner of the
 * walls' outer faces, its width along its own X (a gable's or a hip's ridge), its depth along its
 * own Y; its eaves reach `overhang` past the walls all round, as high above the floor as the
 * object's `z` (the top of the walls). On the plan it is drawn as what is overhead is, dashed and
 * see-through: the eaves, the ridge and the hips, never hiding the rooms under it. In elevations
 * and 3D views it stands on the walls, and the sun casts its shade.
 */

/** The shapes of roof, as stored in drawings. */
export const ROOF_SHAPES = ['Gable', 'Hip', 'Shed', 'Flat']

/** How a roof's lines are drawn on the plan: dashed, as what is above the cut is. */
const OVERHEAD = { strokeWidth: 0.5, dash: [16, 8] }

/** The steepest and the flattest a sloping roof is drawn, in degrees. */
const PITCH = { min: 1, max: 75 }
/** The most a roof reaches past its walls, and the thickest it is, in mm. */
const MOST_OVERHANG = 5000
const THICKNESS = { min: 20, max: 2000 }

/** A roof worked out from its parameters, in its own coordinates. */
interface RoofShape {
  shape: string
  /** Its eaves, from (x0, y0) to (x1, y1): the walls' rectangle grown by the overhang. */
  x0: number
  y0: number
  x1: number
  y1: number
  /** How thick it is at its eaves, and how much higher its ridge's top is than that. */
  thickness: number
  rise: number
  /** Its ridge on the plan (a hip's along its longer side), none for a flat or a shed roof. */
  ridge: [Vec2, Vec2] | null
}

function roofShape(props: Record<string, any>): RoofShape {
  const w = atLeast(500, Number(props.width) || 0)
  const d = atLeast(500, Number(props.depth) || 0)
  const o = clamp(Number(props.overhang) || 0, 0, MOST_OVERHANG)
  const thickness = clamp(Number(props.thickness) || THICKNESS.min, THICKNESS.min, THICKNESS.max)
  const shape = ROOF_SHAPES.includes(props.shape) ? props.shape : 'Gable'
  const slope = Math.tan((clamp(Number(props.pitch) || PITCH.min, PITCH.min, PITCH.max) * Math.PI) / 180)
  const [x0, y0, x1, y1] = [-o, -o, w + o, d + o]
  const [W, D] = [x1 - x0, y1 - y0]
  const [xm, ym] = [(x0 + x1) / 2, (y0 + y1) / 2]
  const base = { shape, x0, y0, x1, y1, thickness }
  if (shape === 'Flat') return { ...base, rise: 0, ridge: null }
  if (shape === 'Shed') return { ...base, rise: slope * D, ridge: null }
  if (shape === 'Gable') return { ...base, rise: (slope * D) / 2, ridge: [pt(x0, ym), pt(x1, ym)] }
  // A hip: each side slopes alike, so the ridge runs along the longer side, as far from each end as from the eaves beside it.
  return W >= D
    ? { ...base, rise: (slope * D) / 2, ridge: [pt(x0 + D / 2, ym), pt(x1 - D / 2, ym)] }
    : { ...base, rise: (slope * W) / 2, ridge: [pt(xm, y0 + W / 2), pt(xm, y1 - W / 2)] }
}

/** The eaves as one line all round, not a closed shape: an object's closed shapes hide what is under them and take a click anywhere inside. */
const round = (r: RoofShape): Vec2[] => [pt(r.x0, r.y0), pt(r.x1, r.y0), pt(r.x1, r.y1), pt(r.x0, r.y1), pt(r.x0, r.y0)]
const corners = (r: RoofShape): Vec2[] => [pt(r.x0, r.y0), pt(r.x1, r.y0), pt(r.x1, r.y1), pt(r.x0, r.y1)]
const path = (points: Vec2[], style: Partial<Primitive> = THIN): Primitive => ({ kind: 'path', points, ...style }) as Primitive
const closed = (points: Vec2[]): Primitive => ({ kind: 'path', points, closed: true, ...THIN })

/** On the plan: the eaves, the ridge and the hips, dashed; a shed roof's slope by an arrow down it. */
function plan(props: Record<string, any>): Primitive[] {
  const r = roofShape(props)
  const prims = [path(round(r), OVERHEAD)]
  if (r.shape === 'Gable' && r.ridge) prims.push(path(r.ridge, OVERHEAD))
  if (r.shape === 'Hip' && r.ridge) {
    const [a, b] = r.ridge
    const [p0, p1, p2, p3] = corners(r)
    // Each corner to the nearer end of the ridge.
    const alongX = a.y === b.y
    prims.push(path([a, b], OVERHEAD))
    for (const [corner, end] of alongX ? ([[p0, a], [p3, a], [p1, b], [p2, b]] as const) : ([[p0, a], [p1, a], [p3, b], [p2, b]] as const)) prims.push(path([corner, end], OVERHEAD))
  }
  if (r.shape === 'Shed') {
    // Down the slope, from its high side (its own -Y) to its low side.
    const [xm, ym] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2]
    const reach = (r.y1 - r.y0) / 4
    const head = Math.min(reach / 2, 400)
    prims.push(path([pt(xm, ym - reach), pt(xm, ym + reach)]), path([pt(xm - head / 2, ym + reach - head), pt(xm, ym + reach), pt(xm + head / 2, ym + reach - head)]))
  }
  return prims
}

/**
 * Seen from its long side, its own +Y (and from behind, the same): the edge of its eaves, then its
 * slopes up to its ridge. X along its own X, Y up from its eaves (negative).
 */
function front(props: Record<string, any>): Primitive[] {
  const r = roofShape(props)
  const [t, top] = [r.thickness, r.thickness + r.rise]
  const prims = [closed([pt(r.x0, 0), pt(r.x1, 0), pt(r.x1, -t), pt(r.x0, -t)])]
  if (r.rise <= 0) return prims
  if (r.shape === 'Hip' && r.ridge && r.ridge[0].y !== r.ridge[1].y) prims.push(closed([pt(r.x0, -t), pt(r.x1, -t), pt((r.x0 + r.x1) / 2, -top)]))
  else if (r.shape === 'Hip' && r.ridge) prims.push(closed([pt(r.x0, -t), pt(r.x1, -t), pt(r.ridge[1].x, -top), pt(r.ridge[0].x, -top)]))
  else prims.push(closed([pt(r.x0, -t), pt(r.x1, -t), pt(r.x1, -top), pt(r.x0, -top)]))
  return prims
}

/** Seen from an end, its own X: a gable or a hip end, or a shed's slope from its high side. X along its own Y. */
function side(props: Record<string, any>): Primitive[] {
  const r = roofShape(props)
  const [t, top] = [r.thickness, r.thickness + r.rise]
  const prims = [closed([pt(r.y0, 0), pt(r.y1, 0), pt(r.y1, -t), pt(r.y0, -t)])]
  if (r.rise <= 0) return prims
  const ym = (r.y0 + r.y1) / 2
  if (r.shape === 'Shed') prims.push(closed([pt(r.y0, -t), pt(r.y1, -t), pt(r.y0, -top)]))
  else if (r.shape === 'Hip' && r.ridge && r.ridge[0].y !== r.ridge[1].y) prims.push(closed([pt(r.y0, -t), pt(r.y1, -t), pt(r.ridge[1].y, -top), pt(r.ridge[0].y, -top)]))
  else prims.push(closed([pt(r.y0, -t), pt(r.y1, -t), pt(ym, -top)]))
  return prims
}

/**
 * In 3D: a shell, each slope a slab as thick as the roof (measured upright) whose underside rises
 * from its eaves, level with the top of the walls, to the ridge (`bottoms`, `tops`): two for a
 * gable, its ends open for the walls under them to close; four for a hip; one for a shed; a flat
 * roof one level slab. The space under it is open: the walls and ceilings under it stop at its
 * underside (`underroofs.ts` in the core), and its eaves' edge is as thick as before.
 */
function solids(props: Record<string, any>): KindSolid[] {
  const r = roofShape(props)
  if (r.rise <= 0) return [{ outline: corners(r), bottom: 0, top: r.thickness }]
  const slope = (outline: Vec2[], under: number[]): KindSolid => ({ outline, bottom: Math.min(...under), top: Math.max(...under) + r.thickness, bottoms: under, tops: under.map((z) => z + r.thickness) })
  const [p0, p1, p2, p3] = corners(r)
  const rise = r.rise
  if (r.shape === 'Shed') return [slope([p0, p1, p2, p3], [rise, rise, 0, 0])]
  if (!r.ridge) return [{ outline: corners(r), bottom: 0, top: r.thickness }]
  const [a, b] = r.ridge
  if (r.shape === 'Gable')
    return [
      slope([p0, p1, b, a], [0, 0, rise, rise]),
      slope([a, b, p2, p3], [rise, rise, 0, 0]),
    ]
  // A hip: along its longer side, a slope each side up to the ridge, and a slope up to each end of it.
  return a.y === b.y
    ? [slope([p0, p1, b, a], [0, 0, rise, rise]), slope([a, b, p2, p3], [rise, rise, 0, 0]), slope([p3, p0, a], [0, 0, rise]), slope([p1, p2, b], [0, 0, rise])]
    : [slope([p0, a, b, p3], [0, rise, rise, 0]), slope([p1, p2, b, a], [0, 0, rise, rise]), slope([p0, p1, a], [0, 0, rise]), slope([p2, p3, b], [0, 0, rise])]
}

export const roof: ParametricKind = {
  kind: 'arch.roof',
  label: 'Roof',
  category: 'architecture',
  description:
    'Over the walls, its eaves as far out as its overhang, at its height above the floor: the top of the walls. Pull its sides to fit them, or select the walls and use Roof over the walls. A gable or a hip has its ridge along its width. An L-shaped house takes two roofs.',
  params: [
    { key: 'shape', label: 'Shape', type: 'string', default: 'Gable', options: ROOF_SHAPES },
    { ...WIDTH, default: 10000 },
    DEPTH(8000),
    { key: 'overhang', label: 'Overhang', type: 'number', default: 500, unit: 'length' },
    { key: 'pitch', label: 'Pitch', type: 'number', default: 35, unit: 'angle', under: 'shape', shown: ({ shape }) => shape !== 'Flat' },
    { key: 'thickness', label: 'Thickness', type: 'number', default: 250, unit: 'length' },
  ],
  // Resized by its eaves, which its sides are; its width and depth are the walls' under them.
  box: {
    bounds: (props) => {
      const r = roofShape(props)
      return { left: r.x0, top: r.y0, right: r.x1, bottom: r.y1 }
    },
    resize: (props, size) => {
      const o = 2 * clamp(Number(props.overhang) || 0, 0, MOST_OVERHANG)
      return {
        ...(size.width === undefined ? {} : { width: Math.round(atLeast(500, size.width - o)) }),
        ...(size.height === undefined ? {} : { depth: Math.round(atLeast(500, size.height - o)) }),
      }
    },
  },
  standsAt: 2500,
  overhead: ({ width, depth }) => {
    const [w, d] = [atLeast(500, Number(width) || 0), atLeast(500, Number(depth) || 0)]
    return [pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)]
  },
  height: (props) => {
    const r = roofShape(props)
    return r.thickness + r.rise
  },
  build: plan,
  front,
  back: front,
  side,
  solids,
}
