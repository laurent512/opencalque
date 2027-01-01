import { childrenOf, isVisible, leavesOf, levelBelow, rootOf } from './document'
import { footprintOf } from './derive/footprint'
import { movePlanViewHandle, planLookedAt, planViewHandles, planViewMark, planViewPrimitives } from './planview'
import { add, applyTransform, besidePath, boundsOfPoints, centroid, curveOf, dist, inverseTransform, len, mid, norm, parallelPath, perp, rotate, scale, sub, type Bounds, type Vec2, ellipseArc, unionBounds } from './geometry'
import { dividerLine, dividerPoints } from './divider'
import { fadeColor, resolveColor, unseenColor } from './colors'
import { DIMENSION_MARKER_SIZE, DIMENSION_TEXT_SIZE, styledDimension } from './dimensions'
import { fillFields } from './fields'
import { tagLeader, tagOfValues, type TagField } from './tags'
import { formatFeetInches } from './imperial'
import { applyModifiers, movedModifiers, HATCH_INK, HATCH_WEIGHT, patternStrokes, viewLayers } from './modifiers'
import { patternPitch, type HatchLaid } from './patterns'
import { fillDefinition, pictureOfFill } from './pattern-families'
import { floorMaterialOf, wallMaterialOf } from './material-defaults'
import { fadedPrimitive, primitiveBounds, transformPrimitive, type Primitive, type TextRun } from './primitives'
import { span } from './perf'
import { RAILING_UNION } from './merge'
import { styledLines } from './richtext'
import { tidy, turned, type Placing } from './similarity'
import { ownTitleBlockOf, sheetContentOf } from './templates'
import type { Op } from './ops'
import type { Round } from './round'
import type { Registry } from './registry'
import { DEFAULT_MATERIAL, type Asset, type Document, type DrawingSettings, type Node, type NodeOf, type NodeType, type WallEdge } from './schema'
import { DEFAULT_PAPER_SCALE, paperFormat, paperSheet } from './papers'
import { cutOut, floorArea, floorOpenings, oneRing, regionPerimeter, roomAt } from './rooms'
import { autoDimensionPrimitives, drawElevationsWith, elevationPrimitives, keptViewPatch, lineHere, lookedAt, markerOf, markerPrimitives, moveViewCorner, moveViewEdge, moveViewEnd, seenArea, viewPlacement, type Measure } from './elevation'
import { tablePrimitives } from './tables'
import { roofEnvOf } from './roofs'
import { mosaicLayoutOf, type Box } from './mosaic'
import { cameraEdges, cameraPrimitives, fovThrough, frameHeight, markTip } from './camera'
import { sunPrimitives, sunSpot, timeNear } from './sunmark'
import { bendThrough, linkMiddle, linkPrimitives } from './networks'
import { circuitNumber, circuitOf } from './networks/circuits'
import { bentOpening, bulgeThrough, courseOf, GLASS_RAILING_FILL, heightAboveFloor, hostWall, materialSeams, mountOf, openingMeasured, RAILING_BAR, RAILING_METAL, RAILING_POST, railingBarSpots, railingPostSpots, railingStyle, wallArc, wallMiddle, wallParallel, wallPoints, wallPolygons, wallSeams, wallOutlineRuns, wallSides, wallSpot } from './walls'

export const DEFAULT_INK = '#1f1f1f'
export const WALL_FILL = '#ffffff'
/** The floor of a room, light enough to draw on, and the line of a divider between two rooms. */
export const ROOM_FILL = 'rgba(96, 125, 170, 0.13)'
export const DIVIDER_INK = '#8b9099'
/** The weight of a slab's outline on the plan, in screen pixels: thinner than the lines drawn over it. */
const SLAB_WEIGHT = 0.75
/** How opaque what stands on the level under a floor opening is drawn in it. */
const BELOW_FADE = 0.45
/** The most things of the level under a floor opening drawn in it: past them, the rest are not. */
const MOST_BELOW = 2000

/**
 * What stands on the level under a floor opening, seen through it (`inside` 'below' or 'both'): its
 * walls, doors and windows, stairs and objects (not its rooms, slabs, texts, dimensions nor lines),
 * cut to the opening and faded, drawn as primitives of the opening, so that they are printed with
 * it. Walls are drawn apart from the walls of the plan (no `union`): merged with them, the walls
 * under would hide the outlines of the walls standing on them. Nothing for an opening on a plan that
 * is not a level, or on the lowest; nor inside what is itself drawn through an opening.
 */
function seenBelow(node: NodeOf<'slab'>, ctx: KindContext): Primitive[] {
  if (ctx.through) return []
  const root = rootOf(ctx.doc, node.parent)
  const level = root?.type === 'level' ? levelBelow(ctx.doc, root.id) : undefined
  const box = boundsOfPoints(node.points)
  if (!level || !box) return []
  const near = (b: Bounds | null) => !b || (b.minX <= box.maxX && box.minX <= b.maxX && b.minY <= box.maxY && box.minY <= b.maxY)
  const seen = (leaf: Node) => {
    if (leaf.type === 'wall' || leaf.type === 'instance') return true
    if (leaf.type !== 'parametric') return false
    return ctx.registry.parametric.get(leaf.kind)?.category !== 'annotation'
  }
  const out: Primitive[] = []
  const inner = { ...ctx, depth: ctx.depth + 1, through: true }
  for (const leaf of leavesOf(ctx.doc, level.id).filter((one) => seen(one) && isVisible(ctx.doc, one) && near(footprintOf(one))).slice(0, MOST_BELOW)) {
    for (const p of nodePrimitives(leaf, inner)) {
      if (p.kind === 'text' || p.screen || p.aside) continue
      if (!near(primitiveBounds(p))) continue
      const { union: _, merged: __, backdrop: ___, ...plain } = p as Primitive & { union?: string; merged?: boolean }
      out.push({ ...plain, stroke: fadeColor(p.stroke, BELOW_FADE), fill: p.fill === undefined || p.fill === 'none' ? p.fill : fadeColor(p.fill, BELOW_FADE), own: true, clip: [...(p.clip ?? []), node.points] } as Primitive)
    }
  }
  return out
}
/** How long the arrows at the ends of a view line are, the way it looks, in mm; and their heads. */
const VIEW_LINE_ARROW = 500
const VIEW_LINE_HEAD = 180

/**
 * A view line on the plan, as the mark of a section is drawn: a line of dashes and dots from end to
 * end, and at each end an arrow the way its views look, filled.
 */
function viewLinePrimitives(node: { a: Vec2; b: Vec2 }): Primitive[] {
  const length = Math.hypot(node.b.x - node.a.x, node.b.y - node.a.y)
  const line: Primitive = { kind: 'path', points: [node.a, node.b], dash: [14, 4, 2, 4], own: true }
  if (length < 1e-6) return [line]
  const d = { x: (node.b.x - node.a.x) / length, y: (node.b.y - node.a.y) / length }
  // The way it looks: to the left of the way it runs, away from whoever looks.
  const look = { x: d.y, y: -d.x }
  const head = VIEW_LINE_HEAD
  return [
    line,
    ...[node.a, node.b].flatMap((p): Primitive[] => {
      const tip = { x: p.x + look.x * VIEW_LINE_ARROW, y: p.y + look.y * VIEW_LINE_ARROW }
      const base = { x: tip.x - look.x * head, y: tip.y - look.y * head }
      return [
        { kind: 'path', points: [p, base], own: true },
        { kind: 'path', points: [tip, { x: base.x + d.x * head * 0.4, y: base.y + d.y * head * 0.4 }, { x: base.x - d.x * head * 0.4, y: base.y - d.y * head * 0.4 }], closed: true, fill: 'stroke', own: true },
      ]
    }),
  ]
}
/** A sheet of paper and its edge. */
export const PAPER_FILL = '#ffffff'
export const PAPER_EDGE = '#c4c8cf'
/** The dashed edge of a mosaic and of its empty places, on screen only. */
export const MOSAIC_GUIDE = '#9aa3b2'
const MAX_INSTANCE_DEPTH = 8
/** How far from vertical, in degrees, a dimension line may lean and still have its text read the way the dimension says vertical text reads. */
const VERTICAL_TEXT_TOLERANCE = 1

export interface KindContext {
  doc: Document
  registry: Registry
  depth: number
  /**
   * The colour of what says none of its own, in place of the default ink: inside a component
   * placement, the colour of the layer the placement is on, so that a chair put on a grey layer
   * ("existing") is drawn grey, as a block is in CAD programs. Unset elsewhere.
   */
  ink?: string
  /** Drawing what stands under a floor opening, seen through it (`seenBelow`): an opening in there draws none of its own. */
  through?: boolean
  /** The paper being drawn on, for what the drawing puts on every sheet: text fields are filled in for that sheet and the page it lies on. */
  sheet?: { name: string; scale: number; format: string; page: string | null; block?: Record<TitleField, string> }
  /** Inside a tag (an instance with `of`): what the object it is the tag of says, for its texts' fields (`tagValues`). */
  tagged?: Record<TagField, string>
  /**
   * Only the mark of a view on the plan it looks at (the eye of a viewpoint, the line of an
   * elevation), drawn there for a view that is on another page (`foreignViews`).
   */
  mark?: boolean
  /** Only what a view draws of the plan, without its line nor what it holds: the backdrop of what is drawn inside it (`buildScene`). */
  bare?: boolean
  /**
   * For the editor's canvas (`BuildOptions.live`): what the canvas can paint quicker than it can be
   * worked out is drawn for it to paint, a sun's shade as the shadow of each thing (`Veil`).
   */
  live?: boolean
  /** A sun draws no shade: much is being moved at once (`MOST_FOLLOWED` in `scene.ts`), and it waits for the end of the gesture. */
  shadeless?: boolean
  /** Inside a view that sets layers otherwise than the plan (`viewLayers`): what a group holds is shown as the view sets them. */
  layers?: Readonly<Record<string, boolean>>
  /** Drawing what a plan view shows: a plan view there (in a group of the plan) draws nothing, so that none shows itself again. */
  inPlanView?: boolean
}

/** What a text says once its fields are filled in for where it is being drawn. */
const said = (text: string, parent: string | null, ctx: KindContext) => fillFields(text, ctx.doc, ctx.sheet ? ctx.sheet.page : parent, ctx.sheet, ctx.tagged)

/** How one node type draws itself and responds to direct manipulation. */
export interface NodeKind<N> {
  primitives(node: N, ctx: KindContext): Primitive[]
  /** Patch that translates the node by `d`. */
  move(node: N, d: Vec2): Record<string, unknown>
  /**
   * Points the user can drag to reshape the node. A parametric object's depend on its kind, found in
   * `registry`; a link's on where its ends are, found in `doc`.
   */
  handles?(node: N, registry?: Registry, doc?: Document): Vec2[]
  /** Patch that puts handle `index` at `p`. */
  moveHandle?(node: N, index: number, p: Vec2, registry?: Registry, doc?: Document): Record<string, unknown>
  /** Points other geometry snaps to. Defaults to the vertices of the node's paths. */
  snapPoints?(node: N): Vec2[]
  /**
   * The lines other geometry snaps onto: their middles, where they cross, the foot of a
   * perpendicular, the nearest point. Given the paths the node draws, which are what is used when
   * a kind does not say.
   */
  snapLines?(node: N, drawn: Vec2[][]): Vec2[][]
  /**
   * The circles, ellipses and arcs other geometry snaps onto, worked out on the curve itself
   * (`round.ts`). When a kind does not say, the ellipses it draws, unless it says what its lines
   * are (`snapLines`), which then are all there is to snap onto.
   */
  snapRounds?(node: N): Round[]
  /**
   * The centre of a shape, snapped to as such (as a CAD program's centre and geometric centre):
   * of a circle or an arc, a rectangle, a closed polygon or curve. Null or absent where a node has
   * none worth pointing at.
   */
  centre?(node: N): Vec2 | null
  /**
   * The patch that turns, mirrors and scales the node as `t` says, keeping what the node means:
   * a wall's thickness and a text's size scale with it, a parametric object has its lengths scaled
   * rather than being stretched, text and pictures go to their mirrored place but stay readable, a
   * paper stays upright. Null for what is never transformed (a page, a component). `transformOps`
   * moves the node's modifiers, and goes through what a group holds.
   */
  transform(node: N, t: Placing, registry: Registry): Record<string, unknown> | null
  /**
   * The patch that lays the node parallel to itself, `distance` away (the Offset tool, `offset.ts`);
   * null when it has no such copy at that distance. Which side a sign means is the kind's, and the
   * same as in `beside`. A type without one is not offset.
   */
  parallel?(node: N, distance: number): Record<string, unknown> | null
  /** How far `p` is from the node, signed as `parallel` takes a distance. */
  beside?(node: N, p: Vec2): number
  /**
   * What it draws is to work with, in the editor, and never printed nor exported: the eye of a
   * viewpoint, the line an elevation is taken from (ARCHITECTURE §10, "Views").
   */
  screenOnly?: boolean
}

const moveXY = (node: { x: number; y: number }, d: Vec2) => ({ x: node.x + d.x, y: node.y + d.y })
const moveAB = (node: { a: Vec2; b: Vec2 }, d: Vec2) => ({ a: add(node.a, d), b: add(node.b, d) })
const handlesAB = (node: { a: Vec2; b: Vec2 }) => [node.a, node.b]
const moveHandleAB = (_: unknown, index: number, p: Vec2) => (index === 0 ? { a: p } : { b: p })

/** The four corners of a rectangle, turned with it, from its top-left corner round. */
export function rectCorners(node: NodeOf<'rect'>): Vec2[] {
  const local = [
    { x: 0, y: 0 },
    { x: node.width, y: 0 },
    { x: node.width, y: node.height },
    { x: 0, y: node.height },
  ]
  return local.map((p) => add(rotate(p, node.rotation ?? 0), node))
}

/** A box with a top-left corner and a turn (a rectangle, a picture) transformed: it cannot itself be mirrored, so it goes to its mirrored place. */
const transformBox = (node: { x: number; y: number; width: number; height: number; rotation?: number }, t: Placing) => ({
  ...t.box(node, node.width),
  width: t.length(node.width),
  height: t.length(node.height),
  rotation: t.angle(node.rotation),
})
const transformAB = (node: { a: Vec2; b: Vec2 }, t: Placing) => ({ a: t.point(node.a), b: t.point(node.b) })
/** An end marker's size, scaled when the node gives one. */
const markerSize = (node: { markerSize?: number }, t: Placing) => (node.markerSize === undefined ? {} : { markerSize: t.length(node.markerSize) })

const boxCorners = (node: { x: number; y: number; width: number; height: number }): Vec2[] => [
  { x: node.x, y: node.y },
  { x: node.x + node.width, y: node.y },
  { x: node.x + node.width, y: node.y + node.height },
  { x: node.x, y: node.y + node.height },
]

/** What a parametric object draws in its own coordinates, from its parameters, before it is placed. */
export function parametricPrimitives(node: NodeOf<'parametric'>, ctx: KindContext): Primitive[] {
  const kind = ctx.registry.parametric.get(node.kind)
  if (!kind) return placeholder(node.kind)
  try {
    const host = kind.opening ? hostWall(ctx.doc, node, ctx.registry) : null
    // What is set in a roof is drawn as the slope it is in has it (a roof window's length, along the slope, shorter on the plan).
    const env = host ? { wallThickness: host.thickness } : kind.roof ? roofEnvOf(ctx.doc, node, ctx.registry) : {}
    const built = kind.build(ctx.registry.resolveProps(kind, node.props), env)
    // A door or a window in a curved wall follows its curve.
    return host ? bentOpening(built, node, ctx.registry, host) : built
  } catch {
    // A faulty extension must not take the whole drawing down with it.
    return placeholder(node.kind)
  }
}

/**
 * How a component, or a parametric object of a kind and parameters (those it starts with when not
 * given), is drawn on its own, from its origin: its symbol, as a legend shows it. Placed nowhere, a
 * door stands in no wall.
 */
function symbolPrimitives(object: { kind: 'component' | 'parametric'; id: string; props?: Record<string, unknown> }, ctx: KindContext): Primitive[] {
  if (ctx.depth >= MAX_INSTANCE_DEPTH) return []
  const base = { id: '', parent: '', order: 'a0', x: 0, y: 0 }
  const node = object.kind === 'component' ? { ...base, type: 'instance', component: object.id } : { ...base, type: 'parametric', kind: object.id, props: object.props ?? {} }
  return nodePrimitives(node as Node, { ...ctx, depth: ctx.depth + 1 })
}

/** The digits raised, by value, as DIN 1356-1 writes the millimetres. */
const RAISED = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹']

/**
 * A length in mm as German plans write it (DIN 1356-1): in metres with two decimals from 1 m,
 * in whole centimetres below, the millimetres left over raised after them when there are any:
 * 2,01⁵ for 2015 mm, 1,00 for a metre, 36⁵ for 365 mm, 24 for 240 mm. `decimal` is the mark
 * between metres and centimetres.
 */
export function dinLength(mm: number, decimal = ','): string {
  const whole = Math.round(Math.abs(mm))
  const sign = mm < 0 && whole > 0 ? '-' : ''
  const raised = whole % 10 === 0 ? '' : RAISED[whole % 10]
  const cm = Math.floor(whole / 10)
  const value = cm >= 100 ? `${Math.floor(cm / 100)}${decimal}${String(cm % 100).padStart(2, '0')}` : String(cm)
  return `${sign}${value}${raised}`
}

/** The text a dimension shows for a measured length in mm, with its own decimal mark or else the drawing's (`drawing`). */
export function dimensionLabel(node: Pick<NodeOf<'dimension'>, 'text' | 'unit' | 'decimals' | 'showUnit' | 'fraction' | 'decimal'>, length: number, drawing: DrawingSettings = {}): string {
  if (node.text) return node.text
  const unit = node.unit ?? 'mm'
  // Feet and inches say their own units with their marks.
  if (unit === 'ft-in') return formatFeetInches(length, node.fraction ?? 16)
  if (unit === 'din') return dinLength(length, node.decimal ?? drawing.decimal ?? ',')
  const value = (length / { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 }[unit]).toFixed(node.decimals ?? { mm: 0, cm: 1, m: 2, in: 1, ft: 2 }[unit]).replace('.', node.decimal ?? drawing.decimal ?? '.')
  return node.showUnit ? `${value} ${unit}` : value
}

/**
 * The floor area a room writes under its name, from its area in mm²: in m², or in ft² in an
 * imperial drawing, with the drawing's decimal mark (`drawing`), unless the room says otherwise.
 */
export function roomArea(node: Pick<NodeOf<'room'>, 'system' | 'decimal'>, area: number, drawing: DrawingSettings = {}): string {
  const [value, unit] = (node.system ?? drawing.system) === 'imperial' ? [area / (304.8 * 304.8), 'ft²'] : [area / 1e6, 'm²']
  return `${value.toFixed(2).replace('.', node.decimal ?? drawing.decimal ?? '.')} ${unit}`
}

/** How far it is round a room's floor, from its perimeter in mm, as `roomArea` writes its area: in m, or in ft. */
/** A height above the floor as the plan writes it: in metres, or in inches for a drawing in feet. */
export function heightText(z: number, drawing: DrawingSettings = {}): string {
  return drawing.system === 'imperial' ? `h ${Math.round(z / 25.4)}"` : `h ${(z / 1000).toFixed(2).replace('.', drawing.decimal ?? '.')}`
}

/** How tall the height written beside an object fixed on a wall is, in mm. */
const HEIGHT_LABEL = 110

/**
 * What an object writes beside itself on the plan when it says so: its height above the floor when
 * it is fixed on a wall (`showHeight`), as electrical plans do, and the circuit it is on
 * (`showCircuit`, "C3"), a line further out. Just past what it draws, on the side it stands out to
 * (under it for what is not on a wall), upright whichever way the object is turned. `own` is what
 * it draws, in its own coordinates.
 */
function heightLabel(node: NodeOf<'parametric'>, own: Primitive[], ctx: KindContext): Primitive[] {
  const mount = node.showHeight || node.showCircuit ? mountOf(node, ctx.registry) : null
  const z = node.showHeight && mount?.on === 'wall' ? heightAboveFloor(node, ctx.registry) : null
  const circuit = node.showCircuit ? circuitOf(ctx.doc, node) : null
  const number = circuit ? circuitNumber(ctx.doc, circuit.id) : null
  const lines = [...(z === null ? [] : [heightText(z, ctx.doc.settings)]), ...(number === null ? [] : [`C${number}`])]
  if (lines.length === 0) return []
  const box = own.map(primitiveBounds).reduce<Bounds | null>((all, one) => unionBounds(all, one), null)
  const up = mount?.on === 'wall' && mount.out === 'up'
  return lines.map((text, i): Primitive => {
    const out = HEIGHT_LABEL * (0.9 + i * 1.25)
    const local = { x: box ? (box.minX + box.maxX) / 2 : 0, y: up ? (box?.minY ?? 0) - out : (box?.maxY ?? 0) + out }
    const at = applyTransform(local, node)
    return { kind: 'text', x: at.x, y: at.y + HEIGHT_LABEL * 0.35, text, size: HEIGHT_LABEL, align: 'center' }
  })
}

/** How tall what an object writes beside itself is (`caption`), in mm. */
export const CAPTION_SIZE = 120

/** Where what an object writes beside itself is, on the plan, or null when its kind writes nothing. */
function captionAt(node: NodeOf<'parametric'>, registry: Registry | undefined): Vec2 | null {
  const kind = registry?.parametric.get(node.kind)
  if (!kind?.caption) return null
  try {
    return applyTransform(kind.caption.at(registry!.resolveProps(kind, node.props)), node)
  } catch {
    return null
  }
}

/**
 * The number the next object of a kind that writes beside itself (`caption`) is given as its name:
 * one more than the highest such number in the drawing, the objects of all those kinds counted
 * together (DD 1, WD 2, BS 3…), so that each is found by its number in their table.
 */
export function nextCaptionNumber(doc: Document, registry: Registry): string {
  let highest = 0
  for (const node of Object.values(doc.nodes)) {
    if (node.type !== 'parametric' || !registry.parametric.get(node.kind)?.caption) continue
    const n = /^\d+$/.test(node.name?.trim() ?? '') ? Number(node.name!.trim()) : 0
    if (n > highest && n < 1e9) highest = n
  }
  return String(highest + 1)
}

/**
 * What an object writes beside itself (`caption`): its lines one under the other, centred on the
 * place its kind gives, upright however the object is turned, at a size that reads at 1:50 and 1:100.
 */
function captionOf(node: NodeOf<'parametric'>, ctx: KindContext): Primitive[] {
  const kind = ctx.registry.parametric.get(node.kind)
  const at = captionAt(node, ctx.registry)
  if (!kind?.caption || !at) return []
  let lines: string[]
  try {
    lines = kind.caption.text(ctx.registry.resolveProps(kind, node.props), node.name?.trim() ?? '', ctx.doc.settings ?? {}).filter((line) => line.length > 0)
  } catch {
    return []
  }
  return lines.map((text, i): Primitive => ({ kind: 'text', x: at.x, y: at.y + i * CAPTION_SIZE * 1.25, text, size: CAPTION_SIZE, align: 'center' }))
}

export function roomPerimeter(node: Pick<NodeOf<'room'>, 'system' | 'decimal'>, perimeter: number, drawing: DrawingSettings = {}): string {
  const [value, unit] = (node.system ?? drawing.system) === 'imperial' ? [perimeter / 304.8, 'ft'] : [perimeter / 1000, 'm']
  return `${value.toFixed(2).replace('.', node.decimal ?? drawing.decimal ?? '.')} ${unit}`
}

/**
 * How long and how wide a room's floor is, as `roomArea` writes its area: the sides of the smallest
 * rectangle round it, turned the way one of its sides runs (a room drawn at an angle is measured
 * along its walls), the side nearer level on the page first: "3.60 × 4.20 m", or in ft.
 */
export function roomSize(node: Pick<NodeOf<'room'>, 'system' | 'decimal'>, outline: Vec2[], drawing: DrawingSettings = {}): string {
  let best: { across: number; down: number; area: number } | null = null
  for (let i = 0; i < outline.length; i++) {
    const [p, q] = [outline[i], outline[(i + 1) % outline.length]]
    if (Math.hypot(q.x - p.x, q.y - p.y) < 1) continue
    // Each way a side runs, turned to within a quarter of level: the box along it and across it.
    const angle = ((Math.atan2(q.y - p.y, q.x - p.x) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2)
    const [ux, uy] = [Math.cos(angle), Math.sin(angle)]
    const us = outline.map((r) => r.x * ux + r.y * uy)
    const vs = outline.map((r) => -r.x * uy + r.y * ux)
    const [u, v] = [Math.max(...us) - Math.min(...us), Math.max(...vs) - Math.min(...vs)]
    const level = angle <= Math.PI / 4
    if (!best || u * v < best.area - 1e-6) best = { across: level ? u : v, down: level ? v : u, area: u * v }
  }
  const [scale, unit] = (node.system ?? drawing.system) === 'imperial' ? [304.8, 'ft'] : [1000, 'm']
  const written = (mm: number) => (mm / scale).toFixed(2).replace('.', node.decimal ?? drawing.decimal ?? '.')
  return best ? `${written(best.across)} × ${written(best.down)} ${unit}` : ''
}

/** The symbol at one end of a dimension line. `out` points along the line, away from its middle. */
function dimensionMarker(type: NodeOf<'dimension'>['startMarker'], at: Vec2, out: Vec2, along: Vec2, size: number, style: object): Primitive[] {
  const back = sub(at, scale(out, size))
  const wing = scale(perp(out), size * 0.3)
  switch (type ?? 'tick') {
    case 'tick': {
      const half = scale(rotate(along, -45), size / 2)
      return [{ kind: 'path', points: [sub(at, half), add(at, half)], ...style }]
    }
    case 'arrow':
      return [{ kind: 'path', closed: true, fill: 'stroke', points: [at, add(back, wing), sub(back, wing)], ...style }]
    case 'open-arrow':
      return [{ kind: 'path', points: [add(back, wing), at, sub(back, wing)], ...style }]
    case 'dot':
      return [{ kind: 'ellipse', cx: at.x, cy: at.y, rx: size / 4, ry: size / 4, fill: 'stroke', ...style }]
    case 'none':
      return []
  }
}

/** What a title block can show, in the order it is listed for the user. */
export const TITLE_FIELDS = ['project', 'client', 'address', 'sheet', 'page', 'author', 'scale', 'format', 'date', 'number', 'revisions'] as const
export type TitleField = (typeof TITLE_FIELDS)[number]

/**
 * What the strip down the right edge calls each entry when the drawing's settings give no `labels`.
 * The editor writes them in the user's language when the strip is chosen, as it does a table's words.
 */
export const TITLE_CAPTIONS: Record<TitleField, string> = {
  project: 'Project',
  client: 'Client',
  address: 'Address',
  sheet: 'Sheet title',
  page: 'Page',
  author: 'Drawn by',
  scale: 'Scale',
  format: 'Format',
  date: 'Date',
  number: 'Sheet no.',
  revisions: 'Revisions',
}

/** The entries a sheet leaves out when it does not say: the page's name usually repeats the sheet's. */
const TITLE_HIDDEN: TitleField[] = ['page']

/** The entries of its title block a paper leaves out. */
export const titleBlockHidden = (node: NodeOf<'paper'>): TitleField[] => (node.titleBlock?.hide as TitleField[] | undefined) ?? TITLE_HIDDEN

/**
 * What each entry of a paper's title block reads, hidden or not, with fields such as {date}
 * filled in. Most come from elsewhere than the paper: the drawing's information, shared by all
 * its sheets, the names of the paper and of its page, its scale and format. An empty text means
 * the entry has nothing to say and takes no room in the block.
 */
export function titleBlockValues(node: NodeOf<'paper'>, doc: Document): Record<TitleField, string> {
  const fill = (text: string | undefined) => fillFields(text ?? '', doc, node.parent).trim()
  const block = node.titleBlock ?? {}
  const s = node.scale ?? DEFAULT_PAPER_SCALE
  let page: Node | undefined = node.parent ? doc.nodes[node.parent] : undefined
  while (page && page.type !== 'page' && page.parent) page = doc.nodes[page.parent]
  return {
    project: fill(block.project || doc.info?.project || doc.name),
    client: fill(doc.info?.client),
    address: fill(doc.info?.address),
    sheet: (node.name ?? '').trim(),
    page: page?.type === 'page' ? (page.name ?? '').trim() : '',
    author: fill(block.author || doc.info?.author),
    scale: `1:${s}`,
    format: paperFormat(node)?.name ?? `${Math.round(node.width / s)} × ${Math.round(node.height / s)}`,
    date: fill(block.date),
    number: fill(block.number),
    revisions: fill(block.revisions),
  }
}

/**
 * The border and title block of a paper that asks for one. Sizes are those of the printed sheet
 * (a 10 mm margin, a block 100 mm wide), multiplied by the paper's scale to stand on the drawing.
 * The block is built from the entries that are shown and have something to say, so it is only as
 * tall as it needs to be: a heading of the project, client and address, a line with the names of
 * the sheet and its page and the author, and a row of cells for scale, format, date and number.
 * It has no captions, only values, so it reads the same in any language. A drawing with a title
 * block of its own in use has that one in its place (`ownTitleBlock`).
 */
function titleBlock(node: NodeOf<'paper'>, ctx: KindContext): Primitive[] {
  const { doc } = ctx
  const s = node.scale ?? DEFAULT_PAPER_SCALE
  const own = ownTitleBlockOf(doc)
  // A sheet too small to hold it goes without; the drawing's own has a size of its own, and needs only room for the border.
  const [least, lowest] = own?.titleBlock ? [30, 30] : [130, 60]
  if (!node.titleBlock || node.width < least * s || node.height < lowest * s) return []
  const values = titleBlockValues(node, doc)
  const hidden = new Set<string>(titleBlockHidden(node))
  const shown = (field: TitleField) => (hidden.has(field) ? '' : values[field])

  const ink = { stroke: '#1f1f1f', own: true }
  const margin = 10 * s
  const width = 100 * s
  const right = node.x + node.width - margin
  const bottom = node.y + node.height - margin
  const left = right - width
  const line = (x1: number, y1: number, x2: number, y2: number): Primitive => ({ kind: 'path', points: [{ x: x1, y: y1 }, { x: x2, y: y2 }], ...ink, strokeWidth: 0.6 })
  // A text too long for its place is set smaller, down to what still reads, rather than run out of the block.
  const words = (text: string, x: number, y: number, size: number, room: number, look: { align?: 'left' | 'right'; bold?: boolean } = {}): Primitive => {
    const fitted = Math.max(size * 0.5, Math.min(size, room / Math.max(1, text.length * 0.56)))
    return { kind: 'text', x, y, text, size: fitted * s, ...look, ...ink }
  }

  // The heading: the project in large letters, then the client and each line of the address.
  const heading = [shown('project'), shown('client'), ...shown('address').split('\n').map((part) => part.trim())].filter(Boolean)
  const large = shown('project') !== ''
  const headingHeight = heading.length === 0 ? 0 : (large ? 12 : 8) + (heading.length - 1) * 5
  // The names: the sheet and its page on the left (once, when they are the same), the author on the right.
  const names = [...new Set([shown('sheet'), shown('page')].filter(Boolean))].join(' · ')
  const author = shown('author')
  const namesHeight = names || author ? 9 : 0
  // The cells: each as wide as what it usually holds, sharing the row among those that are there.
  const cells = (
    [
      ['scale', 22],
      ['format', 20],
      ['date', 32],
      ['number', 26],
    ] as [TitleField, number][]
  ).filter(([field]) => shown(field) !== '')
  const cellsHeight = cells.length > 0 ? 9 : 0

  const frame: Primitive = { kind: 'path', closed: true, ...ink, strokeWidth: 1.2, points: boxCorners({ x: node.x + margin, y: node.y + margin, width: node.width - 2 * margin, height: node.height - 2 * margin }) }
  if (own?.titleBlock) return [frame, ...ownTitleBlock(node, own, ctx)]
  if (doc.settings?.titleBlock?.layout === 'strip') return [frame, ...titleStrip(node, shown, doc.settings.titleBlock.labels ?? {}, { ink, line, words })]
  const height = (headingHeight + namesHeight + cellsHeight) * s
  if (height === 0) return [frame]
  const top = bottom - height
  const out: Primitive[] = [frame, { kind: 'path', closed: true, ...ink, strokeWidth: 1.2, points: boxCorners({ x: left, y: top, width, height }) }]
  const pad = 3 * s

  let y = top
  heading.forEach((text, i) => {
    const first = i === 0
    const baseline = first ? (large ? 8.5 : 5.5) : (large ? 12 : 8) + (i - 1) * 5 + 3
    out.push(words(text, left + pad, y + baseline * s, first && large ? 5 : 3, 94, { bold: first && large }))
  })
  y += headingHeight * s
  if (namesHeight) {
    if (y > top) out.push(line(left, y, right, y))
    // The author takes what it needs, up to half the line; the names have the rest.
    const authorRoom = author ? Math.min(47, author.length * 3 * 0.56 + 2) : 0
    if (names) out.push(words(names, left + pad, y + 6 * s, 3.5, 94 - authorRoom))
    if (author) out.push(words(author, right - pad, y + 6 * s, 3, authorRoom, { align: 'right' }))
    y += namesHeight * s
  }
  if (cellsHeight) {
    if (y > top) out.push(line(left, y, right, y))
    const total = cells.reduce((sum, [, weight]) => sum + weight, 0)
    let x = left
    cells.forEach(([field, weight], i) => {
      const cell = (weight / total) * width
      if (i > 0) out.push(line(x, y, x, bottom))
      out.push(words(shown(field), x + pad, y + 6 * s, 3.5, cell / s - 6))
      x += cell
    })
  }
  return out
}

/** What the drawing's own title block holds, as drawn: in millimetres of paper, where it was drawn. */
const ownTitlePrims = (component: NodeOf<'component'>, ctx: KindContext): Primitive[] =>
  childrenOf(ctx.doc, component.id)
    .filter((child) => child.type !== 'paper' && isVisible(ctx.doc, child))
    .flatMap((child) => nodePrimitives(child, ctx))

/** How far a title block reaches: by its lines and pictures, not its texts, whose length changes from sheet to sheet. */
function titleReach(prims: Primitive[]): Bounds | null {
  const drawn = prims.filter((prim) => prim.kind !== 'text')
  return (drawn.length > 0 ? drawn : prims).map(primitiveBounds).reduce<Bounds | null>(unionBounds, null)
}

/** The size of the drawing's own title block, in millimetres of paper; null when it has none, or one with nothing in it. */
export function ownTitleBlockSize(doc: Document, registry: Registry): { width: number; height: number } | null {
  const own = ownTitleBlockOf(doc)
  const reach = own && titleReach(ownTitlePrims(own, { doc, registry, depth: 1 }))
  return reach ? { width: reach.maxX - reach.minX, height: reach.maxY - reach.minY } : null
}

/** Whether a title block of this size, in millimetres of paper, fits inside the border of a paper; within a hundredth of a millimetre, so that one as wide as the border does. */
export function titleBlockFits(node: NodeOf<'paper'>, size: { width: number; height: number }): boolean {
  const scale = node.scale ?? DEFAULT_PAPER_SCALE
  return size.width <= node.width / scale - 20 + 0.01 && size.height <= node.height / scale - 20 + 0.01
}

/**
 * The drawing's own title block as this paper shows it: what the component holds, multiplied by the
 * paper's scale, its bottom right corner in that of the border, its fields filled in for this
 * sheet. A sheet too small to hold it inside its border goes without.
 */
function ownTitleBlock(node: NodeOf<'paper'>, component: NodeOf<'component'>, ctx: KindContext): Primitive[] {
  // A sheet lying inside that component would draw itself.
  if (ctx.depth >= MAX_INSTANCE_DEPTH || rootOf(ctx.doc, node.parent)?.id === component.id) return []
  const scale = node.scale ?? DEFAULT_PAPER_SCALE
  const prims = ownTitlePrims(component, { ...ctx, depth: ctx.depth + 1, sheet: { ...paperSheet(node), page: node.parent, block: titleBlockValues(node, ctx.doc) } })
  const reach = titleReach(prims)
  if (!reach || !titleBlockFits(node, { width: reach.maxX - reach.minX, height: reach.maxY - reach.minY })) return []
  const at = { x: node.x + node.width - (10 + reach.maxX) * scale, y: node.y + node.height - (10 + reach.maxY) * scale, scale }
  return prims.map((prim) => transformPrimitive(prim, at))
}

/** At most this many revisions are listed in a strip, from the first; the others are not drawn. */
const MAX_REVISIONS = 20

/**
 * The title block as a column down the right edge of the sheet, inside its border, as US sheets
 * have it: each entry is a cell with its caption over what it says, those of the project at the
 * top with the revisions under them, the sheet title, its scale and the sheet number at the
 * bottom, the number in large letters. The space between is left free, for a stamp or notes.
 * Captions are the drawing's `labels`, else English ones; one left empty is not drawn. Sizes are in
 * mm of the printed sheet.
 */
function titleStrip(
  node: NodeOf<'paper'>,
  shown: (field: TitleField) => string,
  labels: Record<string, string>,
  draw: { ink: { stroke: string; own: boolean }; line: (x1: number, y1: number, x2: number, y2: number) => Primitive; words: (text: string, x: number, y: number, size: number, room: number, look?: { bold?: boolean }) => Primitive },
): Primitive[] {
  const s = node.scale ?? DEFAULT_PAPER_SCALE
  const [width, margin, pad] = [70, 10, 3]
  const room = width - 2 * pad
  const left = node.x + node.width - (margin + width) * s
  const [top, bottom] = [node.y + margin * s, node.y + node.height - margin * s]
  // A caption, unless it was left empty.
  const caption = (field: TitleField, y: number): Primitive[] => {
    const text = (labels[field] ?? TITLE_CAPTIONS[field]).trim()
    return text ? [draw.words(text, left + pad * s, y + 3.5 * s, 2, room)] : []
  }

  // A cell: its caption, then each line of what it says; empty, it takes no room.
  type Cell = { height: number; draw: (y: number) => Primitive[] }
  const cell = (field: TitleField, size = 3, bold = false): Cell[] => {
    const lines = shown(field).split('\n').map((part) => part.trim()).filter(Boolean)
    if (lines.length === 0) return []
    const step = size * 1.5
    return [
      {
        height: 7 + size + (lines.length - 1) * step,
        draw: (y) => [...caption(field, y), ...lines.map((text, i) => draw.words(text, left + pad * s, y + (4.5 + size + i * step) * s, size, room, { bold }))],
      },
    ]
  }
  // The revisions: a row each, its mark, date and description in columns 8, 18 and 44 mm wide.
  const revisions = (rows: string[]): Cell[] => {
    if (rows.length === 0) return []
    const starts = [0, 8, 26, width]
    const row = (text: string, rowTop: number): Primitive[] => {
      const parts = text.split('|').map((part) => part.trim())
      // A line with no '|' is all description.
      const cells = parts.length === 1 ? ['', '', parts[0]] : [parts[0], parts[1], parts.slice(2).join(' | ')]
      const out = [draw.line(left, rowTop, left + width * s, rowTop), draw.line(left + 8 * s, rowTop, left + 8 * s, rowTop + 5 * s), draw.line(left + 26 * s, rowTop, left + 26 * s, rowTop + 5 * s)]
      cells.forEach((words, i) => words && out.push(draw.words(words, left + (starts[i] + 1.5) * s, rowTop + 3.7 * s, 2.5, starts[i + 1] - starts[i] - 3)))
      return out
    }
    return [{ height: 5 + rows.length * 5, draw: (y) => [...caption('revisions', y), ...rows.flatMap((text, i) => row(text, y + (5 + i * 5) * s))] }]
  }

  const below = [...cell('sheet', 4, true), ...cell('page'), ...cell('scale'), ...cell('format'), ...cell('number', 9, true)]
  const head = [...cell('project', 4.5, true), ...cell('client'), ...cell('address')]
  const signed = [...cell('author'), ...cell('date')]
  const sum = (cells: Cell[]) => cells.reduce((total, one) => total + one.height, 0)
  // A sheet too short for the other entries goes without the strip; the revisions take what room is left, up to MAX_REVISIONS.
  const free = (bottom - top) / s - sum(head) - sum(signed) - sum(below)
  if (free < 0) return []
  const listed = shown('revisions').split('\n').map((row) => row.trim()).filter(Boolean)
  const above = [...head, ...revisions(listed.slice(0, Math.max(0, Math.min(MAX_REVISIONS, Math.floor((free - 5) / 5))))), ...signed]
  if (above.length + below.length === 0) return []

  const out: Primitive[] = [{ kind: 'path', closed: true, ...draw.ink, strokeWidth: 1.2, points: boxCorners({ x: left, y: top, width: width * s, height: bottom - top }) }]
  let y = top
  above.forEach((one, i) => {
    if (i > 0) out.push(draw.line(left, y, left + width * s, y))
    out.push(...one.draw(y))
    y += one.height * s
  })
  if (above.length > 0) out.push(draw.line(left, y, left + width * s, y))
  y = bottom - sum(below) * s
  for (const one of below) {
    out.push(draw.line(left, y, left + width * s, y), ...one.draw(y))
    y += one.height * s
  }
  return out
}

/**
 * What the drawing puts on every sheet, as this paper shows it. It was drawn in millimetres of
 * real paper on a sheet of a given size, so it is multiplied by the paper's scale to stand on the
 * drawing: it keeps its printed size wherever the paper lies and whatever its scale. On a sheet
 * of another size each thing keeps its distance from the corner it was nearest to, so what was in
 * the bottom right corner still is. Text fields are filled in for this sheet.
 */
function sheetContent(node: NodeOf<'paper'>, ctx: KindContext): Primitive[] {
  const component = node.plain ? undefined : sheetContentOf(ctx.doc)
  // A sheet lying inside that component would draw itself.
  if (!component?.sheet || ctx.depth >= MAX_INSTANCE_DEPTH || rootOf(ctx.doc, node.parent)?.id === component.id) return []
  const scale = node.scale ?? DEFAULT_PAPER_SCALE
  const inner: KindContext = { ...ctx, depth: ctx.depth + 1, sheet: { ...paperSheet(node), page: node.parent } }
  const [wider, taller] = [node.width / scale - component.sheet.width, node.height / scale - component.sheet.height]
  const [midX, midY] = [component.sheet.width / 2, component.sheet.height / 2]
  return childrenOf(ctx.doc, component.id)
    .filter((child) => child.type !== 'paper' && isVisible(ctx.doc, child))
    .flatMap((child) => {
      const prims = nodePrimitives(child, inner)
      const reach = prims.map(primitiveBounds).reduce<Bounds | null>(unionBounds, null)
      if (!reach) return []
      const [right, low] = [(reach.minX + reach.maxX) / 2 > midX, (reach.minY + reach.maxY) / 2 > midY]
      return prims.map((prim) => transformPrimitive(prim, { x: node.x + (right ? wider * scale : 0), y: node.y + (low ? taller * scale : 0), scale }))
    })
}

/** Text size of an annotation that does not give one, and how much its leader curves by default. */
export const ANNOTATION_TEXT_SIZE = 200
export const ANNOTATION_BEND = 0.2

/** The length of the symbols at the ends of a line that does not give one, in mm. */
export const LINE_MARKER_SIZE = 150

/** The symbols at the two ends of a line through `points`, each pointing the way the line arrives there. */
function endMarkers(points: Vec2[], node: { startMarker?: NodeOf<'dimension'>['startMarker']; endMarker?: NodeOf<'dimension'>['endMarker']; markerSize?: number }): Primitive[] {
  if (points.length < 2 || (!node.startMarker && !node.endMarker)) return []
  const size = node.markerSize ?? LINE_MARKER_SIZE
  const atStart = norm(sub(points[0], points[1]))
  const atEnd = norm(sub(points[points.length - 1], points[points.length - 2]))
  return [...dimensionMarker(node.startMarker ?? 'none', points[0], atStart, atStart, size, {}), ...dimensionMarker(node.endMarker ?? 'none', points[points.length - 1], atEnd, atEnd, size, {})]
}

/** A text as one primitive per line, each a line height below the one before, turned with the text. */
function textLines(text: string, at: Vec2, size: number, look: { rotation?: number; font?: string; align?: 'left' | 'center' | 'right'; bold?: boolean }): Primitive[] {
  return text.split('\n').flatMap((line, i): Primitive[] => {
    if (line === '') return []
    const down = rotate({ x: 0, y: i * size * 1.25 }, look.rotation ?? 0)
    return [{ kind: 'text', x: at.x + down.x, y: at.y + down.y, text: line, size, ...look }]
  })
}

/**
 * A text node: as `textLines` when nothing in it is set apart; otherwise each line as one
 * primitive of runs (`TextPrim.runs`), each line as far below the one before as its largest
 * letters and the deepest of the line above need. Fields are filled in run by run, so one
 * written across two styles stays as written.
 */
function textNodePrimitives(node: NodeOf<'text'>, ctx: KindContext): Primitive[] {
  const look = { rotation: node.rotation, font: node.font, align: node.align, bold: node.bold }
  if (!node.spans || node.spans.length === 0) return textLines(said(node.text, node.parent, ctx), node, node.size, look)
  const out: Primitive[] = []
  let y = 0
  let below = 0
  styledLines(node.text, node.spans).forEach((line, i) => {
    const tallest = line.length === 0 ? 1 : Math.max(...line.map((run) => run.style.scale ?? 1))
    if (i > 0) y += (below + tallest) * node.size
    below = tallest * 0.25
    const runs = line.flatMap((run): TextRun[] => {
      const text = said(run.text, node.parent, ctx)
      return text === '' ? [] : [{ ...run.style, text }]
    })
    if (runs.length === 0) return
    const down = rotate({ x: 0, y }, node.rotation ?? 0)
    out.push({ kind: 'text', x: node.x + down.x, y: node.y + down.y, text: runs.map((run) => run.text).join(''), size: node.size, ...look, runs })
  })
  return out
}

/** The angles an ellipse is an arc between, or null when it is whole. One angle given alone runs to or from the X axis. */
export function arcOf(node: { from?: number; to?: number }): { from: number; to: number } | null {
  return node.from === undefined && node.to === undefined ? null : { from: node.from ?? 0, to: node.to ?? 360 }
}

/**
 * The leader of an annotation as points from its tip to its text: a straight line, or a curve that
 * bows to one side by `bend` times its length, like a line drawn by hand.
 */
export function annotationCurve(node: { a: Vec2; b: Vec2; bend?: number; shape?: 'curve' | 'straight' | 'elbow' }): Vec2[] {
  const length = dist(node.a, node.b)
  const bend = node.bend ?? ANNOTATION_BEND
  if (node.shape === 'elbow') {
    // Level from the text, then square down or up to the tip; with nothing to turn, a straight line.
    const corner = { x: node.a.x, y: node.b.y }
    return dist(corner, node.a) < 1e-6 || dist(corner, node.b) < 1e-6 ? [node.a, node.b] : [node.a, corner, node.b]
  }
  if (length < 1e-6 || Math.abs(bend) < 1e-6 || node.shape === 'straight') return [node.a, node.b]
  const control = add(mid(node.a, node.b), scale(perp(norm(sub(node.b, node.a))), bend * length))
  return Array.from({ length: 21 }, (_, i) => {
    const t = i / 20
    const [p, q, r] = [(1 - t) ** 2, 2 * t * (1 - t), t ** 2]
    return { x: p * node.a.x + q * control.x + r * node.b.x, y: p * node.a.y + q * control.y + r * node.b.y }
  })
}

/** Where an annotation's text is anchored: just past `b`, on the side away from the tip. */
export function annotationText(node: { a: Vec2; b: Vec2; size?: number }): { x: number; y: number; size: number; right: boolean } {
  const size = node.size ?? ANNOTATION_TEXT_SIZE
  const right = node.b.x < node.a.x
  // Lowered so that the leader arrives at the middle of the line of text, not at its baseline.
  return { x: node.b.x + (right ? -1 : 1) * size * 0.3, y: node.b.y + size * 0.35, size, right }
}

function annotationPrimitives(node: NodeOf<'annotation'>, ctx: KindContext): Primitive[] {
  const curve = annotationCurve(node)
  const words = annotationText(node)
  const text = textLines(said(node.text, node.parent, ctx), words, words.size, { align: words.right ? 'right' : 'left', font: node.font })
  if (curve.length < 2 || dist(node.a, node.b) < 1e-6) return text
  const markerSize = node.markerSize ?? words.size * 0.75
  // Each end symbol points the way the leader is heading as it arrives there.
  const atTip = norm(sub(curve[0], curve[1]))
  const atText = norm(sub(curve[curve.length - 1], curve[curve.length - 2]))
  return [
    { kind: 'path', points: curve },
    ...dimensionMarker(node.startMarker ?? 'arrow', node.a, atTip, atTip, markerSize, {}),
    ...dimensionMarker(node.endMarker ?? 'none', node.b, atText, atText, markerSize, {}),
    ...text,
  ]
}

/** The diameter of a grid line's bubble when it does not give one, in mm. */
export const GRIDLINE_BUBBLE = 800

/**
 * Where the bubbles of a grid line are: past its ends, each touching the line. A bubble is a circle
 * of radius `r`, its label `r` tall; a label too wide for it stretches it level into a pill, whose
 * straight sides run `half` either side of its middle. Without the font's measures, a label is
 * taken to be 0.55 of its height wide per character, as elsewhere, with a margin of 0.35 r each side.
 */
export function gridlineBubbles(node: Pick<NodeOf<'gridline'>, 'a' | 'b' | 'bubbles' | 'size' | 'label'>): { centre: Vec2; r: number; half: number }[] {
  const r = (node.size ?? GRIDLINE_BUBBLE) / 2
  const half = Math.max(0, r * (node.label.length * 0.275 + 0.35 - 1))
  const along = dist(node.a, node.b) < 1e-6 ? { x: 0, y: 1 } : norm(sub(node.b, node.a))
  const which = node.bubbles ?? 'start'
  const ends = [
    ...(which === 'start' || which === 'both' ? [{ at: node.a, out: scale(along, -1) }] : []),
    ...(which === 'end' || which === 'both' ? [{ at: node.b, out: along }] : []),
  ]
  // The pill lies level whichever way the line runs, so it reaches further along a line that runs across it.
  return ends.map(({ at, out }) => ({ centre: add(at, scale(out, r + Math.abs(out.x) * half)), r, half }))
}

/** A grid line's bubble: a circle, or a level pill when its label is too wide for one. */
function gridlineBubble({ centre, r, half }: { centre: Vec2; r: number; half: number }, look: object): Primitive {
  if (half < 1e-6) return { kind: 'ellipse', cx: centre.x, cy: centre.y, rx: r, ry: r, ...look }
  const right = ellipseArc({ cx: centre.x + half, cy: centre.y, rx: r, ry: r, from: -90, to: 90 })
  const left = ellipseArc({ cx: centre.x - half, cy: centre.y, rx: r, ry: r, from: 90, to: 270 })
  return { kind: 'path', points: [...right, ...left], closed: true, ...look }
}

function gridlinePrimitives(node: NodeOf<'gridline'>): Primitive[] {
  // The node's style is the line. The bubbles and their label take its colour and weight but are never dashed.
  const look = { own: true, stroke: node.style?.stroke, strokeWidth: node.style?.strokeWidth }
  const line: Primitive[] = dist(node.a, node.b) < 1e-6 ? [] : [{ kind: 'path', points: [node.a, node.b] }]
  return [
    ...line,
    ...gridlineBubbles(node).flatMap(({ centre, r, half }): Primitive[] => [
      gridlineBubble({ centre, r, half }, look),
      // Upright whichever way the line runs, so that every label of a grid reads the same way.
      ...(node.label === '' ? [] : [{ kind: 'text' as const, x: centre.x, y: centre.y + r * 0.35, text: node.label, size: r, align: 'center' as const, font: node.font, own: true, stroke: node.style?.stroke }]),
    ]),
  ]
}

/**
 * The label of the grid line after one labelled `label`: the next letter (A, B … Z, AA), or the
 * next number (1, 2 … 10), keeping what comes before, so "A1" is followed by "A2". A label that
 * ends in neither is kept as it is.
 */
export function nextGridLabel(label: string): string {
  const number = /^(.*?)(\d+)$/.exec(label)
  if (number) {
    const next = String(Number(number[2]) + 1).padStart(number[2].length, '0')
    return number[1] + next
  }
  const letters = /^(.*?)([A-Z]+|[a-z]+)$/.exec(label)
  if (!letters) return label
  const first = letters[2] === letters[2].toUpperCase() ? 'A' : 'a'
  const chars = letters[2].split('')
  let i = chars.length - 1
  // Z rolls over to A and carries, as on a counter: Z is followed by AA, AZ by BA.
  while (i >= 0 && chars[i].toUpperCase() === 'Z') chars[i--] = first
  if (i < 0) chars.unshift(first)
  else chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1)
  return letters[1] + chars.join('')
}

/**
 * A dimension as it is drawn. `under`, when given, is a length written on the other side of the line
 * from the measured value, in the same unit: the height of the door or window it measures across
 * (`openingHeight`), 1,01 over 2,11.
 */
function dimensionPrimitives(node: NodeOf<'dimension'>, drawing?: DrawingSettings, under?: number): Primitive[] {
  const length = dist(node.a, node.b)
  if (length < 1e-6) return []
  const size = node.size ?? DIMENSION_TEXT_SIZE
  const dir = norm(sub(node.b, node.a))
  const n = perp(dir)
  const side = Math.sign(node.offset || 1)
  const a = add(node.a, scale(n, node.offset))
  const b = add(node.b, scale(n, node.offset))
  const middle = mid(a, b)

  // The node's style is the dimension line. Markers follow it but are never dashed; extension
  // lines and text follow it unless they have settings of their own.
  const line = node.style
  const markers = { own: true, stroke: line?.stroke, strokeWidth: line?.strokeWidth }
  const extension = {
    own: true,
    stroke: node.extension?.stroke ?? line?.stroke,
    strokeWidth: node.extension?.strokeWidth ?? line?.strokeWidth,
    dash: node.extension?.dash,
  }
  const gap = scale(n, side * (node.extensionGap ?? 0))
  const overshoot = scale(n, side * size * 0.4)

  const label = dimensionLabel(node, length, drawing)
  const textWidth = (text: string) => text.length * size * 0.55
  const width = textWidth(label)
  const position = node.textPosition ?? 'above'
  const horizontal = node.textRotation === 'horizontal'
  // Horizontal text is pushed off the line along the normal that points up the sheet (or left for a vertical line).
  const up = n.y > 0 || (n.y === 0 && n.x > 0) ? scale(n, -1) : n
  // Text along the line is turned to read from below. On a vertical line it reads from bottom to
  // top or from top to bottom, as the dimension says; one that leans a little reads the same way.
  let angle = 0
  if (!horizontal) {
    angle = ((((Math.atan2(dir.y, dir.x) * 180) / Math.PI) % 180) + 180) % 180
    if (Math.abs(angle - 90) <= VERTICAL_TEXT_TOLERANCE) {
      if (node.verticalText === 'up') angle -= 180
    } else if (angle > 90) angle -= 180
  }
  // Where the baseline of a text `wide` mm long goes, `at` the line.
  const textAt = (at: 'above' | 'center' | 'below', wide: number): Vec2 => {
    if (horizontal) {
      const away = at === 'center' ? 0 : (size * 0.3 + (Math.abs(up.x) * wide) / 2 + Math.abs(up.y) * size * 0.5) * (at === 'below' ? -1 : 1)
      const centre = add(middle, scale(up, away))
      return { x: centre.x, y: centre.y + size * 0.35 }
    }
    const lift = at === 'above' ? size * 0.3 : at === 'below' ? -size : -size * 0.35
    return add(middle, scale(rotate({ x: 0, y: -1 }, angle), lift))
  }
  const anchor = textAt(position, width)
  // How much of the dimension line the text covers on each side of the middle when it sits on it.
  const cover = horizontal ? (Math.abs(dir.x) * width) / 2 + Math.abs(dir.y) * size * 0.6 + size * 0.2 : width / 2 + size * 0.3
  // The height of what it measures goes on the other side of the line, or under the value written on it.
  const second = under === undefined ? undefined : dimensionLabel({ ...node, text: undefined }, under, drawing)
  const secondAt =
    second === undefined
      ? anchor
      : position !== 'center'
        ? textAt(position === 'above' ? 'below' : 'above', textWidth(second))
        : horizontal
          ? { x: anchor.x, y: anchor.y + size * 1.2 }
          : add(anchor, scale(rotate({ x: 0, y: -1 }, angle), -size * 1.2))
  const broken = position === 'center' && length > 2 * cover
  const lines: Vec2[][] = broken ? [[a, sub(middle, scale(dir, cover))], [add(middle, scale(dir, cover)), b]] : [[a, b]]
  const markerSize = node.markerSize ?? DIMENSION_MARKER_SIZE

  return [
    { kind: 'path', points: [add(node.a, gap), add(a, overshoot)], ...extension },
    { kind: 'path', points: [add(node.b, gap), add(b, overshoot)], ...extension },
    ...lines.map((points): Primitive => ({ kind: 'path', points })),
    ...dimensionMarker(node.startMarker, a, scale(dir, -1), dir, markerSize, markers),
    ...dimensionMarker(node.endMarker, b, dir, dir, markerSize, markers),
    {
      kind: 'text',
      x: anchor.x,
      y: anchor.y,
      text: label,
      size,
      rotation: angle,
      align: 'center',
      font: node.font,
      own: true,
      stroke: node.textColor ?? line?.stroke,
    },
    ...(second === undefined
      ? []
      : [{ kind: 'text' as const, x: secondAt.x, y: secondAt.y, text: second, size, rotation: angle, align: 'center' as const, font: node.font, own: true, stroke: node.textColor ?? line?.stroke }]),
  ]
}

/** How far a construction line is drawn past each of its two points, in mm: further than any drawing reaches. */
const ENDLESS = 1e6

/** Where a radius dimension's leader goes: its radius, the way out from the centre through its point, and where the leader ends. */
export function radialGeometry(node: NodeOf<'radialDimension'>): { radius: number; dir: Vec2; end: Vec2 } {
  const radius = dist(node.centre, node.at)
  const dir = radius > 1e-6 ? norm(sub(node.at, node.centre)) : { x: 1, y: 0 }
  const leader = node.leader ?? 2 * (node.size ?? DIMENSION_TEXT_SIZE)
  return { radius, dir, end: add(node.at, scale(dir, leader)) }
}

/**
 * A radius dimension: its symbol on the arc (an arrow unless it says otherwise), its leader on to
 * the text, then a short level stretch under the text, which writes R and the radius.
 */
function radialPrimitives(node: NodeOf<'radialDimension'>, drawing?: DrawingSettings): Primitive[] {
  const { radius, dir, end } = radialGeometry(node)
  if (radius < 1e-6) return []
  const size = node.size ?? DIMENSION_TEXT_SIZE
  const line = node.style
  const markers = { own: true, stroke: line?.stroke, strokeWidth: line?.strokeWidth }
  const label = node.text || `R${dimensionLabel({ ...node, text: undefined }, radius, drawing)}`
  const width = label.length * size * 0.55 + size * 0.4
  const side = (dist(end, node.at) > 1e-6 ? end.x - node.at.x : dir.x) >= 0 ? 1 : -1
  const shoulder = { x: end.x + side * width, y: end.y }
  // The symbol points at the arc from the side the leader comes from.
  const toward = dist(end, node.at) > 1e-6 ? norm(sub(node.at, end)) : scale(dir, -1)
  return [
    { kind: 'path', points: [node.at, end, shoulder] },
    ...dimensionMarker(node.startMarker ?? 'arrow', node.at, toward, toward, node.markerSize ?? DIMENSION_MARKER_SIZE, markers),
    { kind: 'text', x: (end.x + shoulder.x) / 2, y: end.y - size * 0.3, text: label, size, align: 'center', font: node.font, own: true, stroke: node.textColor ?? line?.stroke },
  ]
}

/** Where an angle dimension's arc starts, in radians, and how far it sweeps clockwise on screen (Y down), from the line through `a` to the line through `b`. */
export function angleSweep(node: Pick<NodeOf<'angleDimension'>, 'centre' | 'a' | 'b'>): { from: number; sweep: number } {
  const from = Math.atan2(node.a.y - node.centre.y, node.a.x - node.centre.x)
  const to = Math.atan2(node.b.y - node.centre.y, node.b.x - node.centre.x)
  return { from, sweep: (((to - from) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) }
}

/** The middle of an angle dimension's arc, where its handle for the radius is. */
export function angleArcMiddle(node: NodeOf<'angleDimension'>): Vec2 {
  const { from, sweep } = angleSweep(node)
  const middle = from + sweep / 2
  return { x: node.centre.x + node.radius * Math.cos(middle), y: node.centre.y + node.radius * Math.sin(middle) }
}

/**
 * An angle dimension: its arc with a symbol at each end (arrows unless it says otherwise), an
 * extension line out along each line it measures where the arc lies past the point given on it,
 * and the angle in degrees, level, just outside the middle of the arc.
 */
function anglePrimitives(node: NodeOf<'angleDimension'>, drawing?: DrawingSettings): Primitive[] {
  const c = node.centre
  if (dist(node.a, c) < 1e-6 || dist(node.b, c) < 1e-6 || node.radius <= 0) return []
  const { from, sweep } = angleSweep(node)
  if (sweep < 1e-6) return []
  const size = node.size ?? DIMENSION_TEXT_SIZE
  const r = node.radius
  const at = (angle: number, reach = r) => ({ x: c.x + reach * Math.cos(angle), y: c.y + reach * Math.sin(angle) })
  // A point every 5°, at least eight stretches.
  const steps = Math.max(8, Math.ceil(sweep / (Math.PI / 36)))
  const arc = Array.from({ length: steps + 1 }, (_, i) => at(from + (sweep * i) / steps))
  const line = node.style
  const markers = { own: true, stroke: line?.stroke, strokeWidth: line?.strokeWidth }
  const extension = { own: true, stroke: node.extension?.stroke ?? line?.stroke, strokeWidth: node.extension?.strokeWidth ?? line?.strokeWidth, dash: node.extension?.dash }
  const to = from + sweep
  // Each end's symbol points along the arc, out of it.
  const outStart = { x: Math.sin(from), y: -Math.cos(from) }
  const outEnd = { x: -Math.sin(to), y: Math.cos(to) }
  const size2 = node.markerSize ?? DIMENSION_MARKER_SIZE
  const extensions = (
    [
      [from, dist(node.a, c)],
      [to, dist(node.b, c)],
    ] as const
  ).flatMap(([angle, reach]): Primitive[] => (r > reach + (node.extensionGap ?? 0) ? [{ kind: 'path', points: [at(angle, reach + (node.extensionGap ?? 0)), at(angle, r + size * 0.4)], ...extension }] : []))
  const degrees = (sweep * 180) / Math.PI
  const label = node.text || `${degrees.toFixed(node.decimals ?? 0).replace('.', node.decimal ?? drawing?.decimal ?? '.')}°`
  const middle = from + sweep / 2
  const text = at(middle, r + size * 0.9)
  return [
    ...extensions,
    { kind: 'path', points: arc },
    ...dimensionMarker(node.startMarker ?? 'arrow', arc[0], outStart, outStart, size2, markers),
    ...dimensionMarker(node.endMarker ?? 'arrow', arc[arc.length - 1], outEnd, outEnd, size2, markers),
    { kind: 'text', x: text.x, y: text.y + size * 0.35, text: label, size, align: 'center', font: node.font, own: true, stroke: node.textColor ?? line?.stroke },
  ]
}

/**
 * A construction line: its two points' line drawn on and on both ways, dashed unless its style says
 * otherwise. Between its points it is its box, which a selection box catches; past them it is endless.
 */
function constructionPrimitives(node: NodeOf<'construction'>): Primitive[] {
  if (dist(node.a, node.b) < 1e-6) return []
  const u = norm(sub(node.b, node.a))
  const dash = [8, 6]
  return [
    { kind: 'path', points: [node.a, node.b], dash },
    { kind: 'path', points: [sub(node.a, scale(u, ENDLESS)), node.a], dash, endless: true },
    { kind: 'path', points: [node.b, add(node.b, scale(u, ENDLESS))], dash, endless: true },
  ]
}

/**
 * The height of the door or window a dimension measures across its width (`openingMeasured`), or
 * undefined when it measures none, or one of no height. A dimension drawn on a view is in the view's
 * coordinates, not the plan's: it measures no opening of the plan.
 */
function measuredOpeningHeight(node: NodeOf<'dimension'>, ctx: KindContext): number | undefined {
  for (let parent = node.parent, depth = 0; parent !== null && depth < 64; depth++) {
    const above = ctx.doc.nodes[parent]
    if (!above || above.type === 'elevation') return undefined
    parent = above.parent
  }
  return span('openingHeight', () => {
    const opening = openingMeasured(ctx.doc, node.parent, node.a, node.b, ctx.registry)
    const kind = opening ? ctx.registry.parametric.get(opening.kind) : undefined
    const height = kind && opening ? Number(ctx.registry.resolveProps(kind, opening.props).height) : NaN
    return height > 0 ? height : undefined
  })
}

// Building a data: URL copies megabytes, so it is done once per asset, not once per redraw.
/** The picture a viewpoint keeps of its view (`picture`), in its frame on a white sheet: none without a frame or a picture. */
function keptPicture(node: NodeOf<'camera'>, doc: Document): Primitive[] {
  const asset = node.picture ? doc.assets?.[node.picture] : undefined
  if (!asset || !node.frame) return []
  const { x, y, width } = node.frame
  const height = frameHeight(node.frame)
  const sheet: Primitive = { kind: 'path', points: [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }], closed: true, fill: '#ffffff', stroke: 'none' }
  return [sheet, { kind: 'image', x, y, width, height, href: assetUrl(asset) }]
}

const assetUrls = new WeakMap<Asset, string>()

export function assetUrl(asset: Asset): string {
  let url = assetUrls.get(asset)
  if (!url) {
    url = `data:${asset.mime};base64,${asset.data}`
    assetUrls.set(asset, url)
  }
  return url
}

function placeholder(label: string): Primitive[] {
  const s = 600
  return [
    { kind: 'path', closed: true, dash: [4, 4], points: [{ x: 0, y: 0 }, { x: s, y: 0 }, { x: s, y: s }, { x: 0, y: s }] },
    { kind: 'text', x: s / 2, y: s / 2, text: label, size: 80, align: 'center' },
  ]
}

/**
 * A railing of glass on the plan: the glass panel along its line, tinted as glass is seen and
 * outlined as it is drawn, with a line along the middle of its thickness for the handrail and a
 * line across each post. A solid railing is drawn as a wall is.
 */
function glassRailingPrimitives(node: NodeOf<'wall'>, ctx: KindContext): Primitive[] {
  const pieces = wallPolygons(node, ctx.doc, ctx.registry)
  const union = `${RAILING_UNION}:glass:${wallMaterialOf(ctx.doc, node) ?? ''}`
  const course = courseOf(node)
  const { left, right } = wallSides(node)
  const across = (right - left) / 2
  const middle = (s: number) => course.offset(s, across)
  const out: Primitive[] = []
  for (const points of pieces) {
    out.push({ kind: 'path', closed: true, union, fill: GLASS_RAILING_FILL, stroke: 'none', points, own: true })
    // Its outline: the lines of the panel itself, over the glass.
    out.push({ kind: 'path', closed: true, union, fill: 'none', points })
  }
  // The handrail runs the whole length, whatever the panel is cut into.
  if (course.length > 1e-6) out.push({ kind: 'path', points: course.stops.length > 0 ? course.stops.map(middle) : [middle(0), middle(course.length)], stroke: RAILING_METAL, strokeWidth: 1.5, own: true, over: true })
  // A post at each end and one between about every metre: a line across the panel, from face to face.
  for (const s of railingPostSpots(course.length)) {
    out.push({ kind: 'path', points: [course.offset(s, -left), course.offset(s, right)], stroke: RAILING_METAL, strokeWidth: 1.5, own: true, over: true })
  }
  return out
}

/**
 * A railing of posts on the plan: its handrail along the middle of its thickness, its posts as a
 * line across the panel, and the upright bars between them as short lines across it,
 * all of metal. A solid railing is drawn as a wall is; a railing of glass as a glass panel.
 */
function postsRailingPrimitives(node: NodeOf<'wall'>, ctx: KindContext): Primitive[] {
  const pieces = wallPolygons(node, ctx.doc, ctx.registry)
  const union = `${RAILING_UNION}:posts:${wallMaterialOf(ctx.doc, node) ?? ''}`
  const course = courseOf(node)
  const { left, right } = wallSides(node)
  const across = (right - left) / 2
  const middle = (s: number) => course.offset(s, across)
  const out: Primitive[] = []
  // Its outline, thin and unfilled: a railing of posts is seen through.
  for (const points of pieces) out.push({ kind: 'path', closed: true, union, fill: 'none', points })
  if (course.length < 1e-6) return out
  // The handrail runs the whole length, whatever the railing is cut into.
  out.push({ kind: 'path', points: course.stops.length > 0 ? course.stops.map(middle) : [middle(0), middle(course.length)], stroke: RAILING_METAL, strokeWidth: 1.5, own: true, over: true })
  // A post at each end and one between about every metre: a line across the panel, from face to face.
  for (const s of railingPostSpots(course.length)) {
    out.push({ kind: 'path', points: [course.offset(s, -left), course.offset(s, right)], stroke: RAILING_METAL, strokeWidth: 1.5, own: true, over: true })
  }
  // Upright bars between the posts: short lines across the railing, as long as a bar is thick.
  const half = Math.min(RAILING_BAR, node.thickness) / 2
  const post = Math.min(RAILING_POST, node.thickness, course.length / 3) / 2
  for (const s of railingBarSpots(course.length, post)) {
    out.push({ kind: 'path', points: [course.offset(s, across - half), course.offset(s, across + half)], stroke: RAILING_METAL, strokeWidth: 1, own: true, over: true })
  }
  return out
}

const KINDS: { [T in NodeType]: NodeKind<NodeOf<T>> } = {
  page: { primitives: () => [], move: () => ({}), transform: () => null },
  component: { primitives: () => [], move: () => ({}), transform: () => null },
  // A level draws nothing itself: its plan is shown when it is gone to, and raised in views (`building`).
  level: { primitives: () => [], move: () => ({}), transform: () => null },
  group: {
    primitives: (node, ctx) => {
      const prims = childrenOf(ctx.doc, node.id)
        .filter((child) => isVisible(ctx.doc, child, ctx.layers))
        .flatMap((child) => nodePrimitives(child, ctx))
      // A group made see-through is so by the colours of all it draws, and its pictures by their
      // own opacity, which every export knows already; groups inside it are faded again.
      const by = node.opacity ?? 1
      return by >= 1 ? prims : prims.map((prim) => fadedPrimitive(prim, by))
    },
    // A group has nothing of its own to move or transform; see moveOps and transformOps.
    move: () => ({}),
    transform: () => ({}),
  },
  line: {
    primitives: (node) => [{ kind: 'path', points: [node.a, node.b] }, ...endMarkers([node.a, node.b], node)],
    move: moveAB,
    handles: handlesAB,
    moveHandle: moveHandleAB,
    transform: (node, t) => ({ ...transformAB(node, t), ...markerSize(node, t) }),
    parallel: (node, distance) => {
      const path = parallelPath([node.a, node.b], false, distance)
      return path && { a: path[0], b: path[1] }
    },
    beside: (node, p) => besidePath([node.a, node.b], false, p),
  },
  polyline: {
    primitives: (node) => [{ kind: 'path', points: curveOf(node.points, node.closed, node.smooth), closed: node.closed }, ...(node.closed ? [] : endMarkers(node.points, node))],
    move: (node, d) => ({ points: node.points.map((p) => add(p, d)) }),
    handles: (node) => node.points,
    moveHandle: (node, index, p) => ({ points: node.points.map((q, i) => (i === index ? p : q)) }),
    transform: (node, t) => ({ points: node.points.map((p) => t.point(p)), ...markerSize(node, t) }),
    // A spline's copy is the spline its points offset pull: its points moved out as a straight line's are.
    parallel: (node, distance) => {
      const points = parallelPath(node.points, !!node.closed, distance, node.smooth === true)
      return points && { points }
    },
    beside: (node, p) => besidePath(curveOf(node.points, node.closed, node.smooth), !!node.closed, p),
    centre: (node) => (node.closed ? centroid(curveOf(node.points, true, node.smooth)) : null),
  },
  rect: {
    primitives: (node) => [{ kind: 'path', points: rectCorners(node), closed: true }],
    // Its corners run clockwise on screen: a positive distance is inwards.
    parallel: (node, distance) => {
      const [width, height] = [node.width - 2 * distance, node.height - 2 * distance]
      if (width <= 0 || height <= 0) return null
      return { ...add(node, rotate({ x: distance, y: distance }, node.rotation ?? 0)), width, height }
    },
    beside: (node, p) => besidePath(rectCorners(node), true, p),
    centre: (node) => add(rotate({ x: node.width / 2, y: node.height / 2 }, node.rotation ?? 0), node),
    move: moveXY,
    // No points of its own to drag: it is resized as a box, by a frame that turns with it (resize.ts).
    transform: transformBox,
  },
  room: {
    primitives: (node, ctx) => {
      const region = roomAt(ctx.doc, node.parent, node)
      const size = node.size ?? 250
      const label = (text: string, line: number): Primitive => ({ kind: 'text', x: node.x, y: node.y + line * size * 1.3, text, size, align: 'center' })
      const name = label(node.name ?? '', 0)
      // Walls that no longer close leave a room with no floor to show; its name stays, to find it by.
      if (!region) return [name]
      // The room's stroke is the colour of its name: the floor keeps no outline whatever it is. None
      // where a floor opening of its plan lies (`floorOpenings`), each piece left one outline.
      const root = rootOf(ctx.doc, node.parent)
      const pieces = root ? cutOut([region], floorOpenings(ctx.doc, root.id)) : [region]
      const floors: Primitive[] = (pieces.length === 1 && pieces[0] === region ? [region.outline] : pieces.map(oneRing)).map((points) => ({ kind: 'path', points, closed: true, fill: ROOM_FILL, stroke: 'none', over: true, backdrop: 'floor' }))
      // Under the name, its area (less the floor openings over it), how far it is round it, then how long and wide it is: each on the next line, as many as are shown.
      const lines = [
        ...(node.showArea === false ? [] : [roomArea(node, floorArea(ctx.doc, node.parent, region), ctx.doc.settings)]),
        ...(node.showPerimeter ? [roomPerimeter(node, regionPerimeter(region), ctx.doc.settings)] : []),
        ...(node.showSize ? [roomSize(node, region.outline, ctx.doc.settings)] : []),
      ]
      return [...floors, name, ...lines.map((text, i) => label(text, i + 1))]
    },
    move: moveXY,
    // The floor is not something to snap to; the walls around it are.
    snapPoints: () => [],
    snapLines: () => [],
    transform: (node, t) => ({ ...t.point(node), ...(node.size === undefined && t.scale === 1 ? {} : { size: t.length(node.size ?? 250) }) }),
  },
  table: {
    primitives: (node, ctx) => tablePrimitives(node, ctx.doc, ctx.registry, (object) => symbolPrimitives(object, ctx)),
    move: moveXY,
    snapPoints: (node) => [{ x: node.x, y: node.y }],
    // A table stays upright and readable: it goes to where its corner is taken, its text scaled.
    transform: (node, t) => ({ ...t.point(node), ...(node.size === undefined && t.scale === 1 ? {} : { size: t.length(node.size ?? 200) }) }),
  },
  camera: {
    // Its view, as the editor last drew it (`picture`), on a white sheet in its frame: what prints
    // and exports, and what the editor paints its live view over (`viewPictures`). Its eye, on the
    // plan it looks at: on its own page, unless its view is shown on another page (`page`), where the
    // plan it looks at draws it (`foreignViews`); there to place it, never printed (`screen`), and
    // left off when it says so (`mark: false`, as a view kept from the 3D view is made).
    primitives: (node, ctx) => {
      const eye = node.mark !== false && (ctx.mark || lineHere(ctx.doc, node)) ? cameraPrimitives(node).map((p) => ({ ...p, screen: true })) : []
      return ctx.mark ? eye : [...keptPicture(node, ctx.doc), ...eye]
    },
    // Moved, its view is shown elsewhere, as an elevation is: where it stands is set by its eye (moved
    // with the plan it looks at, `elevationFollowOps`, or by its handle). One with no frame of its own
    // (from a file, an agent) has only its eye to move.
    move: (node, d) => (node.frame ? { frame: { ...node.frame, x: node.frame.x + d.x, y: node.frame.y + d.y } } : moveAB(node, d)),
    // Where the eye is, which moves it looking the same way; the tip of its mark, which turns it
    // (its mark is always as long, `MARK_LENGTH`: nothing of the view depends on it); and the two
    // ends of the arc of what it sees, dragged sideways to make it see wider or narrower.
    // Fixed (`fixed`), it has none: where it stands and the way it looks are kept. Its mark left off
    // the plan (`mark: false`), none either: nothing is there to take.
    handles: (node) => (node.fixed || node.mark === false ? [] : [node.a, markTip(node) ?? node.b, ...cameraEdges(node)]),
    moveHandle: (node, index, p) => {
      if (index === 0) return moveAB(node, sub(p, node.a))
      if (index === 1) return dist(p, node.a) < 1e-6 ? {} : { b: p }
      const fov = fovThrough(node, p)
      return fov === null ? {} : { fov }
    },
    snapPoints: (node) => (node.mark === false ? [] : [node.a]),
    snapLines: () => [],
    transform: transformAB,
  },
  sun: {
    // The sky round its point, its day's path and itself at its hour, over the shade it casts and the
    // floors it lights (`sunmark.ts`); those are not part of its box, nor clicked.
    primitives: (node, ctx) => sunPrimitives(node, ctx.doc, ctx.registry, ctx.live, ctx.shadeless),
    move: moveXY,
    // Its centre, which moves it; the sun on its path, dragged along it to change the hour.
    handles: (node, _, doc) => [{ x: node.x, y: node.y }, ...(doc ? [sunSpot(doc, node)] : [])],
    moveHandle: (node, index, p, _, doc) => {
      if (index === 0) return moveXY(node, sub(p, node))
      const time = doc ? timeNear(doc, node, p) : null
      return time === null ? {} : { time }
    },
    snapPoints: (node) => [{ x: node.x, y: node.y }],
    snapLines: () => [],
    // Where the sun is depends on where the building is, not on how the plan is turned: only its circle goes along.
    transform: (node, t) => ({ ...t.point(node), ...(node.radius === undefined && t.scale === 1 ? {} : { radius: t.length(node.radius ?? 2000) }), ...(node.size === undefined ? {} : { size: t.length(node.size) }) }),
  },
  elevation: {
    // Its dimensions are drawn as dimensions are, in the drawing's way of writing numbers. Its
    // line, on the plan of the page it is on, is drawn there to place it, never printed (`screen`):
    // clicked, it selects the view.
    // What it holds (its dimensions, its notes, `VIEW_CONTENTS`) is in its own coordinates, put where
    // it is drawn and as large (`viewPlacement`): a dimension says the real length, and goes with it.
    primitives: (node, ctx) => {
      // On its plan, its line (on screen only) and, for an elevation, its marker, printed there (`markerOf`).
      const onPlan = () => {
        const marker = markerOf(ctx.doc, node)
        return [...viewLinePrimitives(node).map((p) => ({ ...p, screen: true })), ...(marker ? markerPrimitives(marker) : [])]
      }
      if (ctx.mark) return onPlan()
      const drawn = elevationPrimitives(node, ctx.doc, ctx.registry)
      if (ctx.bare) return drawn
      const placing = viewPlacement(node)
      const layers = viewLayers(node)
      const held = childrenOf(ctx.doc, node.id)
        .filter((child) => isVisible(ctx.doc, child, layers))
        .flatMap((child) => nodePrimitives(child, { ...ctx, depth: ctx.depth + 1 }).map((p) => transformPrimitive(p, placing)))
      return [...drawn, ...held, ...(lineHere(ctx.doc, node) ? onPlan() : [])]
    },
    // Moved, it is drawn elsewhere; what it shows is set by its line (moved with the plan, `elevationFollowOps`).
    move: moveXY,
    // The edges of what its line sees, by their middles, dragged across as a wall's faces are (0
    // its far side, which sets how far it sees; 7 the line; 8 and 9 the sides at its start and its
    // end); the line's ends (1, 2), dragged along it, make it look at part of the face only; the
    // four corners of what it sees (3 to 6), dragged, turn that area about the corner across, a
    // rectangle still. A drag of its start moves the view across as far (`keptViewPatch`), so
    // that what it still shows stays where it was. On the plan it looks at, wherever the view is
    // (the canvas shows them there only).
    handles: (node) => {
      const area = seenArea(node)
      return [mid(area[2], area[3]), node.a, node.b, ...area, mid(area[0], area[1]), mid(area[3], area[0]), mid(area[1], area[2])]
    },
    moveHandle: (node, index, p) =>
      keptViewPatch(
        node,
        index === 0 || index >= 7
          ? moveViewEdge(node, (['far', 'line', 'start', 'end'] as const)[index === 0 ? 0 : index - 6], p)
          : index < 3
            ? moveViewEnd(node, index === 1 ? 'a' : 'b', p)
            : moveViewCorner(node, (index - 3) as 0 | 1 | 2 | 3, p),
      ),
    // A view stays upright, to be read: it goes to where its corner is taken. Its line turns only
    // with the walls it looks at (`transformOps`).
    transform: (node, t) => ({ ...t.point(node) }),
  },
  planview: {
    // Part of the plan it looks at, cut to its area and put where it is drawn, as large as it says;
    // on that plan, when it is the page it is on, the outline of its area (on screen only), which
    // selects it. Only that outline on the plan of another page it looks at (`mark`).
    primitives: (node, ctx) => {
      const here = planLookedAt(ctx.doc, node) === rootOf(ctx.doc, node.parent)?.id
      if (ctx.mark) return planViewMark(node)
      // Not inside what a plan view shows: none shows itself, or another, again.
      if (ctx.inPlanView) return []
      const drawn = planViewPrimitives(node, ctx.doc, (child, layers) => nodePrimitives(child, { ...ctx, layers, inPlanView: true }))
      return here ? [...drawn, ...planViewMark(node)] : drawn
    },
    // Moved, it is drawn elsewhere; what it shows is its area, which stays on the plan.
    move: moveXY,
    // On the plan it looks at, the corners and sides of its area, which size it, and the area whole,
    // moved by its outline (`planViewHandles`), as an elevation's line or a camera's eye is.
    handles: (node) => planViewHandles(node),
    moveHandle: (node, index, p) => movePlanViewHandle(node, index, p),
    // It stays upright, to be read: it goes to where its corner is taken.
    transform: (node, t) => ({ ...t.point(node) }),
  },
  autodimensions: {
    // The dimensions its view draws by itself, in its coordinates, in the drawing's way of writing
    // numbers and its dimension style, as dimensions are; it has no place of its own to move.
    primitives: (node, ctx) => {
      const view = node.parent ? ctx.doc.nodes[node.parent] : undefined
      if (view?.type !== 'elevation') return []
      // Their unit is the one their style gives, else their own: choosing a style with a unit changes it.
      const measure: Measure = (a, b, offset) => {
        const styled = styledDimension<NodeOf<'dimension'>>(ctx.doc, { id: node.id, type: 'dimension', parent: node.parent, order: node.order, a, b, offset, ...(node.dimensionStyle ? { dimensionStyle: node.dimensionStyle } : {}) })
        return dimensionPrimitives(styled.unit === undefined && node.unit ? { ...styled, unit: node.unit } : styled, ctx.doc.settings)
      }
      return autoDimensionPrimitives(view, ctx.doc, ctx.registry, measure, node)
    },
    move: () => ({}),
    transform: () => ({}),
  },
  link: {
    // Drawn between what its two ends draw, which it follows: it has no place of its own to move.
    primitives: (node, ctx) => linkPrimitives(ctx.doc, node, (end) => kindOf(end).primitives(end, ctx)),
    move: () => ({}),
    // The middle of its curve, dragged across to bow it more, less, or the other way.
    handles: (node, registry, doc) => {
      if (!doc || !registry) return []
      const middle = linkMiddle(doc, node, (end) => kindOf(end).primitives(end, { doc, registry, depth: 0 }))
      return middle ? [middle] : []
    },
    moveHandle: (node, _, p, registry, doc) => {
      if (!doc || !registry) return {}
      const bend = bendThrough(doc, node, p, (end) => kindOf(end).primitives(end, { doc, registry, depth: 0 }))
      return bend === null ? {} : { bend }
    },
    // It joins things; it is not one to snap to.
    snapPoints: () => [],
    snapLines: () => [],
    // Which side it bows to is a matter of handedness, which a mirror reverses; left to itself, it bows into the plan wherever that is.
    transform: (node, t) => (t.mirror && node.bend !== undefined ? { bend: -node.bend } : {}),
  },
  slab: {
    // Its outline, thin (the owner's choice), and inside it, when it is of a material, that material's
    // colour and pattern (`nodePrimitives`), laid as a floor is (the owner's choice, as Archicad draws
    // a slab's cover): painted under the floors of the rooms over it, which show as they are, and
    // passed through by `hitTest`, so that what lies on it is picked; the editor picks the slab
    // there only where nothing else is (`slabUnder`). Stacked under the walls by the tool.
    primitives: (node, ctx) => {
      // A floor opening: its outline as any line is drawn, crossed corner to corner (the corners of
      // the box round it, cut to it), as a hole in a floor is drawn on a plan. Nothing inside: the
      // floors of rooms and slabs leave it out (`cutOut`), and the level under shows through it.
      if (node.hole) {
        const inside = node.inside ?? 'below'
        const box = boundsOfPoints(node.points)
        const below = inside === 'cross' ? [] : seenBelow(node, ctx)
        const cross: Primitive[] = box && inside !== 'below'
          ? [
              [
                { x: box.minX, y: box.minY },
                { x: box.maxX, y: box.maxY },
              ],
              [
                { x: box.maxX, y: box.minY },
                { x: box.minX, y: box.maxY },
              ],
            ].map((points) => ({ kind: 'path', points, strokeWidth: SLAB_WEIGHT, clip: [node.points] }))
          : []
        return [...below, { kind: 'path', points: node.points, closed: true, fill: 'none', over: true }, ...cross]
      }
      // The outline is no fill, whatever the material gives: its own weight unless the style sets one.
      const outline: Primitive = { kind: 'path', points: node.points, closed: true, fill: 'none', over: true, strokeWidth: node.style?.strokeWidth ?? SLAB_WEIGHT }
      const made = wallMaterialOf(ctx.doc, node)
      if (!made) return [outline]
      const fill = ctx.doc.materials?.[made]?.fill ?? 'none'
      // Its floor none where a floor opening of its plan lies.
      const root = rootOf(ctx.doc, node.parent)
      const whole = { outline: node.points, holes: [] }
      const pieces = root ? cutOut([whole], floorOpenings(ctx.doc, root.id)) : [whole]
      const floors = pieces.length === 1 && pieces[0] === whole ? [node.points] : pieces.map(oneRing)
      return [...floors.map((points): Primitive => ({ kind: 'path', points, closed: true, fill, stroke: 'none', over: true, backdrop: 'floor' })), outline]
    },
    move: (node, d) => ({ points: node.points.map((p) => add(p, d)) }),
    handles: (node) => node.points,
    moveHandle: (node, index, p) => ({ points: node.points.map((q, i) => (i === index ? p : q)) }),
    transform: (node, t) => ({ points: node.points.map((p) => t.point(p)), ...(t.scale === 1 || node.thickness === undefined ? {} : { thickness: t.length(node.thickness) }) }),
    parallel: (node, distance) => {
      const points = parallelPath(node.points, true, distance)
      return points && { points }
    },
    beside: (node, p) => besidePath(node.points, true, p),
    centre: (node) => centroid(node.points),
  },
  divider: {
    // Straight, or a curve flowing through its points.
    primitives: (node) => [{ kind: 'path', points: dividerLine(node), stroke: DIVIDER_INK, dash: [8, 6], own: true }],
    move: (node, d) => ({ ...moveAB(node, d), ...(node.through ? { through: node.through.map((p) => add(p, d)) } : {}) }),
    // Its ends first, as for any line, then the points a curved one flows through.
    handles: (node) => [node.a, node.b, ...(node.through ?? [])],
    moveHandle: (node, index, p) => (index < 2 ? moveHandleAB(node, index, p) : { through: (node.through ?? []).map((q, i) => (i === index - 2 ? p : q)) }),
    // Its points, not the many a curve is drawn with.
    snapPoints: dividerPoints,
    transform: (node, t) => ({ ...transformAB(node, t), ...(node.through ? { through: node.through.map((p) => t.point(p)) } : {}) }),
  },
  mosaic: {
    // What it holds, each piece in its cell (laid out by `mosaicFollowOps`), over its background,
    // which its style gives (none unless it says). On screen only, its edge and the places where
    // more can go, dashed, so that an empty one is seen. Inside it, between its pieces too, is on it.
    primitives: (node, ctx) => {
      const corners = boxCorners(node)
      const { empty } = mosaicLayoutOf(ctx.doc, node)
      const slot = (cell: Box): Primitive => ({ kind: 'path', points: boxCorners(cell), closed: true, fill: 'none', stroke: MOSAIC_GUIDE, strokeWidth: 1, dash: [4, 4], own: true, screen: true })
      const board: Primitive[] = [
        { kind: 'path', points: corners, closed: true, fill: 'none', stroke: 'none' },
        { kind: 'path', points: corners, closed: true, fill: 'none', stroke: MOSAIC_GUIDE, strokeWidth: 1, dash: [6, 4], own: true, screen: true },
        ...empty.map(slot),
      ]
      // Without what it holds: the board alone, its pieces drawn as things of their own (`openMosaics`).
      if (ctx.bare) return board
      const held = childrenOf(ctx.doc, node.id)
        .filter((child) => isVisible(ctx.doc, child))
        .flatMap((child) => nodePrimitives(child, ctx))
        // Drawn as they are: the mosaic's own style is its background's.
        .map((p) => ({ ...p, own: true }))
      return [...board, ...held]
    },
    move: moveXY,
    // Resized as a box (resize.ts), upright.
    snapPoints: (node) => boxCorners(node),
    // It stays upright, about its middle, as a sheet does; what it holds is laid out again in it.
    transform: (node, t) => {
      const centre = t.point({ x: node.x + node.width / 2, y: node.y + node.height / 2 })
      const quarter = Math.abs((((t.turn % 180) + 180) % 180) - 90) < 1e-6
      const width = t.length(quarter ? node.height : node.width)
      const height = t.length(quarter ? node.width : node.height)
      return { x: tidy(centre.x - width / 2), y: tidy(centre.y - height / 2), width, height, ...(node.gap === undefined ? {} : { gap: t.length(node.gap) }), ...(node.padding === undefined ? {} : { padding: t.length(node.padding) }) }
    },
  },
  paper: {
    primitives: (node, ctx) => [{ kind: 'path', points: boxCorners(node), closed: true, fill: PAPER_FILL, stroke: PAPER_EDGE, backdrop: true }, ...titleBlock(node, ctx), ...sheetContent(node, ctx)],
    move: moveXY,
    handles: boxCorners,
    moveHandle: (node, index, p) => {
      const fixed = boxCorners(node)[(index + 2) % 4]
      return { x: Math.min(p.x, fixed.x), y: Math.min(p.y, fixed.y), width: Math.abs(p.x - fixed.x), height: Math.abs(p.y - fixed.y) }
    },
    // A sheet stays upright, about its middle: a quarter turn swaps its sides.
    transform: (node, t) => {
      const centre = t.point({ x: node.x + node.width / 2, y: node.y + node.height / 2 })
      const quarter = Math.abs((((t.turn % 180) + 180) % 180) - 90) < 1e-6
      const width = t.length(quarter ? node.height : node.width)
      const height = t.length(quarter ? node.width : node.height)
      return { x: tidy(centre.x - width / 2), y: tidy(centre.y - height / 2), width, height }
    },
  },
  ellipse: {
    // With a start and an end angle it is an arc, drawn as an open line.
    primitives: (node) => {
      const arc = arcOf(node)
      return arc ? [{ kind: 'path', points: ellipseArc({ ...node, ...arc }) }] : [{ kind: 'ellipse', cx: node.cx, cy: node.cy, rx: node.rx, ry: node.ry, rotation: node.rotation }]
    },
    move: (node, d) => ({ cx: node.cx + d.x, cy: node.cy + d.y }),
    // Snapped onto as the curve it is, not as the short lines an arc is drawn with.
    snapLines: () => [],
    snapRounds: (node) => [{ cx: node.cx, cy: node.cy, rx: node.rx, ry: node.ry, rotation: node.rotation, from: node.from, to: node.to }],
    snapPoints: (node) => {
      const centre = { x: node.cx, y: node.cy }
      const arc = arcOf(node)
      if (!arc) return [centre]
      const points = ellipseArc({ ...node, ...arc })
      return [centre, points[0], points[points.length - 1]]
    },
    transform: (node, t) => {
      const centre = t.point({ x: node.cx, y: node.cy })
      // Mirrored, an arc runs the other way round: its ends swap, each to the other side of the axis.
      const ends = arcOf(node)
      const arc = t.mirror && ends ? { from: turned(180 - ends.to), to: turned(180 - ends.from) } : {}
      return { cx: centre.x, cy: centre.y, rx: t.length(node.rx), ry: t.length(node.ry), rotation: t.angle(node.rotation), ...arc }
    },
    // What runs parallel to a circle is a circle; to any other ellipse, no ellipse. A positive distance is outwards.
    parallel: (node, distance) => {
      const radius = node.rx + distance
      return Math.abs(node.rx - node.ry) < 1e-6 && radius > 0 ? { rx: radius, ry: radius } : null
    },
    beside: (node, p) => dist(p, { x: node.cx, y: node.cy }) - node.rx,
    centre: (node) => ({ x: node.cx, y: node.cy }),
  },
  text: {
    primitives: textNodePrimitives,
    move: moveXY,
    snapPoints: (node) => [{ x: node.x, y: node.y }],
    // Its width is not known exactly without the renderer's font; this matches the estimate used for picking.
    transform: (node, t) => ({ ...t.box(node, node.text.length * node.size * 0.55), size: t.length(node.size), rotation: t.angle(node.rotation) }),
  },
  annotation: {
    primitives: annotationPrimitives,
    move: moveAB,
    // The two ends, and the middle of the leader, which is dragged to bend it.
    handles: (node) => {
      const curve = annotationCurve(node)
      // Only a curved leader has a middle to pull on.
      return (node.shape ?? 'curve') === 'curve' ? [node.a, node.b, curve[Math.floor(curve.length / 2)]] : [node.a, node.b]
    },
    moveHandle: (node, index, p) => {
      if (index < 2) return moveHandleAB(node, index, p)
      const length = dist(node.a, node.b)
      if (length < 1e-6) return {}
      // The middle of the curve stands off the straight line by half of what the bend says.
      const off = sub(p, mid(node.a, node.b))
      const across = perp(norm(sub(node.b, node.a)))
      return { bend: Math.round(((2 * (off.x * across.x + off.y * across.y)) / length) * 1000) / 1000 }
    },
    snapPoints: (node) => [node.a, node.b],
    // A leader points at things; it is not one of them.
    snapLines: () => [],
    transform: (node, t) => ({
      ...transformAB(node, t),
      ...(node.size === undefined && t.scale === 1 ? {} : { size: t.length(node.size ?? ANNOTATION_TEXT_SIZE) }),
      ...markerSize(node, t),
      // Which side the leader bows to is a matter of handedness, which a mirror reverses.
      ...(t.mirror ? { bend: -(node.bend ?? ANNOTATION_BEND) } : {}),
    }),
  },
  gridline: {
    primitives: gridlinePrimitives,
    move: moveAB,
    handles: handlesAB,
    moveHandle: moveHandleAB,
    snapPoints: (node) => [node.a, node.b],
    // Things are drawn on the grid: its line is one to snap onto, its bubbles are not.
    snapLines: (node) => [[node.a, node.b]],
    // The label stays upright, whatever turns the line.
    transform: (node, t) => ({ ...transformAB(node, t), ...(node.size === undefined && t.scale === 1 ? {} : { size: t.length(node.size ?? GRIDLINE_BUBBLE) }) }),
  },
  wall: {
    primitives: (node, ctx) => {
      if (railingStyle(node) === 'glass') return glassRailingPrimitives(node, ctx)
      if (railingStyle(node) === 'posts') return postsRailingPrimitives(node, ctx)
      const pieces = wallPolygons(node, ctx.doc, ctx.registry)
      // With an edge hidden or given a look of its own, the wall is still filled whole, but its
      // outline is drawn edge by edge: runs of the edges shown, each with its look, as lines that
      // merge like the outline does.
      const runs = wallOutlineRuns(node, pieces)
      const look = (edge: WallEdge | undefined) => (edge ? { over: true, stroke: edge.stroke, strokeWidth: edge.strokeWidth, dash: edge.dash } : {})
      // Walls are painted together, those of one material as one shape; where one material meets
      // another, the line is drawn over them, and a wall over one of another material shows its
      // outline and pattern over it, as stacked (`paintOrder`, `outsideMass`).
      // A railing is painted apart from the walls, as a shape of its own: never merged into the wall it meets.
      const union = `${node.railing === true ? RAILING_UNION : 'wall'}:${wallMaterialOf(ctx.doc, node) ?? ''}`
      return [
        ...pieces.map((points): Primitive => ({ kind: 'path', closed: true, union, fill: WALL_FILL, points, ...(runs ? { stroke: 'none' } : {}) })),
        ...(runs ?? []).map(({ points, edge }): Primitive => ({ kind: 'path', union, fill: 'none', points, ...look(edge === 'opening' ? undefined : node.edges?.[edge]) })),
        ...wallSeams(node, ctx.doc).map(({ points, end }): Primitive => ({ kind: 'path', points, ...look(node.edges?.[end]) })),
        // Drawn over the wall, it takes the wall's line but not its fill.
        ...materialSeams(ctx.doc, node, ctx.registry).map((points): Primitive => ({ kind: 'path', points, fill: 'none', over: true })),
      ]
    },
    move: moveAB,
    // Its two ends, and the middle of its line, which is pulled sideways to curve it.
    handles: (node) => [node.a, node.b, wallMiddle(node)],
    moveHandle: (node, index, p) => (index < 2 ? moveHandleAB(node, index, p) : { bulge: bulgeThrough(node, p) ?? null }),
    // The middle of a straight wall is found as the middle of its line; the top of a curve has to be given.
    snapPoints: (node) => (node.bulge ? [node.a, node.b, wallMiddle(node)] : [node.a, node.b]),
    // Its faces as drawn, and its line (its middle, or the face it is drawn by), which is where another wall comes to meet it.
    snapLines: (node, drawn) => [...drawn, wallPoints(node)],
    // A wall like it, its line `distance` from this one's (to its right as it runs, as for a line):
    // its ends straight out from these, a curved one round the same centre, its bulge growing or
    // shrinking with its radius, and none once that would pass the centre. Its ends meet nothing
    // yet, so it keeps no joints; its doors and windows are not its own and stay where they are.
    parallel: (node, distance) => {
      const line = wallParallel(node, distance)
      const [a, b] = [line[0], line[line.length - 1]].map((p) => ({ x: tidy(p.x), y: tidy(p.y) }))
      const arc = node.bulge ? wallArc(node) : null
      if (!arc) return { a, b, joins: null }
      const radius = arc.radius + Math.sign(node.bulge!) * distance
      return radius > 1 ? { a, b, bulge: tidy((node.bulge! * radius) / arc.radius), joins: null } : null
    },
    beside: (node, p) => wallSpot(node, p).across,
    transform: (node, t) => {
      // The side a curved wall bows to, its left and right faces, and the face it is drawn by are
      // matters of handedness, which a mirror reverses: the same face is then on the other hand.
      const swapped = t.mirror && node.edges && (node.edges.left || node.edges.right) ? { edges: { ...node.edges, left: node.edges.right, right: node.edges.left } } : {}
      const justify = t.mirror && (node.justify === 'left' || node.justify === 'right') ? { justify: node.justify === 'left' ? 'right' : 'left' } : {}
      return { ...transformAB(node, t), thickness: t.length(node.thickness), ...(node.bulge ? { bulge: t.length(node.bulge * (t.mirror ? -1 : 1)) } : {}), ...swapped, ...justify }
    },
  },
  dimension: {
    primitives: (node, ctx) => {
      const styled = styledDimension(ctx.doc, node)
      return dimensionPrimitives(styled, ctx.doc.settings, styled.openingHeight ? measuredOpeningHeight(node, ctx) : undefined)
    },
    move: moveAB,
    // The third handle sits on the dimension line and sets how far it stands off.
    handles: (node) => [node.a, node.b, add(mid(node.a, node.b), scale(perp(norm(sub(node.b, node.a))), node.offset))],
    moveHandle: (node, index, p) => {
      if (index < 2) return moveHandleAB(node, index, p)
      const n = perp(norm(sub(node.b, node.a)))
      return { offset: Math.round((p.x - node.a.x) * n.x + (p.y - node.a.y) * n.y) }
    },
    snapPoints: handlesAB,
    snapLines: () => [],
    transform: (node, t) => ({
      ...transformAB(node, t),
      // The side its line stands on is a matter of handedness, which a mirror reverses.
      offset: t.length(node.offset * (t.mirror ? -1 : 1)),
      ...(node.size === undefined ? {} : { size: t.length(node.size) }),
      ...markerSize(node, t),
      ...(node.extensionGap === undefined ? {} : { extensionGap: t.length(node.extensionGap) }),
    }),
  },
  radialDimension: {
    primitives: (node, ctx) => radialPrimitives(styledDimension(ctx.doc, node as never) as NodeOf<'radialDimension'>, ctx.doc.settings),
    move: (node, d) => ({ centre: add(node.centre, d), at: add(node.at, d) }),
    // Its point on the arc, and the end of its leader, which sets how long the leader is.
    handles: (node) => [node.at, radialGeometry(node).end],
    moveHandle: (node, index, p) => {
      if (index === 0) return { at: p }
      const { dir } = radialGeometry(node)
      return { leader: Math.round((p.x - node.at.x) * dir.x + (p.y - node.at.y) * dir.y) }
    },
    snapPoints: () => [],
    snapLines: () => [],
    transform: (node, t) => ({
      centre: t.point(node.centre),
      at: t.point(node.at),
      ...(node.leader === undefined ? {} : { leader: t.length(node.leader) }),
      ...(node.size === undefined ? {} : { size: t.length(node.size) }),
      ...markerSize(node, t),
    }),
  },
  angleDimension: {
    primitives: (node, ctx) => anglePrimitives(styledDimension(ctx.doc, node as never) as NodeOf<'angleDimension'>, ctx.doc.settings),
    move: (node, d) => ({ centre: add(node.centre, d), a: add(node.a, d), b: add(node.b, d) }),
    // Where its lines meet, a point on each, and the middle of its arc, which sets how far out the arc is.
    handles: (node) => [node.centre, node.a, node.b, angleArcMiddle(node)],
    moveHandle: (node, index, p) => (index === 0 ? { centre: p } : index === 1 ? { a: p } : index === 2 ? { b: p } : { radius: Math.max(1, Math.round(dist(p, node.centre))) }),
    snapPoints: (node) => [node.centre],
    snapLines: () => [],
    // A mirror turns clockwise into anticlockwise: the two lines change places, so it measures the same angle.
    transform: (node, t) => ({
      centre: t.point(node.centre),
      a: t.point(t.mirror ? node.b : node.a),
      b: t.point(t.mirror ? node.a : node.b),
      radius: t.length(node.radius),
      ...(node.size === undefined ? {} : { size: t.length(node.size) }),
      ...markerSize(node, t),
      ...(node.extensionGap === undefined ? {} : { extensionGap: t.length(node.extensionGap) }),
    }),
  },
  construction: {
    primitives: constructionPrimitives,
    screenOnly: true,
    move: moveAB,
    handles: handlesAB,
    moveHandle: moveHandleAB,
    snapPoints: (node) => [node.a, node.b],
    transform: transformAB,
    parallel: (node, distance) => {
      const path = parallelPath([node.a, node.b], false, distance)
      return path && { a: path[0], b: path[1] }
    },
    beside: (node, p) => besidePath([node.a, node.b], false, p),
  },
  image: {
    primitives: (node, ctx) => {
      const asset = ctx.doc.assets?.[node.asset]
      if (!asset) return placeholder('missing image').map((p) => transformPrimitive(p, node))
      const { x, y, width, height, rotation, opacity, crop } = node
      if (!crop) return [{ kind: 'image', x, y, width, height, rotation, opacity, href: assetUrl(asset) }]
      // Cropped, the whole picture is drawn as large as the part shown makes it, cut to the box.
      const whole = { width: width / crop.width, height: height / crop.height }
      const corner = add(node, rotate({ x: -crop.x * whole.width, y: -crop.y * whole.height }, rotation ?? 0))
      const box = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }].map((p) => add(node, rotate(p, rotation ?? 0)))
      return [{ kind: 'image', ...corner, ...whole, rotation, opacity, href: assetUrl(asset), clip: [box] }]
    },
    move: moveXY,
    // A scanned plan is not geometry: nothing should snap to its corners.
    snapPoints: () => [],
    snapLines: () => [],
    transform: transformBox,
  },
  instance: {
    primitives: (node, ctx) => {
      if (ctx.depth >= MAX_INSTANCE_DEPTH) return []
      const component = ctx.doc.nodes[node.component]
      if (component?.type !== 'component') return placeholder('missing component').map((p) => transformPrimitive(p, node))
      // What the component draws without a colour of its own takes that of the layer it is placed on.
      const placed = node.layer === undefined ? undefined : resolveColor(ctx.doc, ctx.doc.layers[node.layer]?.color)
      // A tag writes what the object it is the tag of says (`tagOfValues`), and may point at it (`tagLeader`).
      const tagged = node.of ? tagOfValues(ctx.doc, node, ctx.registry) : ctx.tagged
      const inner = { ...ctx, depth: ctx.depth + 1, ink: placed ?? ctx.ink, tagged }
      const local = childrenOf(ctx.doc, component.id)
        .filter((child) => isVisible(ctx.doc, child))
        .flatMap((child) => nodePrimitives(child, inner))
      const drawn = local.map((p) => transformPrimitive(p, node))
      return node.of ? [...drawn, ...tagLeader(ctx.doc, node, local, ctx.registry)] : drawn
    },
    move: moveXY,
    snapPoints: (node) => [{ x: node.x, y: node.y }],
    transform: (node, t) => ({ ...t.point(node), rotation: t.angle(node.rotation), ...(t.mirror ? { flipX: !node.flipX } : {}), ...(t.scale === 1 ? {} : { scale: tidy((node.scale ?? 1) * t.scale) }) }),
  },
  parametric: {
    primitives: (node, ctx) => {
      const own = parametricPrimitives(node, ctx)
      // One made of a material as a wall is: what it draws closed, unfilled, is its mass, painted with the walls of that material.
      const union = ctx.registry.parametric.get(node.kind)?.material ? `wall:${wallMaterialOf(ctx.doc, node) ?? ''}` : undefined
      const massed = (p: Primitive): Primitive => (union && p.kind === 'path' && p.closed && p.fill === undefined ? { ...p, union, fill: WALL_FILL } : p)
      return [...own.map((p) => massed(transformPrimitive(p, node))), ...heightLabel(node, own, ctx), ...captionOf(node, ctx)]
    },
    move: moveXY,
    // One whose kind says which of its lengths is its size along its X axis (a door's or a window's
    // width) has the two ends of that size to drag, on that axis: each moves alone, the other
    // staying where it is, so the object is stretched along a wall rather than scaled.
    // One that writes beside itself (`caption`) has a grip on what it writes, after those.
    handles: (node, registry) => {
      const size = stretchOf(node, registry)
      const ends = size ? [applyTransform({ x: 0, y: 0 }, node), applyTransform({ x: size.value, y: 0 }, node)] : []
      const caption = captionAt(node, registry)
      return caption ? [...ends, caption] : ends
    },
    moveHandle: (node, index, p, registry) => {
      const size = stretchOf(node, registry)
      if (index === (size ? 2 : 0)) {
        const kind = registry?.parametric.get(node.kind)
        if (!kind?.caption) return {}
        const local = inverseTransform(p, node)
        const tidy = (n: number) => Math.round(n)
        return { props: { ...node.props, ...kind.caption.move(registry!.resolveProps(kind, node.props), { x: tidy(local.x), y: tidy(local.y) }) } }
      }
      if (!size) return {}
      const tidy = (n: number) => Math.round(n * 1000) / 1000
      if (size.free) {
        // The end dragged goes where the pointer is, the other stays: the object lies between them.
        const [start, end] = index === 1 ? [applyTransform({ x: 0, y: 0 }, node), p] : [p, applyTransform({ x: size.value, y: 0 }, node)]
        const length = Math.max(MIN_STRETCH, dist(start, end))
        const angle = (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI + (node.flipX ? 180 : 0)
        return { x: tidy(start.x), y: tidy(start.y), rotation: tidy(((angle % 360) + 360) % 360), props: { ...node.props, [size.key]: tidy(length) } }
      }
      // Where the pointer is along the object's own X axis; how far off that axis it is does not count.
      const along = inverseTransform(p, node).x
      if (index === 1) return { props: { ...node.props, [size.key]: tidy(Math.max(MIN_STRETCH, along)) } }
      // The start moves, and the insertion point with it: the end stays where it was.
      const start = Math.min(along, size.value - MIN_STRETCH)
      const at = applyTransform({ x: start, y: 0 }, node)
      return { x: tidy(at.x), y: tidy(at.y), props: { ...node.props, [size.key]: tidy(size.value - start) } }
    },
    transform: (node, t, registry) => {
      const patch: Record<string, unknown> = { ...t.point(node), rotation: t.angle(node.rotation), ...(t.mirror ? { flipX: !node.flipX } : {}) }
      const kind = registry.parametric.get(node.kind)
      if (t.scale !== 1 && kind) {
        // A door twice the size is a door with twice the width, not a stretched drawing of one.
        const props: Record<string, unknown> = { ...node.props }
        for (const param of kind.params) {
          // The lengths in each row of a list too: a tall unit's sections.
          if (param.type === 'list' && Array.isArray(props[param.key])) {
            const lengths = (param.items ?? []).filter((item) => item.unit === 'length' && typeof item.default === 'number')
            props[param.key] = (props[param.key] as unknown[]).map((row) =>
              row && typeof row === 'object' ? { ...row, ...Object.fromEntries(lengths.flatMap((item) => (typeof (row as Record<string, unknown>)[item.key] === 'number' ? [[item.key, t.length((row as Record<string, number>)[item.key])]] : []))) } : row,
            )
            continue
          }
          if (param.unit !== 'length' || typeof param.default !== 'number') continue
          const value = props[param.key]
          props[param.key] = t.length(typeof value === 'number' ? value : param.default)
        }
        patch.props = props
      }
      return patch
    },
  },
}

/** The least a parametric object is stretched to, in mm. */
const MIN_STRETCH = 10

/** The length a parametric object is stretched by along its X axis, as its kind says (`size`), and what it is now; null for a kind that says none. */
function stretchOf(node: NodeOf<'parametric'>, registry: Registry | undefined): { key: string; value: number; free: boolean } | null {
  const kind = registry?.parametric.get(node.kind)
  const key = kind?.size?.x
  if (!kind || !key) return null
  const value = Number(registry!.resolveProps(kind, node.props)[key])
  return Number.isFinite(value) ? { key, value, free: kind.size?.free === true } : null
}

/** An edge of a parametric object dragged as a wall's are: an end, along it, or a long side, across it (`stretchEdges`). */
export type StretchEdge = 'start' | 'end' | 'left' | 'right'

/**
 * The edges of a parametric object that are dragged as a wall's are, in the drawing: for one whose
 * two ends lie anywhere (`size.free`, a lintel), the lines across its two ends, which make it longer
 * or shorter, its direction kept; and for one with a size across (`size.across`), its two long
 * sides, which make it wider or narrower, the side across staying where it is. 'left' is the side
 * of its own -Y. None for any other object (a door keeps its ends' grips alone).
 */
export function stretchEdges(node: NodeOf<'parametric'>, registry: Registry): { edge: StretchEdge; line: [Vec2, Vec2] }[] {
  const size = stretchOf(node, registry)
  const kind = registry.parametric.get(node.kind)
  if (!size || !kind) return []
  const props = registry.resolveProps(kind, node.props)
  const across = kind.size?.across?.(props)
  if (!size.free && !across) return []
  const width = across ? across.width : NaN
  // Across, as wide as its size there; else as wide as it draws itself, its words left out.
  let [top, bottom] = [-width / 2, width / 2]
  if (!Number.isFinite(width)) {
    let box: Bounds | null = null
    try {
      box = kind.build(props, {}).reduce<Bounds | null>((b, p) => (p.kind === 'text' ? b : unionBounds(b, primitiveBounds(p))), null)
    } catch {
      box = null
    }
    if (!box || box.maxY - box.minY <= 0) return []
    ;[top, bottom] = [box.minY, box.maxY]
  }
  const L = size.value
  const at = (x: number, y: number) => applyTransform({ x, y }, node)
  const edges: { edge: StretchEdge; line: [Vec2, Vec2] }[] = []
  if (size.free) edges.push({ edge: 'start', line: [at(0, top), at(0, bottom)] }, { edge: 'end', line: [at(L, top), at(L, bottom)] })
  if (Number.isFinite(width)) edges.push({ edge: 'left', line: [at(0, top), at(L, top)] }, { edge: 'right', line: [at(0, bottom), at(L, bottom)] })
  return edges
}

/**
 * What dragging an edge of a parametric object (`stretchEdges`) to `p` makes of it: an end goes along
 * it to there, the other end staying; a long side goes across to there, the other side staying, its
 * size across changing and its axis moving to the middle. `round` rounds the new size (to the steps
 * of the zoom), before it is placed.
 */
export function stretchEdgePatch(node: NodeOf<'parametric'>, registry: Registry, edge: StretchEdge, p: Vec2, round: (n: number) => number = (n) => n): Record<string, unknown> {
  const size = stretchOf(node, registry)
  const kind = registry.parametric.get(node.kind)
  if (!size || !kind) return {}
  const tidy = (n: number) => Math.round(n * 1000) / 1000
  const local = inverseTransform(p, node)
  if (edge === 'end') return { props: { ...node.props, [size.key]: tidy(Math.max(MIN_STRETCH, round(local.x))) } }
  if (edge === 'start') {
    const length = Math.max(MIN_STRETCH, round(size.value - local.x))
    const at = applyTransform({ x: size.value - length, y: 0 }, node)
    return { x: tidy(at.x), y: tidy(at.y), props: { ...node.props, [size.key]: tidy(length) } }
  }
  const across = kind.size?.across?.(registry.resolveProps(kind, node.props))
  if (!across || !Number.isFinite(across.width)) return {}
  const { key, width } = across
  // The side across stays; the one dragged goes to the pointer, never past it.
  const fixed = edge === 'left' ? width / 2 : -width / 2
  const wide = Math.max(MIN_STRETCH, round(edge === 'left' ? fixed - local.y : local.y - fixed))
  const middle = fixed + (edge === 'left' ? -wide : wide) / 2
  const at = applyTransform({ x: 0, y: middle }, node)
  return { x: tidy(at.x), y: tidy(at.y), props: { ...node.props, [key]: tidy(wide) } }
}

// Elevations read where furniture is from how it is drawn.
drawElevationsWith((node, doc, registry) => nodePrimitives(node, { doc, registry, depth: 0 }))

export function kindOf(node: Node): NodeKind<any> {
  return KINDS[node.type]
}

/** Where a straight wall's left face starts, and the way it runs: what an insulation's zigzag is laid from. */
function wallFrame(wall: NodeOf<'wall'>): { x: number; y: number; rotation: number } {
  const along = Math.atan2(wall.b.y - wall.a.y, wall.b.x - wall.a.x)
  const right = { x: -Math.sin(along), y: Math.cos(along) }
  const left = -wallSides(wall).left
  return { x: wall.a.x + right.x * left, y: wall.a.y + right.y * left, rotation: (along * 180) / Math.PI }
}

/** What backs the closed shapes of a component or an object that have no fill: the white of the paper. */
export const OBJECT_FILL = '#ffffff'

/**
 * A component or an object is a solid thing: a chair hides the floor it stands on. Each of its
 * closed shapes that has no fill of its own is backed with paper white, faded as much as the
 * see-through groups the shape is in; these go under all its lines, so that one shape of the
 * object never hides the lines of another. A shape given the fill 'none' is see-through.
 */
export function objectBacking(prims: Primitive[]): Primitive[] {
  return prims.flatMap((p): Primitive[] =>
    (p.kind === 'path' ? p.closed && p.points.length > 2 : p.kind === 'ellipse') && p.fill === undefined && !p.backdrop
      ? [{ ...p, fill: fadeColor(OBJECT_FILL, p.faded ?? 1), stroke: 'none', dash: undefined }]
      : [],
  )
}

/**
 * Whether what is inside a container is drawn as a solid object wherever it is placed, as
 * `objectBacking` says: inside a component, unless it is what papers draw on every sheet, which
 * they draw as it is.
 */
export function drawnSolid(doc: Document, containerId: string | null): boolean {
  const root = rootOf(doc, containerId)
  return root?.type === 'component' && !root.sheet
}

/**
 * The primitives of a node with styles resolved: the node's own style wins, then what the kind
 * specified, then the layer color, then the default ink. Primitives marked `own` skip the first step.
 */
export function nodePrimitives(node: Node, ctx: KindContext): Primitive[] {
  // References to shared colours are followed here, once, for whatever the kind and the style say;
  // so is "the layer's colour", which is that of the node's layer, or what it would be drawn in without one.
  const layerColor = resolveColor(ctx.doc, node.layer === undefined ? undefined : ctx.doc.layers[node.layer]?.color)
  const paint = (value: string | undefined) => resolveColor(ctx.doc, value, layerColor ?? ctx.ink ?? DEFAULT_INK)
  // A room's floor takes the colour and pattern of its material, unless it gives its own.
  const floorOf = node.type === 'room' ? floorMaterialOf(ctx.doc, node) : undefined
  const material = floorOf ? ctx.doc.materials?.[floorOf] : undefined
  const floored = material && { ...(material.fill === undefined ? {} : { fill: material.fill }), ...(material.pattern === undefined ? {} : { pattern: material.pattern }) }
  // A wall takes the look of its material, or of the default material, unless it gives its own.
  // A wall of no material is not specified: drawn as walls are (white), on the screen as on paper.
  // A slab takes it likewise, inside its outline (its kind draws where).
  const wallOf = node.type === 'wall' || (node.type === 'slab' && !node.hole) || (node.type === 'parametric' && ctx.registry.parametric.get(node.kind)?.material) ? wallMaterialOf(ctx.doc, node) : undefined
  const made = wallOf ? ctx.doc.materials?.[wallOf] : undefined
  const walled = made && { ...(made.fill === undefined ? {} : { fill: made.fill }), ...(made.pattern === undefined ? {} : { pattern: made.pattern }) }
  // A dimension takes from its style what the style defines, and keeps what it says for itself.
  const style = node.type === 'dimension' ? styledDimension(ctx.doc, node).style : floored ? { ...floored, ...node.style } : walled ? { ...walled, ...node.style } : node.style
  const styled = kindOf(node)
    .primitives(node, ctx)
    .map((p) => {
      // A merged shape that is only filled, or only drawn, stays so whatever the style says: it is
      // one half of a wall whose outline is drawn edge by edge.
      const split = p.kind === 'path' && p.union !== undefined
      const stroke = split && p.stroke === 'none' ? 'none' : (paint(p.own ? p.stroke : p.over ? (p.stroke ?? style?.stroke) : (style?.stroke ?? p.stroke)) ?? layerColor ?? ctx.ink ?? DEFAULT_INK)
      // So does a line drawn over the shape that says it has no fill, as between the layers of a wall: a fill of the style would fill the curve it makes.
      const fill = (split || p.over) && p.fill === 'none' ? 'none' : paint(p.own ? p.fill : (style?.fill ?? p.fill))
      // A part of a text in a colour of its own: a shared colour or the layer's followed here too.
      const runs = p.kind === 'text' && p.runs?.some((run) => run.color !== undefined) ? { runs: p.runs.map((run) => (run.color === undefined ? run : { ...run, color: paint(run.color) })) } : {}
      return {
        ...p,
        ...runs,
        stroke,
        strokeWidth: (p.own ? p.strokeWidth : p.over ? (p.strokeWidth ?? style?.strokeWidth) : (style?.strokeWidth ?? p.strokeWidth)) ?? 1,
        fill: fill === 'stroke' ? stroke : fill,
        dash: p.own ? p.dash : p.over ? (p.dash ?? style?.dash) : (style?.dash ?? p.dash),
      }
    })
  // The pattern of the fill: strokes inside each closed shape, cut to it, over its colour. It is laid
  // from the origin of the drawing, so that walls of one material run on into each other with
  // nothing to show where; but the zigzag of an insulation runs along a straight wall, from one
  // face to the other, as the sign for it is drawn.
  const pattern = style?.pattern
  const fitted = pattern && fillDefinition(pattern)?.alongWall && node.type === 'wall' && !node.bulge ? wallFrame(node) : undefined
  const laid = pattern && fitted ? { ...pattern, spacing: (node as NodeOf<'wall'>).thickness, angle: 0 } : pattern
  const frame = fitted
  const ink = pattern && fadeColor(paint(pattern.stroke) ?? HATCH_INK, pattern.opacity ?? 1)
  // The pattern's own weight; a fill of a drawing made before patterns carried one may still give its own.
  const laidDefinition = pattern ? fillDefinition(pattern) : undefined
  const weight = pattern ? (pattern.strokeWidth ?? laidDefinition?.strokeWidth ?? HATCH_WEIGHT) : HATCH_WEIGHT
  const picture = pictureOfFill(pattern)
  const pictureAsset = picture ? ctx.doc.assets?.[picture.asset] : undefined
  const hatching: Primitive[] = pattern
    ? styled.flatMap((p): Primitive[] => {
        // A merged shape that is only an outline (a wall whose layers fill it) is not a fill to lay a pattern on.
        if (p.own || (p.kind === 'path' && p.union !== undefined && p.fill === 'none')) return []
        // Nor is a line drawn over the shape that says it has no fill (a slab's outline, over its floor).
        if (p.over && p.fill === 'none' && !p.backdrop) return []
        const shape = p.kind === 'path' && p.closed ? p.points : p.kind === 'ellipse' ? ellipseArc({ ...p, from: 0, to: 360 }).slice(0, -1) : []
        // One list of outlines for all the strokes of a shape: thousands of copies of it were garbage to collect.
        const clip = [...(p.clip ?? []), shape]
        const merged = p.kind === 'path' && p.union !== undefined ? { merged: true } : {}
        // A picture laid in rows: one primitive over the shape, which renderers paint from the picture.
        if (picture) {
          if (!pictureAsset) return []
          const opacity = pattern!.opacity !== undefined && pattern!.opacity < 1 ? { opacity: pattern!.opacity } : {}
          return [{ kind: 'path', points: shape, closed: true, stroke: 'none', fill: 'none', own: true, texture: true, backdrop: p.backdrop, clip, ...merged, picture: { href: assetUrl(pictureAsset), width: picture.width, height: picture.height, offset: picture.offset, angle: picture.angle, origin: { x: 0, y: 0 }, ...opacity } }]
        }
        // Strokes of no opacity at all show nothing (a pattern hidden by its colour): not laid, where a
        // plan whose concrete was so hidden drew some 180,000 strokes, four in five of all it drew (#97).
        if (unseenColor(ink)) return []
        const drawn: { step: number; laid?: HatchLaid } = { step: 0 }
        const strokes = patternStrokes(shape, laid!, frame, drawn)
        // How far apart its strokes lie as drawn (no finer than the pattern's finest, widened over a large shape), not as asked.
        const pitch = laidDefinition && drawn.step > 0 ? patternPitch(laidDefinition) * drawn.step : undefined
        const hatch = drawn.laid ? { hatch: drawn.laid } : {}
        return strokes.map((points): Primitive => ({ kind: 'path', points, stroke: ink, strokeWidth: weight, own: true, texture: true, ...(pitch ? { pitch } : {}), ...hatch, backdrop: p.backdrop, clip, ...merged }))
      })
    : []
  const solid = node.type === 'instance' || node.type === 'parametric'
  const backing = solid ? objectBacking(styled) : []
  // Last of all, so modifiers work on the node as it would otherwise be drawn.
  const drawn = applyModifiers(node, [...backing, ...styled, ...hatching], ctx.registry)
  return kindOf(node).screenOnly ? drawn.map((p) => ({ ...p, screen: true })) : drawn
}

/** The operations that translate a node by `d`. For a group that means moving everything inside it. */
export function moveOps(doc: Document, node: Node, d: Vec2): Op[] {
  if (node.type === 'group') {
    const own = movedModifiers(node, d)
    return [...childrenOf(doc, node.id).flatMap((child) => moveOps(doc, child, d)), ...(own.modifiers ? [{ op: 'update_node' as const, id: node.id, patch: own }] : [])]
  }
  // A mosaic goes with what it holds, laid out in it.
  if (node.type === 'mosaic') return [{ op: 'update_node', id: node.id, patch: movePatch(node, d) }, ...childrenOf(doc, node.id).flatMap((child) => moveOps(doc, child, d))]
  return [{ op: 'update_node', id: node.id, patch: movePatch(node, d) }]
}

/** The patch that translates one node by `d`, its modifiers with it. For a group this is only its own modifiers. */
export function movePatch(node: Node, d: Vec2): Record<string, unknown> {
  return { ...kindOf(node).move(node, d), ...movedModifiers(node, d) }
}

export function lengthOf(node: { a: Vec2; b: Vec2 }): number {
  return len(sub(node.b, node.a))
}
