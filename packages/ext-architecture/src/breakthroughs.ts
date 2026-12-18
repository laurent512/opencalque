import { dinLength, formatFeetInches, type Caption, type DrawingSettings, type KindSolid, type ParamDef, type ParametricKind, type Primitive, type Stairwell, type Vec2 } from '@opencalque/core'
import { clamp, LOOSE_WALL, line, pt, THIN } from './shared'

/*
 * Openings and slots made through walls, ceilings and floors for pipes, ducts and cables, drawn as
 * DIN 1356-1 draws them (asked for in #78), each with its code (WD, DD, BD…), its number and its
 * sizes written beside it (`caption`), and listed in a table of openings and slots. Three kinds, by
 * where they are: in a wall, through it (WD, a hole as a window is one, without a frame); on the
 * face of a wall, into it (WS, a slot, drawn only); in a ceiling or a floor (DD, DS, BD, BS, Sch,
 * BK, FD), lying on the plan as a rectangle. What goes through is cut in 3D: a ceiling opening out
 * of the ceiling over it, a floor opening out of the ceiling of the level under it, a pit or a
 * channel down into the floor; a slot is only drawn. The tool of openings and slots places all three.
 */

/** How far what an object writes beside itself stands off its side, in mm, before it is dragged. */
const CAPTION_OFF = 420
/** The sizes they take, in mm: a hole for a cable to a shaft for the lifts; a value from a file outside them is brought within. */
const SIDE = { min: 20, max: 20000 }
const DEPTH = { min: 5, max: 10000 }
/** What is above the plan's cut (or under the floor) is dashed, as a wall cabinet is: its outline, and its inner lines thin. */
const ABOVE = { dash: [6, 4] }
const OVERHEAD = { strokeWidth: 0.5, dash: [6, 4] }

const size = (value: unknown, fallback: number, range = SIDE) => clamp(Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : fallback, range.min, range.max)

/** A length as the drawing writes the sizes of an opening: as German plans do, in centimetres below a metre (30, 1,20, 36⁵), or in feet and inches. */
function written(mm: number, drawing: DrawingSettings): string {
  return drawing.system === 'imperial' ? formatFeetInches(mm, 2) : dinLength(mm, drawing.decimal ?? '.')
}

/** Where what it writes is moved to from where it starts, as dragged by its grip: its own parameters, hidden. */
const CAPTION_PARAMS: ParamDef[] = [
  { key: 'labelX', label: 'Label X', type: 'number', default: 0, unit: 'length', shown: () => false },
  { key: 'labelY', label: 'Label Y', type: 'number', default: 0, unit: 'length', shown: () => false },
]

/** What an opening or a slot writes beside itself: its code and number, then its sizes, from `start` moved by where it was dragged. */
function caption(code: (props: Record<string, any>) => string, type: (props: Record<string, any>) => string, sizes: (props: Record<string, any>) => { width: number; height: number; depth?: number }, start: (props: Record<string, any>) => Vec2): Caption {
  return {
    text: (props, name, drawing) => {
      const { width, height } = sizes(props)
      return [`${code(props)} ${name}`.trim(), `${written(width, drawing)} × ${written(height, drawing)}`]
    },
    at: (props) => {
      const from = start(props)
      return pt(from.x + (Number(props.labelX) || 0), from.y + (Number(props.labelY) || 0))
    },
    move: (props, p) => {
      const from = start(props)
      return { labelX: Math.round(p.x - from.x), labelY: Math.round(p.y - from.y) }
    },
    listed: (props) => ({ code: code(props), type: type(props), ...sizes(props) }),
  }
}

const rectangle = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]

/** Lines across a box, parallel to its longer side, `apart` mm apart: what a slot is hatched with. */
function hatching(x0: number, y0: number, x1: number, y1: number, apart: number, style: object = THIN): Primitive[] {
  const along = x1 - x0 >= y1 - y0 ? 'x' : 'y'
  const [from, to] = along === 'x' ? [y0, y1] : [x0, x1]
  const n = Math.min(200, Math.floor((to - from) / apart))
  const step = (to - from) / (n + 1)
  return Array.from({ length: n }, (_, i) => {
    const at = from + step * (i + 1)
    return along === 'x' ? line([pt(x0, at), pt(x1, at)], style) : line([pt(at, y0), pt(at, y1)], style)
  })
}

// ——— In a ceiling or a floor ———

/** The types of opening and slot in a ceiling or a floor, as stored in drawings, with DIN 1356-1's code for each. */
const SLAB_TYPES: Record<string, { code: string; deep?: number; well?: Stairwell['way'] }> = {
  'Ceiling opening': { code: 'DD', well: 'up' },
  'Ceiling slot, underside': { code: 'DSu', deep: 50 },
  'Ceiling slot, top': { code: 'DSo', deep: 50 },
  'Floor opening': { code: 'BD', well: 'floor' },
  'Floor slot': { code: 'BS', deep: 50 },
  'Floor pit': { code: 'Sch', deep: 600, well: 'down' },
  'Floor channel': { code: 'BK', deep: 200, well: 'down' },
  'Foundation opening': { code: 'FD' },
}
const SLAB_NAMES = Object.keys(SLAB_TYPES)
const slabType = (props: Record<string, any>) => SLAB_TYPES[props.type] ?? SLAB_TYPES['Ceiling opening']
const deep = (props: Record<string, any>) => slabType(props).deep !== undefined

/** Its sizes on the plan, from its middle: half its width (along its own X) and half its length (along its own Y). */
const halves = (props: Record<string, any>) => ({ x: size(props.width, 300) / 2, y: size(props.length, 300) / 2 })

/** On the plan, as DIN 1356-1 draws each, its outline about its middle; what is in the ceiling over the plan's cut dashed and seen through. */
function slabPlan(props: Record<string, any>): Primitive[] {
  const { x, y } = halves(props)
  const box = rectangle(-x, -y, x, y)
  const apart = clamp(Math.min(x, y) / 4, 25, 80)
  const corner = { a: pt(-x, y), b: pt(x, -y) }
  switch (slabType(props).code) {
    case 'DD':
      // Its outline dashed, a diagonal, and the half over it hatched.
      return [
        { kind: 'path', points: box, closed: true, fill: 'none', ...ABOVE },
        line([corner.a, corner.b], THIN),
        ...hatching(-x, -y, x, y, apart, THIN).flatMap((one) => (one.kind === 'path' ? [clippedAbove(one.points, x, y)] : [])).filter((p): p is Primitive => p !== null),
      ]
    case 'DSu':
      return [{ kind: 'path', points: box, closed: true, fill: 'none', ...ABOVE }, ...hatching(-x, -y, x, y, apart / 2, THIN)]
    case 'DSo':
      return [{ kind: 'path', points: box, closed: true, fill: 'none', ...ABOVE }, ...hatching(-x, -y, x, y, apart, THIN)]
    case 'BD':
      return [{ kind: 'path', points: box, closed: true }, line([pt(-x, -y), pt(x, y)], THIN), line([pt(-x, y), pt(x, -y)], THIN)]
    case 'BS':
    case 'Sch':
      return [{ kind: 'path', points: box, closed: true }, line([corner.a, corner.b], THIN)]
    case 'BK': {
      // Its two long sides, the floor running on at its ends.
      const long = x >= y
      return long ? [line([pt(-x, -y), pt(x, -y)]), line([pt(-x, y), pt(x, y)])] : [line([pt(-x, -y), pt(-x, y)]), line([pt(x, -y), pt(x, y)])]
    }
    default:
      // Under the floor, in the foundation: dashed, crossed.
      return [{ kind: 'path', points: box, closed: true, fill: 'none', ...ABOVE }, line([pt(-x, -y), pt(x, y)], OVERHEAD), line([pt(-x, y), pt(x, -y)], OVERHEAD)]
  }
}

/** The part of a hatching line over the diagonal from (-x, y) to (x, -y) of a box about its middle, or null when none of it is. */
function clippedAbove(points: Vec2[], x: number, y: number): Primitive | null {
  // Over the diagonal: where y/Y + x/X < 0, its points kept on that side.
  const side = (p: Vec2) => p.x / x + p.y / y
  const [a, b] = points
  const [sa, sb] = [side(a), side(b)]
  if (sa >= 0 && sb >= 0) return null
  if (sa < 0 && sb < 0) return line([a, b], THIN)
  const t = sa / (sa - sb)
  const cut = pt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
  return line(sa < 0 ? [a, cut] : [cut, b], THIN)
}

const slabSizes = (props: Record<string, any>) => {
  const { x, y } = halves(props)
  return { width: 2 * x, height: 2 * y, ...(deep(props) ? { depth: size(props.depth, slabType(props).deep!, DEPTH) } : {}) }
}

export const slabOpening: ParametricKind = {
  kind: 'arch.slabopening',
  label: 'Ceiling or floor opening',
  description:
    'An opening or slot in a ceiling or floor (DIN 1356-1: DD, DSu, DSo, BD, BS, Sch pit, BK channel, FD foundation), a rectangle about its middle: Width along X, Length along Y. Its name is its number, written beside it with its code and sizes. In 3D, DD cuts the ceiling over it, BD the ceiling of the level under it, a pit or channel goes Depth down.',
  category: 'architecture',
  params: [
    { key: 'type', label: 'Type', type: 'string', default: 'Ceiling opening', options: SLAB_NAMES },
    { key: 'width', label: 'Width', type: 'number', default: 300, unit: 'length' },
    { key: 'length', label: 'Length', type: 'number', default: 300, unit: 'length' },
    { key: 'depth', label: 'Depth', type: 'number', default: 100, unit: 'length', under: 'type', shown: deep },
    ...CAPTION_PARAMS,
  ],
  box: {
    bounds: (props) => {
      const { x, y } = halves(props)
      return { left: -x, top: -y, right: x, bottom: y }
    },
    resize: (props, sides) => ({
      ...(sides.width === undefined ? {} : { width: Math.round(clamp(sides.width, SIDE.min, SIDE.max)) }),
      ...(sides.height === undefined ? {} : { length: Math.round(clamp(sides.height, SIDE.min, SIDE.max)) }),
    }),
  },
  build: slabPlan,
  // Nothing of it stands: it is a hole in what is there, cut by `stairwell`.
  solids: () => [],
  stairwell: (props) => {
    const { well } = slabType(props)
    if (!well) return null
    const { x, y } = halves(props)
    return { outline: rectangle(-x, -y, x, y), way: well, ...(well === 'down' ? { depth: size(props.depth, slabType(props).deep!, DEPTH) } : {}) }
  },
  caption: caption(
    (props) => slabType(props).code,
    (props) => (SLAB_TYPES[props.type] ? props.type : 'Ceiling opening'),
    slabSizes,
    (props) => pt(halves(props).x + CAPTION_OFF, 0),
  ),
}

// ——— Through a wall ———

const wallOpeningSize = (props: Record<string, any>) => ({ width: size(props.width, 300), height: size(props.height, 300) })

export const wallOpening: ParametricKind = {
  kind: 'arch.wallopening',
  label: 'Wall opening',
  description:
    'An opening through a wall (DIN 1356-1: WD), placed in a wall as a window is, cutting it from Underside height up. Its name is its number, written beside it with its code and sizes.',
  category: 'architecture',
  params: [
    { key: 'width', label: 'Width', type: 'number', default: 300, unit: 'length' },
    { key: 'height', label: 'Height', type: 'number', default: 300, unit: 'length' },
    { key: 'sillHeight', label: 'Underside height', type: 'number', default: 1000, unit: 'length' },
    ...CAPTION_PARAMS,
  ],
  opening: (props) => ({ from: 0, to: wallOpeningSize(props).width }),
  size: { x: 'width' },
  sill: 'sillHeight',
  // The hole it cuts, nothing in it: no frame, no glass.
  solids: () => [],
  build(props, env) {
    const { width: w } = wallOpeningSize(props)
    const h = (env.wallThickness ?? LOOSE_WALL) / 2
    return [{ kind: 'path', points: rectangle(0, -h, w, h), closed: true }, line([pt(0, -h), pt(w, h)], THIN), line([pt(0, h), pt(w, -h)], THIN)]
  },
  // Seen in the wall, from its underside up: its outline, crossed.
  front(props) {
    const { width: w, height } = wallOpeningSize(props)
    const bottom = -Math.max(0, Number(props.sillHeight) || 0)
    const top = bottom - height
    return [{ kind: 'path', points: rectangle(0, bottom, w, top), closed: true }, line([pt(0, bottom), pt(w, top)], THIN), line([pt(0, top), pt(w, bottom)], THIN)]
  },
  caption: caption(
    () => 'WD',
    () => 'Wall opening',
    wallOpeningSize,
    (props) => pt(wallOpeningSize(props).width / 2, LOOSE_WALL / 2 + 260),
  ),
}

// ——— Into the face of a wall ———

const slotSize = (props: Record<string, any>) => ({ width: size(props.width, 200), height: size(props.height, 1000), depth: size(props.depth, 50, DEPTH) })
/** Whether a slot runs along the wall rather than up it: DIN's WSw (waagerecht) rather than WSs (senkrecht). */
const level = (props: Record<string, any>) => slotSize(props).width > slotSize(props).height

export const wallSlot: ParametricKind = {
  kind: 'arch.wallslot',
  label: 'Wall slot',
  description:
    'A slot into the face of a wall (DIN 1356-1: WS), fixed on a face as a socket is, its height above the floor to its underside: Width along the wall, Height up, Depth in. Its name is its number, written beside it with its code and sizes.',
  category: 'architecture',
  params: [
    { key: 'width', label: 'Width', type: 'number', default: 200, unit: 'length' },
    { key: 'height', label: 'Height', type: 'number', default: 1000, unit: 'length' },
    { key: 'depth', label: 'Depth', type: 'number', default: 50, unit: 'length' },
    ...CAPTION_PARAMS,
  ],
  // Its back on the face, its own +Y out into the room; it is drawn back into the wall, to its Depth.
  mount: { on: 'wall', measured: 'bottom', height: 0 },
  box: {
    bounds: (props) => {
      const { width, depth } = slotSize(props)
      return { left: -width / 2, top: -depth, right: width / 2, bottom: 0 }
    },
    resize: (props, sides) => ({
      ...(sides.width === undefined ? {} : { width: Math.round(clamp(sides.width, SIDE.min, SIDE.max)) }),
      ...(sides.height === undefined ? {} : { depth: Math.round(clamp(sides.height, DEPTH.min, DEPTH.max)) }),
    }),
  },
  height: (props) => slotSize(props).height,
  build(props) {
    const { width, depth } = slotSize(props)
    const [x0, x1] = [-width / 2, width / 2]
    const box: Primitive = { kind: 'path', points: rectangle(x0, -depth, x1, 0), closed: true }
    // Running up the wall, it is cut: half of it blackened, as DIN draws a slot cut. Along it, under or over the cut: dashed, hatched.
    if (!level(props)) return [box, { kind: 'path', points: [pt(x0, 0), pt(x1, 0), pt(x1, -depth)], closed: true, fill: 'stroke', strokeWidth: 0.5 }]
    return [{ kind: 'path', points: rectangle(x0, -depth, x1, 0), closed: true, fill: 'none', ...ABOVE }, ...hatching(x0, -depth, x1, 0, clamp(depth / 3, 10, 40), THIN)]
  },
  // On the face, from its underside up: its outline, hatched along it.
  front(props) {
    const { width, height } = slotSize(props)
    const [x0, x1] = [-width / 2, width / 2]
    return [{ kind: 'path', points: rectangle(x0, 0, x1, -height), closed: true }, ...hatching(x0, -height, x1, 0, clamp(Math.min(width, height) / 4, 25, 80), THIN)]
  },
  // From the end of the wall: as deep as it goes in, behind the face (its back, at 0), from its underside up, dashed.
  side(props) {
    const { height, depth } = slotSize(props)
    return [{ kind: 'path', points: rectangle(-depth, 0, 0, -height), closed: true, fill: 'none', ...ABOVE }]
  },
  // A dark patch on the face, where it goes in: no more than drawn.
  solids: (props): KindSolid[] => {
    const { width, height } = slotSize(props)
    return [{ outline: rectangle(-width / 2, 0, width / 2, 2), bottom: 0, top: height, finish: 'dark' }]
  },
  caption: caption(
    (props) => (level(props) ? 'WSw' : 'WSs'),
    (props) => (level(props) ? 'Wall slot, horizontal' : 'Wall slot, vertical'),
    slotSize,
    () => pt(0, 260),
  ),
}
