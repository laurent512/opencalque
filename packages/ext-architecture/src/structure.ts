import type { KindSolid, ParametricKind, Primitive, Vec2 } from '@opencalque/core'
import { atLeast, pt } from './shared'

/*
 * A lintel: over an opening made in a wall, or a beam under the ceiling, often hidden in a false
 * ceiling. Of steel, an IPN, an IPE, a HEA, or two UPN back to back, bolted into one piece that is an
 * I seen from its end, as wide as their two flanges, its web the two webs together; or of
 * wood or concrete, a rectangle of its width and height. It is drawn like a wall, by its two ends
 * (the Lintel tool), and each end is dragged anywhere. Its insertion point is one end, its length runs along its own X, its width
 * is across, about its own X axis; it is as high above the floor as the object's `z`, to its
 * underside. On the plan it is drawn as what is overhead is, dashed, with its profile written along
 * it; in elevations it shows its profile from its end, its flanges from the side; in 3D, its shape.
 * A wood or concrete beam has its long sides dragged as a wall's faces are (`size.across`). Beams
 * side by side (two IPN over an opening made in a bearing wall) are as many lintels; the box of
 * plasterboard they are often hidden in is an object of its own, a boxing (`boxing`, below).
 */

/** The profiles, as stored in drawings: of steel, then the rectangles of wood and of concrete. */
export const PROFILES = ['2 UPN', 'IPN', 'IPE', 'HEA', 'Wood', 'Concrete']
/** The profiles that are a plain rectangle, of the width they are given. */
const RECTANGLES = ['Wood', 'Concrete']
/** How a beam is drawn on the plan: dashed, as what is above the cut is. */
const OVERHEAD = { strokeWidth: 0.5, dash: [16, 8] }

/**
 * The widths of the flanges of each profile, in mm, by its height, from the steel makers' tables
 * (a UPN's is one channel's), and how thick its flanges and its web are for its height.
 */
const TABLES: Record<string, { widths: Record<number, number>; flange: number; web: number }> = {
  IPN: { widths: { 80: 42, 100: 50, 120: 58, 140: 66, 160: 74, 180: 82, 200: 90, 220: 98, 240: 106, 260: 113, 280: 119, 300: 125 }, flange: 0.057, web: 0.038 },
  IPE: { widths: { 80: 46, 100: 55, 120: 64, 140: 73, 160: 82, 180: 91, 200: 100, 220: 110, 240: 120, 260: 130, 280: 140, 300: 150 }, flange: 0.043, web: 0.028 },
  HEA: { widths: { 80: 80, 100: 100, 120: 120, 140: 140, 160: 160, 180: 180, 200: 200, 220: 220, 240: 240, 260: 260, 280: 280, 300: 300 }, flange: 0.05, web: 0.032 },
  '2 UPN': { widths: { 80: 45, 100: 50, 120: 55, 140: 60, 160: 65, 180: 70, 200: 75, 220: 80, 240: 85, 260: 90, 280: 95, 300: 100 }, flange: 0.058, web: 0.043 },
}

/** A beam's section from its parameters: its height, the width of one flange, the whole width, and its flange and web thicknesses. */
export function beamSection(props: Record<string, any>): { profile: string; h: number; b: number; width: number; tf: number; tw: number } {
  const profile = PROFILES.includes(props.profile) ? props.profile : '2 UPN'
  const h = Math.min(1000, atLeast(40, Number(props.size) || 200))
  if (RECTANGLES.includes(profile)) {
    const width = Math.min(1000, atLeast(20, Number(props.width) || 200))
    return { profile, h, b: width, width, tf: h / 2, tw: width }
  }
  const table = TABLES[profile]
  const sizes = Object.keys(table.widths).map(Number)
  // Between two heights of the table, its width is in proportion.
  const below = sizes.filter((s) => s <= h).pop() ?? sizes[0]
  const above = sizes.find((s) => s >= h) ?? sizes[sizes.length - 1]
  const b = below === above ? (table.widths[below] * h) / below : table.widths[below] + ((table.widths[above] - table.widths[below]) * (h - below)) / (above - below)
  const [tf, tw] = [Math.max(3, h * table.flange), Math.max(3, h * table.web)]
  // Two UPN back to back are one piece: an I as wide as their two flanges, its web both their webs.
  if (profile === '2 UPN') return { profile, h, b: 2 * b, width: 2 * b, tf, tw: 2 * tw }
  return { profile, h, b, width: b, tf, tw }
}

/** The name written along it: a steel profile and its height, as "2 UPN 200"; a rectangle's width and height, as "200 × 200". */
function beamName(props: Record<string, any>): string {
  const { profile, h, width } = beamSection(props)
  return RECTANGLES.includes(profile) ? `${Math.round(width)} × ${Math.round(h)}` : `${profile} ${Math.round(h)}`
}

const closed = (points: Vec2[], look: object = {}): Primitive => ({ kind: 'path', points, closed: true, ...look })

/** On the plan, from above: its outline dashed, and its name along it. */
function plan(props: Record<string, any>): Primitive[] {
  const { width } = beamSection(props)
  const length = atLeast(100, Number(props.length) || 0)
  const half = width / 2
  // See-through, as what is overhead is: it hides nothing under it, the wall it spans nor the room.
  const prims: Primitive[] = [closed([pt(0, -half), pt(length, -half), pt(length, half), pt(0, half)], { ...OVERHEAD, fill: 'none' })]
  if (props.label !== false) {
    const size = Math.min(120, Math.max(60, width * 0.8))
    prims.push({ kind: 'text', x: length / 2, y: -half - size * 0.35, text: beamName(props), size, align: 'center' })
  }
  return prims
}

/** Seen from in front, along its length: its height, the lines of its flanges. Y up from its underside, at 0. */
function front(props: Record<string, any>): Primitive[] {
  const { h, tf, profile } = beamSection(props)
  const length = atLeast(100, Number(props.length) || 0)
  if (RECTANGLES.includes(profile)) return [closed([pt(0, 0), pt(length, 0), pt(length, -h), pt(0, -h)])]
  return [
    closed([pt(0, 0), pt(length, 0), pt(length, -h), pt(0, -h)]),
    { kind: 'path', points: [pt(0, -tf), pt(length, -tf)], strokeWidth: 0.5 },
    { kind: 'path', points: [pt(0, -h + tf), pt(length, -h + tf)], strokeWidth: 0.5 },
  ]
}

/**
 * The outline of its section, seen from its end, X across it and Y up (negative) from its
 * underside: an I for steel (two UPN back to back included, one piece), a rectangle for wood or concrete.
 */
export function beamProfile(props: Record<string, any>): Vec2[][] {
  const { profile, h, b, tf, tw } = beamSection(props)
  if (RECTANGLES.includes(profile)) return [[pt(-b / 2, 0), pt(b / 2, 0), pt(b / 2, -h), pt(-b / 2, -h)]]
  const [x0, x1, w0, w1] = [-b / 2, b / 2, -tw / 2, tw / 2]
  return [[pt(x0, 0), pt(x1, 0), pt(x1, -tf), pt(w1, -tf), pt(w1, -h + tf), pt(x1, -h + tf), pt(x1, -h), pt(x0, -h), pt(x0, -h + tf), pt(w0, -h + tf), pt(w0, -tf), pt(x0, -tf)]]
}

/** Seen from its end: its profile, an I (a rectangle for wood or concrete). */
function side(props: Record<string, any>): Primitive[] {
  return beamProfile(props).map((outline) => closed(outline))
}

/** In 3D: its flanges and its web as slabs along its length, one piece. */
function solids(props: Record<string, any>): KindSolid[] {
  const { profile, h, b, tf, tw } = beamSection(props)
  const length = atLeast(100, Number(props.length) || 0)
  const slab = (y0: number, y1: number, bottom: number, top: number): KindSolid => ({ outline: [pt(0, y0), pt(length, y0), pt(length, y1), pt(0, y1)], bottom, top, ...(RECTANGLES.includes(profile) ? {} : { finish: 'metal' as const }) })
  if (RECTANGLES.includes(profile)) return [slab(-b / 2, b / 2, 0, h)]
  return [slab(-b / 2, b / 2, 0, tf), slab(-tw / 2, tw / 2, tf, h - tf), slab(-b / 2, b / 2, h - tf, h)]
}

export const lintel: ParametricKind = {
  kind: 'arch.lintel',
  label: 'Lintel',
  description:
    'A lintel over an opening or a beam under the ceiling, often in a false ceiling: of steel (two UPN back to back, an IPN, an IPE, a HEA), of wood or of concrete. Drawn like a wall with the Lintel tool, by its two ends; dashed on the plan as what is overhead, its profile written along it, at its height above the floor to its underside.',
  category: 'architecture',
  drawnBy: 'lintel',
  params: [
    { key: 'profile', label: 'Profile', type: 'string', default: '2 UPN', options: PROFILES },
    { key: 'size', label: 'Height', type: 'number', default: 200, unit: 'length' },
    { key: 'width', label: 'Width', type: 'number', default: 200, unit: 'length', under: 'profile', shown: ({ profile }) => RECTANGLES.includes(profile) },
    { key: 'length', label: 'Length', type: 'number', default: 3000, unit: 'length' },
    { key: 'label', label: 'Name on the plan', type: 'boolean', default: true },
  ],
  // Its long sides set a wood or concrete beam's width; a steel profile's comes with its height.
  size: {
    x: 'length',
    free: true,
    across: (props) => (RECTANGLES.includes(props.profile) ? { key: 'width', width: beamSection(props).width } : undefined),
  },
  standsAt: 2500,
  height: (props) => beamSection(props).h,
  build: plan,
  front,
  back: front,
  side,
  solids,
}

/*
 * A boxing: a box of plasterboard built around what is to be hidden, a beam or lintels under the
 * ceiling (one or several, wherever they lie in it), pipes or a duct along a wall. A box alone,
 * whatever it holds: placed from the object library, or round lintels from their Properties
 * (`boxingAround`), its ends and long sides then dragged as a wall's. Its insertion point is one
 * end, its length runs along its own X, its width is across, about its own X axis; it is as high above
 * the floor as the object's `z`, to its underside. On the plan and in elevations it is filled a
 * see-through grey (`BOXING_FILL`), what it holds showing through, its outline dashed on the plan as
 * what is overhead is; in 3D, a block that hides what it holds.
 */

/** A boxing's fill: grey, 30% opaque, what it hides and what is under it showing through. */
const BOXING_FILL = '#8080804d'

/** A boxing's sizes, within bounds: its length, its width across and its height. */
function boxSizes(props: Record<string, any>): { length: number; width: number; height: number } {
  const sized = (value: unknown, least: number) => Math.min(5000, atLeast(least, Number(value) || 0))
  return { length: atLeast(100, Number(props.length) || 0), width: sized(props.width, 20), height: sized(props.height, 20) }
}

export const boxing: ParametricKind = {
  kind: 'arch.boxing',
  label: 'Boxing',
  description:
    "A box of plasterboard built around what is to be hidden: a beam or lintels under the ceiling, wherever they lie in it, pipes or a duct along a wall. A lintel's Add a boxing puts one round it; its ends and long sides are dragged as a wall's. Grey and see-through on the plan, as what is overhead, at its height above the floor to its underside.",
  category: 'architecture',
  params: [
    { key: 'width', label: 'Width', type: 'number', default: 300, unit: 'length' },
    { key: 'height', label: 'Height', type: 'number', default: 300, unit: 'length' },
    { key: 'length', label: 'Length', type: 'number', default: 3000, unit: 'length' },
  ],
  // Its ends anywhere, as a lintel's; its long sides dragged as a wall's faces are.
  size: { x: 'length', free: true, across: (props) => ({ key: 'width', width: boxSizes(props).width }) },
  // Its top under a ceiling at the height walls are drawn to (2.50 m), its underside 30 cm lower.
  standsAt: 2200,
  height: (props) => boxSizes(props).height,
  build: (props) => {
    const { length, width } = boxSizes(props)
    return [closed([pt(0, -width / 2), pt(length, -width / 2), pt(length, width / 2), pt(0, width / 2)], { ...OVERHEAD, fill: BOXING_FILL })]
  },
  front: (props) => {
    const { length, height } = boxSizes(props)
    return [closed([pt(0, 0), pt(length, 0), pt(length, -height), pt(0, -height)], { fill: BOXING_FILL })]
  },
  back: (props) => boxing.front!(props),
  side: (props) => {
    const { width, height } = boxSizes(props)
    return [closed([pt(-width / 2, 0), pt(width / 2, 0), pt(width / 2, -height), pt(-width / 2, -height)], { fill: BOXING_FILL })]
  },
  solids: (props) => {
    const { length, width, height } = boxSizes(props)
    return [{ outline: [pt(0, -width / 2), pt(length, -width / 2), pt(length, width / 2), pt(0, width / 2)], bottom: 0, top: height }]
  },
}

/** How much room a boxing put round lintels leaves them, in mm: a plasterboard and its rail, each side and under them. */
const BOXING_ROOM = 20

/** A lintel as \`boxingAround\` reads it: where it starts, which way it runs, how high it stands to its underside, and its parameters. */
export interface PlacedLintel {
  x: number
  y: number
  rotation: number
  z: number
  props: Record<string, any>
}

/**
 * The boxing that hides lintels: laid along the first, as long as they reach along it and as wide
 * as their beams reach across it, with room each side and under them, its top flush with the
 * highest of them. Its insertion point, turn, height above the floor to its underside, and parameters.
 */
export function boxingAround(lintels: PlacedLintel[]): { x: number; y: number; rotation: number; z: number; props: { width: number; height: number; length: number } } | null {
  const first = lintels[0]
  if (!first) return null
  const turn = (deg: number) => ({ c: Math.cos((deg * Math.PI) / 180), s: Math.sin((deg * Math.PI) / 180) })
  const frame = turn(first.rotation)
  // Each lintel's outline, its four corners in the drawing, then along and across the first.
  const corners = lintels.flatMap((l) => {
    const { c, s } = turn(l.rotation)
    const length = atLeast(100, Number(l.props.length) || 0)
    const half = beamSection(l.props).width / 2
    return [pt(0, -half), pt(length, -half), pt(length, half), pt(0, half)].map((p) => {
      const [wx, wy] = [l.x + p.x * c - p.y * s, l.y + p.x * s + p.y * c]
      const [dx, dy] = [wx - first.x, wy - first.y]
      return { u: dx * frame.c + dy * frame.s, v: -dx * frame.s + dy * frame.c }
    })
  })
  const [u0, u1] = [Math.min(...corners.map((p) => p.u)), Math.max(...corners.map((p) => p.u))]
  const [v0, v1] = [Math.min(...corners.map((p) => p.v)), Math.max(...corners.map((p) => p.v))]
  const bottom = Math.min(...lintels.map((l) => l.z)) - BOXING_ROOM
  const top = Math.max(...lintels.map((l) => l.z + beamSection(l.props).h))
  const middle = (v0 + v1) / 2
  const round = (n: number) => Math.round(n) || 0
  return {
    x: round(first.x + u0 * frame.c - middle * frame.s),
    y: round(first.y + u0 * frame.s + middle * frame.c),
    rotation: first.rotation,
    z: round(bottom),
    props: { width: round(v1 - v0 + 2 * BOXING_ROOM), height: round(top - bottom), length: round(u1 - u0) },
  }
}
