import type { BuildEnv, KindSolid, ParametricKind, Primitive, Vec2 } from '@opencalque/core'
import { clamp, pt } from './shared'

/*
 * What goes through a roof (#94, #112; ARCHITECTURE, "Roofs"): a roof window, set in the slope over
 * it as a Velux is, and a roof opening, where the roof is not, for a storey above going up through
 * a lower roof. Each is placed on the plan of the roof, over it, and cuts every slope over it
 * (`roof` of its kind): neither knows the roof, which `massing` finds by where it is. On the plan
 * each is drawn as what is overhead is, dashed and see-through, as the roof's lines are.
 */

/** How what is overhead is drawn on the plan: dashed, as the roof's lines are. */
const OVERHEAD = { strokeWidth: 0.5, dash: [16, 8] }

/** The sizes they take, in mm; a value from a file outside them is brought within. */
const WINDOW_SIDE = { min: 300, max: 4000 }
const OPENING_SIDE = { min: 100, max: 100000 }
/** How wide a roof window's frame is round its glass, along the slope as across it, in mm. */
const FRAME = 60
/** How far a roof window's frame stands over the roof's top, in mm, and how far its glass is under the frame's top. */
const PROUD = 80
const GLASS = { under: 25, thick: 20 }
/** How thick a roof is taken to be where it does not say, in mm. */
const ROOF = 250

const size = (value: unknown, fallback: number, range: { min: number; max: number }) => clamp(Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : fallback, range.min, range.max)
const rectangle = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]
/** A rectangle as one open line round it, not a closed shape: an object's closed shapes hide what is under them and take a click anywhere inside. */
const round = (ring: Vec2[], style: object = OVERHEAD): Primitive => ({ kind: 'path', points: [...ring, ring[0]], ...style }) as Primitive

// ——— A roof window ———

/** How much shorter than along the slope a length is on the plan, told the slope (`BuildEnv.pitch`): 1 where no roof is. */
const onPlan = (env: BuildEnv | undefined) => Math.cos((clamp(Number(env?.pitch) || 0, 0, 85) * Math.PI) / 180)

/** Its sizes: across the slope (`width`), and along it (`length`) as the slope makes it on the plan. Half of each, from its middle. */
function halves(props: Record<string, any>, env?: BuildEnv) {
  const width = size(props.width, 780, WINDOW_SIDE)
  const length = size(props.length, 980, WINDOW_SIDE)
  return { x: width / 2, y: (length * onPlan(env)) / 2, along: length / 2 }
}

/** On the plan: its frame and its glass, dashed, as what is overhead. */
function windowPlan(props: Record<string, any>, env: BuildEnv): Primitive[] {
  const { x, y, along } = halves(props, env)
  // The frame as wide along the slope as across it, shorter on the plan as the window is.
  const fy = FRAME * (y / along)
  return [round(rectangle(-x, -y, x, y)), round(rectangle(-x + FRAME, -y + fy, x - FRAME, y - fy), { strokeWidth: 0.35, dash: [8, 6] })]
}

/**
 * In 3D, in the slope (`massing` lays its heights over the roof's underside there): its frame
 * lining the hole from the underside to a little over the roof's top, its glass within it.
 */
function windowSolids(props: Record<string, any>, env: BuildEnv): KindSolid[] {
  const { x, y, along } = halves(props, env)
  const fy = FRAME * (y / along)
  const top = (Number(env.roofThickness) > 0 ? Number(env.roofThickness) : ROOF) + PROUD
  const glass = rectangle(-x + FRAME, -y + fy, x - FRAME, y - fy)
  return [
    { outline: rectangle(-x, -y, x, y), holes: [glass], bottom: 0, top },
    { outline: glass, bottom: top - GLASS.under - GLASS.thick, top: top - GLASS.under, finish: 'glass' },
  ]
}

export const roofWindow: ParametricKind = {
  kind: 'arch.roofwindow',
  label: 'Roof window',
  category: 'architecture',
  description:
    'A window set in the slope of a roof, as a Velux is: placed over a roof on its plan, it turns down the slope. Width across the slope, Length along it, as makers give them; shorter on the plan as the slope is steep. In 3D it goes through the roof and the ceiling under it.',
  params: [
    { key: 'width', label: 'Width', type: 'number', default: 780, unit: 'length' },
    { key: 'length', label: 'Length', type: 'number', default: 980, unit: 'length' },
  ],
  // Resized by its sides on the plan, its length along the slope as long as the plan's makes it.
  box: {
    bounds: (props, env) => {
      const { x, y } = halves(props, env)
      return { left: -x, top: -y, right: x, bottom: y }
    },
    resize: (props, sides, env) => ({
      ...(sides.width === undefined ? {} : { width: Math.round(clamp(sides.width, WINDOW_SIDE.min, WINDOW_SIDE.max)) }),
      ...(sides.height === undefined ? {} : { length: Math.round(clamp(sides.height / onPlan(env), WINDOW_SIDE.min, WINDOW_SIDE.max)) }),
    }),
  },
  roof: {
    cut: (props, env) => {
      const { x, y } = halves(props, env)
      return rectangle(-x, -y, x, y)
    },
  },
  build: windowPlan,
  solids: windowSolids,
  // Not in elevations yet: they do not follow the roof's slopes (ARCHITECTURE, "Roofs").
  front: () => [],
  back: () => [],
  side: () => [],
}

// ——— A roof opening ———

const openingHalves = (props: Record<string, any>) => ({ x: size(props.width, 3000, OPENING_SIDE) / 2, y: size(props.length, 3000, OPENING_SIDE) / 2 })

export const roofOpening: ParametricKind = {
  kind: 'arch.roofopening',
  label: 'Roof opening',
  category: 'architecture',
  description:
    'Where the roofs over it are not: a rectangle about its middle, Width along X, Length along Y, on the plan of the roof. A storey above goes up through a lower roof there: in 3D the roof is cut out, and the walls and ceilings under it stand as where no roof is.',
  params: [
    { key: 'width', label: 'Width', type: 'number', default: 3000, unit: 'length' },
    { key: 'length', label: 'Length', type: 'number', default: 3000, unit: 'length' },
  ],
  box: {
    bounds: (props) => {
      const { x, y } = openingHalves(props)
      return { left: -x, top: -y, right: x, bottom: y }
    },
    resize: (props, sides) => ({
      ...(sides.width === undefined ? {} : { width: Math.round(clamp(sides.width, OPENING_SIDE.min, OPENING_SIDE.max)) }),
      ...(sides.height === undefined ? {} : { length: Math.round(clamp(sides.height, OPENING_SIDE.min, OPENING_SIDE.max)) }),
    }),
  },
  roof: {
    open: true,
    cut: (props) => {
      const { x, y } = openingHalves(props)
      return rectangle(-x, -y, x, y)
    },
  },
  // Its outline and its diagonals, dashed: a void overhead.
  build: (props) => {
    const { x, y } = openingHalves(props)
    return [round(rectangle(-x, -y, x, y)), { kind: 'path', points: [pt(-x, -y), pt(x, y)], ...OVERHEAD }, { kind: 'path', points: [pt(-x, y), pt(x, -y)], ...OVERHEAD }]
  },
  // Nothing of it stands: it is where the roof is not.
  solids: () => [],
  front: () => [],
  back: () => [],
  side: () => [],
}
