import { roundCorners, type KindSolid, type ParametricKind, type Primitive } from '@opencalque/core'
import { rect } from './fronts'
import { atLeast, circle, DEPTH, HEIGHT, line, outline, pt, roundBox, sizedBox, THIN, WIDTH } from './shared'
import { box } from './solids'

// A radiator stands against the wall by its top edge, as the kitchen pieces do.

/** The least a radiator is made long by pulling its sides, and the least it is made deep, in mm. */
const MIN_LENGTH = 200
const MIN_DEPTH = 40
/** How wide a section of a radiator is drawn, in mm: about that of a column or cast-iron radiator. */
const SECTION = 60
/** The most sections drawn: a length typed by mistake must not draw a million lines. */
const MAX_SECTIONS = 200
/** How high above the floor a radiator's body starts, in mm. */
export const RADIATOR_FOOT = 150
/** The least a radiator's body is made high, in mm: room for its valve and the ends of its sections. */
const MIN_BODY = 100
/** How high its body is, made at least `MIN_BODY`: what its top is dragged to in an elevation. */
const bodyOf = (height: number) => Math.max(MIN_BODY, Number.isFinite(height) ? height : 600)

/**
 * A heating radiator against a wall: its body, cut into sections that keep their width as it is
 * made longer, and, beside the end it is fed from, its valve on the pipe that comes to it.
 */
export const radiator: ParametricKind = {
  kind: 'arch.radiator',
  label: 'Radiator',
  category: 'heating',
  description: 'Against the wall by its back. Pull its sides to make it longer: its sections keep their width. Its valve is at one end.',
  // Its height is that of its body, which starts 15 cm above the floor.
  params: [{ ...WIDTH, label: 'Length', default: 800 }, DEPTH(100), HEIGHT(600), { key: 'valve', label: 'Valve', type: 'string', default: 'Right', options: ['Right', 'Left'] }],
  box: sizedBox('width', 'depth', MIN_LENGTH, MIN_DEPTH),
  mount: { on: 'floor' },
  height: ({ height }) => RADIATOR_FOOT + bodyOf(height),
  build({ width, depth, valve }) {
    const w = atLeast(1, width)
    const d = atLeast(1, depth)
    const sections = Math.min(MAX_SECTIONS, Math.max(1, Math.round(w / SECTION)))
    const prims: Primitive[] = [outline([pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)])]
    for (let i = 1; i < sections; i++) prims.push(line([pt((i * w) / sections, 0), pt((i * w) / sections, d)], THIN))
    const r = Math.min(20, d / 3)
    const end = valve === 'Left' ? 0 : w
    const out = valve === 'Left' ? -1 : 1
    prims.push(line([pt(end, d / 2), pt(end + out * 10, d / 2)]), circle(end + out * (10 + r), d / 2, r))
    return prims
  },
  // Seen from in front, its sections from 15 cm above the floor, its valve on the pipe that comes up
  // from the floor at its end; from the side, its body off the wall on its brackets.
  front: ({ width, height, valve }) => {
    const w = atLeast(1, width)
    const top = RADIATOR_FOOT + bodyOf(height)
    const sections = Math.min(MAX_SECTIONS, Math.max(1, Math.round(w / SECTION)))
    const prims: Primitive[] = [outline([pt(0, -RADIATOR_FOOT), pt(w, -RADIATOR_FOOT), pt(w, -top), pt(0, -top)])]
    for (let i = 1; i < sections; i++) prims.push(line([pt((i * w) / sections, -RADIATOR_FOOT - 20), pt((i * w) / sections, -top + 20)], THIN))
    const end = valve === 'Left' ? 0 : w
    const out = valve === 'Left' ? -1 : 1
    prims.push(line([pt(end, -RADIATOR_FOOT - 30), pt(end + out * 40, -RADIATOR_FOOT - 30), pt(end + out * 40, 0)]), circle(end + out * 40, -RADIATOR_FOOT - 60, 18))
    return prims
  },
  side: ({ depth, height }) => {
    const d = atLeast(1, depth)
    const top = RADIATOR_FOOT + bodyOf(height)
    // Its brackets, a little in from its top and bottom.
    const bracket = Math.min(80, bodyOf(height) / 4)
    return [outline([pt(30, -RADIATOR_FOOT), pt(30 + d, -RADIATOR_FOOT), pt(30 + d, -top), pt(30, -top)]), line([pt(0, -RADIATOR_FOOT - bracket), pt(30, -RADIATOR_FOOT - bracket)]), line([pt(0, -top + bracket), pt(30, -top + bracket)])]
  },
}

/** The least a towel radiator is made wide and deep, and the least it is drawn high, in mm. */
const MIN_TOWEL_WIDTH = 300
const MIN_TOWEL_DEPTH = 40
const MIN_TOWEL_HEIGHT = 300
/** How thick its rungs are, about how far apart they are in a group, and the gap between groups where a towel goes, in mm. */
const RUNG = 22
const RUNG_PITCH = 45
const TOWEL_GAP = 120
/** The most groups of rungs, and the most rungs in a group: a height typed by mistake must not draw a million lines. */
const MAX_GROUPS = 40
const MAX_RUNGS = 20
/** The control box of an electric one, at the foot of its right-hand upright: how wide across it and how high, in mm. */
const CONTROL_WIDTH = 60
const CONTROL_HEIGHT = 200
/** How far its rungs stay from its top, and from its foot or the control box, in mm. */
const RUNG_MARGIN = 30

/** A length given, made at least `min`, or `fallback` where it is no number. */
const sized = (value: number, fallback: number, min: number) => (Number.isFinite(value) ? Math.max(min, value) : fallback)

/** The size of a towel radiator, its parameters made sound: width, depth and height, its uprights' width across and depth, and whether it is electric. */
function towelSizes({ width, depth, height, type }: Record<string, any>) {
  const w = sized(width, 500, 1)
  const d = sized(depth, 100, 1)
  const h = sized(height, 1200, MIN_TOWEL_HEIGHT)
  const electric = type === 'Electric'
  // Its brackets, a little in from its top and its foot, the lower one over the control box of an electric one.
  const brackets = [electric ? Math.min(CONTROL_HEIGHT + 100, h / 2) : Math.min(150, h / 5), h - Math.min(150, h / 5)]
  return { w, d, h, t: Math.min(40, w / 6), c: Math.min(40, d / 2), electric, brackets }
}

/**
 * How high above its underside each rung of a towel radiator is: in groups with a gap between them
 * to hang a towel, the groups filling its height evenly and starting above the control box of an
 * electric one.
 */
export function towelRungs(h: number, electric: boolean): number[] {
  const bottom = electric ? CONTROL_HEIGHT + RUNG_MARGIN + 20 : RUNG_MARGIN
  const usable = h - bottom - RUNG_MARGIN
  if (!(usable > 0)) return []
  const groups = Math.min(MAX_GROUPS, Math.max(1, Math.round((usable + TOWEL_GAP) / (5 * RUNG_PITCH + TOWEL_GAP))))
  const span = Math.max(0, (usable - (groups - 1) * TOWEL_GAP) / groups)
  const rungs = Math.min(MAX_RUNGS, Math.max(1, Math.floor(span / RUNG_PITCH) + 1))
  const ys: number[] = []
  for (let g = 0; g < groups; g++) {
    const from = bottom + g * (span + TOWEL_GAP)
    for (let i = 0; i < rungs; i++) ys.push(rungs === 1 ? from + span / 2 : from + (i * span) / (rungs - 1))
  }
  return ys
}

/**
 * A towel radiator ("sèche-serviettes"), hung on the wall by its back at a height that is that of its
 * underside: two uprights off the wall on their brackets and, between them, rungs in groups with a
 * gap between them to hang a towel. Fed with hot water, its valves under its uprights, or electric,
 * its control box at the foot of its right-hand upright, which a thermostat may control.
 */
export const towelRadiator: ParametricKind = {
  kind: 'arch.towelradiator',
  label: 'Towel radiator',
  category: 'heating',
  description: 'Hung on the wall by its back; its height above the floor is that of its underside. Hot water, its valves under it, or electric, its control box at the bottom. Pull its sides to make it wider or deeper.',
  params: [{ ...WIDTH, default: 500 }, DEPTH(100), HEIGHT(1200), { key: 'type', label: 'Type', type: 'string', default: 'Hot water', options: ['Hot water', 'Electric'] }],
  box: sizedBox('width', 'depth', MIN_TOWEL_WIDTH, MIN_TOWEL_DEPTH),
  mount: { on: 'wall', height: 200, measured: 'bottom' },
  height: (props) => towelSizes(props).h,
  ports: ({ type }) => (type === 'Electric' ? [{ key: 'in', label: 'Control', carries: 'control', way: 'in' }] : []),
  // From above: its body off the wall, its uprights at its ends, and the brackets back to the wall.
  build(props) {
    const { w, d, t, c } = towelSizes(props)
    return [
      outline([pt(0, d - c), pt(w, d - c), pt(w, d), pt(0, d)]),
      line([pt(t, d - c), pt(t, d)], THIN),
      line([pt(w - t, d - c), pt(w - t, d)], THIN),
      line([pt(t / 2, 0), pt(t / 2, d - c)], THIN),
      line([pt(w - t / 2, 0), pt(w - t / 2, d - c)], THIN),
    ]
  },
  // Seen from in front, Y up from its underside: its uprights, its rungs, and its valves or its control box.
  front: (props) => {
    const { w, h, t, electric } = towelSizes(props)
    // The right-hand upright of an electric one goes into its control box, which hides its foot.
    const prims: Primitive[] = [roundBox(0, -h, t, 0, t / 4), electric ? roundBox(w - t, -h, w, -CONTROL_HEIGHT - 30, [t / 4, t / 4, 0, 0]) : roundBox(w - t, -h, w, 0, t / 4)]
    for (const y of towelRungs(h, electric)) prims.push(rect(t, -y + RUNG / 2, w - t, -y - RUNG / 2, THIN))
    if (electric) prims.push(roundBox(w - t / 2 - CONTROL_WIDTH / 2, -CONTROL_HEIGHT - 30, w - t / 2 + CONTROL_WIDTH / 2, -30, 8), line([pt(w - t / 2, -30), pt(w - t / 2, 100)], THIN))
    else for (const x of [t / 2, w - t / 2]) prims.push(line([pt(x, 0), pt(x, 120)], THIN), circle(x, 50, 15))
    return prims
  },
  // From the side, X out from the wall: an upright on its brackets, and under it a valve or beside it the control box.
  side: (props) => {
    const { d, h, c, electric, brackets } = towelSizes(props)
    const prims: Primitive[] = [electric ? roundBox(d - c, -h, d, -CONTROL_HEIGHT - 30, [c / 4, c / 4, 0, 0]) : roundBox(d - c, -h, d, 0, c / 4), ...brackets.map((z) => line([pt(0, -z), pt(d - c, -z)]))]
    if (electric) prims.push(roundBox(d - c - 10, -CONTROL_HEIGHT - 30, d + 10, -30, 6))
    else prims.push(line([pt(d - c / 2, 0), pt(d - c / 2, 120)], THIN), circle(d - c / 2, 50, 15))
    return prims
  },
  solids: (props) => {
    const { w, d, h, t, c, electric, brackets } = towelSizes(props)
    const solids: KindSolid[] = [
      { outline: box(0, d - c, t, d), bottom: 0, top: h },
      { outline: box(w - t, d - c, w, d), bottom: 0, top: h },
    ]
    for (const x of [t / 2, w - t / 2]) for (const z of brackets) solids.push({ outline: box(x - 10, 0, x + 10, d - c), bottom: z - 10, top: z + 10, finish: 'metal' })
    for (const y of towelRungs(h, electric)) solids.push({ outline: box(t, d - c / 2 - RUNG / 2, w - t, d - c / 2 + RUNG / 2), bottom: y - RUNG / 2, top: y + RUNG / 2 })
    if (electric) solids.push({ outline: box(w - t / 2 - CONTROL_WIDTH / 2, d - c - 10, w - t / 2 + CONTROL_WIDTH / 2, d + 10), bottom: 30, top: 30 + CONTROL_HEIGHT })
    return solids
  },
}

/** The least an air conditioner's indoor unit is made wide and deep, in mm. */
const MIN_SPLIT_WIDTH = 400
const MIN_SPLIT_DEPTH = 120
/** What is above the plane a plan is cut at is drawn dashed. */
const ABOVE = [6, 4]
/** How long the arrow of the air it blows is drawn in front of it on the plan, in mm. */
const AIRFLOW = 200

/** The size of an indoor unit, its parameters made sound: width, depth, height, and how high its lower part is, where its flap blows the air out. */
function splitSizes({ width, depth, height }: Record<string, any>) {
  const w = sized(width, 800, 1)
  const d = sized(depth, 220, 1)
  const h = sized(height, 290, 1)
  return { w, d, h, flap: h * 0.18, r: Math.min(40, d / 4, w / 4) }
}

/**
 * The indoor unit of an air conditioner or of an air-to-air heat pump (a "split"), hung high on the
 * wall by its back at a height that is that of its underside: on the plan, its casing dashed, as what
 * is above the cut is, and the arrow of the air it blows into the room; seen from in front, its
 * casing and, along the bottom, the flap the air comes out of.
 */
export const airConditioner: ParametricKind = {
  kind: 'arch.aircon',
  label: 'Air conditioner, indoor unit',
  category: 'heating',
  description: 'Hung high on the wall by its back, drawn dashed as what is above the cut is; its height above the floor is that of its underside. Also the indoor unit of an air-to-air heat pump. Pull its sides to make it wider or deeper.',
  params: [{ ...WIDTH, default: 800 }, DEPTH(220), HEIGHT(290)],
  box: sizedBox('width', 'depth', MIN_SPLIT_WIDTH, MIN_SPLIT_DEPTH),
  mount: { on: 'wall', height: 2000, measured: 'bottom' },
  height: (props) => splitSizes(props).h,
  build(props) {
    const { w, d, r } = splitSizes(props)
    const head = Math.min(50, w / 8)
    return [
      { kind: 'path', points: roundCorners(box(0, 0, w, d), [0, 0, r, r]), closed: true, dash: ABOVE },
      // The air it blows, out of its front into the room.
      line([pt(w / 2, d + 30), pt(w / 2, d + AIRFLOW)], THIN),
      line([pt(w / 2 - head / 2, d + AIRFLOW - head), pt(w / 2, d + AIRFLOW), pt(w / 2 + head / 2, d + AIRFLOW - head)], THIN),
    ]
  },
  // Seen from in front, Y up from its underside: its casing, and the flap along its lower part.
  front: (props) => {
    const { w, h, flap } = splitSizes(props)
    const r = Math.min(30, h / 6, w / 6)
    return [roundBox(0, -h, w, 0, r), line([pt(0, -flap), pt(w, -flap)], THIN), rect(w * 0.05, -flap * 0.7, w * 0.95, -flap * 0.25, THIN)]
  },
  // From the side, X out from the wall: its back flat on the wall, its front rounded down to the flap.
  side: (props) => {
    const { d, h, flap } = splitSizes(props)
    return [roundBox(0, -h, d, 0, [0, Math.min(40, d / 4, h / 4), Math.min(h / 3, d / 2), 0]), line([pt(d * 0.45, -flap * 0.8), pt(d * 0.7, -flap * 0.2)], THIN)]
  },
  solids: (props) => {
    const { w, d, h, flap, r } = splitSizes(props)
    const back = d * 0.8
    return [
      { outline: roundCorners(box(0, 0, w, d), [0, 0, r, r]), bottom: flap, top: h },
      // Its lower part, set back under the casing, the slot the air comes out of dark along its front.
      { outline: box(0, 0, w, back), bottom: 0, top: flap },
      { outline: box(w * 0.05, back, w * 0.95, back + 2), bottom: flap * 0.25, top: flap * 0.85, finish: 'dark' },
    ]
  },
}

/** The least a heat pump's outdoor unit is made, long and deep, and how high its feet lift it, in mm. */
const MIN_UNIT_WIDTH = 400
const MIN_UNIT_DEPTH = 200
const FEET = 60

/**
 * The outdoor unit of a heat pump ("pompe à chaleur"), standing against an outside wall by its back:
 * its casing, its fan, and at one end the compartment its pipes come into. Seen from in front, the
 * fan's grille; set on brackets, it is given a height above the floor.
 */
export const heatPump: ParametricKind = {
  kind: 'arch.heatpump',
  label: 'Heat pump, outdoor unit',
  category: 'heating',
  description: 'Against an outside wall by its back. Pull its sides to make it longer or deeper. Give it a height above the floor to set it on brackets.',
  params: [{ ...WIDTH, default: 900 }, DEPTH(350), HEIGHT(700)],
  box: sizedBox('width', 'depth', MIN_UNIT_WIDTH, MIN_UNIT_DEPTH),
  mount: { on: 'floor' },
  height: ({ height }) => atLeast(1, height),
  build({ width, depth }) {
    const w = atLeast(1, width)
    const d = atLeast(1, depth)
    const r = Math.max(10, Math.min(d / 2 - 30, w * 0.3))
    const fan = w * 0.38
    return [
      outline([pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)]),
      circle(fan, d / 2, r, THIN),
      circle(fan, d / 2, r * 0.25, THIN),
      line([pt(w * 0.78, 0), pt(w * 0.78, d)], THIN),
    ]
  },
  front: ({ width, height }) => {
    const w = atLeast(1, width)
    const h = Math.max(FEET + 1, height)
    const body = h - FEET
    const r = Math.max(10, Math.min(body / 2 - 40, w * 0.3))
    return [
      rect(w * 0.08, 0, w * 0.18, -FEET),
      rect(w * 0.82, 0, w * 0.92, -FEET),
      rect(0, -FEET, w, -h),
      circle(w * 0.38, -FEET - body / 2, r),
      circle(w * 0.38, -FEET - body / 2, r * 0.25, THIN),
      line([pt(w * 0.78, -FEET), pt(w * 0.78, -h)], THIN),
    ]
  },
  side: ({ depth, height }) => {
    const d = atLeast(1, depth)
    const h = Math.max(FEET + 1, height)
    return [rect(d * 0.1, 0, d * 0.9, -FEET), rect(0, -FEET, d, -h)]
  },
}

/** The least a boiler is made, wide and deep, in mm. */
const MIN_BOILER = 250
/** How far its flue rises over it before it turns into the wall, in mm. */
const FLUE = 150

/**
 * A gas boiler ("chaudière"), hung on the wall at a height that is that of its underside: its casing
 * and, on top, the flue that goes out through the wall. Seen from in front, its control panel and
 * the pipes under it.
 */
export const gasBoiler: ParametricKind = {
  kind: 'arch.boiler',
  label: 'Gas boiler',
  category: 'heating',
  description: 'Hung on the wall by its back, its flue on top. Its height above the floor is that of its underside.',
  params: [{ ...WIDTH, default: 400 }, DEPTH(300), HEIGHT(700)],
  box: sizedBox('width', 'depth', MIN_BOILER),
  mount: { on: 'wall', height: 1000, measured: 'bottom' },
  // As tall in 3D as elevations draw it: without, it was raised as a plate.
  height: ({ height }) => atLeast(1, height),
  build({ width, depth }) {
    const w = atLeast(1, width)
    const d = atLeast(1, depth)
    const r = Math.min(62, w / 5, d / 4)
    return [outline([pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)]), circle(w / 2, d * 0.45, r), circle(w / 2, d * 0.45, r * 0.65, THIN)]
  },
  front: ({ width, height }) => {
    const w = atLeast(1, width)
    const h = atLeast(1, height)
    const r = Math.min(62, w / 5)
    const prims: Primitive[] = [rect(0, 0, w, -h), rect(w * 0.2, -40, w * 0.8, -Math.min(140, h / 4), THIN), rect(w / 2 - r, -h, w / 2 + r, -h - FLUE)]
    // Its pipes, coming down from its underside: heating out and back, gas, hot and cold water.
    for (let i = 0; i < 5; i++) prims.push(line([pt(w * (0.2 + i * 0.15), 0), pt(w * (0.2 + i * 0.15), 120)], THIN))
    return prims
  },
  side: ({ depth, height }) => {
    const d = atLeast(1, depth)
    const h = atLeast(1, height)
    const r = Math.min(62, d / 4)
    const x = d * 0.45
    return [rect(0, 0, d, -h), outline([pt(x - r, -h), pt(x - r, -h - FLUE + r), pt(0, -h - FLUE + r), pt(0, -h - FLUE - r), pt(x + r, -h - FLUE - r), pt(x + r, -h)])]
  },
}

/** The least a water heater is made across, in mm. */
const MIN_TANK = 300

/**
 * A water heater ("chauffe-eau", "ballon", or "boiler" where it is called so), a round tank standing
 * against the wall: its shell, its insulation, and the hot and cold pipes on top at the back. Seen
 * from in front, the tank with its rounded ends.
 */
export const waterHeater: ParametricKind = {
  kind: 'arch.waterheater',
  label: 'Water heater',
  category: 'heating',
  description: 'A round tank against the wall. Pull its sides to make it larger. Give it a height above the floor to hang it on the wall.',
  params: [{ key: 'diameter', label: 'Diameter', type: 'number', default: 570, unit: 'length' }, HEIGHT(1600)],
  box: {
    bounds: ({ diameter }) => ({ left: 0, top: 0, right: atLeast(1, diameter), bottom: atLeast(1, diameter) }),
    resize: (_, size) => {
      const given = [size.width, size.height].filter((v): v is number => v !== undefined)
      return given.length === 0 ? {} : { diameter: Math.round(atLeast(MIN_TANK, Math.max(...given))) }
    },
  },
  mount: { on: 'floor' },
  height: ({ height }) => atLeast(1, height),
  build({ diameter }) {
    const r = atLeast(1, diameter) / 2
    const pipe = Math.min(15, r / 8)
    return [circle(r, r, r), circle(r, r, Math.max(r * 0.5, r - 50), THIN), circle(r * 0.76, r * 0.6, pipe, THIN), circle(r * 1.24, r * 0.6, pipe, THIN)]
  },
  front: ({ diameter, height }) => tank(atLeast(1, diameter), atLeast(1, height)),
  side: ({ diameter, height }) => tank(atLeast(1, diameter), atLeast(1, height)),
}

/** A water heater seen from in front or from its side: its tank with rounded ends, and its pipes out of the top. */
function tank(d: number, h: number): Primitive[] {
  return [roundBox(0, -h, d, 0, Math.min(d * 0.2, h / 4)), line([pt(d * 0.38, -h), pt(d * 0.38, -h - 100)], THIN), line([pt(d * 0.62, -h), pt(d * 0.62, -h - 100)], THIN)]
}

/** The least a fireplace's breast is made, wide and deep, in mm. */
const MIN_FIREPLACE = 400
const MIN_FIREPLACE_DEPTH = 250
/** How high the mantel of an open fireplace is, and its opening under it, in mm. */
const MANTEL = 1200
const OPENING = 800
/** How high above the floor a cassette's frame starts, and how high it is, in mm. */
const CASSETTE_SILL = 450
const CASSETTE_HEIGHT = 600
/** The frame round a cassette's glass, in mm. */
const CASSETTE_FRAME = 50

/** The sizes shared by a fireplace's plan, elevations and 3D solids. */
function fireplaceSizes({ width, depth, height, style, hearth }: Record<string, any>) {
  const w = atLeast(1, width)
  const d = atLeast(1, depth)
  const h = atLeast(1, height)
  if (style === 'Open hearth') {
    const mantel = Math.min(MANTEL, h)
    const shelf = Math.min(50, mantel * 0.12)
    const bodyTop = mantel - shelf
    const opening = Math.min(OPENING, mantel * 0.7, bodyTop * 0.85)
    const slab = Math.max(0, Number(hearth) || 0)
    const hearthH = Math.min(30, opening * 0.25)
    const over = Math.min(25, w * 0.04, d * 0.08)
    return { w, d, h, open: true as const, mantel, shelf, bodyTop, opening, slab, hearthH, over }
  }
  const m = Math.min(150, w * 0.15)
  const glass = d - Math.min(30, d * 0.08)
  const sill = Math.min(CASSETTE_SILL, h / 3)
  const top = Math.min(sill + CASSETTE_HEIGHT, h * 0.8)
  const frame = Math.min(CASSETTE_FRAME, (top - sill) / 4, (w - 2 * m) / 4)
  return { w, d, h, open: false as const, m, glass, sill, top, frame }
}

/**
 * A fireplace ("cheminée"): its chimney breast against the wall by its back, as wide and deep as
 * its parameters, and in it either a cassette, a closed insert behind glass set flush with the
 * front of the breast, or an open hearth, the firebox splayed towards the room with the hearth
 * slab laid on the floor in front of it. Seen from in front, the cassette's glass in the breast, or
 * the opening under the mantel with the hood rising over it.
 */
export const fireplace: ParametricKind = {
  kind: 'arch.fireplace',
  label: 'Fireplace',
  category: 'heating',
  description: 'Its chimney breast goes against the wall by its back. A cassette is a closed insert behind glass, set in the breast; an open hearth has its slab on the floor in front. Pull its sides to make it wider or deeper.',
  params: [
    { ...WIDTH, default: 1000 },
    DEPTH(500),
    HEIGHT(2500),
    { key: 'style', label: 'Style', type: 'string', default: 'Cassette', options: ['Cassette', 'Open hearth'] },
    { key: 'hearth', label: 'Hearth', type: 'number', default: 400, unit: 'length', under: 'style', shown: ({ style }) => style === 'Open hearth' },
  ],
  box: sizedBox('width', 'depth', MIN_FIREPLACE, MIN_FIREPLACE_DEPTH),
  mount: { on: 'floor' },
  height: ({ height }) => atLeast(1, height),
  build(props) {
    const s = fireplaceSizes(props)
    if (s.open) {
      // The masonry round the firebox, open at the front, and the slab in front of it.
      const { w, d, slab } = s
      const prims: Primitive[] = [outline([pt(w * 0.2, d), pt(0, d), pt(0, 0), pt(w, 0), pt(w, d), pt(w * 0.8, d), pt(w * 0.7, d * 0.25), pt(w * 0.3, d * 0.25)])]
      if (slab > 0) prims.push(outline([pt(0, d), pt(w, d), pt(w, d + slab), pt(0, d + slab)], THIN))
      return prims
    }
    // The cassette, flush with the front of the breast, its glass along the front.
    const { w, d, m, glass } = s
    return [outline([pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)]), outline([pt(m, d * 0.25), pt(w - m, d * 0.25), pt(w - m, d), pt(m, d)]), line([pt(m, glass), pt(w - m, glass)], THIN)]
  },
  front(props) {
    const s = fireplaceSizes(props)
    if (s.open) {
      const { w, h, mantel, bodyTop, opening, slab, hearthH, over } = s
      const prims: Primitive[] = [
        rect(0, 0, w, -bodyTop),
        line([pt(w * 0.2, 0), pt(w * 0.2, -opening), pt(w * 0.8, -opening), pt(w * 0.8, 0)]),
        rect(-over, -bodyTop, w + over, -mantel, THIN),
      ]
      if (slab > 0) prims.push(rect(0, 0, w, -hearthH, THIN))
      // The hood, narrower than the mantel, up to the top of the breast.
      if (h > mantel) prims.push(rect(w * 0.15, -mantel, w * 0.85, -h))
      return prims
    }
    const { w, h, m, sill, top, frame } = s
    return [rect(0, 0, w, -h), rect(m, -sill, w - m, -top), rect(m + frame, -sill - frame, w - m - frame, -top + frame, THIN)]
  },
  side(props) {
    const s = fireplaceSizes(props)
    if (s.open) {
      const { d, h, mantel, bodyTop, slab, hearthH, over } = s
      const prims: Primitive[] = [rect(0, 0, d, -bodyTop), rect(0, -bodyTop, d + over, -mantel, THIN)]
      if (h > mantel) prims.push(rect(0, -mantel, d * 0.7, -h))
      if (slab > 0) prims.push(rect(d, 0, d + slab, -hearthH, THIN))
      return prims
    }
    const { d, sill, top, h } = s
    return [rect(0, 0, d, -h), rect(d * 0.25, -sill, d, -top, THIN)]
  },
  // In 3D: for a cassette, the breast round a dark cast-iron frame, its glass set back with a dark
  // firebox behind it; for an open hearth, the splayed firebox with its dark fireback and ash bed,
  // the hearth slab in front, the mantel shelf over it, and the narrower hood up to its height.
  solids(props) {
    const s = fireplaceSizes(props)
    if (s.open) {
      const { w, d, h, mantel, bodyTop, opening, slab, hearthH, over } = s
      const back = d * 0.25
      const liner = Math.min(12, back * 0.4)
      const bed = slab > 0 ? hearthH : Math.min(2, hearthH)
      const solids: KindSolid[] = [
        { outline: box(0, 0, w, back - liner), bottom: 0, top: opening },
        { outline: box(0, back - liner, w * 0.3, back), bottom: 0, top: opening },
        { outline: box(w * 0.7, back - liner, w, back), bottom: 0, top: opening },
        { outline: box(w * 0.3, back - liner, w * 0.7, back), bottom: 0, top: opening, finish: 'dark' },
        { outline: [pt(0, back), pt(w * 0.3, back), pt(w * 0.2, d), pt(0, d)], bottom: 0, top: opening },
        { outline: [pt(w * 0.7, back), pt(w, back), pt(w, d), pt(w * 0.8, d)], bottom: 0, top: opening },
        { outline: [pt(w * 0.3, back), pt(w * 0.7, back), pt(w * 0.8, d), pt(w * 0.2, d)], bottom: 0, top: bed, finish: 'dark' },
        // The lintel over the opening and the mantel shelf, split along the piers so no inner face draws over the front.
        { outline: box(0, 0, w, back), bottom: opening, top: bodyTop },
        { outline: box(0, back, w * 0.25, d), bottom: opening, top: bodyTop },
        { outline: box(w * 0.25, back, w * 0.75, d), bottom: opening, top: bodyTop },
        { outline: box(w * 0.75, back, w, d), bottom: opening, top: bodyTop },
        { outline: box(-over, 0, w * 0.25, d + over), bottom: bodyTop, top: mantel },
        { outline: box(w * 0.25, 0, w * 0.75, d + over), bottom: bodyTop, top: mantel },
        { outline: box(w * 0.75, 0, w + over, d + over), bottom: bodyTop, top: mantel },
      ]
      if (slab > 0) solids.push({ outline: box(0, d, w, d + slab), bottom: 0, top: hearthH })
      if (h > mantel) solids.push({ outline: box(w * 0.15, 0, w * 0.85, d * 0.7), bottom: mantel, top: h })
      return solids
    }
    const { w, d, h, m, glass, sill, top, frame } = s
    const recess = Math.min(100, d * 0.35)
    const backWall = Math.min(glass - 1, Math.max(d * 0.25, glass - recess))
    const pane = Math.min(4, (glass - backWall) / 2)
    const backPlate = Math.min(2, (glass - pane - backWall) / 2)
    const iL = m + frame
    const iR = w - m - frame
    const iB = sill + frame
    const iT = top - frame
    const band = (y0: number, y1: number, z0: number, z1: number): KindSolid[] => [
      { outline: box(0, y0, m, y1), bottom: z0, top: z1 },
      { outline: box(m, y0, w - m, y1), bottom: z0, top: z1 },
      { outline: box(w - m, y0, w, y1), bottom: z0, top: z1 },
    ]
    const cheeks = (z0: number, z1: number): KindSolid[] => [
      { outline: box(0, backWall, m, d), bottom: z0, top: z1 },
      { outline: box(w - m, backWall, w, d), bottom: z0, top: z1 },
    ]
    return [
      ...band(0, backWall, 0, sill),
      ...band(0, backWall, sill, iB),
      ...band(0, backWall, iB, iT),
      ...band(0, backWall, iT, top),
      ...band(0, backWall, top, h),
      ...band(backWall, d, 0, sill),
      ...band(backWall, d, top, h),
      ...cheeks(sill, iB),
      ...cheeks(iB, iT),
      ...cheeks(iT, top),
      { outline: box(m, backWall, w - m, d), bottom: sill, top: iB, finish: 'dark' },
      { outline: box(m, backWall, w - m, d), bottom: iT, top, finish: 'dark' },
      { outline: box(m, backWall, iL, d), bottom: iB, top: iT, finish: 'dark' },
      { outline: box(iR, backWall, w - m, d), bottom: iB, top: iT, finish: 'dark' },
      { outline: box(iL, backWall, iR, backWall + backPlate), bottom: iB, top: iT, finish: 'dark' },
      { outline: box(iL, glass - pane, iR, glass), bottom: iB, top: iT, finish: 'glass' },
    ]
  },
}
