import { roundCorners, rowsOf, type KindSolid, type ParamDef, type ParametricKind, type ParamRow, type Primitive, type Vec2 } from '@opencalque/core'
import { boxSide, door, doors as doorFronts, frontsOf, FRONTS, frontWindows, gripOf, GRIPS, handleHeightOf, PLINTH, rect, unitFront, unitSide, WORKTOP, WORKTOP_RUN, worktopStrip, type Grip, type Handle } from './fronts'
import { HOB_SECTIONS, isFiller, isShared, laidSections, LOW_CHOSEN, LOW_SECTIONS, lowPresetSections, MIN_SECTION, moveSectionLine, ownHeight, ownSections, sectionFronts, sectionLines, sectionList, sectionSolids, SINK_SECTIONS, TALL_SECTIONS, TALL_USUAL } from './sections'
import { atLeast, circle, clamp, count, DEPTH, HEIGHT, line, MAX_BOWLS, outline, pt, roundBox, sizedBox, THIN, WIDTH } from './shared'
import { bodyDepth, box, cabinetSolids, disc, unitSolids } from './solids'

// Kitchen pieces stand against the wall by their top edge, as the units of the kitchen library do,
// each in its stretch of worktop: placed side by side, they make a run of units.

/** The least a wall cabinet is made along the wall by pulling its sides, in mm. */
const MIN_COUNTER_UNIT = 300
/** How thick a hob's glass stands on the worktop, in mm. */
const GLASS = 6
/** How deep a sink's bowls go into its worktop, in mm, and how high its tap stands over it. */
const BOWL_DEEP = 180
const TAP_HIGH = 300
/**
 * How far out of the wall a kitchen unit may stand and still be against it, in mm (`standOff`):
 * base units set off for the pipes behind them, and the wall cabinets and the hood in line with
 * them. The splashback is on the wall itself.
 */
const OFF_THE_WALL = 50

/**
 * Where a hob's cooking zones are, and how large: they keep their size as it is made wider, made
 * smaller only when it is too small to hold them: two one behind the other on a narrow one, four
 * from 450 mm, and from 750 mm a larger fifth in the middle.
 */
function hobZones(w: number, d: number): { x: number; y: number; r: number }[] {
  const back = Math.min(170, d * 0.283)
  const front = d - back
  if (w < 450) {
    // A large zone behind a small one, each kept inside the glass and clear of the other.
    const s = clamp(Math.min((w / 2 - 35) / 100, (front - back - 20) / 175, (back - 35) / 100), 0.1, 1)
    return [
      { x: w / 2, y: back, r: 100 * s },
      { x: w / 2, y: front, r: 75 * s },
    ]
  }
  const left = Math.min(170, w * 0.283)
  const right = w - left
  const s = clamp(Math.min((Math.min(right - left, front - back) - 20) / 175, (Math.min(left, back) - 35) / 100), 0.1, 1)
  const zones = [
    { x: left, y: back, r: 100 * s },
    { x: right, y: back, r: 75 * s },
    { x: left, y: front, r: 75 * s },
    { x: right, y: front, r: 100 * s },
  ]
  if (w >= 750) {
    const middle = Math.min(130, w / 2 - left - 100 * s - 20, d / 2 - 35)
    if (middle > 20) zones.push({ x: w / 2, y: d / 2, r: middle })
  }
  return zones
}

/**
 * Where a sink's bowls are, its tap and its draining board: its bowls keep their size as it is made
 * wider, each in the middle of its share of what the draining board leaves, a little nearer the
 * front than the back; the tap behind them, its spout reaching over them.
 */
function sinkLayout({ width, depth, bowls, drainer }: Record<string, any>) {
  const w = atLeast(1, width)
  const d = atLeast(1, depth)
  const n = Math.min(MAX_BOWLS, count(bowls))
  const boardWidth = drainer === 'Left' || drainer === 'Right' ? Math.min(450, w * 0.4) : 0
  const from = drainer === 'Left' ? boardWidth : 0
  const share = (w - boardWidth) / n
  const bowlWidth = clamp(share - 80, 40, 450)
  const bowlDepth = clamp(d - 190, 40, 400)
  const top = (d - bowlDepth) / 2 + 20
  const radius = Math.min(60, bowlWidth / 4, bowlDepth / 4)
  const placed = Array.from({ length: n }, (_, i) => {
    const cx = from + (i + 0.5) * share
    return { x0: cx - bowlWidth / 2, y0: top, x1: cx + bowlWidth / 2, y1: top + bowlDepth, radius }
  })
  const tapY = top / 2
  const tap = { x: from + (w - boardWidth) / 2, y: tapY, r: Math.min(22, tapY / 2), reach: top + Math.min(60, bowlDepth / 2) }
  let board: { x0: number; y0: number; x1: number; y1: number; radius: number } | null = null
  if (boardWidth > 0) {
    const x0 = drainer === 'Left' ? 20 : w - boardWidth + 10
    const x1 = drainer === 'Left' ? boardWidth - 10 : w - 20
    board = { x0, y0: top, x1, y1: top + bowlDepth, radius: Math.min(40, (x1 - x0) / 4, bowlDepth / 4) }
  }
  return { w, d, bowls: placed, tap, board }
}

/** The least a fridge is made, either way, by pulling its sides, in mm. */
const MIN_FRIDGE = 400

/**
 * A fridge: its body against the wall and its doors at the front, one, or two side by side as on
 * an American fridge, each with its handle by the edge it opens from.
 */
export const fridge = (kind: string, label: string, width: number, depth: number, doors: number, height: number): ParametricKind => ({
  kind,
  label,
  category: 'kitchen',
  description: 'Its doors are at the front, away from the wall. Pull its sides to make it wider or deeper.',
  params: [{ ...WIDTH, default: width }, DEPTH(depth), { key: 'doors', label: 'Doors', type: 'number', default: doors }],
  box: sizedBox('width', 'depth', MIN_FRIDGE),
  // Seen from in front: one door over the freezer's, or two side by side with a dispenser on the
  // left one; the handles by the edges they open from, as on the plan.
  front({ width, doors }) {
    const w = atLeast(1, width)
    const base = Math.min(60, height / 20)
    const body = rect(0, 0, w, -height)
    if (Math.min(2, count(doors)) === 1) {
      const split = -base - (height - base) * 0.36
      return [body, line([pt(0, -base), pt(w, -base)], THIN), ...door(0, w, -base - 3, split, 'left'), ...door(0, w, split - 3, -height + 3, 'left')]
    }
    const dispenser = Math.min(180, w / 5)
    return [
      body,
      line([pt(0, -base), pt(w, -base)], THIN),
      ...door(0, w / 2 - 2, -base - 3, -height + 3, 'right'),
      ...door(w / 2 + 2, w, -base - 3, -height + 3, 'left'),
      roundBox(w / 4 - dispenser / 2, -height * 0.52, w / 4 + dispenser / 2, -height * 0.52 - dispenser * 1.5, 12, THIN),
    ]
  },
  side: ({ depth }) => boxSide(atLeast(1, depth), height, Math.min(60, atLeast(1, depth) / 5)),
  build({ width, depth, doors }) {
    const w = atLeast(1, width)
    const d = atLeast(1, depth)
    const door = Math.min(60, d / 5)
    const prims: Primitive[] = [outline([pt(0, 0), pt(w, 0), pt(w, d - door), pt(0, d - door)])]
    const handle = (from: number, to: number) => line([pt(from, d - door / 2), pt(to, d - door / 2)], THIN)
    if (Math.min(2, count(doors)) === 1) {
      prims.push(roundBox(0, d - door, w, d, [0, 0, 12, 12]), handle(40, Math.min(200, w / 3)))
    } else {
      const reach = Math.min(150, w / 4 - 40)
      prims.push(roundBox(0, d - door, w / 2, d, [0, 0, 0, 12]), roundBox(w / 2, d - door, w, d, [0, 0, 12, 0]), handle(w / 2 - 30 - reach, w / 2 - 30), handle(w / 2 + 30, w / 2 + 30 + reach))
    }
    return prims
  },
})

/** How high a chest freezer's lid is, in mm. */
const LID = 70

/**
 * A freezer ("congélateur"): upright, its one door at the front as a fridge's, or a chest, its lid
 * on top hinged at the back and its handle on the front edge of the lid. Against the wall by its
 * back. A chest freezer and an upright one under the worktop are its ready configurations.
 */
export const freezer: ParametricKind = {
  kind: 'arch.freezer',
  label: 'Freezer',
  category: 'kitchen',
  description: 'Upright, its door at the front, or a chest, its lid on top. Its height is to its very top. Pull its sides to make it wider or deeper.',
  params: [{ ...WIDTH, default: 600 }, DEPTH(650), HEIGHT(1850), { key: 'type', label: 'Type', type: 'string', default: 'Upright', options: ['Upright', 'Chest'], segmented: true }],
  models: [
    { id: 'arch.freezer.chest', label: 'Chest freezer', description: 'A freezer opened from above, its lid hinged at the back.', props: { type: 'Chest', width: 1100, depth: 700, height: 850 } },
    { id: 'arch.freezer.under', label: 'Under-counter freezer', description: 'An upright freezer as high as a worktop, under it or beside it.', props: { type: 'Upright', width: 600, depth: 600, height: 850 } },
  ],
  box: sizedBox('width', 'depth', MIN_FRIDGE),
  mount: { on: 'floor' },
  height: ({ height }) => atLeast(1, height),
  build({ width, depth, type }) {
    const [w, d] = [atLeast(1, width), atLeast(1, depth)]
    if (type === 'Chest') {
      // Its lid seen from above, a little in from the body, and the handle along its front edge,
      // within the body: what stood out of the outline would be raised in 3D as part of it.
      const inset = Math.min(30, w / 10, d / 10)
      const reach = Math.min(250, w / 3)
      return [
        outline([pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)]),
        roundBox(inset, inset, w - inset, d - inset, Math.min(20, inset), THIN),
        line([pt(w / 2 - reach / 2, d - inset / 2), pt(w / 2 + reach / 2, d - inset / 2)], THIN),
      ]
    }
    // As a fridge of one door: its body, its door at the front and the handle by the edge it opens from.
    const door = Math.min(60, d / 5)
    return [outline([pt(0, 0), pt(w, 0), pt(w, d - door), pt(0, d - door)]), roundBox(0, d - door, w, d, [0, 0, 12, 12]), line([pt(40, d - door / 2), pt(Math.min(200, w / 3), d - door / 2)], THIN)]
  },
  front({ width, height, type }) {
    const [w, h] = [atLeast(1, width), atLeast(200, height)]
    const base = Math.min(60, h / 15)
    if (type === 'Chest') {
      // Its body on a plinth, the lid over it and the handle under the lid's front edge.
      const lid = Math.min(LID, h / 6)
      const reach = Math.min(250, w / 3)
      return [
        roundBox(0, 0, w, -h, [8, 8, 0, 0]),
        line([pt(0, -base), pt(w, -base)], THIN),
        line([pt(0, -h + lid), pt(w, -h + lid)], THIN),
        rect(w / 2 - reach / 2, -h + lid, w / 2 + reach / 2, -h + lid + Math.min(30, h / 20), THIN),
      ]
    }
    return [rect(0, 0, w, -h), line([pt(0, -base), pt(w, -base)], THIN), ...door(0, w, -base - 3, -h + 3, 'left', 'Bar', 'Top')]
  },
  side({ depth, height, type }) {
    const [d, h] = [atLeast(1, depth), atLeast(200, height)]
    if (type !== 'Chest') return boxSide(d, h, Math.min(60, d / 5))
    const lid = Math.min(LID, h / 6)
    // The lid over the body, hinged at the back.
    return [rect(0, 0, d, -h), line([pt(0, -h + lid), pt(d, -h + lid)], THIN), circle(Math.min(30, d / 10), -h + lid, Math.min(10, lid / 4), THIN)]
  },
}

/** The most doors a wall cabinet is drawn with: a value typed by mistake must not draw a thousand. */
const MAX_DOORS = 8
/** What is above the plane a plan is cut at is drawn dashed. */
const ABOVE = [6, 4]
/** Whether a wall cabinet goes up to the ceiling: as high as the wall behind it (`heightIn`). */
const CEILING: ParamDef = { key: 'ceiling', label: 'Up to the ceiling', type: 'boolean', default: false }
/** What the handles of a wall cabinet's doors are (`Grip`): a bar, a knob, or none. A unit of sections has none of its own: each section says its own (`rowGrip`). */
const HANDLES = (group?: string): ParamDef => ({ key: 'handles', label: 'Handles', type: 'string', default: 'Bar', options: GRIPS, segmented: true, ...(group ? { group } : {}) })

/**
 * A wall cabinet ("meuble haut"): hung on the wall above the worktop, its back against the face
 * (its own Y = 0), at a height that is that of its underside, as a fitter measures it. On the plan,
 * as what is above the cut, dashed, crossed corner to corner; seen from in front, its doors, each
 * with its handle near the bottom.
 */
export const wallCabinet: ParametricKind = {
  kind: 'arch.wallcabinet',
  label: 'Wall cabinet',
  category: 'kitchen',
  description: 'Hung on the wall above the worktop, drawn dashed as what is above the cut is. Its height above the floor is that of its underside. Up to the ceiling, as high as the wall behind it.',
  params: [{ ...WIDTH, default: 600 }, DEPTH(350), HEIGHT(700), { key: 'doors', label: 'Doors', type: 'number', default: 1 }, HINGE(({ doors }) => count(doors) === 1), HANDLES(), CEILING],
  box: sizedBox('width', 'depth', MIN_COUNTER_UNIT, 200),
  mount: { on: 'wall', height: 1450, measured: 'bottom', standOff: OFF_THE_WALL },
  // Up to the ceiling, from its underside to the top of the wall; a height typed or dragged takes it down from there.
  heightIn: ({ ceiling }, room) => (ceiling === true ? room : null),
  heightSet: (_props, height) => ({ height, ceiling: false }),
  height: ({ height }) => atLeast(1, height),
  build({ width, depth }) {
    const w = atLeast(1, width)
    const d = atLeast(1, depth)
    return [
      { kind: 'path', points: [pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)], closed: true, dash: ABOVE },
      // Crossed as what is above the cut is, on the plan only: not on its top in 3D.
      { ...line([pt(0, 0), pt(w, d)], { strokeWidth: 0.5, dash: ABOVE }), planOnly: true } as Primitive,
      { ...line([pt(w, 0), pt(0, d)], { strokeWidth: 0.5, dash: ABOVE }), planOnly: true } as Primitive,
    ]
  },
  front(props) {
    const w = atLeast(1, props.width)
    const h = atLeast(1, props.height)
    const n = Math.min(MAX_DOORS, count(props.doors))
    const prims: Primitive[] = [outline([pt(0, 0), pt(w, 0), pt(w, -h), pt(0, -h)])]
    for (let i = 1; i < n; i++) prims.push(line([pt((w * i) / n, 0), pt((w * i) / n, -h)], THIN))
    // A handle low on each door, where it is reached from below, by the edge it opens from: one
    // away from its hinge, two or more in pairs, from where they meet.
    for (let i = 0; i < n; i++) {
      const opens: Handle = n === 1 ? (props.hinge === 'Right' ? 'left' : 'right') : i % 2 === 0 ? (i === n - 1 ? 'left' : 'right') : 'left'
      prims.push(...lowHandle((w * i) / n, (w * (i + 1)) / n, h, opens, gripOf(props)))
    }
    return prims
  },
  side: ({ depth, height }) => boxSide(atLeast(1, depth), atLeast(1, height)),
}


/**
 * The handle of a wall cabinet's door from x0 to x1, `h` high, low on it by the edge it opens from:
 * upright, its bottom 45 mm over the door's.
 */
function lowHandle(x0: number, x1: number, h: number, opens: Handle, grip: Grip): Primitive[] {
  if (grip === 'None') return []
  const inset = Math.min(40, (x1 - x0) / 6)
  const x = opens === 'left' ? x0 + inset : x1 - inset
  const reach = Math.min(160, h / 3)
  if (grip === 'Knob') return [circle(x, -45 - Math.min(14, reach / 4), Math.min(14, reach / 4, (x1 - x0) / 10), { strokeWidth: 1.5 })]
  return [line([pt(x, -45), pt(x, -45 - reach)], { strokeWidth: 2 })]
}

/** How high the top of a kitchen worktop stands, in mm: a base unit's, under a hood. */
const COUNTER = 900

/** A tap seen from in front, standing on a worktop `h` high at `x`: its base, its stem, its lever. */
const tapFront = (x: number, h: number): Primitive[] => [
  rect(x - 25, -h, x + 25, -h - 40),
  line([pt(x, -h - 40), pt(x, -h - 300)], { strokeWidth: 1.5 }),
  line([pt(x - 18, -h - 300), pt(x + 18, -h - 300)], { strokeWidth: 1.5 }),
  line([pt(x, -h - 90), pt(x + 70, -h - 120)], { strokeWidth: 1.5 }),
]

/** The least a unit is made, either way, by pulling its sides, in mm. */
const MIN_UNIT = 150
/** For a parameter editors do not show: what it says is shown elsewhere. */
const never = () => false
/** Whether a unit has its worktop: offered as None among what is on its top (`none`), not shown on its own. */
const WORKTOP_ON: ParamDef = { key: 'worktop', label: 'Worktop', type: 'boolean', default: true, shown: () => false }
const DOORS = (n: number): ParamDef => ({ key: 'doors', label: 'Doors', type: 'number', default: n })
const DRAWERS = (n: number): ParamDef => ({ key: 'drawers', label: 'Drawers', type: 'number', default: n })
/** Which side a single door is hinged on, opening from the other: shown only when there is one. */
function HINGE(shown: ParamDef['shown']): ParamDef {
  return { key: 'hinge', label: 'Hinge', type: 'string', default: 'Left', options: ['Left', 'Right'], under: 'doors', shown }
}

/**
 * A plan as a rectangle `w` by `d`, and the line of its fronts `inset` from its front edge, thin,
 * when there is one. Of a worktop (`run`), its outline is one with those of the worktops flush
 * beside it, in 3D, where its top is painted with it.
 */
const planBox = (w: number, d: number, inset = 0, run = false): Primitive[] => [
  run ? worktopTop(w, d) : outline([pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)]),
  // Under a worktop, the line of its fronts is not on its top.
  ...(inset > 0 && inset < d ? [{ ...line([pt(0, d - inset), pt(w, d - inset)], THIN), ...(run ? { planOnly: true } : {}) } as Primitive] : []),
]
/** The outline of a worktop `w` by `d` on the plan, one length with those flush beside it (`WORKTOP_RUN`). */
const worktopTop = (w: number, d: number): Primitive => ({ kind: 'path', points: [pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)], closed: true, run: WORKTOP_RUN })

/** What a base unit may have set in or on its worktop. */
const TOPS = ['Nothing', 'Sink', 'Hob']
/** What is set in or on a base unit's worktop: nothing without a worktop. */
const topOf = (props: Record<string, any>): string => (props.worktop !== false && (props.top === 'Sink' || props.top === 'Hob') ? props.top : 'Nothing')
/** What its fronts may be under what is on its worktop: no appliance nor niche under a sink (its pipes), no dishwasher under a hob (its heat), the worktop alone only where there is one. */
const FRONTS_UNDER: Record<string, string[]> = { Sink: ['Doors', 'Drawers', 'None'], Hob: ['Doors', 'Drawers', 'Door and drawer', 'Oven', 'None'], Nothing: FRONTS }
const SECTIONS_UNDER: Record<string, string[]> = { Sink: SINK_SECTIONS, Hob: HOB_SECTIONS, Nothing: LOW_SECTIONS }
/** Whether a unit has no body, its worktop alone over what stands under it (its Fronts None). */
const worktopAlone = (props: Record<string, any>) => props.fronts === 'None' && props.worktop !== false

/** What a base unit's fronts are: it stands for its sections until it has its own, then says Custom. */
const FRONTS_PARAM: ParamDef = {
  key: 'fronts',
  label: 'Fronts',
  type: 'string',
  default: 'Doors',
  options: FRONTS,
  presets: 'sections',
  group: 'Fronts',
  offered: (props) => FRONTS_UNDER[topOf(props)].filter((fronts) => fronts !== 'None' || props.worktop !== false),
}
/** How high above the floor a base unit's fronts go: up to its worktop, or its top without one. */
const baseTop = ({ height, worktop }: Record<string, any>) => atLeast(PLINTH + 50, height) - (worktop !== false ? WORKTOP : 0)
/** A base unit's sections from its plinth up: with none of its own, those its Fronts says; none when it has no body. */
const BASE_SECTIONS = sectionList(
  LOW_SECTIONS,
  LOW_CHOSEN,
  baseTop,
  (props) => lowPresetSections(props.fronts, baseTop(props) - PLINTH, props.drawers, { leaves: count(props.doors), hinge: props.hinge }),
  (props) => !worktopAlone(props),
  (props) => SECTIONS_UNDER[topOf(props)],
  'Fronts',
)
/** The sections a unit is drawn with: its own or those its Fronts says, none when it has no body. */
const drawnSections = (props: Record<string, any>): ParamRow[] => (worktopAlone(props) ? [] : rowsOf(BASE_SECTIONS, props))

/**
 * Where the sink or the hob of a unit `w` wide is along it: as wide as it says, no wider than the
 * unit; in its middle, or against its left or right side (seen from in front, its own X from 0) as
 * far from it as `inset` says, kept on the unit.
 */
function fittedAt(props: Record<string, any>, w: number, own: number): { x0: number; fw: number } {
  const fw = Math.max(1, Math.min(w, own))
  const inset = Math.max(0, Number(props.inset) || 0)
  const x0 = props.align === 'Left' ? Math.min(inset, w - fw) : props.align === 'Right' ? Math.max(0, w - fw - inset) : (w - fw) / 2
  return { x0, fw }
}

/** A unit's sink where it is along it: its bowls, its tap and its draining board laid in its own width (`sinkLayout`), moved there, and its rim when it is narrower than the unit. */
function sinkOf(props: Record<string, any>, w: number, d: number) {
  const { x0, fw } = fittedAt(props, w, props.sinkWidth)
  const lay = sinkLayout({ ...props, width: fw, depth: d })
  const along = <T extends { x0: number; x1: number }>(part: T): T => ({ ...part, x0: part.x0 + x0, x1: part.x1 + x0 })
  const bowls = lay.bowls.map(along)
  const tap = { ...lay.tap, x: lay.tap.x + x0 }
  const board = lay.board && along(lay.board)
  // As wide as the unit, it is the worktop's opening: nothing more to draw round it.
  let rim: { x0: number; y0: number; x1: number; y1: number; radius: number } | null = null
  if (fw < w - 0.5) {
    const y0 = Math.max(0, Math.min(20, tap.y - tap.r - 10))
    const y1 = Math.min(d - 5, Math.max(Math.max(...bowls.map((bowl) => bowl.y1)) + 20, d - 50))
    rim = { x0, y0, x1: x0 + fw, y1, radius: Math.min(30, fw / 8, (y1 - y0) / 4) }
  }
  return { bowls, tap, board, rim }
}

/** A unit's hob where it is along it: its glass, inset 25 mm from the front and back, and its zones laid out as on a unit 50 mm wider than it. */
function hobOf(props: Record<string, any>, w: number, d: number) {
  const { x0, fw } = fittedAt(props, w, props.hobWidth)
  const glass = { x0, y0: 25, x1: x0 + fw, y1: d - 25, radius: Math.min(20, (fw + 50) / 4, d / 4) }
  const zones = hobZones(fw + 50, d).map((zone) => ({ ...zone, x: zone.x + x0 - 25 }))
  return { glass, zones }
}

/**
 * A base unit ("meuble bas"): a kitchen unit standing against the wall, its worktop on it (or none,
 * under a worktop of its own), what is set in or on its worktop (`top`: a sink, a hob, each as wide
 * as it says and placed along the unit), and behind its fronts doors, drawers, a drawer over a door,
 * an oven, a dishwasher, or sections of its own one over the other as a tall unit has (`sections`),
 * or nothing, its worktop alone. A sink, a hob and a dishwasher are its ready configurations
 * (`models`), and were kinds of their own until format 14 (`former-kinds.ts` in the core). On the
 * plan, its worktop and the line of its fronts under it, or its sink or its hob; in elevations, its
 * fronts.
 */
export const baseUnit: ParametricKind = {
  kind: 'arch.baseunit',
  label: 'Base unit',
  category: 'kitchen',
  description: 'A kitchen unit with its worktop, against the wall. On the worktop a sink or a hob, as wide as you say, in the middle or to one side; behind its fronts doors, drawers, an oven or a dishwasher, as elevations show it. Pull its sides to make it wider.',
  params: [
    { ...WIDTH, default: 600 },
    DEPTH(600),
    HEIGHT(COUNTER),
    // Under Top, no worktop, a plain one, a sink or a hob, and set in under that, how it is made and
    // where it is along the unit; under Fronts, what is behind them, section by section.
    WORKTOP_ON,
    { key: 'top', label: 'Top', type: 'string', default: 'Nothing', options: TOPS, pictures: 'plan', none: 'worktop', group: 'Top' },
    { key: 'sinkWidth', label: 'Width', type: 'number', default: 600, unit: 'length', group: 'Top', under: 'top', shown: (props) => topOf(props) === 'Sink' },
    // Named apart from a washbasin's bowls, which some languages call otherwise.
    { key: 'bowls', label: 'Basins', type: 'number', default: 1, group: 'Top', under: 'top', shown: (props) => topOf(props) === 'Sink' },
    { key: 'drainer', label: 'Drainer', type: 'string', default: 'None', options: ['None', 'Left', 'Right'], pictures: 'plan', group: 'Top', under: 'top', shown: (props) => topOf(props) === 'Sink' },
    { key: 'hobWidth', label: 'Width', type: 'number', default: 580, unit: 'length', group: 'Top', under: 'top', shown: (props) => topOf(props) === 'Hob' },
    { key: 'align', label: 'Alignment', type: 'string', default: 'Centre', options: ['Left', 'Centre', 'Right'], segmented: true, group: 'Top', under: 'top', shown: (props) => topOf(props) !== 'Nothing' },
    { key: 'inset', label: 'Offset', type: 'number', default: 50, unit: 'length', group: 'Top', under: 'top', shown: (props) => topOf(props) !== 'Nothing' && props.align !== 'Centre' },
    FRONTS_PARAM,
    BASE_SECTIONS,
    // What its Fronts stands for is drawn with them; each section says its own once they are its own,
    // and editors show them there (`emptyAs` carries them into the sections).
    { ...DOORS(1), shown: never },
    { ...DRAWERS(3), shown: never },
    HINGE(never),
  ],
  models: [
    { id: 'arch.sink', label: 'Sink', description: 'A base unit with a sink set in its worktop, a draining board on one side or none, doors or drawers under it.', props: { top: 'Sink', width: 800, sinkWidth: 800, fronts: 'Doors', doors: 2 } },
    { id: 'arch.hob', label: 'Hob', description: 'A base unit with a hob on its worktop and an oven under it. From 75 cm wide a hob has a fifth zone in the middle.', props: { top: 'Hob', fronts: 'Oven' } },
    { id: 'arch.dishwasher', label: 'Dishwasher', description: 'A base unit whose front is a built-in dishwasher, 60 or 45 cm wide: pull its sides.', props: { fronts: 'Dishwasher' } },
  ],
  box: sizedBox('width', 'depth', MIN_UNIT),
  mount: { on: 'floor', standOff: OFF_THE_WALL },
  height: ({ height }) => atLeast(1, height),
  build: (props) => {
    const [w, d] = [atLeast(1, props.width), atLeast(1, props.depth)]
    const top = topOf(props)
    if (top === 'Sink') {
      // Its worktop, its bowls each with its drain, the tap behind them, its draining board ribbed every 70 mm.
      const { bowls, tap, board, rim } = sinkOf(props, w, d)
      const prims: Primitive[] = [worktopTop(w, d)]
      if (rim) prims.push(roundBox(rim.x0, rim.y0, rim.x1, rim.y1, rim.radius))
      for (const bowl of bowls) {
        const cx = (bowl.x0 + bowl.x1) / 2
        const cy = (bowl.y0 + bowl.y1) / 2
        const drain = Math.min(35, (bowl.x1 - bowl.x0) / 6)
        prims.push(roundBox(bowl.x0, bowl.y0, bowl.x1, bowl.y1, bowl.radius), circle(cx, cy, drain, THIN), circle(cx, cy, drain / 2, THIN))
      }
      // One tap for all the bowls, its spout reaching over them.
      prims.push(circle(tap.x, tap.y, tap.r), line([pt(tap.x, tap.y + tap.r), pt(tap.x, tap.reach)], THIN))
      if (board) {
        prims.push(roundBox(board.x0, board.y0, board.x1, board.y1, board.radius, THIN))
        const ribs = Math.max(0, Math.floor((board.x1 - board.x0 - 80) / 70) + 1)
        const start = (board.x0 + board.x1 - (ribs - 1) * 70) / 2
        for (let k = 0; k < ribs; k++) prims.push(line([pt(start + k * 70, board.y0 + 40), pt(start + k * 70, board.y1 - 40)], THIN))
      }
      return prims
    }
    if (top === 'Hob') {
      // Its worktop, the glass on it and its cooking zones, each with its ring.
      const { glass, zones } = hobOf(props, w, d)
      const prims: Primitive[] = [worktopTop(w, d), roundBox(glass.x0, glass.y0, glass.x1, glass.y1, glass.radius, THIN)]
      for (const { x, y, r } of zones) prims.push(circle(x, y, r), circle(x, y, r * 0.45, THIN))
      return prims
    }
    const prims = planBox(w, d, props.worktop !== false && !worktopAlone(props) ? 20 : 0, props.worktop !== false)
    // A dishwasher shows its racks inside it.
    if (drawnSections(props).some((row) => row.type === 'Dishwasher')) {
      const inset = Math.min(60, w / 6, d / 6)
      prims.push({ ...roundBox(inset, inset, w - inset, d - inset - 20, Math.min(30, inset), THIN), planOnly: true } as Primitive)
    }
    return prims
  },
  front: (props) => {
    const { width, height, fronts, doors, drawers, worktop, hinge } = props
    const [w, h, on] = [atLeast(1, width), atLeast(PLINTH + 50, height), worktop !== false]
    // Its sections of its own, each door as many leaves as it says (none: as many as the unit), hinged
    // as it says, its handles of the kind and as high as it says; else what its Fronts says, with bars.
    const drawn = ownSections(props)
      ? () => sectionFronts(laidSections(rowsOf(BASE_SECTIONS, props), baseTop(props)), w, (y0, y1, row, grip) => doorFronts(0, w, y0, y1, Number(row.leaves) > 0 ? count(Number(row.leaves)) : doors, String(row.hinge ?? hinge), grip, handleHeightOf(row.handle)))
      : (y0: number, y1: number) => frontsOf(fronts, 0, w, y0, y1, doors, drawers, hinge)
    const prims = worktopAlone(props) ? [worktopStrip(0, -h + WORKTOP, w, -h)] : unitFront(w, h, on, drawn)
    const top = topOf(props)
    // A sink's tap standing over the worktop where the plan has it; a hob's glass on it.
    if (top === 'Sink') prims.push(...tapFront(sinkOf(props, w, atLeast(1, props.depth)).tap.x, h))
    if (top === 'Hob') {
      const { glass } = hobOf(props, w, atLeast(1, props.depth))
      prims.push(rect(glass.x0, -h, glass.x1, -h - GLASS))
    }
    return prims
  },
  side: (props) => {
    const [d, h] = [atLeast(1, props.depth), atLeast(PLINTH + 50, props.height)]
    const prims = worktopAlone(props) ? [worktopStrip(0, -h + WORKTOP, d, -h)] : unitSide(d, h, props.worktop !== false)
    const top = topOf(props)
    if (top === 'Sink') {
      // The tap behind the bowls, as on the plan, its spout reaching over them.
      const { tap } = sinkOf(props, atLeast(1, props.width), d)
      prims.push(line([pt(tap.y, -h), pt(tap.y, -h - TAP_HIGH), pt(tap.reach, -h - TAP_HIGH), pt(tap.reach, -h - TAP_HIGH + 70)], { strokeWidth: 1.5 }))
    }
    if (top === 'Hob') prims.push(rect(25, -h, d - 25, -h - GLASS))
    return prims
  },
  // In 3D, an oven behind its fronts shows its window as glass; a sink's bowls are sunk into the
  // worktop, a hob's glass black on it.
  solids: (props) => {
    const { width, depth, height, worktop, fronts } = props
    const [w, d, h, on] = [atLeast(1, width), atLeast(1, depth), atLeast(PLINTH + 50, height), worktop !== false]
    const top = topOf(props)
    if (top === 'Sink') return sinkSolids(props, w, d, h)
    const body: KindSolid[] = worktopAlone(props)
      ? [{ outline: box(0, 0, w, d), bottom: h - WORKTOP, top: h }]
      : !ownSections(props)
        ? unitSolids(w, d, h, on, frontWindows(fronts, 0, w, -PLINTH, -(h - (on ? WORKTOP : 0))))
        : [...sectionSolids(w, on ? bodyDepth(d) : d, laidSections(rowsOf(BASE_SECTIONS, props), baseTop(props)), baseTop(props)), ...(on ? [{ outline: box(0, 0, w, d), bottom: baseTop(props), top: h }] : [])]
    if (top !== 'Hob') return body
    const { glass, zones } = hobOf(props, w, d)
    return [
      ...body,
      { outline: roundCorners(box(glass.x0, glass.y0, glass.x1, glass.y1), glass.radius), bottom: h, top: h + GLASS, finish: 'dark' },
      ...zones.flatMap(({ x, y, r }): KindSolid[] => [
        { outline: disc(x, y, r), bottom: h + GLASS, top: h + GLASS + 1, finish: 'metal' },
        { outline: disc(x, y, r * 0.8), bottom: h + GLASS, top: h + GLASS + 2, finish: 'dark' },
      ]),
    ]
  },
  // The lines between its sections, dragged up and down in an elevation; none without a body.
  splits: (props) => (worktopAlone(props) ? [] : sectionLines(rowsOf(BASE_SECTIONS, props), baseTop(props))),
  moveSplit: (props, i, at) => (worktopAlone(props) ? null : moveSectionLine(rowsOf(BASE_SECTIONS, props), baseTop(props), i, at)),
}

/**
 * A unit with a sink in 3D: its body up to the bottom of the bowls, then cut through by them, as is
 * its worktop (its worktop alone without a body); the bowls' steel bottoms, its rim, its draining
 * board in steel on the worktop, and its tap standing behind the bowls, its spout reaching over them.
 */
function sinkSolids(props: Record<string, any>, w: number, d: number, h: number): KindSolid[] {
  const { bowls, tap, board, rim } = sinkOf(props, w, d)
  const holes = bowls.map((bowl) => roundCorners(box(bowl.x0, bowl.y0, bowl.x1, bowl.y1), bowl.radius))
  const spout = Math.max(6, tap.r / 2)
  const sunk = Math.max(PLINTH, h - BOWL_DEEP)
  const under = !worktopAlone(props)
  const solids: KindSolid[] = [
    ...(under ? cabinetSolids(w, bodyDepth(d), sunk) : []),
    ...(under ? [{ outline: box(0, 0, w, bodyDepth(d)), holes, bottom: sunk, top: h - WORKTOP }] : []),
    { outline: box(0, 0, w, d), holes, bottom: h - WORKTOP, top: h },
    ...holes.map((hole): KindSolid => ({ outline: hole, bottom: sunk, top: sunk + 2, finish: 'metal' })),
    { outline: disc(tap.x, tap.y, tap.r), bottom: h, top: h + TAP_HIGH, finish: 'metal' },
    { outline: box(tap.x - spout, tap.y, tap.x + spout, tap.reach), bottom: h + TAP_HIGH - 2 * spout, top: h + TAP_HIGH, finish: 'metal' },
  ]
  if (rim) solids.push({ outline: roundCorners(box(rim.x0, rim.y0, rim.x1, rim.y1), rim.radius), holes, bottom: h, top: h + 1, finish: 'metal' })
  if (board) solids.push({ outline: roundCorners(box(board.x0, board.y0, board.x1, board.y1), board.radius), bottom: h, top: h + 2, finish: 'metal' })
  return solids
}

/** A length of worktop on its own: over appliances or a gap between units, or the top of an island. Its height is that of its top. */
export const worktop: ParametricKind = {
  kind: 'arch.worktop',
  label: 'Worktop',
  category: 'kitchen',
  description: 'A length of worktop on its own, over appliances or between units, or the top of an island. Its height is that of its top.',
  params: [{ ...WIDTH, default: 1200 }, DEPTH(650), { key: 'thickness', label: 'Thickness', type: 'number', default: WORKTOP, unit: 'length' }, HEIGHT(COUNTER)],
  box: sizedBox('width', 'depth', MIN_UNIT, 100),
  mount: { on: 'floor', standOff: OFF_THE_WALL },
  height: ({ height }) => atLeast(1, height),
  build: ({ width, depth }) => planBox(atLeast(1, width), atLeast(1, depth), 0, true),
  front: ({ width, thickness, height }) => [worktopStrip(0, -Math.max(0, height - atLeast(1, thickness)), atLeast(1, width), -atLeast(1, height))],
  side: ({ depth, thickness, height }) => [worktopStrip(0, -Math.max(0, height - atLeast(1, thickness)), atLeast(1, depth), -atLeast(1, height))],
  // In 3D, only the slab: what is under it is drawn apart, or is nothing.
  solids: ({ width, depth, thickness, height }) => {
    const top = atLeast(1, height)
    return [{ outline: box(0, 0, atLeast(1, width), atLeast(1, depth)), bottom: Math.max(0, top - atLeast(1, thickness)), top }]
  },
}

/**
 * The sections a tall unit has when it says none of its own: those its Contents says, at the heights
 * the hand reaches, the doors (or the fridge) at the top with no height, sharing what the others leave.
 */
function presetSections(contents: string): ParamRow[] {
  const below: ParamRow[] =
    contents === 'Doors' ? [] : contents === 'Fridge' ? [{ type: 'Freezer', height: 750 }] : contents === 'Oven' ? [{ type: 'Door', height: 750 }, { type: 'Oven', height: 595 }] : [{ type: 'Door', height: 750 }, { type: 'Oven', height: 595 }, { type: 'Microwave', height: 390 }]
  return [...below, { type: contents === 'Fridge' ? 'Fridge' : 'Door', height: 0 }]
}

/**
 * A tall unit ("colonne"): sections one over the other from its plinth up (`sections`): a door (two
 * leaves on a unit 80 cm wide or more), a drawer (several stacked), an oven, a microwave, a built-in
 * fridge or freezer, an open niche. It is as high as they are; with a filler it goes up to the
 * ceiling, the filler as high as what the others leave (`heightIn`). Without sections of its own it
 * is as high as it says, from the floor to the top of the wall cabinets, and has those its Contents says. On the plan, crossed from corner to corner, as what goes up past the cut.
 */
export const tallUnit: ParametricKind = {
  kind: 'arch.tallunit',
  label: 'Tall unit',
  category: 'kitchen',
  description: 'A unit from the floor to the top of the wall cabinets: an oven and a microwave, an oven, a built-in fridge, or shelves behind doors. Its sections go from the floor up; with a Filler it goes up to the ceiling, the filler taking what the others leave.',
  params: [
    { ...WIDTH, default: 600 },
    DEPTH(600),
    HEIGHT(2150),
    // Contents stands for its sections until it has its own, then says Custom; chosen again, it gives them back.
    { key: 'contents', label: 'Contents', type: 'string', default: 'Oven and microwave', options: ['Oven and microwave', 'Oven', 'Fridge', 'Doors'], presets: 'sections' },
    sectionList(TALL_SECTIONS, TALL_USUAL, ({ height }) => atLeast(PLINTH + 100, height), ({ contents }) => presetSections(contents)),
  ],
  box: sizedBox('width', 'depth', MIN_UNIT),
  mount: { on: 'floor', standOff: OFF_THE_WALL },
  // With sections of its own, as high as they are on its plinth, or with a filler up to the ceiling;
  // as high as it says when it has none (Contents gives it its sections then), or when one of them
  // has no height of its own and shares what the others leave.
  heightIn: ({ sections }, room) => {
    const own: ParamRow[] = Array.isArray(sections) ? sections : []
    if (own.length === 0) return null
    if (own.some(isFiller)) return room
    return own.some(isShared) ? null : PLINTH + own.reduce((sum, row) => sum + ownHeight(row), 0)
  },
  // As high as its sections are, it is made higher or lower by its top section, the others staying
  // as they are (its top dragged in an elevation); with a filler, up to the ceiling, it is not.
  heightSet: ({ sections }, height) => {
    const own: ParamRow[] = Array.isArray(sections) ? sections : []
    if (own.length === 0 || own.some(isFiller)) return null
    const under = PLINTH + own.slice(0, -1).reduce((sum, row) => sum + ownHeight(row), 0)
    const top = Math.round((height - under) * 1000) / 1000
    if (top < MIN_SECTION) return null
    return { sections: own.map((row, i) => (i === own.length - 1 ? { ...row, height: top } : row)) }
  },
  height: ({ height }) => atLeast(1, height),
  build: ({ width, depth }) => {
    const [w, d] = [atLeast(1, width), atLeast(1, depth)]
    // Crossed as what goes up past the cut is, on the plan only: not on its top in 3D.
    return [...planBox(w, d, 20), { ...line([pt(0, 0), pt(w, Math.max(0, d - 20))], THIN), planOnly: true } as Primitive]
  },
  front: (props) => {
    const w = atLeast(1, props.width)
    const h = atLeast(PLINTH + 100, props.height)
    const laid = laidSections(sectionsOf(props), h)
    return [rect(0, 0, w, -h), line([pt(0, -PLINTH), pt(w, -PLINTH)], THIN), ...sectionFronts(laid, w)]
  },
  side: ({ depth, height }) => unitSide(atLeast(1, depth), atLeast(PLINTH + 100, height), false),
  // In 3D, its body over its plinth, an open niche set into it between its sides.
  solids: (props) => {
    const h = atLeast(PLINTH + 100, props.height)
    return sectionSolids(atLeast(1, props.width), atLeast(1, props.depth), laidSections(sectionsOf(props), h), h)
  },
  // The lines between its sections, dragged up and down in an elevation.
  splits: (props) => sectionLines(sectionsOf(props), atLeast(PLINTH + 100, props.height)),
  moveSplit: (props, i, at) => moveSectionLine(sectionsOf(props), atLeast(PLINTH + 100, props.height), i, at),
}

/** A tall unit's sections: its own, else those its Contents says. */
const sectionsOf = (props: Record<string, any>): ParamRow[] => rowsOf(tallUnit.params.find((p) => p.key === 'sections')!, props)

/**
 * A front-loading washing machine. Seen from above, as every symbol is, its back at the top: its
 * top, the drum under it in dashed lines as what is hidden is drawn, and what stands out of its
 * front, the porthole door in the middle and the programme knob at the right. Seen from in front,
 * its control panel, its drawer for the powder and its porthole.
 */
export const washingMachine: ParametricKind = {
  kind: 'arch.washer',
  label: 'Washing machine',
  category: 'kitchen',
  description: 'Free-standing, or under the worktop: its door is at the front.',
  params: [{ ...WIDTH, default: 600 }, DEPTH(600), HEIGHT(850)],
  box: sizedBox('width', 'depth', 300),
  mount: { on: 'floor', standOff: OFF_THE_WALL },
  height: ({ height }) => atLeast(1, height),
  build: ({ width, depth }) => {
    const [w, d] = [atLeast(1, width), atLeast(1, depth)]
    const { front, arc } = portholeOnPlan(w, d, Math.min(200, w / 3))
    const drum = Math.min(210, w * 0.35, d * 0.35)
    return [
      roundBox(0, 0, w, front, [20, 20, 6, 6]),
      { kind: 'ellipse', cx: w / 2, cy: d / 2, rx: drum, ry: drum, strokeWidth: 0.5, dash: [12, 8] },
      outline(arc),
      roundBox(w - Math.min(150, w / 4), front, w - Math.min(80, w / 8), front + 22, [0, 0, 8, 8], THIN),
    ]
  },
  front: ({ width, height }) => {
    const w = atLeast(1, width)
    const h = atLeast(300, height)
    const panel = Math.min(110, h / 6)
    const r = Math.min(210, w * 0.35, (h - panel) / 2 - 40)
    const cy = -(h - panel) / 2 - 20
    return [
      roundBox(0, 0, w, -h, [0, 0, 12, 12]),
      line([pt(0, -h + panel), pt(w, -h + panel)], THIN),
      rect(25, -h + panel - 15, Math.min(220, w * 0.37), -h + 25, THIN),
      roundBox(w / 2 - 50, -h + panel - 35, w / 2 + 50, -h + 35, 6, THIN),
      circle(w - 80, -h + panel / 2, Math.min(26, panel / 3), THIN),
      circle(w / 2, cy, r),
      circle(w / 2, cy, r * 0.74, THIN),
      line([pt(0, -40), pt(w, -40)], THIN),
    ]
  },
  side: ({ depth, height }) => {
    const d = atLeast(1, depth)
    const h = atLeast(300, height)
    const panel = Math.min(110, h / 6)
    const body = Math.max(d / 2, d - 40)
    const r = Math.min(210, (h - panel) / 2 - 40)
    const cy = -(h - panel) / 2 - 20
    return [rect(0, 0, body, -h), roundBox(body, cy + r * 0.8, d, cy - r * 0.8, [0, 12, 12, 0], THIN)]
  },
}

/**
 * The porthole door of a washing machine or a dryer `w` wide and `d` deep, seen from above: it
 * bulges 40 mm out of the body's front (`front`), part of a circle through its two edges on the
 * front, `chord` either side of the middle, and its middle.
 */
function portholeOnPlan(w: number, d: number, chord: number): { front: number; arc: Vec2[] } {
  const front = Math.max(d / 2, d - 40)
  const bulge = Math.max(1, d - front)
  const r = (chord ** 2 + bulge ** 2) / (2 * bulge)
  const centre = pt(w / 2, front + bulge - r)
  const sweep = Math.asin(Math.min(1, chord / r))
  const arc = Array.from({ length: 13 }, (_, i) => {
    const a = Math.PI / 2 - sweep + (i / 12) * 2 * sweep
    return pt(centre.x + r * Math.cos(a), centre.y + r * Math.sin(a))
  })
  return { front, arc }
}

/** How high a dryer's control panel is, and the hatch of its condenser at its foot, over its height `h`, in mm. */
const dryerPanel = (h: number) => Math.min(110, h / 6)
const dryerHatch = (h: number) => Math.min(130, h / 7)
/** How large a dryer's door is, across its front `w` wide and over its height `h`, in mm: larger than a washing machine's. */
const dryerDoor = (w: number, h: number) => Math.max(40, Math.min(240, w * 0.4, (h - dryerPanel(h) - dryerHatch(h)) / 2 - 20))
/** How high the middle of a dryer's door is, as its front draws it (Y up negative). */
const dryerDoorAt = (h: number) => -(dryerHatch(h) + (h - dryerPanel(h) - dryerHatch(h)) / 2)

/**
 * A tumble dryer ("sèche-linge"), front-loading, as large as a washing machine and drawn as one:
 * seen from above, its top, its drum under it dashed, its door bulging out of its front and its
 * knob. Seen from in front, its control panel with the drawer of its water tank, its large door,
 * and the hatch of its condenser at its foot, with its vents. Stacked on a washing machine, it
 * stands at the height above the floor it is given.
 */
export const tumbleDryer: ParametricKind = {
  kind: 'arch.dryer',
  label: 'Tumble dryer',
  category: 'kitchen',
  description: 'Free-standing, under the worktop, or stacked on a washing machine with its height above the floor: its door is at the front.',
  params: [{ ...WIDTH, default: 600 }, DEPTH(600), HEIGHT(850)],
  box: sizedBox('width', 'depth', 300),
  mount: { on: 'floor', standOff: OFF_THE_WALL },
  height: ({ height }) => atLeast(300, height),
  build: ({ width, depth }) => {
    const [w, d] = [atLeast(1, width), atLeast(1, depth)]
    const { front, arc } = portholeOnPlan(w, d, Math.min(240, w * 0.4))
    const drum = Math.min(230, w * 0.38, d * 0.38)
    return [
      roundBox(0, 0, w, front, [20, 20, 6, 6]),
      { kind: 'ellipse', cx: w / 2, cy: d / 2, rx: drum, ry: drum, strokeWidth: 0.5, dash: [12, 8] },
      outline(arc),
      roundBox(w - Math.min(150, w / 4), front, w - Math.min(80, w / 8), front + 22, [0, 0, 8, 8], THIN),
    ]
  },
  front: ({ width, height }) => {
    const w = atLeast(1, width)
    const h = atLeast(300, height)
    const [panel, hatch, r, cy] = [dryerPanel(h), dryerHatch(h), dryerDoor(w, h), dryerDoorAt(h)]
    // Its vents, where its hatch is tall enough to show them.
    const vents = hatch < 80 ? [] : Array.from({ length: Math.min(40, Math.max(0, Math.floor((w - 160) / 40))) }, (_, i) => line([pt(80 + i * 40 + 20, -hatch + 30), pt(80 + i * 40 + 20, -30)], THIN))
    return [
      roundBox(0, 0, w, -h, [0, 0, 12, 12]),
      // Its control panel: the drawer of its water tank at the left, a display when there is room for it, its knob at the right.
      line([pt(0, -h + panel), pt(w, -h + panel)], THIN),
      roundBox(Math.min(25, w * 0.05), -h + panel - 15, Math.min(220, w * 0.37), -h + 25, Math.min(6, panel / 8), THIN),
      ...(w >= 420 ? [rect(w / 2 - 45, -h + panel - 40, w / 2 + 45, -h + 40, THIN)] : []),
      circle(w - Math.min(80, w * 0.2), -h + panel / 2, Math.min(30, panel / 3, w * 0.08), THIN),
      // Its door, a ring round its glass.
      circle(w / 2, cy, r),
      circle(w / 2, cy, r * 0.78, THIN),
      // The hatch of its condenser, and its vents.
      line([pt(0, -hatch), pt(w, -hatch)], THIN),
      ...vents,
    ]
  },
  side: ({ depth, height }) => {
    const d = atLeast(1, depth)
    const h = atLeast(300, height)
    const body = Math.max(d / 2, d - 40)
    const [r, cy] = [Math.min(240, (h - dryerPanel(h) - dryerHatch(h)) / 2 - 20), dryerDoorAt(h)]
    return [rect(0, 0, body, -h), roundBox(body, cy + r * 0.8, d, cy - r * 0.8, [0, 12, 12, 0], THIN)]
  },
  // In 3D, its body, and its door standing out of its front as far up and down as the door goes.
  solids: ({ width, depth, height }) => {
    const [w, d] = [atLeast(1, width), atLeast(1, depth)]
    const h = atLeast(300, height)
    const { front, arc } = portholeOnPlan(w, d, Math.min(240, w * 0.4))
    const [r, cy] = [dryerDoor(w, h), -dryerDoorAt(h)]
    return [
      { outline: roundCorners(box(0, 0, w, front), [20, 20, 6, 6]), bottom: 0, top: h },
      { outline: arc, bottom: cy - r * 0.8, top: cy + r * 0.8 },
    ]
  },
}

/** What is above the plane a plan is cut at is drawn dashed. */
const HIGH = [6, 4]

/**
 * A range hood ("hotte") over the hob, fixed on the wall at the height of its underside, 65 cm
 * above the worktop: with a chimney up to the ceiling, flat under a wall cabinet, or boxed in, its
 * box as wide and deep as it is up to the ceiling. On the plan, dashed, as what is above the cut,
 * with its chimney and its filter.
 */
export const hood: ParametricKind = {
  kind: 'arch.hood',
  label: 'Range hood',
  category: 'kitchen',
  description: 'Fixed on the wall over the hob, drawn dashed as what is above the cut is. Its height above the floor is that of its underside, 65 cm over the worktop.',
  params: [
    { ...WIDTH, default: 600 },
    DEPTH(500),
    { key: 'style', label: 'Style', type: 'string', default: 'Chimney', options: ['Chimney', 'Flat', 'Boxed'] },
    // How far its chimney or its box goes up over the canopy in elevations; in a view, up to the ceiling.
    { key: 'chimney', label: 'Chimney height', type: 'number', default: 700, unit: 'length', under: 'style', shown: ({ style }) => style !== 'Flat' },
  ],
  box: sizedBox('width', 'depth', 300, 200),
  mount: { on: 'wall', height: COUNTER + 650, measured: 'bottom', standOff: OFF_THE_WALL },
  // As tall as its elevations draw it. Its top dragged in an elevation makes its chimney or its box
  // taller; its bottom, lower, its top staying. A flat one, or the canopy alone, is as it is made.
  height: ({ style, chimney }) => (style === 'Flat' ? FLAT_HOOD : HOOD_SLOPE + Math.max(0, chimney)),
  heightSet: ({ style }, height) => (style === 'Flat' || height < HOOD_SLOPE ? null : { chimney: Math.round(height - HOOD_SLOPE) }),
  build: ({ width, depth, style }) => {
    const [w, d] = [atLeast(1, width), atLeast(1, depth)]
    const half = Math.min(140, w / 4)
    const filter = Math.min(90, w / 6, d / 5)
    const prims: Primitive[] = [{ kind: 'path', points: [pt(0, 0), pt(w, 0), pt(w, d), pt(0, d)], closed: true, dash: HIGH }]
    if (style === 'Chimney') prims.push({ kind: 'path', points: [pt(w / 2 - half, 0), pt(w / 2 + half, 0), pt(w / 2 + half, Math.min(250, d / 2)), pt(w / 2 - half, Math.min(250, d / 2))], closed: true, dash: HIGH, strokeWidth: 0.5 })
    prims.push({ kind: 'ellipse', cx: w / 2, cy: d * 0.6, rx: filter, ry: filter, dash: HIGH, strokeWidth: 0.5 })
    return prims
  },
  front: ({ width, style, chimney }) => {
    const w = atLeast(1, width)
    const buttons = [0, 1, 2].map((i) => circle(w - 50 - i * 30, -30, 7, THIN))
    if (style === 'Flat') return [rect(0, 0, w, -FLAT_HOOD), line([pt(0, -60), pt(w, -60)], THIN), ...buttons]
    if (style === 'Boxed') return [rect(0, 0, w, -HOOD_SLOPE - Math.max(0, chimney)), line([pt(0, -60), pt(w, -60)], THIN), ...buttons]
    const half = Math.min(140, w / 4)
    return [rect(0, 0, w, -60), outline([pt(0, -60), pt(w, -60), pt(w / 2 + half, -350), pt(w / 2 - half, -350)]), rect(w / 2 - half, -350, w / 2 + half, -350 - Math.max(0, chimney)), ...buttons]
  },
  side: ({ depth, style, chimney }) => {
    const d = atLeast(1, depth)
    if (style === 'Flat') return [rect(0, 0, d, -FLAT_HOOD)]
    if (style === 'Boxed') return [rect(0, 0, d, -HOOD_SLOPE - Math.max(0, chimney)), line([pt(0, -60), pt(d, -60)], THIN)]
    const back = Math.min(250, d / 2)
    return [rect(0, 0, d, -60), outline([pt(0, -60), pt(d, -60), pt(back, -350), pt(0, -350)]), rect(0, -350, back, -350 - Math.max(0, chimney))]
  },
  // In 3D, from its underside: its filter in steel under it; chimney, its canopy narrowing up to its
  // chimney, which goes up to the ceiling; flat, a slab; boxed, its box up to the ceiling.
  solids: ({ width, depth, style, chimney }) => {
    const [w, d] = [atLeast(1, width), atLeast(1, depth)]
    const filter: KindSolid = { outline: box(20, 20, w - 20, d - 20), bottom: -2, top: 0, finish: 'metal' }
    if (style === 'Flat') return [filter, { outline: box(0, 0, w, d), bottom: 0, top: FLAT_HOOD }]
    const up = HOOD_SLOPE + Math.max(0, chimney)
    if (style === 'Boxed') return [filter, { outline: box(0, 0, w, d), bottom: 0, top: up, toCeiling: true }]
    const half = Math.min(140, w / 4)
    const back = Math.min(250, d / 2)
    const stack = box(w / 2 - half, 0, w / 2 + half, back)
    return [
      filter,
      { outline: box(0, 0, w, d), bottom: 0, top: 60 },
      { outline: box(0, 0, w, d), upper: stack, bottom: 60, top: HOOD_SLOPE },
      { outline: stack, bottom: HOOD_SLOPE, top: up, toCeiling: true },
    ]
  },
}

/** How high a hood's canopy rises from its underside to its chimney, in mm. */
const HOOD_SLOPE = 350
/** How thick a flat hood is, in mm. */
const FLAT_HOOD = 150

/** The most rows of tiles, and joints in a row, a splashback draws. */
const MAX_TILES = 60

/**
 * A splashback ("crédence"): the band of tiles or panel on the wall between the worktop and the
 * wall cabinets, fixed at the height of its underside, that of the worktop. In elevations, its
 * joints for tiles of 15 by 7.5 cm laid in a running bond, or none.
 */
export const splashback: ParametricKind = {
  kind: 'arch.splashback',
  label: 'Splashback',
  category: 'kitchen',
  description: 'The band on the wall between the worktop and the wall cabinets, fixed at the height of the worktop.',
  params: [
    { ...WIDTH, default: 1200 },
    HEIGHT(600),
    { key: 'thickness', label: 'Thickness', type: 'number', default: 10, unit: 'length' },
    { key: 'finish', label: 'Finish', type: 'string', default: 'Tiles', options: ['Tiles', 'Plain'] },
  ],
  box: sizedBox('width', 'thickness', 100, 2),
  mount: { on: 'wall', height: COUNTER, measured: 'bottom' },
  // As high in 3D as elevations draw it, from the worktop up: without, it was raised as a plate of 8 cm.
  height: ({ height }) => atLeast(1, height),
  build: ({ width, thickness }) => planBox(atLeast(1, width), atLeast(1, thickness)),
  front: ({ width, height, finish }) => {
    const w = atLeast(1, width)
    const h = atLeast(1, height)
    const prims: Primitive[] = [rect(0, 0, w, -h)]
    if (finish === 'Plain') return prims
    const [tw, th] = [150, 75]
    const rows = Math.min(MAX_TILES, Math.ceil(h / th))
    for (let r = 0; r < rows; r++) {
      const y = -r * th
      if (r > 0) prims.push(line([pt(0, y), pt(w, y)], { strokeWidth: 0.3 }))
      for (let k = 0, x = r % 2 === 0 ? tw : tw / 2; k < MAX_TILES && x < w; k++, x += tw) prims.push(line([pt(x, y), pt(x, Math.max(-h, y - th))], { strokeWidth: 0.3 }))
    }
    return prims
  },
  side: ({ thickness, height }) => [rect(0, 0, atLeast(1, thickness), -atLeast(1, height))],
}
