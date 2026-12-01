import type { KindSolid, ParametricKind, Primitive, Vec2 } from '@opencalque/core'
import { atLeast, pt } from './shared'

/*
 * A lintel: over an opening made in a wall, or a beam under the ceiling, often hidden in a false
 * ceiling. Of steel, an IPN, an IPE, a HEA, or two UPN back to back (seen from their end, ][); or of
 * wood or concrete, a rectangle of its width and height. It is drawn like a wall, by its two ends
 * (the Lintel tool), and each end is dragged anywhere. Its insertion point is one end, its length runs along its own X, its width
 * is across, about its own X axis; it is as high above the floor as the object's `z`, to its
 * underside. On the plan it is drawn as what is overhead is, dashed, with its profile written along
 * it; in elevations it shows its profile from its end, its flanges from the side; in 3D, its shape.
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

/** The gap left between two UPN back to back, for the bolts and the spacers that hold them, in mm. */
const UPN_GAP = 10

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
  const width = profile === '2 UPN' ? 2 * b + UPN_GAP : b
  return { profile, h, b, width, tf: Math.max(3, h * table.flange), tw: Math.max(3, h * table.web) }
}

/** The name written along it: a steel profile and its height, as "2 UPN 200"; a rectangle's width and height, as "200 × 200". */
function beamName(props: Record<string, any>): string {
  const { profile, h, width } = beamSection(props)
  return RECTANGLES.includes(profile) ? `${Math.round(width)} × ${Math.round(h)}` : `${profile} ${Math.round(h)}`
}

const closed = (points: Vec2[], look: object = {}): Primitive => ({ kind: 'path', points, closed: true, ...look })

/** On the plan, from above: its outline dashed, the joint of two UPN down its middle, and its name along it. */
function plan(props: Record<string, any>): Primitive[] {
  const { width, profile } = beamSection(props)
  const length = atLeast(100, Number(props.length) || 0)
  const half = width / 2
  // See-through, as what is overhead is: it hides nothing under it, the wall it spans nor the room.
  const prims: Primitive[] = [closed([pt(0, -half), pt(length, -half), pt(length, half), pt(0, half)], { ...OVERHEAD, fill: 'none' })]
  if (profile === '2 UPN') prims.push({ kind: 'path', points: [pt(0, 0), pt(length, 0)], ...OVERHEAD })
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
 * underside: an I, or two U back to back, ][, the flanges of each pointing out.
 */
export function beamProfile(props: Record<string, any>): Vec2[][] {
  const { profile, h, b, tf, tw } = beamSection(props)
  if (RECTANGLES.includes(profile)) return [[pt(-b / 2, 0), pt(b / 2, 0), pt(b / 2, -h), pt(-b / 2, -h)]]
  if (profile !== '2 UPN') {
    const [x0, x1, w0, w1] = [-b / 2, b / 2, -tw / 2, tw / 2]
    return [[pt(x0, 0), pt(x1, 0), pt(x1, -tf), pt(w1, -tf), pt(w1, -h + tf), pt(x1, -h + tf), pt(x1, -h), pt(x0, -h), pt(x0, -h + tf), pt(w0, -h + tf), pt(w0, -tf), pt(x0, -tf)]]
  }
  // Each channel's web against the gap in the middle, its flanges reaching out from it.
  const channel = (side: 1 | -1): Vec2[] => {
    const web = (side * UPN_GAP) / 2
    const out = web + side * b
    const inner = web + side * tw
    return [pt(web, 0), pt(out, 0), pt(out, -tf), pt(inner, -tf), pt(inner, -h + tf), pt(out, -h + tf), pt(out, -h), pt(web, -h)]
  }
  return [channel(-1), channel(1)]
}

/** In 3D: its flanges and its web (each channel's for two UPN) as slabs along its length. */
function solids(props: Record<string, any>): KindSolid[] {
  const { profile, h, b, tf, tw } = beamSection(props)
  const length = atLeast(100, Number(props.length) || 0)
  const slab = (y0: number, y1: number, bottom: number, top: number): KindSolid => ({ outline: [pt(0, y0), pt(length, y0), pt(length, y1), pt(0, y1)], bottom, top, ...(RECTANGLES.includes(profile) ? {} : { finish: 'metal' as const }) })
  if (RECTANGLES.includes(profile)) return [slab(-b / 2, b / 2, 0, h)]
  const plates = (y0: number, y1: number, web0: number, web1: number): KindSolid[] => [slab(y0, y1, 0, tf), slab(web0, web1, tf, h - tf), slab(y0, y1, h - tf, h)]
  if (profile !== '2 UPN') return plates(-b / 2, b / 2, -tw / 2, tw / 2)
  const g = UPN_GAP / 2
  return [...plates(-g - b, -g, -g - tw, -g), ...plates(g, g + b, g, g + tw)]
}

export const lintel: ParametricKind = {
  kind: 'arch.lintel',
  label: 'Lintel',
  description:
    'A lintel over an opening or a beam under the ceiling, often in a false ceiling: of steel (two UPN back to back, an IPN, an IPE, a HEA), of wood or of concrete. Drawn like a wall with the Lintel tool, by its two ends; dashed on the plan as what is overhead, its profile written along it, at its height above the floor to its underside.',
  category: 'architecture',
  params: [
    { key: 'profile', label: 'Profile', type: 'string', default: '2 UPN', options: PROFILES },
    { key: 'size', label: 'Height', type: 'number', default: 200, unit: 'length' },
    { key: 'width', label: 'Width', type: 'number', default: 200, unit: 'length', shown: ({ profile }) => RECTANGLES.includes(profile) },
    { key: 'length', label: 'Length', type: 'number', default: 3000, unit: 'length' },
    { key: 'label', label: 'Name on the plan', type: 'boolean', default: true },
  ],
  size: { x: 'length', free: true },
  standsAt: 2500,
  height: (props) => beamSection(props).h,
  build: plan,
  front,
  back: front,
  // From its end: its profile, I or ][.
  side: (props) => beamProfile(props).map((outline) => closed(outline)),
  solids,
}
