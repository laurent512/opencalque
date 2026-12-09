import type { Primitive } from '@opencalque/core'
import { circle, count, line, outline, pt, roundBox, THIN } from './shared'

/*
 * What furniture and kitchen units look like in an elevation: their fronts, seen from in front, and
 * their sides. Coordinates are those of `front` and `side` (registry.ts): X along the object, Y down
 * from the floor, so that what is 900 mm high is at Y = -900.
 */

/** How high the plinth under a kitchen unit is, how thick a worktop, how far it reaches past the fronts, in mm. */
export const PLINTH = 100
export const WORKTOP = 38
export const OVERHANG = 20
/** How far a plinth stands back from the fronts, and how thick a front is, in mm. */
const SETBACK = 50
const FRONT = 19
/** The gap between two fronts, in mm. */
const GAP = 3
/** The most fronts a unit is drawn with: a value typed by mistake must not draw a thousand. */
export const MAX_FRONTS = 12

/** A rectangle from (x0, y0) to (x1, y1). */
export const rect = (x0: number, y0: number, x1: number, y1: number, style: { strokeWidth?: number; dash?: number[] } = {}): Primitive =>
  outline([pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)], style)
/**
 * What the handles of a unit's fronts are: a bar, a knob, or none (push to open, or a groove cut in
 * the front). Each front that has one says where it is, by the edge it opens from.
 */
export type Grip = 'Bar' | 'Knob' | 'None'
export const GRIPS: Grip[] = ['Bar', 'Knob', 'None']
/** The handles a unit's fronts have, as its `handles` says: a bar unless it says otherwise. */
export const gripOf = (props: Record<string, any>): Grip => (props.handles === 'Knob' || props.handles === 'None' ? props.handles : 'Bar')
/**
 * A handle from (x0, y0) to (x1, y1) as `grip` says: a short bar, drawn heavier than the fronts; a
 * knob, a ring in its middle as heavy; nothing.
 */
function bar(x0: number, y0: number, x1: number, y1: number, grip: Grip = 'Bar'): Primitive[] {
  if (grip === 'None') return []
  if (grip === 'Knob') return [circle((x0 + x1) / 2, (y0 + y1) / 2, Math.max(4, Math.min(14, Math.hypot(x1 - x0, y1 - y0) / 4)), { strokeWidth: 1.5 })]
  return [line([pt(x0, y0), pt(x1, y1)], { strokeWidth: 2 })]
}
/**
 * What a worktop's outline is part of: the worktops of units side by side, flush, are one length
 * of worktop, drawn with no line where they meet in an elevation, nor in 3D (`run` on a path).
 */
export const WORKTOP_RUN = 'worktop'
/** A worktop from (x0, y0) to (x1, y1), seen from in front or from its side, as one with those flush beside it. */
export const worktopStrip = (x0: number, y0: number, x1: number, y1: number): Primitive => ({ kind: 'path', points: [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)], closed: true, run: WORKTOP_RUN })
/**
 * What the side of a unit's body is part of: units back to back, in an island, are one block seen
 * from its end, with no line where their backs meet, in an elevation nor in 3D. Apart from the
 * worktops' (`WORKTOP_RUN`), or the line under a worktop would go where the two meet.
 */
export const CARCASS_RUN = 'carcass'

/** Which edge of a door its handle is by: the one it opens from. */
export type Handle = 'left' | 'right' | 'top' | 'bottom'
/** How high on its door a handle by a side is: near the top, in the middle, near the bottom. */
export type HandleHeight = 'Top' | 'Middle' | 'Bottom'
export const HANDLE_HEIGHTS: HandleHeight[] = ['Top', 'Middle', 'Bottom']
/** How high a door's handle is, as a section's `handle` says: in the middle unless it says otherwise. */
export const handleHeightOf = (value: unknown): HandleHeight => (value === 'Top' || value === 'Bottom' ? value : 'Middle')

/**
 * A door from x0 to x1 between y0 (its bottom) and y1 (its top, above: less), its handle by the edge
 * it opens from, as `grip` says; by a side, as high as `height` says, as far from the top or the
 * bottom as it is from the side.
 */
export function door(x0: number, x1: number, y0: number, y1: number, handle: Handle, grip: Grip = 'Bar', height: HandleHeight = 'Middle'): Primitive[] {
  const [w, h] = [x1 - x0, y0 - y1]
  const reach = Math.min(80, h / 4, w / 4)
  const inset = Math.min(40, w / 6, h / 6)
  const middle = height === 'Top' ? y1 + inset + reach : height === 'Bottom' ? y0 - inset - reach : (y0 + y1) / 2
  const held =
    handle === 'left'
      ? bar(x0 + inset, middle - reach, x0 + inset, middle + reach, grip)
      : handle === 'right'
        ? bar(x1 - inset, middle - reach, x1 - inset, middle + reach, grip)
        : handle === 'top'
          ? bar((x0 + x1) / 2 - reach, y1 + inset, (x0 + x1) / 2 + reach, y1 + inset, grip)
          : bar((x0 + x1) / 2 - reach, y0 - inset, (x0 + x1) / 2 + reach, y0 - inset, grip)
  return [rect(x0, y0, x1, y1, THIN), ...held]
}

/** A drawer front from x0 to x1 between y0 and y1, its handle along the middle of its top, as `grip` says. */
export function drawer(x0: number, x1: number, y0: number, y1: number, grip: Grip = 'Bar'): Primitive[] {
  const reach = Math.min(80, (x1 - x0) / 4)
  const below = Math.min(35, (y0 - y1) / 3)
  return [rect(x0, y0, x1, y1, THIN), ...bar((x0 + x1) / 2 - reach, y1 + below, (x0 + x1) / 2 + reach, y1 + below, grip)]
}

/**
 * `n` doors side by side across x0 to x1: one hinged on its left, opening from its right (or the
 * other way, `hinge` 'Right'), two or more in pairs, from where they meet; their handles as high as
 * `height` says.
 */
export function doors(x0: number, x1: number, y0: number, y1: number, n: number, hinge = 'Left', grip: Grip = 'Bar', height: HandleHeight = 'Middle'): Primitive[] {
  const leaves = Math.min(MAX_FRONTS, count(n))
  const each = (x1 - x0) / leaves
  return Array.from({ length: leaves }, (_, i) => {
    const handle: Handle = leaves === 1 ? (hinge === 'Right' ? 'left' : 'right') : i % 2 === 0 ? (i === leaves - 1 ? 'left' : 'right') : 'left'
    return door(x0 + i * each + (i > 0 ? GAP / 2 : 0), x0 + (i + 1) * each - (i < leaves - 1 ? GAP / 2 : 0), y0, y1, handle, grip, height)
  }).flat()
}

/** `n` drawers one above the other from y0 up to y1, each as high. */
export function drawers(x0: number, x1: number, y0: number, y1: number, n: number, grip: Grip = 'Bar'): Primitive[] {
  const rows = Math.min(MAX_FRONTS, count(n))
  const each = (y0 - y1) / rows
  return Array.from({ length: rows }, (_, i) => drawer(x0, x1, y0 - i * each - (i > 0 ? GAP / 2 : 0), y0 - (i + 1) * each + (i < rows - 1 ? GAP / 2 : 0), grip)).flat()
}

/**
 * The window of an appliance's door, in the same coordinates as its front: x0 to x1 across, from
 * y0 (its bottom) up to y1. The 3D view lets glass into the unit there (`glazedBox`).
 */
export interface FrontWindow {
  x0: number
  x1: number
  y0: number
  y1: number
}

/** Where the window of an oven from y0 up to y1 is: under its control strip, inset from its sides. */
export function ovenWindow(x0: number, x1: number, y0: number, y1: number): FrontWindow {
  const strip = Math.min(70, (y0 - y1) / 6)
  const inset = Math.min(70, (x1 - x0) / 6)
  return { x0: x0 + inset, x1: x1 - inset, y0: y0 - inset, y1: y1 + strip + inset * 1.4 }
}

/** A built-in oven from y0 up to y1: its control strip along the top, its window, its handle across below the strip. */
export function oven(x0: number, x1: number, y0: number, y1: number): Primitive[] {
  const strip = Math.min(70, (y0 - y1) / 6)
  const inset = Math.min(70, (x1 - x0) / 6)
  const window = ovenWindow(x0, x1, y0, y1)
  return [
    rect(x0, y0, x1, y1),
    line([pt(x0, y1 + strip), pt(x1, y1 + strip)], THIN),
    circle(x1 - inset, y1 + strip / 2, Math.min(14, strip / 3), THIN),
    roundBox(window.x0, window.y0, window.x1, window.y1, Math.min(30, inset / 2), THIN),
    ...bar(x0 + inset, y1 + strip + inset * 0.6, x1 - inset, y1 + strip + inset * 0.6),
  ]
}

/** Where the window of a microwave from y0 up to y1 is: on its left, its controls taking the right. */
export function microwaveWindow(x0: number, x1: number, y0: number, y1: number): FrontWindow {
  const w = x1 - x0
  const controls = Math.min(140, w / 4)
  const inset = Math.min(40, w / 10, (y0 - y1) / 6)
  return { x0: x0 + inset, x1: x1 - controls - inset / 2, y0: y0 - inset, y1: y1 + inset }
}

/** A built-in microwave from y0 up to y1: its window on the left, its controls on the right. */
export function microwave(x0: number, x1: number, y0: number, y1: number): Primitive[] {
  const w = x1 - x0
  const controls = Math.min(140, w / 4)
  const inset = Math.min(40, w / 10, (y0 - y1) / 6)
  const window = microwaveWindow(x0, x1, y0, y1)
  return [
    rect(x0, y0, x1, y1),
    roundBox(window.x0, window.y0, window.x1, window.y1, Math.min(20, inset / 2), THIN),
    line([pt(x1 - controls, y0), pt(x1 - controls, y1)], THIN),
    circle(x1 - controls / 2, (y0 + y1) / 2, Math.min(18, controls / 4), THIN),
  ]
}

/**
 * What a kitchen unit holds behind its fronts, from the plinth up to the worktop: a dishwasher
 * behind a panel of its own, or nothing, the worktop alone over what stands under it.
 */
export type Fronts = 'Doors' | 'Drawers' | 'Door and drawer' | 'Oven' | 'Dishwasher' | 'None'
export const FRONTS: Fronts[] = ['Doors', 'Drawers', 'Door and drawer', 'Oven', 'Dishwasher', 'None']

/**
 * The front of a built-in dishwasher from y0 (its bottom) up to y1: one panel, its controls along
 * the top of it behind a strip, the handle across under them, as those of the unit's other fronts.
 */
export function dishwasher(x0: number, x1: number, y0: number, y1: number, grip: Grip = 'Bar'): Primitive[] {
  const strip = Math.min(70, (y0 - y1) / 6)
  const reach = Math.min(90, (x1 - x0) / 4)
  const middle = (x0 + x1) / 2
  return [rect(x0, y0, x1, y1, THIN), line([pt(x0, y1 + strip), pt(x1, y1 + strip)], THIN), ...bar(middle - reach, y1 + strip + 30, middle + reach, y1 + strip + 30, grip)]
}

/** Where the oven of a unit with fronts `layout` from y0 to y1 stands: 595 mm under the worktop, or most of it on a low one. */
const ovenFrom = (y0: number, y1: number) => {
  const [a, b] = [y0 - GAP, y1 + GAP]
  return { a, b, top: b + Math.min(595, (a - b) * 0.8) }
}

/** The fronts of a unit from x0 to x1 between y0 (the top of its plinth) and y1 (under its worktop), their handles as `grip` says. */
export function frontsOf(layout: string, x0: number, x1: number, y0: number, y1: number, leaves: number, rows: number, hinge?: string, grip: Grip = 'Bar'): Primitive[] {
  const [a, b] = [y0 - GAP, y1 + GAP]
  if (b >= a) return []
  if (layout === 'None') return []
  if (layout === 'Drawers') return drawers(x0, x1, a, b, rows, grip)
  if (layout === 'Dishwasher') return dishwasher(x0, x1, a, b, grip)
  // A drawer of 150 mm along the top, the doors under it.
  if (layout === 'Door and drawer') return [...drawer(x0, x1, b + Math.min(150, (a - b) / 3), b, grip), ...doors(x0, x1, a, b + Math.min(150, (a - b) / 3) + GAP, leaves, hinge, grip)]
  // An oven of 595 mm under the worktop, a drawer under it.
  if (layout === 'Oven') {
    const { top } = ovenFrom(y0, y1)
    return [...oven(x0, x1, top, b), ...(a - top > GAP * 4 ? drawer(x0, x1, a, top + GAP, grip) : [])]
  }
  return doors(x0, x1, a, b, leaves, hinge, grip)
}

/** The windows of glass in the fronts `frontsOf` draws for `layout`: an oven's, or none. */
export function frontWindows(layout: string, x0: number, x1: number, y0: number, y1: number): FrontWindow[] {
  const { a, b, top } = ovenFrom(y0, y1)
  return layout === 'Oven' && b < a ? [ovenWindow(x0, x1, top, b)] : []
}

/**
 * A kitchen unit seen from in front, `height` up to the top of its worktop (or of itself, without
 * one): its body, the worktop along its top (one with those of the units beside it, `worktopStrip`),
 * its plinth, and its fronts between.
 */
export function unitFront(width: number, height: number, worktop: boolean, fronts: (y0: number, y1: number) => Primitive[]): Primitive[] {
  const top = -(height - (worktop ? WORKTOP : 0))
  return [
    rect(0, 0, width, top),
    ...(worktop ? [worktopStrip(0, top, width, -height)] : []),
    line([pt(0, -PLINTH), pt(width, -PLINTH)], THIN),
    ...fronts(-PLINTH, top),
  ]
}

/**
 * A kitchen unit seen from its side, its back (X = 0) against the wall: the worktop reaching past
 * the fronts, the body, the thickness of its fronts, and the plinth set back under them.
 */
export function unitSide(depth: number, height: number, worktop: boolean): Primitive[] {
  const body = worktop ? Math.max(FRONT * 2, depth - OVERHANG) : depth
  const top = -(height - (worktop ? WORKTOP : 0))
  const foot = Math.max(0, body - SETBACK)
  // Its body and its worktop each one with those of the units back to back with it, in an island
  // (`CARCASS_RUN`, `worktopStrip`). 3D draws neither, but its solids' edges, and the line under the
  // worktop, which no edge draws on a side flush with the body's.
  return [
    { kind: 'path', points: [pt(0, 0), pt(foot, 0), pt(foot, -PLINTH), pt(body, -PLINTH), pt(body, top), pt(0, top)], closed: true, run: CARCASS_RUN },
    ...(worktop ? [worktopStrip(0, top, depth, -height), line([pt(0, top), pt(body, top)])] : []),
    line([pt(body - FRONT, -PLINTH), pt(body - FRONT, top)], THIN),
  ]
}

/** Something that stands on the floor seen from its side as a plain box, `depth` deep and `height` high, the thickness of its front (or door) marked. */
export function boxSide(depth: number, height: number, front = FRONT): Primitive[] {
  return [rect(0, 0, depth, -height), line([pt(Math.max(0, depth - front), 0), pt(Math.max(0, depth - front), -height)], THIN)]
}
