import { fadeColor } from './colors'
import type { HatchLaid } from './patterns'

/**
 * A picture laid in rows over a shape: the picture (a data: URL), how large one is laid in mm, how
 * far each row is moved along (a part of a width), how see-through it is, and the frame it is laid
 * from, its first picture's top left corner at `origin`, turned by `angle` degrees.
 */
export interface PicturePaint {
  href: string
  width: number
  height: number
  offset: number
  angle: number
  origin: { x: number; y: number }
  opacity?: number
}
import {
  applyTransform,
  boundsOfPoints,
  distToSegment,
  ellipseArc,
  pointInPolygon,
  rotate,
  segmentTouchesBounds,
  type Bounds,
  type Transform,
  type Vec2,
} from './geometry'

/**
 * Primitives are the only thing renderers and exporters understand. Every node kind, built-in or
 * contributed by an extension, describes itself as a list of primitives in world millimetres.
 */
/** Line weights are in screen pixels; on paper one pixel is this many millimetres. A weight of 2 prints as a 0.5 mm line. */
export const PRINT_MM_PER_PIXEL = 0.25

export interface PrimStyle {
  /** CSS color, or 'none'. Also the ink color of text. */
  stroke?: string
  /** Line weight in screen pixels; it does not scale with zoom. */
  strokeWidth?: number
  /** CSS color, 'none', or 'stroke' to fill with whatever the stroke color resolves to. */
  fill?: string
  dash?: number[]
  /**
   * Set when the kind derived this style from the node's own properties. The node's general
   * `style` then does not override it; unset values still fall back to the layer color and defaults.
   */
  own?: boolean
  /** Its own stroke, weight and dash win over the node's style; what it leaves unset still comes from the style. */
  over?: boolean
  /**
   * A surface other things lie on: it is painted beneath them whatever its place in the stacking
   * order, and its fill cannot be clicked (only its outline, if it has one), so that what lies on
   * it stays reachable. `true` is a sheet of paper, under everything; 'floor' is the floor of a
   * room, over papers and pictures but under walls and all else.
   */
  backdrop?: boolean | 'floor'
  /**
   * Outlines the primitive is only visible inside of, all of them at once. They may be any simple shape.
   * Put there by modifiers such as crop; renderers clip to them rather than anything being cut.
   */
  clip?: Vec2[][]
  /**
   * Set on strokes that render a surface (a hatch, the pattern of a fill) rather than outline
   * something. They are drawn like any other line, but nothing snaps to them.
   */
  texture?: boolean
  /**
   * For the strokes of a pattern: about how far apart they lie, in mm. The canvas fades them out
   * where they come closer on the screen than they can be seen apart, as a fine hatch zoomed out
   * would be a grey that hides the colour under it.
   */
  pitch?: number
  /**
   * For the strokes of a pattern: what they were laid from, the same object for every stroke of one
   * shape. The canvas paints the hatch from it, by its tile, rather than stroke by stroke.
   */
  hatch?: HatchLaid
  /**
   * A picture laid in rows over the shape, in place of strokes: painted by the canvas as one
   * picture repeated, written by an SVG as a pattern, laid tile by tile in a PDF (`pictureTiles`).
   */
  picture?: PicturePaint
  /** Set on the strokes of a pattern laid on a merged shape (a wall): painted with the merged fills, under their outline, which they would otherwise cross. */
  merged?: boolean
  /**
   * How much the see-through groups it is in let through, multiplied; set only where there is no
   * fill to fade. The white an object backs such a shape with (`objectBacking`) is faded as much.
   */
  faded?: number
  /**
   * Drawn in the editor only, to work with: never printed nor exported (`printedScene`). Set by
   * `nodePrimitives` on what a kind marked `screenOnly` draws: the eye of a viewpoint, the line of
   * an elevation (ARCHITECTURE §10, "Views").
   */
  screen?: boolean
  /**
   * Drawn and printed with its node, but not part of its box (`buildScene`): the symbol marking an
   * elevation on its plan, far from where the view is drawn, which its box is.
   */
  aside?: boolean
  /**
   * A line drawn on and on past what it marks (a construction line, which has no ends): picked and
   * snapped to along all of it, but not part of its node's box (`buildScene`), which is what it
   * marks, so that framing the drawing does not take in the whole of it.
   */
  endless?: boolean
  /**
   * Paths painted together as one see-through shape (`Veil`): a sun's shade on the screen, the
   * shadow of each thing that casts one, painted as one rather than worked out as one outline.
   */
  veil?: Veil
}

/**
 * What a path is part of when it is part of a veil: the paths of one key, one after the other in
 * the paint order, are painted as one shape of their fill's colour, once where they overlap, those
 * that `cut` taken out of it, its edge faded across `soft` mm (a blur of a third of that). Only the canvas paints them: they are
 * always `screen` too, and what is printed and exported draws the same shade as exact outlines.
 */
export interface Veil {
  key: string
  cut?: boolean
  soft: number
}

/**
 * The primitive each was shifted from, and by how much, for those of an item moved whole during a
 * gesture (`shiftedItem` in `scene.ts`): what is worked out from many primitives (the outline of
 * walls merged, `mergedOutlines`) is then what it was, shifted, when all of them were shifted alike.
 */
export const shiftedFrom = new WeakMap<Primitive, { from: Primitive; by: Vec2 }>()

/** A scene as it is printed and exported: without what is drawn only to work with (`screen`). */
export function printedPrims<P extends PrimStyle>(prims: P[]): P[] {
  return prims.some((p) => p.screen) ? prims.filter((p) => !p.screen) : prims
}

export interface PathPrim extends PrimStyle {
  kind: 'path'
  points: Vec2[]
  closed?: boolean
  /**
   * Paths with a union key are painted together (`paintOrder`): their fills, then the outline of
   * the whole, centred on its edges, with what lies inside it left out (`mergedOutlines`). Those
   * sharing a key are one shape; one of another key stacked over them shows its outline and its
   * pattern over them (for walls, the key is the material).
   */
  union?: string
  /**
   * What the closed shape is one length of, with those of the same key flush beside it: the
   * worktops of kitchen units side by side. An elevation leaves out the edges two such shapes
   * share (`joinRuns`), and the 3D view does not paint them on the faces (`drawingsOf`), where
   * its solids draw their edges wherever they show. Elsewhere, drawn as any path.
   */
  run?: string
  /**
   * Drawn on the plan only, not on the top of the object it is part of: what the plan shows under
   * its top (the line of a unit's fronts under its worktop, a dishwasher's racks) or by convention
   * (the cross of a cabinet above the cut). The 3D view does not paint it on its top (`drawingsOf`).
   */
  planOnly?: boolean
}

export interface EllipsePrim extends PrimStyle {
  kind: 'ellipse'
  cx: number
  cy: number
  rx: number
  ry: number
  rotation?: number
}

export interface TextPrim extends PrimStyle {
  kind: 'text'
  /** Baseline anchor. */
  x: number
  y: number
  text: string
  size: number
  rotation?: number
  /** Which part of the text is at (x, y): its left end, its middle, or its right end. Defaults to 'left'. */
  align?: 'left' | 'center' | 'right'
  /** CSS font family. */
  font?: string
  bold?: boolean
  /**
   * The line in pieces set apart (rich text), one after the other from where the line starts:
   * `text` is still all of it. What a run leaves out is as the primitive says; its `scale`
   * multiplies `size`, so a transform that changes `size` changes the runs too.
   */
  runs?: TextRun[]
}

export interface TextRun {
  text: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  scale?: number
  /** Its colour; the primitive's `stroke` otherwise. */
  color?: string
}

/** The size, weight and slant a run of a text is drawn in: its own where it has them, the text's otherwise. */
export function runLook(p: TextPrim, run: TextRun): { size: number; bold: boolean; italic: boolean } {
  return { size: p.size * (run.scale ?? 1), bold: run.bold ?? !!p.bold, italic: !!run.italic }
}

/** The runs of a text: its own, or the whole of it as one. */
export const textRuns = (p: TextPrim): TextRun[] => p.runs ?? [{ text: p.text }]

/**
 * Widths of the printable ASCII characters in Helvetica, in thousandths of the font size: what the
 * PDF sets its words with, and close to the sans-serif the editor draws them in (Segoe UI, Arial).
 */
export const HELVETICA_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500,
  667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500,
  722, 500, 500, 500, 334, 260, 334, 584,
]

/** Whether a character is written a whole size wide: those of Chinese, Japanese and Korean, and the full-width forms. */
const fullWidth = (code: number) => (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xff00 && code <= 0xff60)

/** How much wider or narrower than Helvetica's the letters of a family are, about: a serif one's narrower, a condensed one's much narrower. */
const familyWidth = (font: string | undefined): number => (!font ? 1 : /narrow|condensed/i.test(font) ? 0.82 : /serif/i.test(font) && !/sans/i.test(font) ? 0.9 : 1)

/**
 * About how wide a run is: letter by letter, at Helvetica's widths (a space or an i is much
 * narrower than an m), each letter of a fixed-width font 0.6 of the size, bold a little wider.
 * Exact metrics depend on the renderer's font, which the core does not have; this is what the box
 * of a text, its selection and what it is picked by, are drawn from, and it was wider than the
 * words on screen when every letter was counted 0.55 of the size.
 */
export const runWidth = (p: TextPrim, run: TextRun): number => {
  const look = runLook(p, run)
  if (p.font && /mono/i.test(p.font)) return [...run.text].length * look.size * 0.6
  let thousandths = 0
  for (const char of run.text) {
    const code = char.codePointAt(0)!
    thousandths += code >= 32 && code < 127 ? HELVETICA_WIDTHS[code - 32] : fullWidth(code) ? 1000 : 556
  }
  return (thousandths / 1000) * look.size * familyWidth(p.font) * (look.bold ? 1.08 : 1)
}

export interface ImagePrim extends PrimStyle {
  kind: 'image'
  /** Top-left corner; the picture is rotated around it. */
  x: number
  y: number
  width: number
  height: number
  rotation?: number
  /** URL of the picture, usually a data: URL. */
  href: string
  opacity?: number
}

export type Primitive = PathPrim | EllipsePrim | TextPrim | ImagePrim

function imageCorners(p: ImagePrim): Vec2[] {
  const local = [
    { x: 0, y: 0 },
    { x: p.width, y: 0 },
    { x: p.width, y: p.height },
    { x: 0, y: p.height },
  ]
  return local.map((q) => applyTransform(q, { x: p.x, y: p.y, rotation: p.rotation }))
}

export function transformPrimitive(p: Primitive, t: Transform): Primitive {
  const moved = transformGeometry(p, t)
  // What a primitive is clipped to goes wherever the primitive goes, and so does what a hatch was
  // laid from: each once for all the strokes of a hatch, which share them.
  if (p.clip) moved.clip = onceFor(p.clip, t, () => p.clip!.map((outline) => outline.map((q) => applyTransform(q, t))))
  if (p.picture) moved.picture = onceFor(p.picture, t, () => pictureMoved(p.picture!, t))
  if (p.hatch) {
    const hatch = onceFor(p.hatch, t, () => laidMoved(p.hatch!, t))
    if (hatch) moved.hatch = hatch
    else delete moved.hatch
  }
  return moved
}

/** What was last made of an object (a clip, a hatch) moved by a transform, and by which. */
const movedLast = new WeakMap<object, { t: Transform; made: unknown }>()
function onceFor<T>(of: object, t: Transform, make: () => T): T {
  const last = movedLast.get(of)
  if (last && last.t === t) return last.made as T
  const made = make()
  movedLast.set(of, { t, made })
  return made
}

/** A picture laid over a shape, moved, turned and scaled with it; a mirror is not followed, as a picture never is (`transformGeometry`). */
function pictureMoved(picture: PicturePaint, t: Transform): PicturePaint {
  const k = t.scale ?? 1
  return { ...picture, origin: applyTransform(picture.origin, t), angle: picture.angle + (t.rotation ?? 0), width: picture.width * k * (t.scaleX ?? 1), height: picture.height * k * (t.scaleY ?? 1) }
}

/**
 * How many rows of a picture laid as a pattern make one tile, each moved along by its offset, before
 * a row starts again where the first did: 2 for half, 3 for a third. One for an offset that never
 * comes back within eight rows, which is then drawn as if it had none.
 */
export function pictureRows(offset: number): number {
  for (let rows = 1; rows <= 8; rows++) if (Math.abs(rows * offset - Math.round(rows * offset)) < 1e-6) return rows
  return 1
}

/** The most pictures `pictureTiles` lays over one shape: past it, they are laid larger, as a hatch's strokes are spread. */
export const PICTURE_TILES_MOST = 2000

/**
 * The pictures a shape filled with one is laid with, each where its row puts it and turned with
 * it, cut to the shape (`clip`): for what draws pictures one by one (a PDF). Laid larger past
 * `PICTURE_TILES_MOST`, so that a tiny picture over a large floor stays few.
 */
export function pictureTiles(prim: Primitive): ImagePrim[] {
  const picture = prim.picture
  if (!picture || prim.kind !== 'path' || prim.points.length < 3) return []
  const r = (picture.angle * Math.PI) / 180
  const [cos, sin] = [Math.cos(r), Math.sin(r)]
  const local = prim.points.map((p) => ({ u: (p.x - picture.origin.x) * cos + (p.y - picture.origin.y) * sin, v: -(p.x - picture.origin.x) * sin + (p.y - picture.origin.y) * cos }))
  const [u0, u1] = [Math.min(...local.map((p) => p.u)), Math.max(...local.map((p) => p.u))]
  const [v0, v1] = [Math.min(...local.map((p) => p.v)), Math.max(...local.map((p) => p.v))]
  let [w, h] = [picture.width, picture.height]
  if (!(w > 0) || !(h > 0)) return []
  for (let widened = 0; ((u1 - u0) / w + 2) * ((v1 - v0) / h + 2) > PICTURE_TILES_MOST; widened++) {
    if (widened > 40) return []
    w *= 2
    h *= 2
  }
  const tiles: ImagePrim[] = []
  for (let j = Math.floor(v0 / h); j * h < v1; j++) {
    const shift = (j * picture.offset - Math.floor(j * picture.offset)) * w
    for (let i = Math.floor((u0 - shift) / w); i * w + shift < u1; i++) {
      const [u, v] = [i * w + shift, j * h]
      tiles.push({
        kind: 'image',
        x: picture.origin.x + u * cos - v * sin,
        y: picture.origin.y + u * sin + v * cos,
        width: w,
        height: h,
        ...(picture.angle ? { rotation: picture.angle } : {}),
        href: picture.href,
        ...(picture.opacity !== undefined && picture.opacity < 1 ? { opacity: picture.opacity } : {}),
        ...(prim.clip ? { clip: prim.clip } : {}),
        ...(prim.backdrop !== undefined ? { backdrop: prim.backdrop } : {}),
        texture: true,
      })
    }
  }
  return tiles
}

/** What a hatch was laid from, moved, turned and scaled as its strokes are: none once mirrored or stretched, which no turn and size can say. */
function laidMoved(hatch: HatchLaid, t: Transform): HatchLaid | undefined {
  if (t.flipX || (t.scaleX ?? 1) !== (t.scaleY ?? 1)) return undefined
  const k = (t.scale ?? 1) * (t.scaleX ?? 1)
  return { ...hatch, origin: applyTransform(hatch.origin, t), turn: hatch.turn + (t.rotation ?? 0), step: hatch.step * k, pitch: hatch.pitch * k }
}

function transformGeometry(p: Primitive, t: Transform): Primitive {
  const k = t.scale ?? 1
  const [sx, sy] = [k * (t.scaleX ?? 1), k * (t.scaleY ?? 1)]
  switch (p.kind) {
    case 'path':
      return { ...p, points: p.points.map((q) => applyTransform(q, t)) }
    case 'ellipse': {
      // Stretched along an axis it is not square to, an ellipse is no longer one that has a turn
      // and two radii: it is drawn as the line round it, which is.
      const own = (((p.rotation ?? 0) % 180) + 180) % 180
      if (sx !== sy && own !== 0 && own !== 90) {
        const { kind: _, cx, cy, rx, ry, rotation, ...style } = p
        return { ...style, kind: 'path', closed: true, points: ellipseArc({ cx, cy, rx, ry, rotation, from: 0, to: 360 }).slice(0, -1).map((q) => applyTransform(q, t)) }
      }
      const c = applyTransform({ x: p.cx, y: p.cy }, t)
      const [ax, ay] = own === 90 ? [sy, sx] : [sx, sy]
      return { ...p, cx: c.x, cy: c.y, rx: p.rx * ax, ry: p.ry * ay, rotation: (t.flipX ? -(p.rotation ?? 0) : (p.rotation ?? 0)) + (t.rotation ?? 0) }
    }
    case 'text': {
      // Letters are not stretched: they take the stretch across their lines, their height.
      const c = applyTransform(p, t)
      const upright = Math.abs(Math.cos(((p.rotation ?? 0) * Math.PI) / 180)) >= Math.SQRT1_2
      return { ...p, x: c.x, y: c.y, size: p.size * (upright ? sy : sx), rotation: (t.rotation ?? 0) + (p.rotation ?? 0) }
    }
    case 'image': {
      // Pictures are moved and turned with their container but never mirrored.
      const c = applyTransform(p, t)
      return { ...p, x: c.x, y: c.y, width: p.width * sx, height: p.height * sy, rotation: (t.rotation ?? 0) + (p.rotation ?? 0) }
    }
  }
}

/** Approximate outline of a text primitive; exact metrics depend on the renderer's font. */
function textCorners(p: TextPrim): Vec2[] {
  const runs = textRuns(p)
  const w = runs.reduce((sum, run) => sum + runWidth(p, run), 0)
  const tall = p.runs ? Math.max(...runs.map((run) => runLook(p, run).size)) : p.size
  const x0 = p.align === 'center' ? -w / 2 : p.align === 'right' ? -w : 0
  const local = [
    { x: x0, y: -tall },
    { x: x0 + w, y: -tall },
    { x: x0 + w, y: tall * 0.25 },
    { x: x0, y: tall * 0.25 },
  ]
  return local.map((q) => applyTransform(q, { x: p.x, y: p.y, rotation: p.rotation }))
}

export function primitiveBounds(p: Primitive): Bounds | null {
  let bounds = geometryBounds(p)
  // No tighter than the box of each clip outline: enough for selecting and framing.
  for (const outline of p.clip ?? []) {
    const within = boundsOfPoints(outline)
    if (!bounds || !within) return null
    bounds = { minX: Math.max(bounds.minX, within.minX), minY: Math.max(bounds.minY, within.minY), maxX: Math.min(bounds.maxX, within.maxX), maxY: Math.min(bounds.maxY, within.maxY) }
    if (bounds.minX > bounds.maxX || bounds.minY > bounds.maxY) return null
  }
  return bounds
}

function geometryBounds(p: Primitive): Bounds | null {
  switch (p.kind) {
    case 'path':
      return boundsOfPoints(p.points)
    case 'ellipse': {
      const r = ((p.rotation ?? 0) * Math.PI) / 180
      const hw = Math.hypot(p.rx * Math.cos(r), p.ry * Math.sin(r))
      const hh = Math.hypot(p.rx * Math.sin(r), p.ry * Math.cos(r))
      return { minX: p.cx - hw, minY: p.cy - hh, maxX: p.cx + hw, maxY: p.cy + hh }
    }
    case 'text':
      return boundsOfPoints(textCorners(p))
    case 'image':
      return boundsOfPoints(imageCorners(p))
  }
}

const filled = (p: PrimStyle) => p.fill !== undefined && p.fill !== 'none'

/** Distance from a point to what the primitive paints; 0 when the point is on a filled area. */
/**
 * Whether a point lies inside a closed shape, filled or not. Components and objects are picked
 * this way: a cabinet drawn as an outline is still a thing one clicks in the middle of.
 */
export function insidePrimitive(p: Primitive, pt: Vec2): boolean {
  if (p.backdrop || p.clip?.some((outline) => !pointInPolygon(pt, outline))) return false
  if (p.kind === 'path') return !!p.closed && p.points.length > 2 && pointInPolygon(pt, p.points)
  if (p.kind === 'ellipse') {
    if (p.rx <= 0 || p.ry <= 0) return false
    const q = rotate({ x: pt.x - p.cx, y: pt.y - p.cy }, -(p.rotation ?? 0))
    return Math.hypot(q.x / p.rx, q.y / p.ry) < 1
  }
  return false
}

/** Whether a line through `points` has any point in the box or, for a `solid` closed shape, the box is inside it. */
function lineTouches(points: Vec2[], closed: boolean, solid: boolean, box: Bounds): boolean {
  const n = points.length
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    if (segmentTouchesBounds(points[i], points[(i + 1) % n], box)) return true
  }
  // Having crossed no side of it, the box is either wholly inside or wholly outside.
  return solid && pointInPolygon({ x: box.minX, y: box.minY }, points)
}

/**
 * Whether a box has on it something of what a click there would find (`distToPrimitive`): the lines
 * of a shape and the inside of one that is filled, never a floor or the inside of a sheet. Of a
 * clip it asks only that the box meets its outline, which is close enough for selecting.
 */
export function primitiveTouches(p: Primitive, box: Bounds): boolean {
  if (p.backdrop === 'floor') return false
  if (p.clip?.some((outline) => !lineTouches(outline, true, true, box))) return false
  switch (p.kind) {
    case 'path':
      return lineTouches(p.points, !!p.closed, !!p.closed && filled(p) && !p.backdrop, box)
    case 'ellipse':
      return lineTouches(ellipseArc({ ...p, from: 0, to: 360 }), true, filled(p), box)
    case 'text':
      return lineTouches(textCorners(p), true, true, box)
    case 'image':
      return lineTouches(imageCorners(p), true, true, box)
  }
}

export function distToPrimitive(p: Primitive, pt: Vec2): number {
  // A floor and its pattern lie under everything: a click there is for what stands on it.
  if (p.backdrop === 'floor') return Infinity
  // What is clipped away cannot be clicked.
  if (p.clip?.some((outline) => !pointInPolygon(pt, outline))) return Infinity
  switch (p.kind) {
    case 'path': {
      if (p.points.length === 0) return Infinity
      if (p.closed && filled(p) && !p.backdrop && pointInPolygon(pt, p.points)) return 0
      let best = Infinity
      const n = p.points.length
      for (let i = 0; i < (p.closed ? n : n - 1); i++) {
        best = Math.min(best, distToSegment(pt, p.points[i], p.points[(i + 1) % n]))
      }
      return best
    }
    case 'ellipse': {
      if (p.rx <= 0 || p.ry <= 0) return Math.hypot(pt.x - p.cx, pt.y - p.cy)
      const q = rotate({ x: pt.x - p.cx, y: pt.y - p.cy }, -(p.rotation ?? 0))
      const k = Math.hypot(q.x / p.rx, q.y / p.ry)
      if (k < 1 && filled(p)) return 0
      return Math.abs(k - 1) * Math.min(p.rx, p.ry)
    }
    case 'text': {
      const corners = textCorners(p)
      if (pointInPolygon(pt, corners)) return 0
      let best = Infinity
      for (let i = 0; i < 4; i++) best = Math.min(best, distToSegment(pt, corners[i], corners[(i + 1) % 4]))
      return best
    }
    case 'image': {
      const corners = imageCorners(p)
      if (pointInPolygon(pt, corners)) return 0
      let best = Infinity
      for (let i = 0; i < 4; i++) best = Math.min(best, distToSegment(pt, corners[i], corners[(i + 1) % 4]))
      return best
    }
  }
}

/** A primitive drawn see-through by `by` (0 to 1): its stroke and fill, or a picture as a whole (a see-through group, a layer faded in a plan view). */
export function fadedPrimitive(prim: Primitive, by: number): Primitive {
  if (prim.kind === 'image') return { ...prim, opacity: (prim.opacity ?? 1) * by }
  return { ...prim, ...(prim.stroke === undefined ? {} : { stroke: fadeColor(prim.stroke, by) }), ...(prim.fill === undefined ? { faded: (prim.faded ?? 1) * by } : { fill: fadeColor(prim.fill, by) }) }
}
