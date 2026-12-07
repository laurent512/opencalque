import { CUT_FILL, type KindSolid, type ParametricKind, type Primitive, type Vec2, type ViewCut } from '@opencalque/core'
import { clamp, outline, pt } from './shared'
import { SEEN } from './stair-structure'

/*
 * A column: a post standing from the floor, rectangular or round, of a material as a wall is
 * (`material`), its insertion point at its middle. The plan cuts it as it cuts walls: its section
 * is filled in its material's look, as one with the walls of that material it stands in or against.
 * In elevations it is seen whole, white, hiding what is behind it, and cut in grey where the line of a
 * section goes through it; in 3D it is a block, or a round shaft.
 */

const SHAPES = ['Rectangular', 'Round']
/** The sides of a round column as the plan and the views draw it: enough for a smooth circle at any scale a plan is read at. */
const ROUND = 48
/** The sides of a round column in 3D: a turn of 22.5° from one face to the next, no crease in the line view (`.claude/skills/objects`). */
const ROUND_SOLID = 16
/** The sizes it takes, in mm: a post of a fence to a pillar of a hall; a value from a file outside them is brought within. */
const SIDE = { min: 20, max: 10000 }
const HEIGHT = { min: 100, max: 100000 }

const round = (props: Record<string, any>) => props.shape === 'Round'
const length = (value: unknown, fallback: number, range: { min: number; max: number }) => clamp(Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : fallback, range.min, range.max)

/** Its sizes across, from its middle: half its width (along its own X) and half its depth (along its own Y). */
function halves(props: Record<string, any>): { x: number; y: number } {
  if (round(props)) {
    const r = length(props.diameter, 300, SIDE) / 2
    return { x: r, y: r }
  }
  return { x: length(props.width, 300, SIDE) / 2, y: length(props.depth, 300, SIDE) / 2 }
}

const heightOf = (props: Record<string, any>) => length(props.height, 2500, HEIGHT)

/** Its section, in its own coordinates about its middle: a rectangle, or a circle of `sides` sides. */
function section(props: Record<string, any>, sides = ROUND): Vec2[] {
  const { x, y } = halves(props)
  if (!round(props)) return [pt(-x, -y), pt(x, -y), pt(x, y), pt(-x, y)]
  return Array.from({ length: sides }, (_, i) => {
    const a = (2 * Math.PI * i) / sides
    return pt(x * Math.cos(a), x * Math.sin(a))
  })
}

/** The part of `ring` where `inside` is at least 0 (a half-plane, `inside` linear), as Sutherland and Hodgman clip it. */
function clipped(ring: Vec2[], inside: (p: Vec2) => number): Vec2[] {
  const out: Vec2[] = []
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]]
    const [da, db] = [inside(a), inside(b)]
    if (da >= 0) out.push(a)
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db)
      out.push(pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t))
    }
  }
  return out
}

/**
 * Seen in an elevation, along its own X (`across` 'x', from in front or behind) or its own Y (from
 * its side): as wide as what of it is beyond the view's line, white so as to hide what is behind it,
 * and, where the line goes through it, its cut over that in grey from the floor to its top, as a wall cut is.
 */
function view(props: Record<string, any>, across: 'x' | 'y', cut?: ViewCut): Primitive[] {
  const ring = section(props)
  const h = heightOf(props)
  const along = (p: Vec2) => (across === 'x' ? p.x : p.y)
  // How far beyond the line each point is: those of 0 and more are seen.
  const beyond = (p: Vec2) => (cut ? cut.at - (cut.toward.x * p.x + cut.toward.y * p.y) : 1)
  const seen = cut ? clipped(ring, beyond) : ring
  if (seen.length < 3) return []
  const box = (from: number, to: number): Vec2[] => [pt(from, 0), pt(to, 0), pt(to, -h), pt(from, -h)]
  const spread = (points: Vec2[]) => [Math.min(...points.map(along)), Math.max(...points.map(along))] as const
  const [s0, s1] = spread(seen)
  const prims: Primitive[] = [{ ...outline(box(s0, s1)), fill: SEEN }]
  // Where the line goes through it: a part of it in front of the line, another beyond.
  if (cut && ring.some((p) => beyond(p) < -1e-6) && ring.some((p) => beyond(p) > 1e-6)) {
    const on = seen.filter((p) => Math.abs(beyond(p)) < 1e-6)
    if (on.length >= 2) {
      const [c0, c1] = spread(on)
      if (c1 - c0 > 1e-6) prims.push({ ...outline(box(c0, c1), { strokeWidth: 1 }), fill: CUT_FILL })
    }
  }
  return prims
}

/** In 3D: a block, or a shaft of 16 faces, from the floor to its top. */
const solids = (props: Record<string, any>): KindSolid[] => [{ outline: section(props, ROUND_SOLID), bottom: 0, top: heightOf(props) }]

export const column: ParametricKind = {
  kind: 'arch.column',
  label: 'Column',
  description:
    'A column standing from the floor, rectangular or round, of a material as a wall is: cut on the plan as walls are, filled in its material and as one with the walls of that material it stands in or against; seen whole in elevations, cut in grey where a section goes through it. Its insertion point is its middle; Height is to its top.',
  category: 'architecture',
  material: true,
  params: [
    { key: 'shape', label: 'Shape', type: 'string', default: 'Rectangular', options: SHAPES, segmented: true },
    { key: 'width', label: 'Width', type: 'number', default: 300, unit: 'length', shown: (props) => !round(props) },
    { key: 'depth', label: 'Depth', type: 'number', default: 300, unit: 'length', shown: (props) => !round(props) },
    { key: 'diameter', label: 'Diameter', type: 'number', default: 300, unit: 'length', shown: round },
    { key: 'height', label: 'Height', type: 'number', default: 2500, unit: 'length' },
  ],
  box: {
    bounds: (props) => {
      const { x, y } = halves(props)
      return { left: -x, top: -y, right: x, bottom: y }
    },
    resize: (props, size) => {
      if (round(props)) {
        const diameter = Math.max(size.width ?? 0, size.height ?? 0)
        return diameter > 0 ? { diameter: Math.round(clamp(diameter, SIDE.min, SIDE.max)) } : {}
      }
      return {
        ...(size.width === undefined ? {} : { width: Math.round(clamp(size.width, SIDE.min, SIDE.max)) }),
        ...(size.height === undefined ? {} : { depth: Math.round(clamp(size.height, SIDE.min, SIDE.max)) }),
      }
    },
  },
  height: heightOf,
  // Its section, unfilled: the plan fills it in its material, with the walls of it (`material`).
  build: (props) => [outline(section(props))],
  front: (props, cut) => view(props, 'x', cut),
  back: (props, cut) => view(props, 'x', cut),
  side: (props, cut) => view(props, 'y', cut),
  solids,
}
