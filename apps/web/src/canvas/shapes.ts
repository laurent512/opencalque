import { add, arcThrough, childrenOf, ordersAt, DEFAULT_PAPER_SCALE, dist, len, levelModifier, levelsModifier, levelsOn, nextCaptionNumber, norm, pageOf, PAPER_FORMATS, paperSize, perp, rootOf, scale, sub, viewPlacement, wallArc, wallEdgeLines, wallMiddle, wallSides, type Document, type NodeInput, type NodeOf, type Op, type SnapKind, type Style, type Vec2 } from '@opencalque/core'
import { dimensionToolLook } from '../actions'
import { registry } from '../extensions'
import { t } from '../i18n'
import type { Tool } from '../tools'
import { formatLength, formatNumber, unit } from '../units'
import type { Overlay, SizeLabel, AngleMark } from './draw'
import { BOXES, FORMAT_REACH } from './gesture'
import { layerHere } from '../store'
import { viewUnder } from './ElevationLabels'
import { usePrefs } from '../prefs'
import { get } from './runtime'

/* What the drawing tools make, and the sizes and labels shown while they make it. */

export const round = (n: number) => Math.round(n * 1000) / 1000

/** What a snap is called beside its mark. A point of an object needs no name. */
export const snapName = (kind: SnapKind): string | undefined =>
  kind === 'centre' ? t('Centre') : kind === 'quadrant' ? t('Quadrant') : kind === 'middle' ? t('Middle') : kind === 'crossing' ? t('Crossing') : kind === 'perpendicular' ? t('Perpendicular') : kind === 'tangent' ? t('Tangent') : kind === 'edge' ? t('On the line') : kind === 'aligned' ? t('Lined up') : kind === 'extension' ? t('Extension') : kind === 'parallel' ? t('Parallel') : undefined

/**
 * Applies the sizes typed in the quick bar to where a shape would end: a typed size wins over
 * the pointer, which still chooses the direction (and the size that was not typed).
 */
export function constrain(tool: Tool, start: Vec2, p: Vec2, free = false): Vec2 {
  const { a, b } = get().drawLocks
  if (a === undefined && b === undefined) return tool === 'paper' && !free ? (paperFormats(start, p).find((f) => f.active)?.b ?? p) : p
  const d = sub(p, start)
  if (BOXES.includes(tool)) {
    return { x: start.x + (a === undefined ? d.x : d.x < 0 ? -a : a), y: start.y + (b === undefined ? d.y : d.y < 0 ? -b : b) }
  }
  // Angles are entered counter-clockwise, as on paper; Y grows downward in the drawing.
  const angle = b === undefined ? Math.atan2(d.y, d.x) : (-b * Math.PI) / 180
  const length = a ?? len(d)
  return { x: round(start.x + Math.cos(angle) * length), y: round(start.y + Math.sin(angle) * length) }
}

/**
 * The standard formats a paper could take while it is pulled from `start` towards `p`: upright
 * when the pointer is further down than across, lying otherwise, and on whichever side of the
 * first corner the pointer is. The one whose far corner the pointer is close to is `active`.
 * Only the series of the preferences is offered: ISO, ARCH and ANSI together would crowd the view.
 */
export function paperFormats(start: Vec2, p: Vec2): NonNullable<Overlay['ghosts']> {
  const { paperScale, view } = get()
  const d = sub(p, start)
  const landscape = Math.abs(d.x) >= Math.abs(d.y)
  let nearest = FORMAT_REACH / view.zoom
  let active = ''
  const series = usePrefs.getState().paperSeries
  const formats = PAPER_FORMATS.filter((format) => format.series === series).map((format) => {
    const size = paperSize(format.name, landscape, paperScale)!
    const b = { x: start.x + (d.x < 0 ? -size.width : size.width), y: start.y + (d.y < 0 ? -size.height : size.height) }
    if (dist(b, p) < nearest) {
      nearest = dist(b, p)
      active = format.name
    }
    return { a: start, b, label: format.name }
  })
  return formats.map((format) => ({ ...format, active: format.label === active }))
}

/**
 * `p` brought onto the nearest of the eight directions from `from` (across, up and down, and the
 * diagonals), at the same distance. Used where nothing else is snapped to, as on a scanned plan.
 */
export function straighten(from: Vec2, p: Vec2): Vec2 {
  const d = sub(p, from)
  const angle = Math.round(Math.atan2(d.y, d.x) / (Math.PI / 4)) * (Math.PI / 4)
  return { x: round(from.x + Math.cos(angle) * len(d)), y: round(from.y + Math.sin(angle) * len(d)) }
}

/** The two sizes of a shape from `start` to `p`, as the quick bar shows them, and the labels drawn beside it. */
export function sizes(tool: Tool, start: Vec2, p: Vec2): { live: { a: number; b: number }; labels: SizeLabel[]; angle?: AngleMark } {
  const d = sub(p, start)
  if (BOXES.includes(tool)) {
    const box = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), width: Math.abs(d.x), height: Math.abs(d.y) }
    return { live: { a: box.width, b: box.height }, labels: boxLabels(box) }
  }
  const angle = (Math.round((Math.atan2(-d.y, d.x) * 1800) / Math.PI) / 10 + 360) % 360
  if (len(d) < 1e-6) return { live: { a: 0, b: 0 }, labels: [] }
  // The length runs along the line, on its upper side and the right way up.
  let turn = (Math.atan2(d.y, d.x) * 180) / Math.PI
  if (turn > 90 || turn <= -90) turn += 180
  const up = { x: Math.sin((turn * Math.PI) / 180), y: -Math.cos((turn * Math.PI) / 180) }
  const length: SizeLabel = { at: { x: (start.x + p.x) / 2, y: (start.y + p.y) / 2 }, dx: up.x * 16, dy: up.y * 16, text: formatLength(len(d)), rotation: turn }
  // The way from one point of a curve or an arc to the next is not the way the line drawn goes, nor
  // is a circle's radius: they have no angle to show.
  const straight = tool !== 'curve' && tool !== 'arc' && tool !== 'circle'
  return { live: { a: len(d), b: angle }, labels: [length], ...(straight ? { angle: { at: start, degrees: angle } } : {}) }
}

/** A width under a box and a height to its right. */
export function boxLabels(box: { x: number; y: number; width: number; height: number }): SizeLabel[] {
  return [
    { at: { x: box.x + box.width / 2, y: box.y + box.height }, dx: 0, dy: 18, text: formatLength(box.width) },
    { at: { x: box.x + box.width, y: box.y + box.height / 2 }, dx: 18, dy: 0, text: formatLength(box.height), rotation: -90 },
  ]
}

/**
 * What is written above a selected paper: its scale, as "1:100". Its format is in the panel, and
 * its size in the drawing says nothing a format and a scale do not.
 */
export function paperLabel(paper: { x: number; y: number; width: number; height: number; scale?: number }): SizeLabel[] {
  return [{ at: { x: paper.x + paper.width / 2, y: paper.y }, dx: 0, dy: -18, text: `1:${formatNumber(paper.scale ?? DEFAULT_PAPER_SCALE)}` }]
}

/** What the Fill area tool fills with when the bar gives no fill: a hatch of lines, as CAD programs hatch an area. */
export const AREA_HATCH = { kind: 'Lines' } as const

/**
 * The look given to what is drawn next, as chosen in the bar above the tools: the colour, weight
 * and kind of its lines (a text takes only the colour: `lined` false) and, for a closed shape, its
 * fill. Nothing at all when its lines are left plain, in the layer's colour, and it has no fill.
 */
export function currentStyle(closed = false, lined = true): { style?: Style } {
  const { drawColor, drawWidth, drawDash, drawFill, drawPattern } = get()
  const style = {
    ...(drawColor ? { stroke: drawColor } : {}),
    ...(lined && drawWidth !== null ? { strokeWidth: drawWidth } : {}),
    ...(lined && drawDash ? { dash: drawDash } : {}),
    ...(closed && drawFill ? { fill: drawFill } : {}),
    ...(closed && drawPattern ? { pattern: drawPattern } : {}),
  }
  return Object.keys(style).length > 0 ? { style } : {}
}

/**
 * Whether what is selected is only rooms. A room is its walls' and has nothing of its own to scale
 * or turn (only its name, which is moved), so the box around it has no grips; nor is a press in
 * it, on its floor, a press on it: the floor is not clickable, so that what is on it is.
 */
export const roomsOnly = (doc: Document, selection: string[]) => selection.length > 0 && selection.every((id) => doc.nodes[id]?.type === 'room')

/** The pointer that says a drag resizes along `d`, whichever way that points. */
export function resizeCursor(d: Vec2): string {
  const angle = ((((Math.atan2(d.y, d.x) * 180) / Math.PI) % 180) + 180) % 180
  const nearest = [0, 45, 90, 135, 180].reduce((best, a) => (Math.abs(angle - a) < Math.abs(angle - best) ? a : best), 0)
  return nearest === 45 ? 'nwse-resize' : nearest === 90 ? 'ns-resize' : nearest === 135 ? 'nesw-resize' : 'ew-resize'
}

/** The steps a dragged face changes a thickness by: at least 3 pixels of screen each, so 1 mm close up and 25 mm far out. */
export const thicknessStep = (zoom: number) => [1, 5, 10, 25, 50, 100].find((step) => step * zoom >= 3) ?? 100

/** The way across a wall towards its right face, where its middle line is nearest to `p`. */
export function wallNormal(wall: NodeOf<'wall'>, p: Vec2): Vec2 {
  const arc = wallArc(wall)
  return arc ? scale(norm(sub(p, arc.centre)), -Math.sign(arc.sweep)) : perp(norm(sub(wall.b, wall.a)))
}

/** Where a long face of a wall is across its line: to the right is positive. */
export const faceAcross = (wall: NodeOf<'wall'>, side: 'left' | 'right'): number => (side === 'right' ? wallSides(wall).right : -wallSides(wall).left)

/**
 * A long face of a wall as it is drawn: its stretches between doors and windows, each from where
 * the corner at one end leaves it to where the corner at the other takes it, which at a mitre is
 * past the end of the wall's line or short of it.
 */
export const faceOf = (wall: NodeOf<'wall'>, doc: Document, side: 'left' | 'right'): Vec2[][] => wallEdgeLines(wall, doc, registry, side)

/** The thickness of a wall, written outside the face that is dragged, halfway along it and the right way up. */
export function thicknessLabel(wall: NodeOf<'wall'>, side: 'left' | 'right'): SizeLabel {
  const middle = wallMiddle(wall)
  const out = scale(wallNormal(wall, middle), side === 'right' ? 1 : -1)
  let turn = (Math.atan2(out.x, -out.y) * 180) / Math.PI
  if (turn > 90 || turn <= -90) turn += 180
  return { at: add(middle, scale(wallNormal(wall, middle), faceAcross(wall, side))), dx: out.x * 18, dy: out.y * 18, text: formatLength(wall.thickness), rotation: turn }
}

/**
 * The operation that adds a wall between two clicked points. Drawn along a face, the wall keeps
 * that face as its line (`justify`): the points clicked are its corners, and it lies to the other
 * side of them, so the walls of a run drawn by their inner face keep it flush whatever their
 * thicknesses.
 */
export function wallOps(id: string, a: Vec2, b: Vec2, railing = false): Op[] {
  const { wallJustify, railingThickness, railingHeight, railingStyle, railingMaterial, doc } = get()
  const { material: ofWallTool, ...node } = shape('wall', id, a, b) as NodeInput & { material?: string }
  // A railing is of the railing tool's own material, not of the wall tool's.
  const material = railing ? (railingMaterial && doc.materials?.[railingMaterial] ? railingMaterial : undefined) : ofWallTool
  return [
    {
      op: 'add_node',
      node: {
        ...node,
        ...(material ? { material } : {}),
        ...(railing ? { thickness: railingThickness, height: railingHeight, railing: true, ...(railingStyle !== 'solid' ? { railingStyle } : {}) } : {}),
        ...(wallJustify === 'center' ? {} : { justify: wallJustify }),
      } as NodeInput,
    },
  ]
}

/** The node a two-point tool makes from its two points. */
export function shape(tool: Tool, id: string, a: Vec2, b: Vec2, offset = 0): NodeInput {
  const { scope, wallThickness, wallMaterial, annotationTemplate, gridlineTemplate, paperScale, base, doc, openPlan } = get()
  // In a plan view gone into, a dimension or a note is the view's own, in the plan's coordinates: drawn in it only.
  const own = openPlan && (tool === 'dimension' || tool === 'annotation') && (base ?? doc).nodes[openPlan.id]?.type === 'planview' ? openPlan.id : null
  const common = { id, parent: own ?? scope, ...layerHere(), ...(tool !== 'dimension' && tool !== 'paper' && tool !== 'mosaic' && tool !== 'planview' ? currentStyle(tool === 'rect' || tool === 'ellipse' || tool === 'circle') : {}) }
  switch (tool) {
    case 'paper': {
      // Counted in the drawing as it was before this paper started to be drawn.
      const count = Object.values((base ?? doc).nodes).filter((n) => n.type === 'paper').length
      const name = t('Paper {n}', { n: String(count + 1).padStart(2, '0') })
      return { ...common, type: 'paper', name, scale: paperScale, titleBlock: {}, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }
    }
    case 'mosaic': {
      const count = Object.values((base ?? doc).nodes).filter((n) => n.type === 'mosaic').length
      const [width, height] = [Math.abs(b.x - a.x), Math.abs(b.y - a.y)]
      // Three columns and two rows of places to drop pictures in; its gap a sixtieth of its shorter side, in round millimetres: one that shows at any scale it is drawn at.
      const gap = Math.max(1, Math.round(Math.min(width, height) / 60))
      return { ...common, type: 'mosaic', name: t('Mosaic {n}', { n: String(count + 1).padStart(2, '0') }), x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width, height, columns: 3, rows: 2, gap }
    }
    case 'planview': {
      // Of the part of the plan between the corners, put beside it on the right, as large: moved and sized afterwards.
      const count = Object.values((base ?? doc).nodes).filter((n) => n.type === 'planview').length
      const area = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.max(1, Math.abs(b.x - a.x)), height: Math.max(1, Math.abs(b.y - a.y)) }
      const gap = Math.max(500, Math.round(area.width / 5 / 100) * 100)
      return { id, parent: scope, ...layerHere(), type: 'planview', name: t('Plan view {n}', { n: String(count + 1) }), area, x: area.x + area.width + gap, y: area.y }
    }
    case 'wall':
      // Of the material last chosen for the tool, when this drawing has it: the choice outlives the drawing.
      return { ...common, type: 'wall', a, b, thickness: wallThickness, ...(wallMaterial && doc.materials?.[wallMaterial] ? { material: wallMaterial } : {}) }
    case 'divider':
      return { id, parent: scope, ...layerHere(), type: 'divider', a, b }
    case 'lintel': {
      // The lintel of the architecture extension, lying from the first point to the second.
      const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
      return { id, parent: scope, ...layerHere(), type: 'parametric', kind: 'arch.lintel', props: { length: Math.max(1, round(dist(a, b))) }, x: a.x, y: a.y, rotation: round(((angle % 360) + 360) % 360) } as NodeInput
    }
    case 'breakthrough':
    case 'slot':
    case 'roofopening': {
      // An opening or a slot in a ceiling or a floor, or a roof opening, filling the rectangle between the two corners, numbered after the others.
      const placing = get().placing
      const kind = placing?.type === 'parametric' ? placing.kind : 'arch.slabopening'
      const props = { ...(placing?.type === 'parametric' ? placing.props : undefined), width: Math.max(1, Math.round(Math.abs(b.x - a.x))), length: Math.max(1, Math.round(Math.abs(b.y - a.y))) }
      // Numbered when it writes its number (a roof opening does not).
      const numbered = registry.parametric.get(kind)?.caption ? { name: nextCaptionNumber(base ?? doc, registry) } : {}
      return { id, parent: scope, ...layerHere(), type: 'parametric', kind, ...numbered, props, x: round((a.x + b.x) / 2), y: round((a.y + b.y) / 2), rotation: 0 } as NodeInput
    }
    case 'construction':
      // Dashed in the colour of its layer, unless given a look of its own afterwards.
      return { id, parent: scope, ...layerHere(), type: 'construction', a, b }
    case 'camera': {
      // Named in the order they are drawn, as papers are: the Perspective panel lists them by name.
      const count = Object.values((base ?? doc).nodes).filter((n) => n.type === 'camera').length
      // With its Visibility modifiers, of the level it stands on and, on a page with levels, of the others: the whole building, every
      // level solid and whole, until set otherwise. What it shows is in sight among its modifiers, not under Add.
      const page = pageOf(base ?? doc, scope)
      const levels = page?.type === 'page' && levelsOn(base ?? doc, page.id).length > 0
      const modifiers = [{ type: levelModifier.type, params: {} }, ...(levels ? [{ type: levelsModifier.type, params: {} }] : [])]
      return { id, parent: scope, ...layerHere(), type: 'camera', name: t('Viewpoint {n}', { n: String(count + 1) }), a, b, modifiers }
    }
    case 'annotation':
      // The tip is the first point clicked, the text goes at the second; the words are typed afterwards.
      return { ...annotationTemplate, ...common, type: 'annotation', a, b, text: '' } as NodeInput
    case 'gridline': {
      // The colour chosen in the bar goes with the template's dash.
      const style = { ...(gridlineTemplate.style as Style | undefined), ...common.style }
      return { label: '', ...gridlineTemplate, ...common, ...(Object.keys(style).length > 0 ? { style } : {}), type: 'gridline', a, b } as NodeInput
    }
    case 'dimension': {
      const look = dimensionToolLook()
      const style = typeof look.dimensionStyle === 'string' ? doc.dimensionStyles?.[look.dimensionStyle] : undefined
      // New dimensions read in the unit the user works in, unless the tool's settings or its style say otherwise; their decimal mark is the drawing's.
      const written = style?.unit === undefined ? { unit: unit() } : {}
      // Drawn on an elevation or a section, from the page, it goes in it, in its coordinates: it moves
      // and grows with it, and says the real length.
      const page = pageOf(base ?? doc, scope)
      const view = page && page.id === scope && !own ? viewUnder(base ?? doc, page.id, a, b) : null
      if (view) {
        const { x, y, scale: s } = viewPlacement(view)
        const local = (p: Vec2) => ({ x: (p.x - x) / s, y: (p.y - y) / s })
        return { ...written, ...look, ...common, parent: view.id, type: 'dimension', a: local(a), b: local(b), offset: offset / s } as NodeInput
      }
      return { ...written, ...look, ...common, type: 'dimension', a, b, offset } as NodeInput
    }
    case 'rect':
      return { ...common, type: 'rect', x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }
    case 'ellipse':
      return { ...common, type: 'ellipse', cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, rx: Math.abs(b.x - a.x) / 2, ry: Math.abs(b.y - a.y) / 2 }
    case 'circle':
      // From its centre to a point it goes through.
      return { ...common, type: 'ellipse', cx: a.x, cy: a.y, rx: round(dist(a, b)), ry: round(dist(a, b)) }
    default:
      return { ...common, type: 'line', a, b }
  }
}

/** The guide to show for a line from `from` to `to`: none unless it is exactly horizontal or vertical. */
export const axisOf = (from: Vec2, to: Vec2): Overlay['axis'] => {
  const flat = Math.abs(to.y - from.y) < 1e-6
  const upright = Math.abs(to.x - from.x) < 1e-6
  return flat === upright ? undefined : { at: from, vertical: upright }
}

/**
 * The slab the slab tool makes of an outline: as thick, as high and of the material its bar says,
 * under everything else on the plan (its outline is drawn under the walls and what stands on it).
 * The floor opening tool's, a slab that is a hole (`hole`), and nothing more: it has no thickness,
 * height nor material.
 */
export function slabNode(id: string, points: Vec2[]): NodeInput {
  const { scope, doc, base, slabThickness, slabHeight, slabMaterial, tool } = get()
  const [order] = ordersAt(childrenOf(base ?? doc, scope), 0, 1)
  if (tool === 'hole') return { id, type: 'slab', parent: scope, ...layerHere(), order, points, hole: true } as NodeInput
  return { id, type: 'slab', parent: scope, ...layerHere(), order, points, ...(slabThickness !== null ? { thickness: slabThickness } : {}), ...(slabHeight !== 0 ? { height: slabHeight } : {}), ...(slabMaterial && doc.materials?.[slabMaterial] ? { material: slabMaterial } : {}) } as NodeInput
}

/** The polyline the line tool makes from the points clicked, or the curve the curve tool makes, through them or pulled by them; the slab tool, its slab once it has three, and the floor opening tool its opening. */
export const polyline = (id: string, points: Vec2[], closed: boolean, slab = get().tool === 'slab' || get().tool === 'hole'): NodeInput => {
  const { scope, tool } = get()
  if (slab && points.length >= 3) return slabNode(id, points)
  if (slab) return { id, type: 'polyline', parent: scope, ...layerHere(), points, closed: false }
  // A curved divider: its two ends, and the points it flows through between them.
  if (tool === 'divider') return { ...shape('divider', id, points[0], points[points.length - 1]), ...(points.length > 2 ? { through: points.slice(1, -1) } : {}) } as NodeInput
  return { id, type: 'polyline', parent: scope, ...layerHere(), points, closed, ...(tool === 'curve' ? { smooth: usePrefs.getState().curveKind === 'pulled' ? ('spline' as const) : true } : {}), ...currentStyle(closed) }
}

/** The arc from `a` to `b` through `p`: an ellipse with a start and an end angle. Three points in line make a line. */
export function arcNode(id: string, a: Vec2, b: Vec2, p: Vec2): NodeInput {
  const arc = arcThrough(a, b, p)
  if (!arc) return shape('line', id, a, b)
  const { scope } = get()
  return { id, type: 'ellipse', parent: scope, ...layerHere(), cx: arc.cx, cy: arc.cy, rx: arc.r, ry: arc.r, from: arc.from, to: arc.to, ...currentStyle() }
}
