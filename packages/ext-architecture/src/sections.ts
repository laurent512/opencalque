import { rowsOf, type KindSolid, type ParamDef, type ParamRow, type Primitive } from '@opencalque/core'
import { dishwasher, door, doors, drawer, GRIPS, handleHeightOf, HANDLE_HEIGHTS, MAX_FRONTS, microwave, microwaveWindow, oven, ovenWindow, PLINTH, rect, type FrontWindow, type Grip, type HandleHeight } from './fronts'
import { count, THIN } from './shared'
import { box, cabinetSolids, glazedBox } from './solids'

/*
 * The sections of a kitchen unit, one over the other from its plinth up: a door, a drawer (several
 * are stacked, a section each), an appliance behind its own front, an open niche, or a filler, a
 * plain panel as high as what the others leave. A tall unit is made of them up to its top, a base
 * unit (and the unit under a hob or a sink) up to its worktop. A section is as high as it says, or
 * with no height (0) shares what the others leave, as a filler always does: three drawers with none
 * are as high as one another, whatever the unit's height.
 */

/** What a section of a tall unit may be. */
export const TALL_SECTIONS = ['Door', 'Drawer', 'Oven', 'Microwave', 'Fridge', 'Freezer', 'Open', 'Filler']
/** What a section of a unit under the worktop may be: no fridge or freezer of full height. */
export const LOW_SECTIONS = ['Door', 'Drawer', 'Oven', 'Microwave', 'Dishwasher', 'Open', 'Filler']
/** What may go under a hob: no dishwasher, which its heat would harm. */
export const HOB_SECTIONS = LOW_SECTIONS.filter((type) => type !== 'Dishwasher')
/** What a section of the unit under a sink may be: the pipes leave no room for an appliance or a niche. */
export const SINK_SECTIONS = ['Door', 'Drawer', 'Filler']
/**
 * How high each section of a tall unit usually is, in mm, which it is made when it is chosen: a
 * door, a drawer of three to the height of a base unit, the niches built-in appliances are made for,
 * a fridge over a freezer. A filler's is worked out.
 */
export const TALL_USUAL: Record<string, number> = { Door: 720, Drawer: 240, Oven: 595, Microwave: 390, Fridge: 1220, Freezer: 720, Open: 380 }
/**
 * What a section under a worktop is made when it is added or chosen: an oven or a microwave the
 * height of the niche it is made for; anything else shares what the others leave (a dishwasher all
 * of it), until a height is typed.
 */
export const LOW_CHOSEN: Record<string, number> = { Oven: 595, Microwave: 380 }
/** How wide a unit is when the door of a section of a tall unit is two leaves meeting in the middle, as wide units are made, in mm. */
const TWO_LEAVES = 800
/** The most sections a unit is drawn with. */
export const MAX_SECTIONS = 12
/** The gap under each front, and over the last, in mm. */
const SECTION_GAP = 3
/** How thick the sides of an open niche are, and how deep its back, in mm. */
const NICHE_SIDE = 18
const NICHE_BACK = 30
/** The least a section is made by dragging the line between two in an elevation, in mm. */
export const MIN_SECTION = 50

/** Whether a section is a filler, as high as what the others leave rather than as it says. */
export const isFiller = (row: ParamRow) => row.type === 'Filler'
/** How high a section says it is: 0 for one that says nothing. */
export const ownHeight = (row: ParamRow) => Math.max(0, Number(row.height) || 0)
/** Whether a section shares what the others leave: a filler, or one with no height of its own. */
export const isShared = (row: ParamRow) => isFiller(row) || ownHeight(row) === 0
/**
 * What is built in behind its own front, made for a niche of its size: dragging a line beside one
 * moves it whole rather than making it higher (an oven goes up, it does not grow).
 */
const APPLIANCES = new Set(['Oven', 'Microwave', 'Dishwasher', 'Fridge', 'Freezer'])
/** A height kept to the thousandth of a millimetre. */
const tidy = (n: number) => Math.round(n * 1000) / 1000

/**
 * One section as it is laid out: its row, which of them it is (-1 for the panel that fills the top
 * when no filler does), and from and to how high above the floor it is.
 */
export interface Laid {
  row: ParamRow
  index: number
  from: number
  to: number
}

/**
 * The sections of a unit from its plinth up to `top` above the floor, each as high as it says, but
 * those that share what the others leave (`isShared`); with none, what they leave is a plain panel at
 * the top. What does not fit is cut at the top, and what is left with no room is left out.
 */
export function laidSections(rows: ParamRow[], top: number): Laid[] {
  const room = Math.max(0, top - PLINTH)
  const fillers = rows.filter(isShared).length
  const left = Math.max(0, room - rows.reduce((sum, row) => sum + (isShared(row) ? 0 : ownHeight(row)), 0))
  const laid: Laid[] = []
  let at = PLINTH
  const lay = (row: ParamRow, index: number, high: number) => {
    const to = Math.min(top, at + high)
    if (to > at) laid.push({ row, index, from: at, to })
    at = to
  }
  rows.forEach((row, index) => lay(row, index, isShared(row) ? left / fillers : ownHeight(row)))
  if (fillers === 0 && left > 0) lay({ type: 'Filler' }, -1, left)
  return laid
}

/** Where a section's front goes, from `y0` (its bottom, in front coordinates: up is negative) to `y1`: each just over the one under it, the last short of the top. */
const sectionSpan = (laid: Laid[], i: number): [number, number] => [-laid[i].from - SECTION_GAP, i === laid.length - 1 ? -laid[i].to + SECTION_GAP : -laid[i].to]

/** The windows of the appliances among the sections, `w` wide, where `sectionFronts` draws them: an oven's, a microwave's. */
export function sectionWindows(laid: Laid[], w: number): FrontWindow[] {
  return laid.flatMap(({ row }, i) => {
    const [y0, y1] = sectionSpan(laid, i)
    if (y0 - y1 <= 60) return []
    return row.type === 'Oven' ? [ovenWindow(0, w, y0, y1)] : row.type === 'Microwave' ? [microwaveWindow(0, w, y0, y1)] : []
  })
}

/**
 * Doors across x0 to x1 from y0 up to y1, when there is room for them: one opens from the side away
 * from its hinge (from its right, hinged on its left), two from where they meet; their handles as
 * high as `height` says.
 */
function doorsIn(x0: number, x1: number, y0: number, y1: number, leaves: number, hinge: string, grip: Grip, height: HandleHeight): Primitive[] {
  if (y0 - y1 < 60) return []
  const n = Math.min(MAX_FRONTS, count(leaves))
  const each = (x1 - x0) / n
  const opens = (i: number) => (n === 1 ? (hinge === 'Right' ? 'left' : 'right') : i % 2 === 0 ? 'right' : 'left')
  return Array.from({ length: n }, (_, i) => door(x0 + i * each + (i > 0 ? 1.5 : 0), x0 + (i + 1) * each - (i < n - 1 ? 1.5 : 0), y0, y1, opens(i), grip, height)).flat()
}

/**
 * How a section's door is drawn from `y0` up to `y1`: as many leaves as the row says (`leaves`), or
 * when it says none as the unit has them, hinged as the row says (`hinge`), their handles as high
 * as it says (`handle`) and of the kind `grip` says (the row's: `rowGrip`).
 */
export type DoorFront = (y0: number, y1: number, row: ParamRow, grip: Grip) => Primitive[]

/** The sections that have handles: a door, a drawer, a dishwasher's panel, a fridge's or a freezer's door. */
const HANDLED = ['Door', 'Drawer', 'Dishwasher', 'Fridge', 'Freezer']

/**
 * The handles of a section's fronts, as the row says (`grip`): a bar unless it says a knob or none.
 * They belong to the fronts, not to the unit (the owner's choice): a drawer can have a knob over
 * doors with bars, and all of them are given the same at once from one (`spreads`).
 */
export const rowGrip = (row: ParamRow): Grip => (row.grip === 'Knob' || row.grip === 'None' ? row.grip : 'Bar')

/**
 * The fronts of a section from `y0` (its bottom, in front coordinates: up is negative) to `y1`, `w`
 * wide, their handles as it says; its door as `doorOf` draws it, else as a tall unit's.
 */
function sectionFront(row: ParamRow, w: number, y0: number, y1: number, doorOf?: DoorFront): Primitive[] {
  if (y0 - y1 <= 60) return []
  const grip = rowGrip(row)
  const hinge = String(row.hinge ?? 'Left')
  const high = handleHeightOf(row.handle)
  switch (row.type) {
    case 'Drawer':
      return drawer(0, w, y0, y1, grip)
    case 'Oven':
      return oven(0, w, y0, y1)
    case 'Microwave':
      return microwave(0, w, y0, y1)
    case 'Dishwasher':
      return dishwasher(0, w, y0, y1, grip)
    case 'Fridge':
    case 'Freezer':
      // Behind a door of the kitchen's, hinged as the row says, its handle as high.
      return doorsIn(0, w, y0, y1, 1, hinge, grip, high)
    case 'Open':
      // No front: the opening between its sides.
      return [rect(Math.min(NICHE_SIDE, w / 4), y0, w - Math.min(NICHE_SIDE, w / 4), y1, THIN)]
    case 'Filler':
      // A plain panel: no handle.
      return [rect(0, y0, w, y1, THIN)]
    default:
      if (doorOf) return doorOf(y0, y1, row, grip)
      // A tall unit's: two leaves from 80 cm wide, unless the row says; one hinged as it says; their handles as high as it says.
      return Number(row.leaves) > 0 ? doors(0, w, y0, y1, Number(row.leaves), hinge, grip, high) : doorsIn(0, w, y0, y1, w >= TWO_LEAVES ? 2 : 1, hinge, grip, high)
  }
}

/** The fronts of all the sections, `w` wide, each from just over the one under it up to the next, the last short of the top, their handles as each says. */
export const sectionFronts = (laid: Laid[], w: number, doorOf?: DoorFront): Primitive[] => laid.flatMap(({ row }, i) => sectionFront(row, w, ...sectionSpan(laid, i), doorOf))

/**
 * In 3D, the body of a unit `w` across and `d` deep over its plinth up to `top`, an open niche set
 * into it between its sides, the windows of its appliances let into its front.
 */
export function sectionSolids(w: number, d: number, laid: Laid[], top: number): KindSolid[] {
  const [plinth] = cabinetSolids(w, d, top)
  const solids: KindSolid[] = [plinth]
  const side = Math.min(NICHE_SIDE, w / 4)
  const back = Math.min(NICHE_BACK, d / 3)
  let from = PLINTH
  const windows = sectionWindows(laid, w)
  const body = (to: number) => {
    if (to > from) solids.push(...glazedBox(w, d, from, to, windows))
  }
  for (const section of laid) {
    if (section.row.type !== 'Open') continue
    body(section.from)
    solids.push(
      { outline: box(0, 0, w, back), bottom: section.from, top: section.to },
      { outline: box(0, back, side, d), bottom: section.from, top: section.to },
      { outline: box(w - side, back, w, d), bottom: section.from, top: section.to },
    )
    from = section.to
  }
  body(top)
  return solids
}

/** Whether a section keeps its height when a line beside it is dragged, and is moved instead: an appliance of a height of its own. */
const isLocked = (section: Laid) => section.index >= 0 && APPLIANCES.has(String(section.row.type)) && ownHeight(section.row) > 0

/**
 * The sections of a unit up to `top` with the line over the `i`-th laid out moved to `at` above the
 * floor: the section under it and the one over it give and take between them, each made as high as
 * it then is (one that shared what was left is given that height, so that the others sharing it
 * stay as they were), but a filler (or the panel at the top), which takes what is left; neither made
 * less than `MIN_SECTION`. An appliance is not one of them (`isLocked`): it is moved, with any next
 * to it, and the first section past them gives or takes instead (the line under an oven dragged up,
 * it goes up whole, the section over it made lower); with nothing past them on one side (an oven
 * right under the worktop), the two sections either side of the line give and take as any do. Null
 * when there is no such line, or fillers on both sides. Its sections are then its own.
 */
export function moveSectionLine(rows: ParamRow[], top: number, i: number, at: number): { sections: ParamRow[] } | null {
  const laid = laidSections(rows, top)
  if (!laid[i] || !laid[i + 1]) return null
  // The first section not locked under the line and over it; those locked between them move together.
  let low = i
  while (low >= 0 && isLocked(laid[low])) low--
  let high = i + 1
  while (high < laid.length && isLocked(laid[high])) high++
  if (!laid[low] || !laid[high]) [low, high] = [i, i + 1]
  const [under, over] = [laid[low], laid[high]]
  const fixed = (section: Laid) => section.index >= 0 && !isFiller(section.row)
  if (!fixed(under) && !fixed(over)) return null
  const height = (section: Laid) => section.to - section.from
  // How much of what is locked is under the line, and in all.
  const below = laid.slice(low + 1, i + 1).reduce((sum, section) => sum + height(section), 0)
  const block = laid.slice(low + 1, high).reduce((sum, section) => sum + height(section), 0)
  // Where the section under ends: the line, less what is locked under it.
  const end = Math.min(over.to - MIN_SECTION - block, Math.max(under.from + MIN_SECTION, at - below))
  if (end < under.from + MIN_SECTION) return null
  const next = rows.map((row) => ({ ...row }))
  if (fixed(under)) next[under.index].height = tidy(end - under.from)
  if (fixed(over)) next[over.index].height = tidy(over.to - end - block)
  return { sections: next }
}

/** The lines between the sections laid out up to `top`, as high above the floor as they are: dragged up and down in an elevation. */
export const sectionLines = (rows: ParamRow[], top: number): number[] =>
  laidSections(rows, top)
    .slice(0, -1)
    .map((section) => section.to)

/**
 * The sections a unit under the worktop has when it says none of its own, `room` high from its
 * plinth to its worktop: those its Fronts says, as they were drawn before it could have its own, its
 * doors with the leaves and the hinge of the unit (`door`).
 */
export function lowPresetSections(fronts: string, room: number, drawers: number, door: ParamRow = {}): ParamRow[] {
  if (fronts === 'None' || room <= 0) return []
  // What takes the rest says no height: it shares it, and follows the unit made higher or lower.
  if (fronts === 'Drawers') {
    const n = Math.min(MAX_FRONTS, count(drawers))
    return Array.from({ length: n }, () => ({ type: 'Drawer', height: 0 }))
  }
  if (fronts === 'Door and drawer') {
    return [
      { type: 'Door', height: 0, ...door },
      { type: 'Drawer', height: tidy(Math.min(150, room / 3)) },
    ]
  }
  if (fronts === 'Dishwasher') return [{ type: 'Dishwasher', height: 0 }]
  if (fronts === 'Oven') {
    return [
      { type: 'Drawer', height: 0 },
      { type: 'Oven', height: tidy(Math.min(595, room * 0.8)) },
    ]
  }
  return [{ type: 'Door', height: 0, ...door }]
}

/**
 * The sections of a unit, from its plinth up to `top(props)`: those of `options`, each added and
 * chosen as high as `chosen` says (an appliance the height of its niche), else sharing what the
 * others leave; with none of its own, those `emptyAs` gives (what its Contents or its Fronts says).
 * A door says its leaves (none: as the unit has them), one leaf its hinge, and how high its handles
 * are, as a fridge's or a freezer's door does; its hinge and its handles' height are given to every
 * door of the unit at once from one (`spreads`). Of `options`,
 * editors offer those `offered` gives for the object (what goes under a sink); they show the list
 * under `group` when it says one.
 */
export function sectionList(
  options: string[],
  chosen: Record<string, number>,
  top: (props: Record<string, any>) => number,
  emptyAs: (props: Record<string, any>) => ParamRow[],
  shown?: ParamDef['shown'],
  offered?: ParamDef['offered'],
  group?: string,
): ParamDef {
  const first = options[0]
  const list: ParamDef = {
    key: 'sections',
    label: 'Sections',
    type: 'list',
    default: [],
    most: MAX_SECTIONS,
    items: [
      // Chosen, an appliance is the height of its niche; anything else shares what is left until a height is typed.
      { key: 'type', label: 'Section', type: 'string', default: first, options, ...(offered ? { offered } : {}), sets: (type): ParamRow => ({ height: chosen[type] ?? 0 }) },
      { key: 'height', label: 'Height', type: 'number', default: chosen[first] ?? 0, unit: 'length', auto: isFiller },
      { key: 'leaves', label: 'Leaves', type: 'number', default: 0, shown: (row) => row.type === 'Door' },
      { key: 'hinge', label: 'Hinge', type: 'string', default: 'Left', options: ['Left', 'Right'], spreads: true, shown: (row) => ((row.type === 'Door' && Number(row.leaves) <= 1) || row.type === 'Fridge' || row.type === 'Freezer') },
      // Its handles' kind (`rowGrip`): the unit has none of its own, its fronts have them.
      { key: 'grip', label: 'Handles', type: 'string', default: 'Bar', options: GRIPS, spreads: true, shown: (row) => HANDLED.includes(String(row.type)) },
      // How high its handle is, set in under their kind (`under`), with no handle none.
      { key: 'handle', label: 'Handle', type: 'string', default: 'Middle', options: HANDLE_HEIGHTS, spreads: true, under: 'grip', shown: (row) => (row.type === 'Door' || row.type === 'Fridge' || row.type === 'Freezer') && rowGrip(row) !== 'None' },
    ],
    emptyAs,
    laid: (props) => {
      const rows = rowsOf(list, props)
      const laid = laidSections(rows, top(props))
      // A filler with no room is as high as nothing.
      return rows.map((row, i) => {
        const found = laid.find((section) => section.index === i)
        return { ...row, height: tidy(found ? found.to - found.from : 0) }
      })
    },
    adding: 'Add on top',
    upward: true,
    ...(shown ? { shown } : {}),
    ...(group ? { group } : {}),
  }
  return list
}

/** Whether an object has sections of its own, rather than those its preset stands for. */
export const ownSections = (props: Record<string, any>) => Array.isArray(props.sections) && props.sections.length > 0
