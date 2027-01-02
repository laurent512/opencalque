import { gridLevels, type GridSetting } from '../view'
import { boundsFrame, boundsOfPoints, count, MARKER, equalValues, SOFT_EDGE, frameGrips, hatchStrokes, patternPeriod, pictureRows, span, paintOrder, type HatchLaid, type PicturePaint, primitiveBounds, rotate, sceneBounds, type Bounds, type MoveGuides, type PaintStep, type Primitive, type ResizeFrame, runLook, type TextPrim, type TextRun, type SceneItem, type Snap, type Vec2 } from '@opencalque/core'

// Pictures decode asynchronously. Until one is ready it is simply not drawn, and the canvas is
// told to repaint when it arrives.
const pictures = new Map<string, HTMLImageElement>()
let pictureReady = () => {}
/** How many pictures have arrived: the drawing kept under the overlay (`base`) is painted again when one does. */
let arrived = 0
/**
 * The 3D views drawn again since the plan was last painted, by their viewpoint: only where their
 * frames are is the plan painted again for them, as long as no other picture arrived meanwhile
 * (`onlyViews`), whose place is not known. Painting the whole plan for a view drawn again after each
 * edit made every change in Properties wait for it.
 */
const viewsDrawn = new Set<string>()
let onlyViews = true

export function onPictureReady(listener: () => void): void {
  pictureReady = listener
}

/** Asks the canvas to paint again once the view has stopped moving, to paint sharp what was stretched meanwhile. */
let repaint = () => {}

export function onRepaint(listener: () => void): void {
  repaint = listener
}

/**
 * The pictures of the 3D views on the plan, by their viewpoint (`view:<id>` as the href of the
 * picture a viewpoint's item paints): painted with the plan, where the viewpoint is in its order,
 * so that what is stacked over it shows over it. The view draws into its canvas; `viewPainted` has
 * the plan painted again with it.
 */
export const viewPictures = new Map<string, HTMLCanvasElement>()
export function viewPainted(id: string): void {
  arrived++
  viewsDrawn.add(id)
  pictureReady()
}

function pictureFor(href: string): CanvasImageSource | null {
  if (href.startsWith('view:')) {
    const view = viewPictures.get(href.slice(5))
    return view && view.width > 0 ? view : null
  }
  let picture = pictures.get(href)
  if (!picture) {
    picture = new Image()
    picture.onload = () => {
      arrived++
      onlyViews = false
      pictureReady()
    }
    picture.src = href
    pictures.set(href, picture)
  }
  return picture.complete && picture.naturalWidth > 0 ? picture : null
}
import type { View } from '../view'
import { formatAngle, formatLength, formatNumber } from '../units'

const ACCENT = '#0d99ff'
/** What the connect tool marks as left unconnected: amber, apart from the selection's blue. */
const LOOSE = '#e8590c'
/** An end that cannot be joined (Fillet), crossed out. */
const BLOCKED = '#e5484d'
const CROSSING = '#16a34a'
/** The colour of what the pointer snaps to and of the guides shown while something is moved. */
const SNAP = '#e5008a'
/** The colour of what belongs to a modifier rather than to the object. */
const MODIFIER = '#f08c00'
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif'

/** The colours of the canvas itself, as opposed to those of the drawing. */
export interface CanvasPalette {
  /** Behind a drawing without sheets of paper. */
  surface: string
  /** Around sheets of paper. */
  desk: string
  grid: [minor: string, major: string]
  axes: [x: string, y: string]
  title: string
  label: { fill: string; text: string }
  guide: string
  /** What every colour of the drawing goes through on screen. Exports never use it. */
  ink: (color: string, line?: boolean) => string
}

const same = (color: string) => color

export const LIGHT_CANVAS: CanvasPalette = {
  surface: '#ffffff',
  desk: '#f3f4f6',
  grid: ['rgb(0 0 0 / 5.5%)', 'rgb(0 0 0 / 11%)'],
  axes: ['#f0b4b4', '#a9d8b0'],
  title: '#8b9099',
  label: { fill: '#dbe7ff', text: '#1d4ed8' },
  guide: 'rgb(29 78 216 / 40%)',
  ink: same,
}

export const DARK_CANVAS: CanvasPalette = {
  // White paper as `darkInk` turns it.
  surface: '#1f1f1f',
  desk: '#141414',
  grid: ['rgb(255 255 255 / 5%)', 'rgb(255 255 255 / 10%)'],
  axes: ['#7a3a3a', '#3a6b44'],
  title: '#8b9099',
  label: { fill: '#1d3a6b', text: '#c6d8ff' },
  guide: 'rgb(110 160 255 / 50%)',
  ink: darkInk,
}

/** A dark theme around a drawing that keeps its paper colours. */
export const DARK_AROUND_CANVAS: CanvasPalette = { ...LIGHT_CANVAS, desk: '#1a1a1a' }

// Colours are normalised by the browser, which reads every CSS colour syntax there is.
let normaliser: CanvasRenderingContext2D | null = null
const inked = new Map<string, string>()

/**
 * A drawing's colour as it shows on a dark canvas: its lightness turned over, its hue and
 * saturation kept, so black ink reads light, white paper dark, and red stays red. Lightness is
 * folded into 12–92 % so that nothing is quite black or quite white. Lines and words are kept at
 * least 62 % light, or a dark blue line would stay dark on the dark ground.
 */
export function darkInk(color: string, line = false): string {
  const key = line ? `line ${color}` : color
  const known = inked.get(key)
  if (known !== undefined) return known
  normaliser ??= document.createElement('canvas').getContext('2d')
  if (!normaliser) return color
  normaliser.fillStyle = '#000'
  normaliser.fillStyle = color
  const value = String(normaliser.fillStyle)
  const parts = value.startsWith('#') ? [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) : (value.match(/[\d.]+/g) ?? []).map(Number)
  const [r, g, b] = parts.slice(0, 3).map((v) => v / 255)
  const alpha = parts[3] ?? 1
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  const hue = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  const lightness = line ? Math.max(0.62, 0.92 - l * 0.8) : 0.92 - l * 0.8
  const result = `hsl(${Math.round(hue * 60)} ${Math.round(sat * 100)}% ${Math.round(lightness * 1000) / 10}% / ${alpha})`
  inked.set(key, result)
  return result
}

export interface Overlay {
  marquee?: { a: Vec2; b: Vec2; crossing: boolean }
  /** What the cursor snapped to, marked by a sign that tells its kind, with a word beside it for those that need one. */
  marker?: (Snap & { label?: string }) | null
  /** From what the pointer is on to where the line being drawn ends, when that end is only level with it. */
  link?: [Vec2, Vec2]
  /** The points the pointer rested on, which what is drawn lines up with: each a small cross. */
  tracked?: Vec2[]
  /** The straight lines the pointer rested on, which a line drawn may go parallel to: marked at their middle with the sign of a parallel. */
  trackedLines?: [Vec2, Vec2][]
  /** While something is moved: where it lines up with other things, and the gaps it keeps equal. */
  smart?: MoveGuides
  /** A line of a wall pointed at in the properties panel, in world coordinates. */
  edgeHover?: Vec2[][]
  /** The grips in the middle of the edges of the selected polyline (`gestures/edge.ts`): small squares along their edge. */
  edgeGrips?: { at: Vec2; angle: number }[]
  /** The points of each selected spline joined in turn, thin and dashed: what pulls its curve, to see which point to drag. */
  controls?: { points: Vec2[]; closed: boolean }[]
  /** The face of the selected wall that a press would drag, or that is being dragged, to change its thickness, as its stretches. */
  face?: Vec2[][]
  /** The boxes in which elevations show what is selected on the plan: the same objects, seen from in front. */
  inViews?: Bounds[]
  /** The sides of those boxes that can be dragged, by the box and the side: a grip in the middle of each. */
  inViewGrips?: { box: Bounds; side: 'left' | 'right' | 'top' | 'bottom' }[]
  /** The lines across it that can be dragged up and down there (a tall unit's between its sections): a grip in the middle of each, at `y` in the drawing. */
  inViewSplits?: { box: Bounds; y: number }[]
  /**
   * The lines on the plan that the selected elevations and sections look at, each seen from its
   * right, the area each sees up to its depth (its back, written with `depth`), and where its left
   * and its right are written on the view (`marks`, in the drawing, on the sheet). One only pointed
   * at (`faint`) shows its area alone, lightly: what it would show, without selecting it.
   */
  viewLines?: { a: Vec2; b: Vec2; area?: Vec2[]; back?: string; faint?: boolean; marks?: { start: Vec2; end: Vec2 }[] }[]
  /** The words the sides of a view are called by, in the user's language: its ends (Left and Right, as on the view) and its line (Front). */
  viewWords?: { start: string; end: string; front: string }
  /** The view line (or the view of one) the pointer is on, whose area is shown faintly. */
  viewHover?: string
  /** Where the split tool would cut: a point, the way the thing runs there, and how far the mark reaches to either side. */
  cut?: { at: Vec2; dir: Vec2; half: number; parts?: Vec2[][]; gap?: number }
  /** The object a tool would act on, lit up as if it were selected. */
  lit?: string
  /**
   * What the pointer is on with the select tool: the thing itself, however deeply it is grouped,
   * outlined thinly (its lines, or the box of a component's placement, a text or a picture), and
   * the box of the group a click would pick up instead (`group`), dashed.
   */
  /** `turned`: the corners of the box of a turned thing, turned with it (`turnedBox`), drawn in place of its upright box. */
  hovered?: { thing: SceneItem; turned?: Vec2[]; group?: { id: string; bounds: Bounds | null } }
  /** What the connect tool marks as left unconnected: the boxes of the lights that nothing controls. */
  loose?: Bounds[]
  /**
   * While the Circuits panel is open: each socket, light and appliance in the colour of its circuit,
   * or, dashed in amber, one on no circuit (`circuitMarks`).
   */
  circuits?: { box: Bounds; color: string | null }[]
  /**
   * Pictures and views dragged over a mosaic or out of one (`useMosaicDrop`): the cells of the mosaic
   * as it would be laid out, theirs lit, and the boxes of those taken out of their cells, where the
   * drag has them. Nothing of the mosaic moves until they are let go.
   */
  mosaicDrop?: { cells: { x: number; y: number; width: number; height: number }[]; targets: { x: number; y: number; width: number; height: number }[]; ghosts: Bounds[] } | null
  /** What the trim tool would take away: the stretch of a wall or a line, along its line, and how wide to show it in pixels (a wall's thickness). */
  trim?: { piece: Vec2[]; width: number }
  /** Temporary dimensions of the one object selected: each line, and its length in a box on screen (`clearanceLabel`). */
  clearances?: { from: Vec2; to: Vec2; label: { x: number; y: number; width: number; height: number; text: string } }[]
  /** The one whose length the pointer is on: boxed, as a field to click. */
  clearanceHover?: number
  /** The measure tool's reading, in world coordinates. It is not part of the drawing. */
  measure?: { a: Vec2; b: Vec2 }
  /** Sizes written next to the shape being drawn or selected. */
  labels?: SizeLabel[]
  angle?: AngleMark
  /** Outlines offered while a paper is being sized: the standard formats from its first corner. */
  ghosts?: { a: Vec2; b: Vec2; label: string; active: boolean }[]
  /** Names written above the top-left corner of papers, in screen-size text. */
  titles?: { at: Vec2; text: string; selected: boolean }[]
  /** The outlines of the selected object's modifiers (a crop's rectangle), with corner handles on those that can be dragged. */
  frames?: { outline: Vec2[]; handles: boolean }[]
  /** The selected wall corner: a point, drawn as a filled dot so it reads as a thing that is selected. */
  corner?: Vec2 | null
  /** The ends Fillet joins: the one picked, then the two that meet, as they are before the click. */
  ends?: Vec2[]
  /** The ends Fillet cannot join: nodes crossed out, their reason said when the pointer is on one (`note`). */
  blocked?: Vec2[]
  /** A word beside the pointer: why what it points at cannot be done. */
  note?: { at: Vec2; text: string }
  /** The flip controls of the one selected door or window (`flipArrows`), in screen pixels: double-headed arrows, clicked to turn it over. */
  flips?: { from: Vec2; to: Vec2 }[]
  /** The line of the one selected view whose knob is shown (`viewKnob`), in world coordinates: dragged, it turns the line about its middle. */
  viewKnob?: { a: Vec2; b: Vec2 } | null
  /** Whether the box around the selection gets its grips: corners to scale by, a knob to turn by. */
  grips?: boolean
  /**
   * The box around the selection when it is turned, in world coordinates: a turned object's own
   * box, which turns with it, or the box of a selection being turned by its knob. Without it, the
   * box is the upright one around what is selected.
   */
  box?: ResizeFrame | null
  /** What is selected is shown by its own outline alone, with no box around it: rooms, whose floor may be any shape. */
  boxless?: boolean
  /**
   * The frame a single box-shaped object is resized by, in place of that box: its eight grips (four
   * corners, then the middles of the sides) in world coordinates, and the direction its knob stands
   * off the top side, turning with the object.
   */
  frame?: { grips: Vec2[]; up: Vec2 } | null
  /** A guide across the whole view through `at`, shown while the line being drawn is exactly horizontal or vertical. */
  axis?: { at: Vec2; vertical: boolean }
  /** An angle being read: its corner, a point along its first side and, once chosen, one along its second. */
  angleReading?: { vertex: Vec2; a?: Vec2; b?: Vec2; label?: string }
  /** The line something is being kept on while it is dragged: through a point, at an angle in radians, shown across the whole view. */
  guide?: { at: Vec2; angle: number }
  /** What the ends of the selected walls are joined to, and the walls joined to them (`WallLinks`). */
  wallLinks?: WallLinks | null
}

/** A box as a closed line in the accent colour, as what is selected is lit. */
const outlineOf = (b: Bounds): Primitive => ({ kind: 'path', points: [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }], closed: true, stroke: ACCENT, strokeWidth: 1.5 })

/** How long, in screen pixels, the arrow at each end of a selected view's line is: what is dragged to move that end. */
export const VIEW_ARROW = 34

/**
 * The arrow at an end of a view's line, on screen: on the side it is seen from, pointing at the
 * line the way the view looks (to the left of its line, as it is seen from its right), its head on
 * the end. In a room, inside it, pointing at the wall shown. `toScreen` takes a point of the drawing.
 */
export function viewArrow(a: Vec2, b: Vec2, end: 'a' | 'b', toScreen: (p: Vec2) => Vec2): { from: Vec2; tip: Vec2; look: Vec2; along: Vec2 } | null {
  const [p, q] = [toScreen(a), toScreen(b)]
  const length = Math.hypot(q.x - p.x, q.y - p.y)
  if (length < 1) return null
  const along = { x: (q.x - p.x) / length, y: (q.y - p.y) / length }
  const look = { x: along.y, y: -along.x }
  const tip = end === 'a' ? p : q
  return { from: { x: tip.x - look.x * VIEW_ARROW, y: tip.y - look.y * VIEW_ARROW }, tip, look, along }
}

/**
 * The knob that turns a selected view's line about its middle, on screen: off the middle of the
 * line on the side it is seen from, past its marker (`MARKER`, `zoom` pixels a millimetre) and the
 * word under it, and the stem it stands on from there. `toScreen` takes a point of the drawing.
 */
export function viewKnob(a: Vec2, b: Vec2, zoom: number, toScreen: (p: Vec2) => Vec2): { stem: Vec2; knob: Vec2 } | null {
  const [p, q] = [toScreen(a), toScreen(b)]
  const length = Math.hypot(q.x - p.x, q.y - p.y)
  if (length < 1) return null
  // The side it is seen from, as its arrows are.
  const back = { x: -(q.y - p.y) / length, y: (q.x - p.x) / length }
  const middle = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
  const off = Math.max(36, (MARKER / 2) * zoom + 4)
  return { stem: { x: middle.x + back.x * off, y: middle.y + back.y * off }, knob: { x: middle.x + back.x * (off + 20), y: middle.y + back.y * (off + 20) } }
}

/** Ends of selected walls are shown as joined or not for at most this many walls: past that, the marks would hide the plan. */
export const MAX_LINKED_WALLS = 50

/**
 * The ends of the selected walls, each with what it is to the other walls there: `joined` to one
 * or more, `apart` (it touches some without being joined: it was set loose, or it is a lining that
 * stops against a wall), `near` the end of another without being at it (that end at `near`), or
 * `free`. And the walls joined to them that are not selected, by id, to light up faintly.
 */
export interface WallLinks {
  ends: { at: Vec2; kind: 'joined' | 'apart' | 'near' | 'free'; near?: Vec2 }[]
  joined: string[]
}

/** The colour of an end that nearly meets another without being joined to it: something to look at. */
const NEARLY = '#f59e0b'

/** The angle at `vertex` between the directions to `a` and to `b`, in degrees from 0 to 180, to one decimal. */
export function angleBetween(vertex: Vec2, a: Vec2, b: Vec2): number {
  const turn = Math.atan2(b.y - vertex.y, b.x - vertex.x) - Math.atan2(a.y - vertex.y, a.x - vertex.x)
  const degrees = Math.abs((Math.atan2(Math.sin(turn), Math.cos(turn)) * 180) / Math.PI)
  return Math.round(degrees * 10) / 10
}

/**
 * Where the box around a selection is on screen, a few pixels out from what it holds: its four
 * corners, clockwise from the top left as the box is turned, the middle of its top side, and the
 * knob that stands off it.
 */
export function boxGrips(box: ResizeFrame, view: View): { corners: Vec2[]; top: Vec2; knob: Vec2 } {
  const across = rotate({ x: 1, y: 0 }, box.rotation)
  const down = rotate({ x: 0, y: 1 }, box.rotation)
  // A box square to the screen sits on whole pixels, so that its sides are crisp.
  const crisp = (n: number) => (box.rotation % 90 === 0 ? Math.round(n) : n)
  const out = [
    [-3.5, -3.5],
    [3.5, -3.5],
    [3.5, 3.5],
    [-3.5, 3.5],
  ]
  const corners = frameGrips(box)
    .slice(0, 4)
    .map((p, i) => ({
      x: crisp(p.x * view.zoom + view.x) + across.x * out[i][0] + down.x * out[i][1],
      y: crisp(p.y * view.zoom + view.y) + across.y * out[i][0] + down.y * out[i][1],
    }))
  const top = { x: (corners[0].x + corners[1].x) / 2, y: (corners[0].y + corners[1].y) / 2 }
  return { corners, top, knob: { x: top.x - down.x * 22, y: top.y - down.y * 22 } }
}

/** A size shown beside a shape: anchored at a world point, nudged by a few screen pixels. */
export interface SizeLabel {
  at: Vec2
  dx: number
  dy: number
  text: string
  /** Degrees the text is turned, clockwise: -90 for a height, or the direction of a line. */
  rotation?: number
  /** Written in the magenta of the measuring tools, beside a line of that colour, rather than as a size. */
  measure?: boolean
}

/** The angle of a line being drawn, shown as a wedge at its start, measured counter-clockwise from the right. */
export interface AngleMark {
  at: Vec2
  degrees: number
}


/**
 * The order a scene is painted in, for what lies in `area` (in drawing coordinates) and as far
 * again round it, worked out once for each scene and kept while what is painted lies within it: it
 * does not change with the pointer or what is laid over it, and panning a little or painting again
 * where something changed stays within it. What lies outside it is left out (`paintOrder`'s
 * `shown`): a step of a drag built a new scene and ordered the whole plan at each step, however
 * little of it was in view (#97). Where all of the scene lies within it, all of it, as before.
 */
const orders = new WeakMap<SceneItem[], Ordered>()
interface Ordered {
  area: Bounds | null
  sheets: PaintStep[]
  drawn: PaintStep[]
  /** Whether the scene has sheets of paper, in sight or not: what surrounds them is then the desk. */
  papers: boolean
}
function stepsOf(scene: SceneItem[], area: Bounds): Ordered {
  const known = orders.get(scene)
  if (known && (known.area === null || (area.minX >= known.area.minX && area.minY >= known.area.minY && area.maxX <= known.area.maxX && area.maxY <= known.area.maxY))) return known
  const [w, h] = [area.maxX - area.minX, area.maxY - area.minY]
  const wide = { minX: area.minX - w, minY: area.minY - h, maxX: area.maxX + w, maxY: area.maxY + h }
  const prims: Primitive[] = []
  const kept: boolean[] = []
  let every = true
  let papers = false
  for (const item of scene) {
    const box = itemExtent(item)
    const shown = box === null || (box.maxX >= wide.minX && box.minX <= wide.maxX && box.maxY >= wide.minY && box.minY <= wide.maxY)
    if (!shown) every = false
    for (const prim of item.prims) {
      prims.push(prim)
      kept.push(shown)
      if (prim.backdrop === true) papers = true
    }
  }
  const all = span('canvas: paint order', () => paintOrder(prims, every ? undefined : (i) => kept[i]))
  const steps = { area: every ? null : wide, papers, sheets: all.filter((step) => step.prim.backdrop === true), drawn: all.filter((step) => step.prim.backdrop !== true) }
  orders.set(scene, steps)
  return steps
}

/**
 * The box of all an item may show, from the boxes its primitives are left out by when out of sight
 * (`shownExtent`, as `seen` takes them): an item outside an area paints nothing in it. Null when one
 * of them has none (a text not measured), which is then taken to show anywhere.
 */
const itemExtents = new WeakMap<SceneItem, Bounds | null>()
function itemExtent(item: SceneItem): Bounds | null {
  if (itemExtents.has(item)) return itemExtents.get(item)!
  let box: Bounds | null = null
  for (const prim of item.prims) {
    const b = shownExtent(prim)
    if (!b) {
      box = null
      break
    }
    box = box ? { minX: Math.min(box.minX, b.minX), minY: Math.min(box.minY, b.minY), maxX: Math.max(box.maxX, b.maxX), maxY: Math.max(box.maxY, b.maxY) } : b
  }
  // An item that draws nothing shows nowhere.
  if (item.prims.length === 0) box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  itemExtents.set(item, box)
  return box
}

/** Whether two primitives are cut to the same outlines, the same ones and not only alike: those of one crop, or the shape one hatch is laid in. */
const sameClip = (a: Vec2[][] | undefined, b: Vec2[][] | undefined): boolean => (a?.length ?? 0) === (b?.length ?? 0) && (a ?? []).every((outline, i) => outline === b![i])

/** Whether two steps are lines of a hatch that can be stroked as one: same colour, weight and dash. */
const sameHatch = (a: PaintStep, b: PaintStep): boolean =>
  a.prim.kind === 'path' &&
  b.prim.kind === 'path' &&
  !!a.prim.texture &&
  !!b.prim.texture &&
  a.prim.stroke === b.prim.stroke &&
  a.prim.strokeWidth === b.prim.strokeWidth &&
  a.widthScale === b.widthScale &&
  a.widthExtra === b.widthExtra &&
  a.prim.pitch === b.prim.pitch &&
  a.prim.hatch === b.prim.hatch &&
  !a.prim.picture &&
  !b.prim.picture &&
  String(a.prim.dash ?? '') === String(b.prim.dash ?? '')

/**
 * On the screen, how far apart the strokes of a pattern must be to be shown at all, then fully, in
 * pixels: under a pixel they make a grey; above, the finest patterns (sand, concrete) are seen as they are.
 */
const HATCH_SEEN = [0.75, 1.5]

/**
 * How much of a pattern's strokes is shown at a zoom: none where they come closer than they can be
 * seen apart (zoomed out, a fine hatch would be a grey hiding the colour under it), all from a few
 * pixels apart, fading between.
 */
function hatchShown(prim: Primitive, zoom: number): number {
  if (prim.kind !== 'path' || !prim.texture || !prim.pitch) return 1
  return shownApart(prim.pitch, zoom)
}

/** How much of strokes `pitch` mm apart is shown at a zoom (`hatchShown`). */
const shownApart = (pitch: number, zoom: number) => Math.min(1, Math.max(0, (pitch * zoom - HATCH_SEEN[0]) / (HATCH_SEEN[1] - HATCH_SEEN[0])))

/**
 * The sides, in pixels of the canvas, between which the tile of a hatch is painted as a picture
 * repeated over its shape. Larger (zoomed in), its strokes are laid over the part of the shape in
 * view. A tile of a pixel is still painted: the strokes laid with a large shape are widened, and a
 * hatch switching to them as it got finer jumped to another spacing under an Alt drag.
 */
const TILE_PIXELS = [1, 2048]

/** The pictures of tiles, by pattern, then by size, turn, colour and weight: a zoom makes new ones, so few are kept. */
const tiles = new WeakMap<object, Map<string, CanvasPattern | null>>()
const TILES_KEPT = 24

/**
 * The tile of a hatch (`patternPeriod`), `width` by `height` mm, painted once, `pixels` wide and
 * high, with its strokes turned by `turn` degrees inside it: a picture to fill its shape with. None
 * when the canvas cannot make one.
 */
function tileOf(ctx: CanvasRenderingContext2D, hatch: HatchLaid, turn: number, size: { width: number; height: number; pixels: [number, number] }, color: string, lineWidth: number): CanvasPattern | null {
  let known = tiles.get(hatch.definition)
  if (!known) tiles.set(hatch.definition, (known = new Map()))
  const [w, h] = size.pixels
  const key = `${hatch.step}|${turn}|${w}|${h}|${color}|${lineWidth}`
  const kept = known.get(key)
  if (kept !== undefined) return kept
  if (known.size >= TILES_KEPT) known.clear()
  let made: CanvasPattern | null = null
  const drawn = { step: 0 }
  const box = [
    { x: 0, y: 0 },
    { x: size.width, y: 0 },
    { x: size.width, y: size.height },
    { x: 0, y: size.height },
  ]
  const strokes = hatchStrokes(box, hatch.definition, { spacing: hatch.step, angle: turn }, { x: 0, y: 0 }, drawn)
  const tile = document.createElement('canvas')
  tile.width = w
  tile.height = h
  const c = tile.getContext('2d')
  // Drawn as the canvas draws them, at its size: a tile drawn at another would show its strokes wider apart.
  if (c && drawn.step === hatch.step) {
    c.setTransform(w / size.width, 0, 0, h / size.height, 0, 0)
    c.beginPath()
    for (const [a, b] of strokes) {
      c.moveTo(a.x, a.y)
      c.lineTo(b.x, b.y)
    }
    c.strokeStyle = color
    c.lineWidth = lineWidth
    c.lineCap = ctx.lineCap
    c.stroke()
    made = ctx.createPattern(tile, 'repeat')
  }
  known.set(key, made)
  return made
}

/**
 * Paints a hatch from what it was laid from rather than from the strokes laid with its shape, which
 * a large shape widens to keep them few: by its tile, repeated over the shape, or zoomed in past
 * the largest tile, by strokes laid over the part of it in view. Either way it is the same size over
 * every shape. False, having painted nothing, where only those strokes can be drawn: a pattern with
 * no tile small enough, not widened, or a tile too small to paint (about faded out).
 */
function paintLaid(ctx: CanvasRenderingContext2D, step: PaintStep, hatch: HatchLaid, zoom: number, ink: CanvasPalette['ink'], area: Bounds | null): boolean {
  const { prim, widthScale, widthExtra } = step
  if (prim.kind !== 'path' || prim.stroke === 'none' || widthExtra !== 0 || prim.dash?.length) return false
  const shape = prim.clip?.[prim.clip.length - 1]
  const whole = shape && outlineExtent(shape)
  if (!whole) return false
  const bounds = area ? { minX: Math.max(whole.minX, area.minX), minY: Math.max(whole.minY, area.minY), maxX: Math.min(whole.maxX, area.maxX), maxY: Math.min(whole.maxY, area.maxY) } : whole
  if (bounds.maxX <= bounds.minX || bounds.maxY <= bounds.minY) return true
  const shown = shownApart(hatch.pitch, zoom)
  if (shown <= 0) return true
  const m = ctx.getTransform()
  const pixels = Math.hypot(m.a, m.b)
  const color = ink(prim.stroke ?? 'black', true)
  const lineWidth = ((prim.strokeWidth ?? 1) * widthScale) / zoom
  // A tile upright as the pattern is turned, painted crisp; else one along the pattern, turned with it.
  const upright = patternPeriod(hatch.definition, hatch.turn)
  const period = upright ?? patternPeriod(hatch.definition, 0)
  const turn = upright ? 0 : hatch.turn
  const size = period && { width: period.width * hatch.step, height: period.height * hatch.step }
  const across = size && [Math.max(1, Math.round(size.width * pixels)), Math.max(1, Math.round(size.height * pixels))]
  const alpha = ctx.globalAlpha
  if (size && across && Math.min(...across) >= TILE_PIXELS[0] && Math.max(...across) <= TILE_PIXELS[1]) {
    const pattern = tileOf(ctx, hatch, upright ? hatch.turn : 0, { ...size, pixels: across as [number, number] }, color, lineWidth)
    if (!pattern) return false
    pattern.setTransform(new DOMMatrix().translateSelf(hatch.origin.x, hatch.origin.y).rotateSelf(turn).scaleSelf(size.width / across[0], size.height / across[1]))
    ctx.globalAlpha = alpha * shown
    ctx.fillStyle = pattern
    ctx.fillRect(bounds.minX, bounds.minY, bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)
    ctx.globalAlpha = alpha
    return true
  }
  // Too small a tile is all but faded out, and a pattern with none is drawn as it was laid unless that was widened: the strokes laid with the shape do.
  if (across && Math.min(...across) < TILE_PIXELS[0]) return false
  if (!size && !((prim.pitch ?? hatch.pitch) > hatch.pitch * 1.001)) return false
  const view = [
    { x: bounds.minX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.maxY },
    { x: bounds.minX, y: bounds.maxY },
  ]
  const strokes = hatchStrokes(view, hatch.definition, { spacing: hatch.step, angle: hatch.turn }, hatch.origin)
  ctx.beginPath()
  for (const [a, b] of strokes) {
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
  }
  ctx.globalAlpha = alpha * shown
  ctx.strokeStyle = color
  ctx.lineWidth = lineWidth
  ctx.lineJoin = 'miter'
  ctx.setLineDash([])
  ctx.stroke()
  ctx.globalAlpha = alpha
  return true
}

/** Where each primitive lies, worked out once: primitives never change. */
const extents = new WeakMap<Primitive, Bounds | null>()
function extentOf(prim: Primitive): Bounds | null {
  let bounds = extents.get(prim)
  if (bounds === undefined) extents.set(prim, (bounds = primitiveBounds(prim)))
  return bounds
}

/** The box of an outline a primitive is cut to, worked out once for all the strokes cut to it. */
const outlineExtents = new WeakMap<Vec2[], Bounds | null>()
function outlineExtent(outline: Vec2[]): Bounds | null {
  let bounds = outlineExtents.get(outline)
  if (bounds === undefined) outlineExtents.set(outline, (bounds = outline.length > 0 ? boundsOfPoints(outline) : null))
  return bounds
}

/**
 * A box that holds what a primitive shows: for a line of a hatch, the box of the shape it is cut to,
 * shared by every line of that shape, which is worked out once where a box for each of thousands of
 * lines took longer than painting them.
 */
function shownExtent(prim: Primitive): Bounds | null {
  const shape = prim.texture ? prim.clip?.[prim.clip.length - 1] : undefined
  return shape ? outlineExtent(shape) : extentOf(prim)
}

/** Whether a step may show in `area`: what has no bounds (a text measured nowhere) is taken to. */
function seen(step: PaintStep, area: Bounds | null): boolean {
  if (!area) return true
  const b = shownExtent(step.prim)
  return !b || (b.maxX >= area.minX && b.minX <= area.maxX && b.maxY >= area.minY && b.minY <= area.maxY)
}

/**
 * Paints steps in their order, as `paint` does one by one, with less work for the canvas: what
 * lies outside `area` (the view, in drawing coordinates) is left out, steps one after the other cut
 * to the same outlines (a crop, the shape a hatch is laid in) are painted inside one clip, and the
 * lines of a hatch one after the other as one stroke. A plan with hatched floors and cropped groups
 * had thousands of clips each time it was painted.
 */
function paintSteps(ctx: CanvasRenderingContext2D, all: PaintStep[], zoom: number, ink: CanvasPalette['ink'], area: Bounds | null = null): void {
  const steps = area ? all.filter((step) => seen(step, area)) : all
  // The hatches painted whole from what they were laid from, whose strokes are then left out.
  const laid = new Set<HatchLaid>()
  for (let i = 0; i < steps.length; ) {
    // The paths of one veil, one after the other: painted as one see-through shape.
    const veil = steps[i].prim.veil
    if (veil) {
      let end = i + 1
      while (end < steps.length && steps[end].prim.veil?.key === veil.key) end++
      paintVeil(ctx, steps.slice(i, end), ink, area)
      i = end
      continue
    }
    const clip = steps[i].prim.clip
    let end = i + 1
    // Up to a veil, which is painted whole on its own (above).
    while (end < steps.length && !steps[end].prim.veil && sameClip(steps[end].prim.clip, clip)) end++
    if (clip?.length) {
      ctx.save()
      for (const outline of clip) {
        ctx.beginPath()
        outline.forEach((p, k) => (k === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
        ctx.closePath()
        ctx.clip()
      }
    }
    for (let k = i; k < end; ) {
      let last = k + 1
      while (last < end && sameHatch(steps[k], steps[last])) last++
      const prim = steps[k].prim
      const hatch = prim.kind === 'path' ? prim.hatch : undefined
      if (hatch && (laid.has(hatch) || paintLaid(ctx, steps[k], hatch, zoom, ink, area))) {
        laid.add(hatch)
        k = last
        continue
      }
      const shown = hatchShown(prim, zoom)
      if (shown > 0) {
        const alpha = ctx.globalAlpha
        ctx.globalAlpha = alpha * shown
        if (last - k > 1) strokeHatch(ctx, steps.slice(k, last), zoom, ink)
        else paintWhole(ctx, steps[k], zoom, ink)
        ctx.globalAlpha = alpha
      }
      k = last
    }
    if (clip?.length) ctx.restore()
    i = end
  }
}

let veiled: HTMLCanvasElement | null = null
let blurred: HTMLCanvasElement | null = null

/** A canvas for veils, made once and resized when asked for another size. */
function veilCanvas(canvas: HTMLCanvasElement | null, width: number, height: number): HTMLCanvasElement {
  const out = canvas ?? document.createElement('canvas')
  if (out.width !== width || out.height !== height) Object.assign(out, { width, height })
  return out
}

/**
 * Paints the paths of one veil (`Veil`, a sun's shade or its sunlit floors) as one see-through
 * shape: what they cover filled as one path on a spare canvas, so that where they overlap it is
 * covered once, what they cut erased from it, blurred across its soft edge, and laid on the drawing.
 * Blurred, it loses nothing at a lower resolution: it is painted and blurred on a canvas smaller by
 * as much as the blur allows (`shrink`), which makes the blur cheap, then laid on the drawing scaled
 * up. The shadows of three thousand things painted so take a few milliseconds; worked out as one
 * outline, smoothed and faded, they took half a second (#66).
 */
function paintVeil(ctx: CanvasRenderingContext2D, steps: PaintStep[], ink: CanvasPalette['ink'], area: Bounds | null): void {
  const first = steps[0].prim
  if (first.kind !== 'path' || !first.fill || first.fill === 'none' || !first.veil) return
  const transform = ctx.getTransform()
  // Only over what is painted (`area`, the part of the view painted again and a margin), in pixels of the canvas.
  const [x0, y0, x1, y1] = area
    ? [
        Math.max(0, Math.floor(area.minX * transform.a + transform.e)),
        Math.max(0, Math.floor(area.minY * transform.d + transform.f)),
        Math.min(ctx.canvas.width, Math.ceil(area.maxX * transform.a + transform.e)),
        Math.min(ctx.canvas.height, Math.ceil(area.maxY * transform.d + transform.f)),
      ]
    : [0, 0, ctx.canvas.width, ctx.canvas.height]
  if (x1 <= x0 || y1 <= y0) return
  // Its edge faded as far as it says (a blur of a third of that), in pixels of the canvas: a canvas's pixels per mm are its transform's scale.
  const blur = (first.veil.soft / 3) * Math.hypot(transform.a, transform.b)
  const shrink = Math.min(8, Math.max(1, Math.floor(blur / 2)))
  const [w, h] = [Math.ceil((x1 - x0) / shrink), Math.ceil((y1 - y0) / shrink)]
  veiled = veilCanvas(veiled, w, h)
  const v = veiled.getContext('2d')!
  v.setTransform(1, 0, 0, 1, 0, 0)
  v.clearRect(0, 0, w, h)
  v.setTransform(transform.a / shrink, transform.b / shrink, transform.c / shrink, transform.d / shrink, (transform.e - x0) / shrink, (transform.f - y0) / shrink)
  const fill = (cut: boolean) => {
    v.beginPath()
    for (const { prim } of steps) {
      if (prim.kind !== 'path' || !!prim.veil?.cut !== cut) continue
      prim.points.forEach((p, k) => (k === 0 ? v.moveTo(p.x, p.y) : v.lineTo(p.x, p.y)))
      v.closePath()
    }
    // Every ring turns the same way (`shadeShapes`): filled as one, they cover what any of them covers, once.
    v.fill('nonzero')
  }
  v.fillStyle = ink(first.fill)
  fill(false)
  v.globalCompositeOperation = 'destination-out'
  v.fillStyle = '#000'
  fill(true)
  v.globalCompositeOperation = 'source-over'
  let laid: HTMLCanvasElement = veiled
  if (blur / shrink >= 0.5) {
    blurred = veilCanvas(blurred, w, h)
    const b = blurred.getContext('2d')!
    b.setTransform(1, 0, 0, 1, 0, 0)
    b.clearRect(0, 0, w, h)
    b.filter = `blur(${blur / shrink}px)`
    b.drawImage(veiled, 0, 0)
    b.filter = 'none'
    laid = blurred
  }
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(laid, 0, 0, w, h, x0, y0, w * shrink, h * shrink)
  ctx.restore()
}

/** The lines of one hatch as one path, stroked once: as `paintWhole` strokes each of them. */
function strokeHatch(ctx: CanvasRenderingContext2D, steps: PaintStep[], zoom: number, ink: CanvasPalette['ink']): void {
  const [{ prim, widthScale, widthExtra }] = steps
  if (prim.kind !== 'path' || prim.stroke === 'none') return
  ctx.beginPath()
  for (const { prim: line } of steps) if (line.kind === 'path') line.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
  ctx.strokeStyle = ink(prim.stroke ?? 'black', true)
  ctx.lineWidth = ((prim.strokeWidth ?? 1) * widthScale + widthExtra) / zoom
  ctx.lineJoin = widthExtra > 0 ? 'round' : 'miter'
  ctx.setLineDash((prim.dash ?? []).map((d) => d / zoom))
  ctx.stroke()
}

/** Paints one step, inside the outlines its primitive is clipped to, if any. */
function paint(ctx: CanvasRenderingContext2D, step: PaintStep, zoom: number, ink: CanvasPalette['ink'] = same): void {
  const clip = step.prim.clip
  if (!clip?.length) return paintWhole(ctx, step, zoom, ink)
  ctx.save()
  // Each clip narrows the last, so what shows is inside all of them.
  for (const outline of clip) {
    ctx.beginPath()
    outline.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    ctx.closePath()
    ctx.clip()
  }
  paintWhole(ctx, step, zoom, ink)
  ctx.restore()
}

/** The CSS font of a run of a text, as the canvas and the editor over it set it. */
export function runFont(prim: TextPrim, run: TextRun): string {
  const look = runLook(prim, run)
  return `${look.italic ? 'italic ' : ''}${look.bold ? 'bold ' : ''}${look.size}px ${prim.font ?? FONT}`
}

/** A line of a text in runs set apart, one after the other from where it starts, with their lines under and through. */
function drawRuns(ctx: CanvasRenderingContext2D, prim: TextPrim, ink: CanvasPalette['ink']): void {
  ctx.textAlign = 'left'
  const widths = prim.runs!.map((run) => {
    ctx.font = runFont(prim, run)
    return ctx.measureText(run.text).width
  })
  const total = widths.reduce((sum, w) => sum + w, 0)
  let x = prim.align === 'center' ? -total / 2 : prim.align === 'right' ? -total : 0
  prim.runs!.forEach((run, i) => {
    const { size } = runLook(prim, run)
    ctx.font = runFont(prim, run)
    ctx.fillStyle = ink(run.color ?? prim.stroke ?? 'black', true)
    ctx.fillText(run.text, x, 0)
    const thick = Math.max(size * 0.06, 0)
    if (run.underline) ctx.fillRect(x, size * 0.12, widths[i], thick)
    if (run.strike) ctx.fillRect(x, -size * 0.3 - thick / 2, widths[i], thick)
    x += widths[i]
  })
}

/** The tiles pictures laid as patterns are painted with, by picture and by how many rows make one. */
const laidTiles = new WeakMap<HTMLImageElement, Map<number, CanvasPattern | null>>()

/**
 * A shape filled with a picture laid in rows: the picture repeated over it, turned with it, from
 * where it is laid, the rows a tile holds drawn into it once (`pictureRows`). Nothing until the
 * picture has loaded, which paints the plan again.
 */
function paintPicture(ctx: CanvasRenderingContext2D, prim: Extract<Primitive, { kind: 'path' }>, picture: PicturePaint): void {
  const image = pictureFor(picture.href)
  if (!(image instanceof HTMLImageElement) || !(picture.width > 0) || !(picture.height > 0)) return
  const [w, h] = [image.naturalWidth, image.naturalHeight]
  const rows = pictureRows(picture.offset)
  let kept = laidTiles.get(image)
  if (!kept) laidTiles.set(image, (kept = new Map()))
  let pattern = kept.get(rows)
  if (pattern === undefined) {
    const tile = document.createElement('canvas')
    tile.width = w
    tile.height = h * rows
    const c = tile.getContext('2d')
    for (let row = 0; c && row < rows; row++) {
      const along = (row * picture.offset - Math.floor(row * picture.offset)) * w
      c.drawImage(image, along, row * h)
      if (along > 0) c.drawImage(image, along - w, row * h)
    }
    pattern = c ? ctx.createPattern(tile, 'repeat') : null
    kept.set(rows, pattern)
  }
  if (!pattern) return
  pattern.setTransform(new DOMMatrix().translateSelf(picture.origin.x, picture.origin.y).rotateSelf(picture.angle).scaleSelf(picture.width / w, picture.height / h))
  ctx.save()
  ctx.globalAlpha *= picture.opacity ?? 1
  ctx.fillStyle = pattern
  ctx.beginPath()
  prim.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function paintWhole(ctx: CanvasRenderingContext2D, { prim, stroke, fill, widthScale, widthExtra, seam }: PaintStep, zoom: number, ink: CanvasPalette['ink']): void {
  if (prim.kind === 'path' && prim.picture) return paintPicture(ctx, prim, prim.picture)
  if (prim.kind === 'image') {
    const picture = pictureFor(prim.href)
    if (!picture) return
    ctx.save()
    ctx.translate(prim.x, prim.y)
    if (prim.rotation) ctx.rotate((prim.rotation * Math.PI) / 180)
    ctx.globalAlpha = prim.opacity ?? 1
    ctx.drawImage(picture, 0, 0, prim.width, prim.height)
    ctx.restore()
    return
  }
  if (prim.kind === 'text') {
    // Smaller than half a pixel on screen, it would not be seen. It is set at its own size and
    // scaled with the view, not at the size it is seen at: the browser keeps its letters at one
    // size, where every step of zoom would have asked for letters of a new size.
    const m = ctx.getTransform()
    if (prim.size * Math.hypot(m.a, m.b) < 0.5) return
    ctx.save()
    ctx.translate(prim.x, prim.y)
    if (prim.rotation) ctx.rotate((prim.rotation * Math.PI) / 180)
    if (prim.runs) drawRuns(ctx, prim, ink)
    else {
      ctx.font = `${prim.bold ? 'bold ' : ''}${prim.size}px ${prim.font ?? FONT}`
      ctx.textAlign = prim.align ?? 'left'
      ctx.fillStyle = ink(prim.stroke ?? 'black', true)
      ctx.fillText(prim.text, 0, 0)
    }
    ctx.restore()
    return
  }
  ctx.beginPath()
  if (prim.kind === 'ellipse') {
    ctx.ellipse(prim.cx, prim.cy, prim.rx, prim.ry, ((prim.rotation ?? 0) * Math.PI) / 180, 0, Math.PI * 2)
  } else {
    prim.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    if (prim.closed) ctx.closePath()
  }
  if (fill && prim.fill && prim.fill !== 'none') {
    ctx.fillStyle = ink(prim.fill)
    ctx.fill()
    if (seam > 0) {
      ctx.strokeStyle = ink(prim.fill)
      ctx.lineWidth = seam / zoom
      ctx.setLineDash([])
      ctx.stroke()
    }
  }
  if (stroke && prim.stroke !== 'none') {
    ctx.strokeStyle = ink(prim.stroke ?? 'black', true)
    ctx.lineWidth = ((prim.strokeWidth ?? 1) * widthScale + widthExtra) / zoom
    // Merged outlines turn sharply at joints; a mitre there would spike out past the corner.
    ctx.lineJoin = widthExtra > 0 ? 'round' : 'miter'
    ctx.setLineDash((prim.dash ?? []).map((d) => d / zoom))
    ctx.stroke()
  }
}

function drawGrid(ctx: CanvasRenderingContext2D, width: number, height: number, view: View, palette: CanvasPalette, grid: GridSetting | undefined): void {
  const { minor, major } = gridLevels(view.zoom, grid)
  // Translucent, so the grid reads the same over the desk and over a sheet of paper. Each line is
  // counted from the origin rather than added up, so that one every 455 mm does not drift.
  for (const [step, color] of [[minor, palette.grid[0]], [major, palette.grid[1]]] as const) {
    ctx.beginPath()
    for (let i = Math.ceil(-view.x / view.zoom / step); i * step * view.zoom + view.x < width; i++) {
      const sx = Math.round(i * step * view.zoom + view.x) + 0.5
      ctx.moveTo(sx, 0)
      ctx.lineTo(sx, height)
    }
    for (let i = Math.ceil(-view.y / view.zoom / step); i * step * view.zoom + view.y < height; i++) {
      const sy = Math.round(i * step * view.zoom + view.y) + 0.5
      ctx.moveTo(0, sy)
      ctx.lineTo(width, sy)
    }
    ctx.strokeStyle = color
    ctx.lineWidth = 1
    ctx.stroke()
  }
  // Axes through the origin, which is also the insertion point when editing a component.
  ctx.lineWidth = 1
  for (const [color, horizontal] of [[palette.axes[0], true], [palette.axes[1], false]] as const) {
    ctx.beginPath()
    if (horizontal) {
      ctx.moveTo(0, Math.round(view.y) + 0.5)
      ctx.lineTo(width, Math.round(view.y) + 0.5)
    } else {
      ctx.moveTo(Math.round(view.x) + 0.5, 0)
      ctx.lineTo(Math.round(view.x) + 0.5, height)
    }
    ctx.strokeStyle = color
    ctx.stroke()
  }
}

/** How opaque the rest of the drawing is drawn around a group or a component being edited. */
export const FADED = 0.3
/**
 * How opaque each item around what is edited is drawn, when not `FADED`: a level drawn faint under
 * another, as faint as the 2D settings say (`surroundings` gives it).
 */
export const itemFades = new WeakMap<SceneItem, number>()

const runsOf = new WeakMap<SceneItem[], { fade: number; items: SceneItem[] }[]>()
/**
 * `around` cut into runs of items drawn equally faint, in their order, each painted apart and laid
 * down at once; worked out once for a list, whose runs keep what is worked out of them (`stepsOf`).
 * A list is given anew when how faint its items are changes (`surroundings`).
 */
function fadeRuns(around: SceneItem[]): { fade: number; items: SceneItem[] }[] {
  const known = runsOf.get(around)
  if (known) return known
  const runs: { fade: number; items: SceneItem[] }[] = []
  for (const item of around) {
    const fade = itemFades.get(item) ?? FADED
    const last = runs[runs.length - 1]
    if (last?.fade === fade) last.items.push(item)
    else runs.push({ fade, items: [item] })
  }
  runsOf.set(around, runs)
  return runs
}
let fade: HTMLCanvasElement | null = null
/** A spare canvas the size of the drawing's, where what is around a group being edited is painted before it is laid down faded. */
function fadeCanvas(width: number, height: number): HTMLCanvasElement {
  fade ??= document.createElement('canvas')
  if (fade.width !== width || fade.height !== height) Object.assign(fade, { width, height })
  return fade
}

let ring: HTMLCanvasElement | null = null
/** A spare canvas the size of the view, where an outline is drawn and hollowed before it is laid on the drawing. */
function ringCanvas(width: number, height: number): HTMLCanvasElement {
  ring ??= document.createElement('canvas')
  if (ring.width !== width || ring.height !== height) Object.assign(ring, { width, height })
  return ring
}

/**
 * The drawing as last painted, what it was painted from, the view it was painted in, and whether it
 * is sharp there (not moved by a fraction of a pixel, which blurs it a little).
 */
let base: { canvas: HTMLCanvasElement; key: unknown[]; view: View; sharp: boolean } | null = null
/** A canvas to move the kept drawing into, swapped with it each time. */
let spare: HTMLCanvasElement | null = null
/** The view of the last paint, to tell a view moving (panned, zoomed) from one that has stopped. */
let lastView: View | null = null
let settling: ReturnType<typeof setTimeout> | undefined
/** How long, in ms, the view stays still before what was stretched is painted sharp. */
const SETTLE = 120

/** A rectangle of the view, in CSS pixels. */
interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Paints the desk, the sheets, the grid and the drawing onto `into` (made the size of `like`), as
 * `drawScene` lays them under the rest; with `rect`, that part of the view only, leaving the rest
 * as it is.
 */
function paintBase(
  into: HTMLCanvasElement | undefined,
  like: HTMLCanvasElement,
  { width, height, dpr }: { width: number; height: number; dpr: number },
  view: View,
  scene: SceneItem[],
  around: SceneItem[],
  showGrid: boolean,
  palette: CanvasPalette,
  grid: GridSetting | undefined,
  rect: Rect = { x: 0, y: 0, w: width, h: height },
): HTMLCanvasElement {
  const canvas = into ?? document.createElement('canvas')
  if (canvas.width !== like.width || canvas.height !== like.height) Object.assign(canvas, { width: like.width, height: like.height })
  const ctx = canvas.getContext('2d')!
  const world = () => ctx.setTransform(dpr * view.zoom, 0, 0, dpr * view.zoom, dpr * view.x, dpr * view.y)
  const screen = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  screen()
  ctx.save()
  ctx.beginPath()
  ctx.rect(rect.x, rect.y, rect.w, rect.h)
  ctx.clip()
  ctx.setLineDash([])
  // What is in sight there, and a margin as wide as the thickest line or largest marker drawn around a
  // shape, and as far as the blur of a veil reaches into it.
  const margin = 40 / view.zoom + VEIL_REACH
  const area = { minX: (rect.x - view.x) / view.zoom - margin, minY: (rect.y - view.y) / view.zoom - margin, maxX: (rect.x + rect.w - view.x) / view.zoom + margin, maxY: (rect.y + rect.h - view.y) / view.zoom + margin }
  const { sheets, drawn, papers } = stepsOf(scene, area)
  const outside = around.length > 0 ? fadeRuns(around).map((run) => ({ fade: run.fade, ...stepsOf(run.items, area) })) : []
  // Once there are sheets of paper, what surrounds them is the desk they lie on.
  ctx.fillStyle = papers || outside.some((run) => run.papers) ? palette.desk : palette.surface
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h)
  world()
  paintSteps(ctx, sheets, view.zoom, palette.ink, area)
  screen()
  if (showGrid) drawGrid(ctx, width, height, view, palette, grid)
  for (const run of outside) {
    // The rest of the drawing, around a group or a component being edited, or a level drawn faint:
    // painted apart, then laid down faded as a whole, so that where its shapes overlap it is no
    // darker than elsewhere; each level as faint as it is set.
    const faded = fadeCanvas(canvas.width, canvas.height)
    const f = faded.getContext('2d')!
    f.setTransform(dpr, 0, 0, dpr, 0, 0)
    f.clearRect(rect.x, rect.y, rect.w, rect.h)
    f.save()
    f.beginPath()
    f.rect(rect.x, rect.y, rect.w, rect.h)
    f.clip()
    f.setLineDash([])
    f.setTransform(dpr * view.zoom, 0, 0, dpr * view.zoom, dpr * view.x, dpr * view.y)
    paintSteps(f, run.sheets, view.zoom, palette.ink, area)
    paintSteps(f, run.drawn, view.zoom, palette.ink, area)
    f.restore()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = run.fade
    ctx.drawImage(faded, 0, 0)
    ctx.globalAlpha = 1
  }
  world()
  paintSteps(ctx, drawn, view.zoom, palette.ink, area)
  ctx.restore()
  return canvas
}

/** How far past its rings the blur of a veil reaches, at most, in mm: a sun's soft edge (`SOFT_EDGE`). */
const VEIL_REACH = SOFT_EDGE + 50

/**
 * What changed of an item drawn again: all it draws, but for an item with a veil (a sun and its
 * shade), only the rings of the veil that are not the very same as before (the shadow of what was
 * not moved is kept, the same ring: `shadeShapes`) and the rest that is not drawn the same. A table
 * dragged by a sun painted again the whole of the building's shade at each step, and the plan with it.
 */
function changedPrims(was: Primitive[], now: Primitive[]): Primitive[] {
  const veiled = (prims: Primitive[]) => prims.filter((prim) => prim.veil)
  const [veilWas, veilNow] = [veiled(was), veiled(now)]
  if (veilWas.length === 0 && veilNow.length === 0) return [...was, ...now]
  const look = (prim: Primitive | undefined) => prim && prim.kind === 'path' ? `${prim.fill} ${prim.veil?.key} ${prim.veil?.soft}` : ''
  const looks = (prims: Primitive[]) => [...new Set(prims.map(look))].sort().join('|')
  // Another colour, softness or veil: all of it.
  if (looks(veilWas) !== looks(veilNow)) return [...was, ...now]
  const ring = (prim: Primitive) => (prim.kind === 'path' ? prim.points : null)
  const ringsWas = new Set(veilWas.map(ring))
  const ringsNow = new Set(veilNow.map(ring))
  const out = [...veilWas.filter((prim) => !ringsNow.has(ring(prim))), ...veilNow.filter((prim) => !ringsWas.has(ring(prim)))]
  const [restWas, restNow] = [was.filter((prim) => !prim.veil), now.filter((prim) => !prim.veil)]
  if (restWas.length !== restNow.length) return [...out, ...restWas, ...restNow]
  restNow.forEach((prim, i) => {
    if (!equalValues(prim, restWas[i])) out.push(prim, restWas[i])
  })
  return out
}

/** Pixels around what changed that are painted again too: lines are drawn wider than the points they join, and markers stand out from them. */
const CHANGE_MARGIN = 40
/** Past this share of the view, what changed is painted with the rest: one pass over the whole costs no more. */
const MOST_OF_THE_VIEW = 0.5

/** A box of the drawing as it is on the screen, grown by `CHANGE_MARGIN`, on whole pixels of the canvas so that its edge leaves no seam on a screen that scales; null when it is most of the view. */
function onScreen(box: Bounds, view: View, width: number, height: number, dpr: number): Rect | null {
  const down = (v: number) => Math.floor(v * dpr) / dpr
  const up = (v: number) => Math.ceil(v * dpr) / dpr
  const x0 = Math.max(0, down(box.minX * view.zoom + view.x - CHANGE_MARGIN))
  const y0 = Math.max(0, down(box.minY * view.zoom + view.y - CHANGE_MARGIN))
  const x1 = Math.min(width, up(box.maxX * view.zoom + view.x + CHANGE_MARGIN))
  const y1 = Math.min(height, up(box.maxY * view.zoom + view.y + CHANGE_MARGIN))
  const rect = { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) }
  return rect.w * rect.h > width * height * MOST_OF_THE_VIEW ? null : rect
}

/** Two boxes of the drawing as one, either none. */
const joined = (a: Bounds | null, b: Bounds | null): Bounds | null =>
  !a ? b : !b ? a : { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) }

/** Where the 3D views of `ids` are painted on the plan: the boxes of their pictures; undefined when one cannot be told. */
function viewsBox(scene: SceneItem[], ids: Set<string>): Bounds | null | undefined {
  let box: Bounds | null = null
  for (const item of scene) {
    for (const prim of item.prims) {
      if (prim.kind !== 'image' || !prim.href.startsWith('view:') || !ids.has(prim.href.slice(5))) continue
      const b = primitiveBounds(prim)
      if (!b) return undefined
      box = joined(box, b)
    }
  }
  return box
}

const samePrims = (a: Primitive[], b: Primitive[]) => a === b || (a.length === b.length && a.every((prim, i) => prim === b[i]))

/**
 * Where, on the screen, a scene differs from the one painted before it: the boxes, old and new, of
 * the primitives of the items that changed, grown by `CHANGE_MARGIN`; null when that cannot be told
 * (the items are not the same ones in the same order, a primitive has no extent) or is most of the
 * view, and the whole is then painted again. An edit leaves its items
 * as they were (`buildScene`), so typing in a text changes the text alone, which is all that is
 * painted again instead of the whole plan at every key.
 */
function changedRect(was: SceneItem[], now: SceneItem[], view: View, width: number, height: number, dpr: number, also: Bounds | null = null): Rect | null {
  if (was.length !== now.length) return null
  let box: Bounds | null = also
  for (let i = 0; i < now.length; i++) {
    const [before, after] = [was[i], now[i]]
    if (before.id !== after.id) return null
    if (before === after || samePrims(before.prims, after.prims)) continue
    // Where its primitives lie, every one of them (a box leaves out what is drawn only to work with);
    // of a veil only what changed, as far as its blur reaches.
    for (const prim of changedPrims(before.prims, after.prims)) {
      const shown = shownExtent(prim)
      const b = shown && prim.veil ? { minX: shown.minX - VEIL_REACH, minY: shown.minY - VEIL_REACH, maxX: shown.maxX + VEIL_REACH, maxY: shown.maxY + VEIL_REACH } : shown
      if (!b) return null
      box = box ? { minX: Math.min(box.minX, b.minX), minY: Math.min(box.minY, b.minY), maxX: Math.max(box.maxX, b.maxX), maxY: Math.max(box.maxY, b.maxY) } : b
    }
  }
  if (!box) return { x: 0, y: 0, w: 0, h: 0 }
  return onScreen(box, view, width, height, dpr)
}

/**
 * Moves the kept drawing with the view, which was panned by less than its size: what was painted is
 * moved, and only the strips that come into sight are painted, so that what lies outside shows as
 * it comes in. False when the view moved too far for anything to be kept.
 */
function panBase(kept: NonNullable<typeof base>, size: { width: number; height: number; dpr: number }, view: View, scene: SceneItem[], around: SceneItem[], showGrid: boolean, palette: CanvasPalette, grid: GridSetting | undefined): boolean {
  const { width, height, dpr } = size
  // Moved by whole pixels of the canvas only: moved by a fraction, it would be blurred a little at
  // each step, more and more. It is then kept for a view a fraction of a pixel from the one shown,
  // which laying it down makes up for once (and painting it again when the view stops).
  const [sx, sy] = [Math.round((view.x - kept.view.x) * dpr), Math.round((view.y - kept.view.y) * dpr)]
  const [dx, dy] = [sx / dpr, sy / dpr]
  if (Math.abs(dx) >= width || Math.abs(dy) >= height) return false
  const at: View = { zoom: kept.view.zoom, x: kept.view.x + dx, y: kept.view.y + dy }
  if (sx !== 0 || sy !== 0) {
    spare ??= document.createElement('canvas')
    if (spare.width !== kept.canvas.width || spare.height !== kept.canvas.height) Object.assign(spare, { width: kept.canvas.width, height: kept.canvas.height })
    const moved = spare.getContext('2d')!
    moved.setTransform(1, 0, 0, 1, 0, 0)
    moved.clearRect(0, 0, spare.width, spare.height)
    moved.drawImage(kept.canvas, sx, sy)
    const was = kept.canvas
    kept.canvas = spare
    spare = was
    // The strips that came into sight, a pixel wider, so that no seam is left at their edge.
    const strips: Rect[] = []
    if (dx > 0) strips.push({ x: 0, y: 0, w: Math.ceil(dx) + 1, h: height })
    if (dx < 0) strips.push({ x: Math.floor(width + dx) - 1, y: 0, w: Math.ceil(-dx) + 2, h: height })
    if (dy > 0) strips.push({ x: 0, y: 0, w: width, h: Math.ceil(dy) + 1 })
    if (dy < 0) strips.push({ x: 0, y: Math.floor(height + dy) - 1, w: width, h: Math.ceil(-dy) + 2 })
    for (const strip of strips) paintBase(kept.canvas, kept.canvas, size, at, scene, around, showGrid, palette, grid, strip)
  }
  kept.view = at
  kept.sharp = at.x === view.x && at.y === view.y
  return true
}

export function drawScene(
  ctx: CanvasRenderingContext2D,
  size: { width: number; height: number; dpr: number },
  view: View,
  scene: SceneItem[],
  selection: string[],
  handles: Vec2[],
  overlay: Overlay,
  showGrid: boolean,
  palette: CanvasPalette = LIGHT_CANVAS,
  around: SceneItem[] = [],
  grid?: GridSetting,
): void {
  const { width, height, dpr } = size
  const toScreen = (p: Vec2) => ({ x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y })
  const world = () => ctx.setTransform(dpr * view.zoom, 0, 0, dpr * view.zoom, dpr * view.x, dpr * view.y)
  const screen = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  // The drawing itself, painted again only when it or the way it is seen changes, and laid down
  // whole under what moves with the pointer: snaps, the selection, sizes, guides.
  // Panned, the drawing as last painted is moved and only what comes into sight is painted:
  // painting a whole plan at each step of a drag could not keep up. Zoomed, it is painted whole at
  // each step, sharp all the way: scaling the old one up and painting it sharp once the view had
  // stopped made it blur and come back into focus, which read as the plan loading again. What is
  // laid over it is always painted as it is.
  const key = [scene, around, width, height, dpr, showGrid, grid, palette, arrived]
  const same = !!base && base.key.every((value, i) => value === key[i])
  const moving = lastView !== null && (lastView.zoom !== view.zoom || lastView.x !== view.x || lastView.y !== view.y)
  lastView = view
  clearTimeout(settling)
  const whole = () => (base = { canvas: span('canvas: the drawing painted whole', () => paintBase(base?.canvas, ctx.canvas, size, view, scene, around, showGrid, palette, grid)), key, view, sharp: true })
  // Only the scene changed, or 3D views were drawn again, seen exactly as it was painted: painted
  // again where it changed, and where those views are.
  const ARRIVED = 8
  // A view not painted on this plan (another page's) leaves it as it was.
  const views = onlyViews ? viewsBox([...scene, ...around], viewsDrawn) : undefined
  const edited =
    !!base && !same && base.sharp && base.view.zoom === view.zoom && base.view.x === view.x && base.view.y === view.y && base.key.every((value, i) => i === 0 || value === key[i] || (i === ARRIVED && views !== undefined))
  const rect = edited ? changedRect(base!.key[0] as SceneItem[], scene, view, width, height, dpr, views ?? null) : null
  viewsDrawn.clear()
  onlyViews = true
  if (rect) {
    count('canvas: painted where it changed')
    if (rect.w > 0 && rect.h > 0) span('canvas: the drawing painted where it changed', () => paintBase(base!.canvas, ctx.canvas, size, view, scene, around, showGrid, palette, grid, rect))
    base = { ...base!, key }
  } else if (!base || !same || base.view.zoom !== view.zoom) whole()
  else {
    const off = base.view.x !== view.x || base.view.y !== view.y
    // Still, it is painted again where it is not exactly what the view shows.
    if (off && moving) {
      if (!panBase(base, size, view, scene, around, showGrid, palette, grid)) whole()
    } else if (off || !base.sharp) whole()
  }
  // Kept for a view a fraction of a pixel off: painted exactly once the view has been still a moment.
  if (!base!.sharp) settling = setTimeout(repaint, SETTLE)
  const kept = base!
  // A canvas not laid out yet has no pixels, which a browser refuses to copy. It is laid down on
  // whole pixels, never blurred: a third of a pixel off at most, which no one sees.
  if (kept.canvas.width > 0 && kept.canvas.height > 0) {
    ctx.setTransform(1, 0, 0, 1, Math.round(dpr * (view.x - kept.view.x)), Math.round(dpr * (view.y - kept.view.y)))
    ctx.drawImage(kept.canvas, 0, 0)
  }
  world()

  // The walls joined to the selected ones, faintly: what follows when their corners are moved.
  if (overlay.wallLinks && overlay.wallLinks.joined.length > 0) {
    ctx.globalAlpha = 0.5
    for (const item of scene) {
      if (!overlay.wallLinks.joined.includes(item.id)) continue
      for (const prim of item.prims) {
        if (prim.kind !== 'path' || prim.texture || prim.stroke === 'none') continue
        paint(ctx, { prim: { ...prim, stroke: ACCENT, strokeWidth: 1, dash: [4, 3] }, stroke: true, fill: false, widthScale: 1, widthExtra: 0, seam: 0 }, view.zoom)
      }
    }
    ctx.globalAlpha = 1
  }

  const selected = scene.filter((item) => selection.includes(item.id))
  for (const item of scene.filter((item) => selection.includes(item.id) || item.id === overlay.lit)) {
    // An elevation is lit by the outline of what it draws, and by its line on the plan: what it draws
    // is the plan's, lit only once picked in it (the owner's choice), as a group's contents are not.
    if (item.node.type === 'elevation') {
      for (const prim of item.prims) if (prim.screen && !prim.veil && prim.kind !== 'text') paint(ctx, { prim: { ...prim, stroke: ACCENT, strokeWidth: 1.5, dash: undefined }, stroke: true, fill: false, widthScale: 1, widthExtra: 0, seam: 0 }, view.zoom)
      if (item.bounds) paint(ctx, { prim: outlineOf(item.bounds), stroke: true, fill: false, widthScale: 1, widthExtra: 0, seam: 0 }, view.zoom)
      continue
    }
    // A plan view, by its frame and the outline of its area on the plan: what it draws is the plan's.
    if (item.node.type === 'planview') {
      for (const prim of item.prims) if (prim.screen) paint(ctx, { prim: { ...prim, stroke: ACCENT, strokeWidth: 1.5, dash: undefined }, stroke: true, fill: false, widthScale: 1, widthExtra: 0, seam: 0 }, view.zoom)
      continue
    }
    for (const prim of item.prims) {
      // The lines of a pattern are a surface, not an outline: lit up, they would hide the shape and what is under it.
      // Nor is what is drawn aside from it (a sun's shade, in its soft layers): lit up, it ringed the building.
      if (prim.kind === 'text' || prim.kind === 'image' || prim.texture || prim.aside) continue
      paint(ctx, { prim: { ...prim, stroke: ACCENT, strokeWidth: 1.5, dash: undefined }, stroke: true, fill: false, widthScale: 1, widthExtra: 0, seam: 0 }, view.zoom)
    }
  }

  // What the pointer is on, thinner than what is selected: the lines of the thing itself, however
  // deeply grouped, or the box of a component's placement, whose every line would be noise, and of
  // a text or a picture, which have none.
  const thing = overlay.hovered && !selection.includes(overlay.hovered.thing.id) ? overlay.hovered.thing : undefined
  const outlined = (thing?.node.type === 'planview' ? thing.prims.filter((prim) => prim.screen) : thing?.prims.filter((prim) => prim.kind !== 'text' && prim.kind !== 'image' && !prim.texture && !prim.aside)) ?? []
  const boxed = thing && (thing.node.type === 'instance' || thing.node.type === 'elevation' || outlined.length === 0) ? thing.bounds : null
  if (thing && !boxed) {
    for (const prim of outlined) paint(ctx, { prim: { ...prim, stroke: ACCENT, strokeWidth: 1, dash: undefined }, stroke: true, fill: false, widthScale: 1, widthExtra: 0, seam: 0 }, view.zoom)
  }

  screen()
  ctx.setLineDash([])
  ctx.strokeStyle = ACCENT
  ctx.lineWidth = 1
  const outline = (b: Bounds) => {
    const p = toScreen({ x: b.minX, y: b.minY })
    const q = toScreen({ x: b.maxX, y: b.maxY })
    ctx.strokeRect(Math.round(p.x) + 0.5, Math.round(p.y) + 0.5, Math.round(q.x - p.x), Math.round(q.y - p.y))
  }
  const turned = overlay.hovered?.turned
  if (boxed && turned) {
    // A turned thing (a placement, a text, a picture) is outlined by its own box, turned as it is.
    ctx.beginPath()
    turned.map(toScreen).forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    ctx.closePath()
    ctx.stroke()
  } else if (boxed) outline(boxed)
  // The group a click would pick up rather than the thing pointed at, faintly: which of the two a
  // click takes, and which a double-click, shows before either. None around a group already selected.
  const group = overlay.hovered?.group
  if (group?.bounds && !selection.includes(group.id)) {
    ctx.globalAlpha = 0.6
    ctx.setLineDash([4, 3])
    outline(group.bounds)
    ctx.setLineDash([])
    ctx.globalAlpha = 1
  }
  // One box around everything selected: it shows the selection as a whole, and is the area where
  // a right-click is about the selection. A single object with draggable handles needs none, and
  // nor do rooms, whose floor is outlined already and may be any shape: an arch in a rectangle.
  // Nor does a plan view, outlined by its frame, sized by the grips at its corners (`ElevationLabels`).
  const bounds = (selected.length === 1 && (handles.length > 0 || overlay.frame || selected[0].node.type === 'planview')) || overlay.boxless ? null : sceneBounds(selected)
  const box = bounds && (overlay.box ?? boundsFrame(bounds))
  if (overlay.frame) {
    // The outline of the object is lit up already; its frame adds a grip at each corner and in the middle of each side, and the knob.
    const grips = overlay.frame.grips.map(toScreen)
    const top = grips[4]
    const knob = { x: top.x + overlay.frame.up.x * 22, y: top.y + overlay.frame.up.y * 22 }
    // The frame itself, thin: on a rectangle it is the outline, around an ellipse it ties the corner grips together.
    ctx.beginPath()
    grips.slice(0, 4).forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    ctx.closePath()
    ctx.moveTo(top.x, top.y)
    ctx.lineTo(knob.x, knob.y)
    ctx.stroke()
    ctx.fillStyle = '#ffffff'
    for (const p of grips) {
      ctx.fillRect(Math.round(p.x) - 3.5, Math.round(p.y) - 3.5, 7, 7)
      ctx.strokeRect(Math.round(p.x) - 3.5, Math.round(p.y) - 3.5, 7, 7)
    }
    ctx.beginPath()
    ctx.arc(knob.x, knob.y, 4.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  if (box) {
    const { corners, top, knob } = boxGrips(box, view)
    ctx.beginPath()
    corners.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    ctx.closePath()
    ctx.stroke()
    if (overlay.grips) {
      ctx.beginPath()
      ctx.moveTo(knob.x, knob.y)
      ctx.lineTo(top.x, top.y)
      ctx.stroke()
      ctx.fillStyle = '#ffffff'
      for (const p of corners) {
        ctx.fillRect(p.x - 3.5, p.y - 3.5, 7, 7)
        ctx.strokeRect(p.x - 3.5, p.y - 3.5, 7, 7)
      }
      ctx.beginPath()
      ctx.arc(knob.x, knob.y, 4.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
  }
  // A selected spline's control polygon, under its points.
  if (overlay.controls?.length) {
    ctx.save()
    ctx.strokeStyle = ACCENT
    ctx.globalAlpha = 0.6
    ctx.lineWidth = 1
    ctx.setLineDash([4, 3])
    for (const { points, closed } of overlay.controls) {
      ctx.beginPath()
      points.forEach((point, i) => {
        const p = toScreen(point)
        if (i === 0) ctx.moveTo(p.x, p.y)
        else ctx.lineTo(p.x, p.y)
      })
      if (closed) ctx.closePath()
      ctx.stroke()
    }
    ctx.restore()
  }
  // The points of an object (the ends of a line or a wall, the corners of a shape) are round and
  // a little larger than the square grips of a selection box, which scale rather than move a point.
  ctx.fillStyle = '#ffffff'
  ctx.lineWidth = 1.5
  // The knob of a selected view's line, as a box's knob is: a stem and a round grip, dragged to turn the line.
  const knob = overlay.viewKnob && viewKnob(overlay.viewKnob.a, overlay.viewKnob.b, view.zoom, toScreen)
  if (knob) {
    ctx.beginPath()
    ctx.moveTo(knob.stem.x, knob.stem.y)
    ctx.lineTo(knob.knob.x, knob.knob.y)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(knob.knob.x, knob.knob.y, 4.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  for (const h of handles) {
    const p = toScreen(h)
    ctx.beginPath()
    ctx.arc(p.x, p.y, 5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  // The middle of an edge, which moves the edge as it is: a small square lying along it, in the colours of the points.
  for (const { at, angle } of overlay.edgeGrips ?? []) {
    const p = toScreen(at)
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(angle)
    ctx.beginPath()
    ctx.rect(-5, -3.5, 10, 7)
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  }
  // The flip controls of a selected door or window: a double-headed arrow each, its heads filled,
  // outlined in white so that it reads on a dark plan as on a light one.
  for (const { from, to } of overlay.flips ?? []) {
    const length = Math.hypot(to.x - from.x, to.y - from.y)
    if (length < 1) continue
    const [ux, uy] = [(to.x - from.x) / length, (to.y - from.y) / length]
    const head = (tip: Vec2, s: number) => {
      ctx.beginPath()
      ctx.moveTo(tip.x, tip.y)
      ctx.lineTo(tip.x - s * (ux * 8 + uy * 5), tip.y - s * (uy * 8 - ux * 5))
      ctx.lineTo(tip.x - s * (ux * 8 - uy * 5), tip.y - s * (uy * 8 + ux * 5))
      ctx.closePath()
    }
    ctx.setLineDash([])
    for (const [colour, width] of [['#ffffff', 4.5], [ACCENT, 2]] as const) {
      ctx.strokeStyle = colour
      ctx.fillStyle = colour
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.moveTo(from.x + ux * 6, from.y + uy * 6)
      ctx.lineTo(to.x - ux * 6, to.y - uy * 6)
      ctx.stroke()
      for (const [tip, s] of [[to, 1], [from, -1]] as const) {
        head(tip, s)
        ctx.fill()
        if (colour === '#ffffff') ctx.stroke()
      }
    }
  }
  ctx.strokeStyle = ACCENT
  ctx.lineWidth = 1.5
  // The ends of the selected walls, over their handles: filled where joined to another wall, struck
  // through where touching one without being joined, and in orange, tied by a dotted line to the
  // end it nearly meets, where they are a few millimetres apart. A free end keeps its plain handle.
  for (const end of overlay.wallLinks?.ends ?? []) {
    if (end.kind === 'free') continue
    const p = toScreen(end.at)
    ctx.setLineDash([])
    if (end.kind === 'near' && end.near) {
      const q = toScreen(end.near)
      ctx.strokeStyle = NEARLY
      ctx.lineWidth = 1.5
      ctx.setLineDash([2, 2])
      ctx.beginPath()
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(q.x, q.y)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.beginPath()
      ctx.arc(q.x, q.y, 3.5, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.beginPath()
    ctx.arc(p.x, p.y, 5, 0, Math.PI * 2)
    ctx.fillStyle = end.kind === 'joined' ? ACCENT : end.kind === 'near' ? NEARLY : '#ffffff'
    ctx.strokeStyle = end.kind === 'apart' ? ACCENT : '#ffffff'
    ctx.lineWidth = 1.5
    ctx.fill()
    ctx.stroke()
    if (end.kind === 'apart') {
      ctx.beginPath()
      ctx.moveTo(p.x - 3.5, p.y + 3.5)
      ctx.lineTo(p.x + 3.5, p.y - 3.5)
      ctx.stroke()
    }
  }
  ctx.strokeStyle = ACCENT
  ctx.lineWidth = 1
  if (overlay.marquee) {
    const a = toScreen(overlay.marquee.a)
    const b = toScreen(overlay.marquee.b)
    // Green and dashed when it picks up what it touches, as in CAD: which of the two it is shows before letting go.
    const crossing = overlay.marquee.crossing
    ctx.fillStyle = crossing ? 'rgba(22, 163, 74, 0.08)' : 'rgba(13, 153, 255, 0.08)'
    ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
    ctx.strokeStyle = crossing ? CROSSING : ACCENT
    ctx.setLineDash(crossing ? [5, 4] : [])
    ctx.strokeRect(a.x + 0.5, a.y + 0.5, b.x - a.x, b.y - a.y)
    ctx.strokeStyle = ACCENT
    ctx.setLineDash([])
  }
  for (const end of overlay.ends ?? []) {
    const p = toScreen(end)
    ctx.setLineDash([])
    ctx.fillStyle = 'rgb(13 153 255 / 18%)'
    ctx.beginPath()
    ctx.arc(p.x, p.y, 9, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = ACCENT
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  for (const end of overlay.blocked ?? []) {
    const p = toScreen(end)
    ctx.setLineDash([])
    ctx.fillStyle = 'rgb(229 72 77 / 18%)'
    ctx.beginPath()
    ctx.arc(p.x, p.y, 10, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = BLOCKED
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(p.x, p.y, 6, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(p.x - 2.5, p.y - 2.5)
    ctx.lineTo(p.x + 2.5, p.y + 2.5)
    ctx.moveTo(p.x + 2.5, p.y - 2.5)
    ctx.lineTo(p.x - 2.5, p.y + 2.5)
    ctx.stroke()
  }
  if (overlay.corner) {
    const p = toScreen(overlay.corner)
    ctx.setLineDash([])
    ctx.fillStyle = 'rgb(13 153 255 / 18%)'
    ctx.beginPath()
    ctx.arc(p.x, p.y, 11, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = ACCENT
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  for (const frame of overlay.frames ?? []) {
    const points = frame.outline.map(toScreen)
    ctx.strokeStyle = MODIFIER
    ctx.lineWidth = 1
    ctx.setLineDash([5, 4])
    ctx.beginPath()
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    ctx.closePath()
    ctx.stroke()
    ctx.setLineDash([])
    if (!frame.handles) continue
    ctx.fillStyle = '#ffffff'
    for (const p of points) {
      ctx.fillRect(p.x - 3.5, p.y - 3.5, 7, 7)
      ctx.strokeRect(Math.round(p.x) - 3.5, Math.round(p.y) - 3.5, 7, 7)
    }
  }
  ctx.font = `11px ${FONT}`
  ctx.textAlign = 'left'
  for (const title of overlay.titles ?? []) {
    const p = toScreen(title.at)
    ctx.fillStyle = title.selected ? ACCENT : palette.title
    ctx.fillText(title.text, Math.round(p.x), Math.round(p.y) - 7)
  }
  for (const ghost of overlay.ghosts ?? []) {
    const a = toScreen(ghost.a)
    const b = toScreen(ghost.b)
    ctx.setLineDash([])
    ctx.lineWidth = ghost.active ? 1.5 : 1
    ctx.strokeStyle = ghost.active ? ACCENT : 'rgb(13 153 255 / 38%)'
    ctx.strokeRect(Math.round(Math.min(a.x, b.x)) + 0.5, Math.round(Math.min(a.y, b.y)) + 0.5, Math.round(Math.abs(b.x - a.x)), Math.round(Math.abs(b.y - a.y)))
    // The format's name sits just inside the corner the pointer is heading for.
    ctx.font = `${ghost.active ? '600 ' : ''}10px ${FONT}`
    ctx.fillStyle = ghost.active ? ACCENT : 'rgb(13 153 255 / 70%)'
    ctx.textAlign = b.x >= a.x ? 'right' : 'left'
    ctx.fillText(ghost.label, b.x + (b.x >= a.x ? -6 : 6), b.y + (b.y >= a.y ? -6 : 14))
  }
  ctx.textAlign = 'left'
  if (overlay.axis) {
    const p = toScreen(overlay.axis.at)
    ctx.strokeStyle = palette.guide
    ctx.lineWidth = 1
    ctx.setLineDash([])
    ctx.beginPath()
    if (overlay.axis.vertical) {
      ctx.moveTo(Math.round(p.x) + 0.5, 0)
      ctx.lineTo(Math.round(p.x) + 0.5, height)
    } else {
      ctx.moveTo(0, Math.round(p.y) + 0.5)
      ctx.lineTo(width, Math.round(p.y) + 0.5)
    }
    ctx.stroke()
  }
  if (overlay.guide) {
    const p = toScreen(overlay.guide.at)
    // Long enough to leave the view both ways from wherever the point is.
    const far = Math.hypot(width, height) + Math.hypot(p.x, p.y)
    const [dx, dy] = [Math.cos(overlay.guide.angle) * far, Math.sin(overlay.guide.angle) * far]
    ctx.strokeStyle = 'rgb(13 153 255 / 75%)'
    ctx.lineWidth = 1
    ctx.setLineDash([7, 4])
    ctx.beginPath()
    ctx.moveTo(p.x - dx, p.y - dy)
    ctx.lineTo(p.x + dx, p.y + dy)
    ctx.stroke()
    ctx.setLineDash([])
  }
  if (overlay.angleReading?.a) {
    const { vertex, a, b, label: given } = overlay.angleReading
    const v = toScreen(vertex)
    const sides = [a, ...(b ? [b] : [])].map(toScreen)
    ctx.strokeStyle = '#e5008a'
    ctx.fillStyle = '#e5008a'
    ctx.lineWidth = 1.5
    ctx.setLineDash([6, 4])
    for (const p of sides) {
      ctx.beginPath()
      ctx.moveTo(v.x, v.y)
      ctx.lineTo(p.x, p.y)
      ctx.stroke()
    }
    ctx.setLineDash([])
    for (const p of [v, ...sides]) {
      ctx.beginPath()
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2)
      ctx.fill()
    }
    if (b && sides.length === 2) {
      // An arc across the angle, the short way round, and the reading set on its bisector.
      const from = Math.atan2(sides[0].y - v.y, sides[0].x - v.x)
      let sweep = Math.atan2(sides[1].y - v.y, sides[1].x - v.x) - from
      if (sweep > Math.PI) sweep -= Math.PI * 2
      if (sweep < -Math.PI) sweep += Math.PI * 2
      const radius = Math.max(18, Math.min(42, Math.hypot(sides[0].x - v.x, sides[0].y - v.y) * 0.5, Math.hypot(sides[1].x - v.x, sides[1].y - v.y) * 0.5))
      ctx.beginPath()
      ctx.arc(v.x, v.y, radius, from, from + sweep, sweep < 0)
      ctx.stroke()
      const label = given ?? `${formatAngle(angleBetween(vertex, a, b))}°`
      ctx.font = `600 12px ${FONT}`
      const width = ctx.measureText(label).width + 12
      const x = v.x + Math.cos(from + sweep / 2) * (radius + 22)
      const y = v.y + Math.sin(from + sweep / 2) * (radius + 22)
      ctx.beginPath()
      ctx.roundRect(x - width / 2, y - 10, width, 20, 5)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, x, y + 0.5)
      ctx.textBaseline = 'alphabetic'
    }
  }
  if (overlay.edgeHover && ctx.canvas.width > 0 && ctx.canvas.height > 0) {
    // A hollow outline round the line, in orange to stand out from the blue of the selection:
    // the line itself is left alone, so that what is being changed on it can be seen.
    const ring = ringCanvas(ctx.canvas.width, ctx.canvas.height)
    const rc = ring.getContext('2d')!
    rc.setTransform(1, 0, 0, 1, 0, 0)
    rc.clearRect(0, 0, ring.width, ring.height)
    rc.setTransform(ctx.getTransform())
    rc.lineCap = 'round'
    rc.lineJoin = 'round'
    for (const [width, colour, cut] of [[22, 'rgb(249 115 22 / 22%)', false], [17, '#f97316', false], [12, '#000', true]] as const) {
      rc.globalCompositeOperation = cut ? 'destination-out' : 'source-over'
      rc.strokeStyle = colour
      rc.lineWidth = width
      for (const line of overlay.edgeHover) {
        rc.beginPath()
        line.forEach((p, i) => {
          const q = toScreen(p)
          if (i === 0) rc.moveTo(q.x, q.y)
          else rc.lineTo(q.x, q.y)
        })
        rc.stroke()
      }
    }
    rc.globalCompositeOperation = 'source-over'
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(ring, 0, 0)
    ctx.restore()
  }
  if (overlay.viewLines) {
    // A word over the plan, upright whatever the line's angle, with a white halo to stay readable.
    const word = (text: string, at: Vec2, align: CanvasTextAlign = 'center', baseline: CanvasTextBaseline = 'middle') => {
      ctx.font = `600 11px ${FONT}`
      ctx.textAlign = align
      ctx.textBaseline = baseline
      ctx.lineWidth = 3
      ctx.lineJoin = 'round'
      ctx.strokeStyle = 'rgb(255 255 255 / 85%)'
      ctx.strokeText(text, at.x, at.y)
      ctx.fillStyle = ACCENT
      ctx.fillText(text, at.x, at.y)
      ctx.strokeStyle = ACCENT
    }
    for (const { a, b, area, back, faint, marks } of overlay.viewLines) {
      const [p, q] = [toScreen(a), toScreen(b)]
      const length = Math.hypot(q.x - p.x, q.y - p.y)
      if (length < 1) continue
      const along = { x: (q.x - p.x) / length, y: (q.y - p.y) / length }
      // Seen from its right, it looks the other way: to its left.
      const look = { x: along.y, y: -along.x }
      ctx.strokeStyle = ACCENT
      ctx.fillStyle = ACCENT
      if (area) {
        // What it sees, as a beam from its line (its front) to its far side (its back): strongest
        // along the line, fading out at the back, which is drawn solid; its sides thin. Pointed at
        // only, the same, lighter, and nothing written.
        const corners = area.map(toScreen)
        const front = { x: (corners[0].x + corners[1].x) / 2, y: (corners[0].y + corners[1].y) / 2 }
        const far = { x: (corners[2].x + corners[3].x) / 2, y: (corners[2].y + corners[3].y) / 2 }
        const beam = ctx.createLinearGradient(front.x, front.y, far.x, far.y)
        beam.addColorStop(0, faint ? 'rgb(13 153 255 / 10%)' : 'rgb(13 153 255 / 20%)')
        beam.addColorStop(1, 'rgb(13 153 255 / 0%)')
        ctx.beginPath()
        corners.forEach((c, i) => (i === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)))
        ctx.closePath()
        ctx.fillStyle = beam
        ctx.fill()
        ctx.globalAlpha = faint ? 0.45 : 1
        ctx.setLineDash([])
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(corners[1].x, corners[1].y)
        ctx.lineTo(corners[2].x, corners[2].y)
        ctx.moveTo(corners[3].x, corners[3].y)
        ctx.lineTo(corners[0].x, corners[0].y)
        ctx.stroke()
        ctx.lineWidth = 2.5
        ctx.beginPath()
        ctx.moveTo(corners[2].x, corners[2].y)
        ctx.lineTo(corners[3].x, corners[3].y)
        ctx.stroke()
        ctx.globalAlpha = 1
        ctx.fillStyle = ACCENT
        if (!faint && back && Math.hypot(far.x - front.x, far.y - front.y) > 1) word(back, { x: far.x + look.x * 12, y: far.y + look.y * 12 })
      }
      if (faint) continue
      ctx.lineWidth = 1.5
      ctx.setLineDash([10, 4, 2, 4])
      ctx.beginPath()
      ctx.moveTo(p.x, p.y)
      ctx.lineTo(q.x, q.y)
      ctx.stroke()
      ctx.setLineDash([])
      // At each end an arrow the way it looks, which is what is dragged to move that end, and its
      // name beyond its tip; the same names on the view, at its left and its right. Under the middle
      // of the line, on the side it is seen from, the word for where the viewer stands.
      for (const end of ['a', 'b'] as const) {
        const arrow = viewArrow(a, b, end, toScreen)
        if (!arrow) continue
        const { from, tip } = arrow
        ctx.lineWidth = 2.5
        ctx.beginPath()
        ctx.moveTo(from.x, from.y)
        ctx.lineTo(tip.x, tip.y)
        ctx.stroke()
        // Its head ends on the line.
        ctx.beginPath()
        ctx.moveTo(tip.x, tip.y)
        ctx.lineTo(tip.x - look.x * 11 - along.x * 7, tip.y - look.y * 11 - along.y * 7)
        ctx.lineTo(tip.x - look.x * 11 + along.x * 7, tip.y - look.y * 11 + along.y * 7)
        ctx.closePath()
        ctx.fill()
        if (overlay.viewWords) word(end === 'a' ? overlay.viewWords.start : overlay.viewWords.end, { x: from.x - look.x * 12, y: from.y - look.y * 12 })
      }
      if (overlay.viewWords && length > 120) word(overlay.viewWords.front, { x: (p.x + q.x) / 2 - look.x * 16, y: (p.y + q.y) / 2 - look.y * 16 })
      for (const mark of overlay.viewWords ? (marks ?? []) : []) {
        const [left, right] = [toScreen(mark.start), toScreen(mark.end)]
        word(overlay.viewWords!.start, { x: left.x, y: left.y - 6 }, 'left', 'bottom')
        word(overlay.viewWords!.end, { x: right.x, y: right.y - 6 }, 'right', 'bottom')
      }
      ctx.textAlign = 'left'
      ctx.textBaseline = 'alphabetic'
      ctx.lineWidth = 1.5
    }
  }
  if (overlay.mosaicDrop) {
    const rect = (box: { x: number; y: number; width: number; height: number }) => {
      const [p, q] = [toScreen({ x: box.x, y: box.y }), toScreen({ x: box.x + box.width, y: box.y + box.height })]
      return [p.x, p.y, q.x - p.x, q.y - p.y] as const
    }
    ctx.strokeStyle = ACCENT
    ctx.lineWidth = 1
    ctx.setLineDash([4, 3])
    for (const cell of overlay.mosaicDrop.cells) ctx.strokeRect(...rect(cell))
    ctx.setLineDash([])
    ctx.fillStyle = 'rgba(13, 153, 255, 0.12)'
    ctx.lineWidth = 2
    for (const cell of overlay.mosaicDrop.targets) {
      ctx.fillRect(...rect(cell))
      ctx.strokeRect(...rect(cell))
    }
    ctx.lineWidth = 1.5
    ctx.setLineDash([6, 4])
    for (const box of overlay.mosaicDrop.ghosts) ctx.strokeRect(...rect({ x: box.minX, y: box.minY, width: box.maxX - box.minX, height: box.maxY - box.minY }))
    ctx.setLineDash([])
  }
  if (overlay.circuits) {
    ctx.lineWidth = 2
    for (const { box, color } of overlay.circuits) {
      const [p, q] = [toScreen({ x: box.minX, y: box.minY }), toScreen({ x: box.maxX, y: box.maxY })]
      const [x, y, w, h] = [p.x - 4, p.y - 4, q.x - p.x + 8, q.y - p.y + 8]
      ctx.setLineDash(color ? [] : [4, 3])
      ctx.strokeStyle = color ?? LOOSE
      if (color) {
        ctx.fillStyle = `${color}26`
        ctx.fillRect(x, y, w, h)
      }
      ctx.strokeRect(x, y, w, h)
    }
    ctx.setLineDash([])
  }
  if (overlay.loose) {
    ctx.setLineDash([4, 3])
    ctx.strokeStyle = LOOSE
    ctx.lineWidth = 1.5
    for (const box of overlay.loose) {
      const [p, q] = [toScreen({ x: box.minX, y: box.minY }), toScreen({ x: box.maxX, y: box.maxY })]
      ctx.strokeRect(p.x - 4, p.y - 4, q.x - p.x + 8, q.y - p.y + 8)
    }
    ctx.setLineDash([])
  }
  if (overlay.inViews) {
    ctx.setLineDash([])
    ctx.strokeStyle = ACCENT
    ctx.lineWidth = 1.5
    for (const box of overlay.inViews) {
      const [p, q] = [toScreen({ x: box.minX, y: box.minY }), toScreen({ x: box.maxX, y: box.maxY })]
      ctx.strokeRect(p.x - 3, p.y - 3, q.x - p.x + 6, q.y - p.y + 6)
    }
    ctx.fillStyle = '#ffffff'
    ctx.lineWidth = 1
    for (const { box, side } of overlay.inViewGrips ?? []) {
      // On the line of the box, which is drawn 3 px outside the object.
      const [p, q] = [toScreen({ x: box.minX, y: box.minY }), toScreen({ x: box.maxX, y: box.maxY })]
      const at = side === 'left' ? { x: p.x - 3, y: (p.y + q.y) / 2 } : side === 'right' ? { x: q.x + 3, y: (p.y + q.y) / 2 } : { x: (p.x + q.x) / 2, y: side === 'top' ? p.y - 3 : q.y + 3 }
      ctx.fillRect(Math.round(at.x) - 3.5, Math.round(at.y) - 3.5, 7, 7)
      ctx.strokeRect(Math.round(at.x) - 3.5, Math.round(at.y) - 3.5, 7, 7)
    }
    // A line across it, a grip wider than high in its middle, as it is dragged up and down.
    for (const { box, y } of overlay.inViewSplits ?? []) {
      const at = toScreen({ x: (box.minX + box.maxX) / 2, y })
      ctx.fillRect(Math.round(at.x) - 7.5, Math.round(at.y) - 2.5, 15, 5)
      ctx.strokeRect(Math.round(at.x) - 7.5, Math.round(at.y) - 2.5, 15, 5)
    }
  }
  if (overlay.face) {
    // Drawn over the face in the colour of the selection, with a glow that sets it apart from the
    // selection's own outline, so it is clear which side moves.
    ctx.setLineDash([])
    ctx.lineCap = 'round'
    for (const [width, colour] of [[9, 'rgb(13 153 255 / 22%)'], [2.5, ACCENT]] as const) {
      ctx.strokeStyle = colour
      ctx.lineWidth = width
      ctx.beginPath()
      for (const line of overlay.face) line.map(toScreen).forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
      ctx.stroke()
    }
    ctx.lineCap = 'butt'
  }
  if (overlay.clearances) {
    // Thin, grey and dashed, so as not to be taken for dimensions of the drawing, with a tick across
    // each end; the length on a light ground, boxed under the pointer, where a click opens it.
    ctx.lineWidth = 1
    ctx.strokeStyle = '#6b7a90'
    for (const { from, to } of overlay.clearances) {
      ctx.setLineDash([4, 3])
      const [a, b] = [toScreen(from), toScreen(to)]
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1
      const n = { x: ((a.y - b.y) / l) * 5, y: ((b.x - a.x) / l) * 5 }
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.beginPath()
      for (const p of [a, b]) {
        ctx.moveTo(p.x - n.x, p.y - n.y)
        ctx.lineTo(p.x + n.x, p.y + n.y)
      }
      ctx.stroke()
    }
    ctx.font = '11px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    overlay.clearances.forEach(({ label }, i) => {
      const hovered = i === overlay.clearanceHover
      ctx.fillStyle = hovered ? '#ffffff' : 'rgb(255 255 255 / 80%)'
      ctx.beginPath()
      ctx.roundRect(label.x, label.y, label.width, label.height, 4)
      ctx.fill()
      if (hovered) {
        ctx.strokeStyle = ACCENT
        ctx.stroke()
        ctx.strokeStyle = '#6b7a90'
      }
      ctx.fillStyle = hovered ? '#1f2937' : '#5b6576'
      ctx.fillText(label.text, label.x + label.width / 2, label.y + label.height / 2 + 0.5)
    })
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
  }
  if (overlay.trim) {
    // Struck through in the colour of the split tool's mark: what goes when clicked.
    const line = overlay.trim.piece.map(toScreen)
    ctx.setLineDash([])
    ctx.lineCap = 'butt'
    for (const [width, colour] of [[Math.max(8, overlay.trim.width), 'rgb(229 0 138 / 25%)'], [2, '#e5008a']] as const) {
      ctx.strokeStyle = colour
      ctx.lineWidth = width
      ctx.setLineDash(width === 2 ? [6, 4] : [])
      ctx.beginPath()
      line.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
      ctx.stroke()
    }
    ctx.setLineDash([])
  }
  if (overlay.cut) {
    const { at, dir, half } = overlay.cut
    const n = { x: -dir.y * half, y: dir.x * half }
    const [a, b] = [toScreen({ x: at.x - n.x, y: at.y - n.y }), toScreen({ x: at.x + n.x, y: at.y + n.y })]
    ctx.strokeStyle = '#e5008a'
    ctx.lineWidth = 2
    ctx.setLineDash([])
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
    const { parts, gap = 0 } = overlay.cut
    ctx.fillStyle = '#e5008a'
    ctx.lineWidth = 1
    for (const [k, part] of (parts ?? []).entries()) {
      // The part on screen, and the side the lengths are written on at each of its points.
      const on = part.map(toScreen)
      const sides = on.map((_, i) => {
        const [p, q] = [on[Math.max(0, i - 1)], on[Math.min(on.length - 1, i + 1)]]
        const l = Math.hypot(q.x - p.x, q.y - p.y) || 1
        return { x: -(q.y - p.y) / l, y: (q.x - p.x) / l }
      })
      const line = on.map((p, i) => ({ x: p.x + sides[i].x * gap, y: p.y + sides[i].y * gap }))
      if (Math.hypot(line[line.length - 1].x - line[0].x, line[line.length - 1].y - line[0].y) < 16) continue
      ctx.beginPath()
      line.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
      ctx.stroke()
      // A dotted line from each end of the measuring line back to the point it measures from: the
      // node at the end of the thing (a wall's corner, in the middle of its thickness) or the cut.
      ctx.setLineDash([3, 3])
      ctx.beginPath()
      for (const i of [0, on.length - 1]) {
        ctx.moveTo(on[i].x, on[i].y)
        ctx.lineTo(on[i].x + sides[i].x * (gap + 4), on[i].y + sides[i].y * (gap + 4))
      }
      ctx.stroke()
      ctx.setLineDash([])
      // The node itself, marked: the first part starts at one, the second ends at the other.
      const node = k === 0 ? on[0] : on[on.length - 1]
      ctx.beginPath()
      ctx.arc(node.x, node.y, 3, 0, Math.PI * 2)
      ctx.fill()
      // An arrow at each end, pointing at the end it measures to.
      for (const [tip, back] of [[line[0], line[1]], [line[line.length - 1], line[line.length - 2]]]) {
        const l = Math.hypot(tip.x - back.x, tip.y - back.y) || 1
        const [ux, uy] = [(tip.x - back.x) / l, (tip.y - back.y) / l]
        ctx.beginPath()
        ctx.moveTo(tip.x, tip.y)
        ctx.lineTo(tip.x - ux * 7 - uy * 3, tip.y - uy * 7 + ux * 3)
        ctx.lineTo(tip.x - ux * 7 + uy * 3, tip.y - uy * 7 - ux * 3)
        ctx.closePath()
        ctx.fill()
      }
    }
  }
  if (overlay.measure) {
    const a = toScreen(overlay.measure.a)
    const b = toScreen(overlay.measure.b)
    const mm = Math.hypot(overlay.measure.b.x - overlay.measure.a.x, overlay.measure.b.y - overlay.measure.a.y)
    ctx.strokeStyle = '#e5008a'
    ctx.fillStyle = '#e5008a'
    ctx.lineWidth = 1.5
    ctx.setLineDash([6, 4])
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
    ctx.setLineDash([])
    for (const p of [a, b]) {
      ctx.beginPath()
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2)
      ctx.fill()
    }
    const label = formatLength(mm)
    ctx.font = `600 12px ${FONT}`
    const width = ctx.measureText(label).width + 12
    const x = (a.x + b.x) / 2
    const y = (a.y + b.y) / 2 - 16
    ctx.beginPath()
    ctx.roundRect(x - width / 2, y - 10, width, 20, 5)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, x, y + 0.5)
    ctx.textBaseline = 'alphabetic'
  }
  if (overlay.angle) {
    const p = toScreen(overlay.angle.at)
    const end = (-overlay.angle.degrees * Math.PI) / 180
    ctx.fillStyle = 'rgb(29 78 216 / 18%)'
    ctx.beginPath()
    ctx.moveTo(p.x, p.y)
    // Counter-clockwise on screen, from the horizontal up to the line.
    ctx.arc(p.x, p.y, 44, 0, end, true)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = '#1d4ed8'
    ctx.lineWidth = 1
    ctx.setLineDash([])
    ctx.beginPath()
    ctx.arc(p.x, p.y, 44, 0, end, true)
    ctx.moveTo(p.x, p.y)
    ctx.lineTo(p.x + 56, p.y)
    ctx.stroke()
  }
  const angleLabel: SizeLabel[] = overlay.angle ? [{ at: overlay.angle.at, dx: -8, dy: 24, text: `${Math.round(overlay.angle.degrees * 10) / 10}°` }] : []
  for (const label of [...(overlay.labels ?? []), ...angleLabel]) {
    const p = toScreen(label.at)
    ctx.save()
    ctx.translate(Math.round(p.x + label.dx), Math.round(p.y + label.dy))
    if (label.rotation) ctx.rotate((label.rotation * Math.PI) / 180)
    ctx.font = `600 11px ${FONT}`
    const width = ctx.measureText(label.text).width + 12
    ctx.fillStyle = label.measure ? '#e5008a' : palette.label.fill
    ctx.beginPath()
    ctx.roundRect(-width / 2, -9, width, 18, 4)
    ctx.fill()
    ctx.fillStyle = label.measure ? '#ffffff' : palette.label.text
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(label.text, 0, 0.5)
    ctx.restore()
  }
  ctx.textBaseline = 'alphabetic'
  if (overlay.smart) {
    ctx.strokeStyle = SNAP
    ctx.fillStyle = SNAP
    ctx.lineWidth = 1
    // A line carried on past its end is dashed, as it is not drawn.
    ctx.setLineDash(overlay.smart.dashed ? [5, 4] : [])
    for (const [from, to] of overlay.smart.lines) {
      const a = toScreen(from)
      const b = toScreen(to)
      ctx.beginPath()
      ctx.moveTo(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5)
      ctx.lineTo(Math.round(b.x) + 0.5, Math.round(b.y) + 0.5)
      ctx.stroke()
    }
    ctx.font = `600 10px ${FONT}`
    ctx.textAlign = 'center'
    for (const [from, to] of overlay.smart.gaps) {
      const a = toScreen(from)
      const b = toScreen(to)
      // A gap is a line across the empty space with a stop at each end, and its size written on it.
      const level = Math.abs(b.y - a.y) < Math.abs(b.x - a.x)
      const [tx, ty] = level ? [0, 4] : [4, 0]
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      for (const p of [a, b]) {
        ctx.moveTo(p.x - tx, p.y - ty)
        ctx.lineTo(p.x + tx, p.y + ty)
      }
      ctx.stroke()
      ctx.fillText(formatLength(Math.hypot(to.x - from.x, to.y - from.y)), (a.x + b.x) / 2 + (level ? 0 : 20), (a.y + b.y) / 2 + (level ? -6 : 3))
    }
    ctx.textAlign = 'left'
  }
  if (overlay.link) {
    const a = toScreen(overlay.link[0])
    const b = toScreen(overlay.link[1])
    ctx.strokeStyle = SNAP
    ctx.fillStyle = SNAP
    ctx.lineWidth = 1
    ctx.setLineDash([2, 4])
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.beginPath()
    ctx.arc(b.x, b.y, 3, 0, Math.PI * 2)
    ctx.fill()
  }
  if (overlay.tracked) {
    ctx.strokeStyle = SNAP
    ctx.lineWidth = 1
    ctx.setLineDash([])
    ctx.beginPath()
    for (const q of overlay.tracked) {
      const p = toScreen(q)
      ctx.moveTo(p.x - 4, p.y)
      ctx.lineTo(p.x + 4, p.y)
      ctx.moveTo(p.x, p.y - 4)
      ctx.lineTo(p.x, p.y + 4)
    }
    ctx.stroke()
  }
  if (overlay.trackedLines) {
    ctx.strokeStyle = SNAP
    ctx.lineWidth = 1
    ctx.setLineDash([])
    ctx.beginPath()
    for (const [a, b] of overlay.trackedLines) {
      const p = toScreen({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
      parallelSign(ctx, p, 4)
    }
    ctx.stroke()
  }
  if (overlay.marker) {
    const p = toScreen(overlay.marker.p)
    ctx.strokeStyle = SNAP
    ctx.lineWidth = 1.5
    ctx.setLineDash([])
    ctx.beginPath()
    // Each kind of snap has its sign, as in drafting programs: a square on a point, a circle on a
    // centre, a diamond crossed upright and level on a quadrant point of a circle, a triangle on a
    // middle, a cross where lines cross, a square corner for a perpendicular, a circle with a line
    // resting on it for a tangent, a diamond on a line, an upright cross where it lines up with
    // points around.
    switch (overlay.marker.kind) {
      case 'quadrant':
        ctx.moveTo(p.x, p.y - 7)
        ctx.lineTo(p.x + 7, p.y)
        ctx.lineTo(p.x, p.y + 7)
        ctx.lineTo(p.x - 7, p.y)
        ctx.closePath()
        ctx.moveTo(p.x, p.y - 7)
        ctx.lineTo(p.x, p.y + 7)
        ctx.moveTo(p.x - 7, p.y)
        ctx.lineTo(p.x + 7, p.y)
        break
      case 'tangent':
        ctx.arc(p.x, p.y + 1, 5, 0, Math.PI * 2)
        ctx.moveTo(p.x - 7, p.y - 4)
        ctx.lineTo(p.x + 7, p.y - 4)
        break
      case 'centre':
        ctx.arc(p.x, p.y, 6, 0, Math.PI * 2)
        ctx.moveTo(p.x - 2, p.y)
        ctx.lineTo(p.x + 2, p.y)
        ctx.moveTo(p.x, p.y - 2)
        ctx.lineTo(p.x, p.y + 2)
        break
      case 'parallel':
        parallelSign(ctx, p, 6)
        break
      case 'aligned':
      case 'extension':
        ctx.moveTo(p.x, p.y - 6)
        ctx.lineTo(p.x, p.y + 6)
        ctx.moveTo(p.x - 6, p.y)
        ctx.lineTo(p.x + 6, p.y)
        break
      case 'middle':
        ctx.moveTo(p.x, p.y - 6)
        ctx.lineTo(p.x + 6, p.y + 5)
        ctx.lineTo(p.x - 6, p.y + 5)
        ctx.closePath()
        break
      case 'crossing':
        ctx.moveTo(p.x - 5, p.y - 5)
        ctx.lineTo(p.x + 5, p.y + 5)
        ctx.moveTo(p.x + 5, p.y - 5)
        ctx.lineTo(p.x - 5, p.y + 5)
        break
      case 'perpendicular':
        ctx.moveTo(p.x - 6, p.y - 6)
        ctx.lineTo(p.x - 6, p.y + 6)
        ctx.lineTo(p.x + 6, p.y + 6)
        ctx.moveTo(p.x - 6, p.y)
        ctx.lineTo(p.x, p.y)
        ctx.lineTo(p.x, p.y + 6)
        break
      case 'edge':
        ctx.moveTo(p.x, p.y - 6)
        ctx.lineTo(p.x + 6, p.y)
        ctx.lineTo(p.x, p.y + 6)
        ctx.lineTo(p.x - 6, p.y)
        ctx.closePath()
        break
      default:
        ctx.rect(p.x - 5, p.y - 5, 10, 10)
    }
    ctx.stroke()
    if (overlay.marker.label) {
      ctx.font = `600 10px ${FONT}`
      ctx.textAlign = 'left'
      ctx.fillStyle = SNAP
      ctx.fillText(overlay.marker.label, p.x + 11, p.y + 17)
    }
  }
  if (overlay.note) {
    // Said beside the pointer, on a label of its own, where the eye is: why a click there does nothing.
    const p = toScreen(overlay.note.at)
    ctx.font = `500 11px ${FONT}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const width = ctx.measureText(overlay.note.text).width + 14
    ctx.setLineDash([])
    ctx.fillStyle = 'rgb(255 255 255 / 94%)'
    ctx.strokeStyle = 'rgb(0 0 0 / 18%)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.roundRect(p.x + 14, p.y + 14, width, 22, 5)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#333333'
    ctx.fillText(overlay.note.text, p.x + 21, p.y + 25)
    ctx.textBaseline = 'alphabetic'
  }
}

/** The sign of a parallel, two short strokes leaning side by side (//), of half-height `size`, at `p`. */
function parallelSign(ctx: CanvasRenderingContext2D, p: Vec2, size: number): void {
  for (const dx of [-size / 2, size / 2]) {
    ctx.moveTo(p.x + dx - size / 2, p.y + size)
    ctx.lineTo(p.x + dx + size / 2, p.y - size)
  }
}
