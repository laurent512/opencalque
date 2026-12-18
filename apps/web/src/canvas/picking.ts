import { boundsContainPoint, pointInPolygon, framedInCell, laidOutAmong, pictureExtent, type ElevationItem, type ElevationSide, add, alignables, boundsContain, boundsFrame, dist, distToSegment, norm, perp, scale, endLineShown, heldItems, hitTest, isLocked, wallEndsAt, sceneBounds, stretchEdges, sub, wallEdgeLines, wallEndsOf, type Alignable, type StretchEdge, type Bounds, type Document, type Node, type NodeOf, type ResizeFrame, type SceneItem, type Vec2 } from '@opencalque/core'
import { registry } from '../extensions'
import { usePrefs } from '../prefs'
import { toWorld, visibleArea } from '../view'
import { boxGrips, viewArrow, viewKnob } from './draw'
import { flipArrowAt, flipArrows, type FlipArrow } from './flips'
import { END_POINT, FACE_MIN } from './gesture'
import { get, type BoxFrame, type Canvas } from './runtime'
import { faceOf, resizeCursor, roomsOnly } from './shapes'

/* What is under the pointer: the grips of the selection, wall corners, faces and ends, the names of papers. */

/** Where on the screen a point of the drawing is. */
export function onScreen(p: Vec2): Vec2 {
  const { view } = get()
  return { x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y }
}

/** The paper whose name is under a point of the canvas, so a paper can be picked up by its name. */
export function titleAt(c: Canvas, at: Vec2): SceneItem | null {
  const { view } = get()
  const title = c.titles.find((title) => {
    const x = title.at.x * view.zoom + view.x
    const y = title.at.y * view.zoom + view.y
    return at.x >= x - 2 && at.x <= x + Math.max(30, title.text.length * 6.5) && at.y >= y - 20 && at.y <= y - 2
  })
  return (title && c.scene.find((item) => item.id === title.id && !item.locked)) ?? null
}

/**
 * What groups hold, however deeply, each thing an item of its own (`heldItems`), kept while the
 * drawing stays the same: every change makes a new `doc.nodes`. Worked out again at each move of
 * the pointer, over a floor of a few hundred things grouped together, it could not keep up.
 */
const held = new WeakMap<object, Map<string, SceneItem[]>>()
export function heldIn(doc: Document, groupId: string): SceneItem[] {
  let groups = held.get(doc.nodes)
  if (!groups) held.set(doc.nodes, (groups = new Map()))
  let items = groups.get(groupId)
  if (!items) groups.set(groupId, (items = heldItems(doc, groupId, registry)))
  return items
}

/**
 * What a click on `item` takes: a picture or a view of a mosaic is first the mosaic, and itself once
 * the mosaic, or something else of it, is selected (a second click). Anything else is itself.
 */
export function throughMosaic(c: Canvas, item: SceneItem | null): SceneItem | null {
  const parent = item?.node.parent
  const { doc, selection } = get()
  const holder = parent ? doc.nodes[parent] : undefined
  if (!item || holder?.type !== 'mosaic') return item
  if (selection.some((id) => id === holder.id || doc.nodes[id]?.parent === holder.id)) return item
  return c.scene.find((other) => other.id === holder.id) ?? item
}

/**
 * What a point of the canvas is on: what a click there picks up (`item`, an item of the scene),
 * and the thing itself, however deeply it is grouped (`thing`), which a double-click goes to.
 * They differ only on a group.
 */
export function pointedAt(c: Canvas, at: Vec2, world: Vec2): { item: SceneItem; thing: SceneItem } | null {
  const { view, doc } = get()
  const item = throughMosaic(c, titleAt(c, at) ?? hitTest(c.scene, world, 5 / view.zoom))
  if (item?.node.type !== 'group') return item && { item, thing: item }
  return { item, thing: hitTest(heldIn(doc, item.id), world, 5 / view.zoom) ?? item }
}

/**
 * The slab a point of the drawing is inside, or the group holding it, the topmost: a slab's inside is
 * a floor (`backdrop`), which `hitTest` passes through so that what lies on it is picked; where
 * nothing is, a click there is on the slab (`selectDown`), and the pointer shows it.
 */
export function slabUnder(c: Canvas, world: Vec2): SceneItem | null {
  const { doc } = get()
  const inside = (item: SceneItem) => item.node.type === 'slab' && pointInPolygon(world, item.node.points)
  for (let i = c.scene.length - 1; i >= 0; i--) {
    const item = c.scene[i]
    if (item.locked || (item.bounds && !boundsContainPoint(item.bounds, world, 0))) continue
    if (inside(item) || (item.node.type === 'group' && heldIn(doc, item.id).some(inside))) return item
  }
  return null
}

/**
 * The side of the box a view draws the selected object in under a point of the canvas, among those
 * that can be dragged: the line of that side (drawn 3 px outside the object) and a little either side.
 */
export function inViewGripAt(c: Canvas, at: Vec2): { view: NodeOf<'elevation'>; item: ElevationItem; side: ElevationSide } | null {
  let best: { view: NodeOf<'elevation'>; item: ElevationItem; side: ElevationSide; off: number } | null = null
  for (const { view, item, sides } of c.inViewGrips) {
    const p = onScreen({ x: item.box.minX, y: item.box.minY })
    const q = onScreen({ x: item.box.maxX, y: item.box.maxY })
    const [left, right, top, bottom] = [p.x - 3, q.x + 3, p.y - 3, q.y + 3]
    const across = at.y >= top - 5 && at.y <= bottom + 5
    const along = at.x >= left - 5 && at.x <= right + 5
    const offs: Record<ElevationSide, number> = {
      left: across ? Math.abs(at.x - left) : Infinity,
      right: across ? Math.abs(at.x - right) : Infinity,
      top: along ? Math.abs(at.y - top) : Infinity,
      bottom: along ? Math.abs(at.y - bottom) : Infinity,
    }
    for (const side of sides) if (offs[side] <= 5 && (!best || offs[side] < best.off)) best = { view, item, side, off: offs[side] }
  }
  return best && { view: best.view, item: best.item, side: best.side }
}

/** The line across the selected object a view draws (`elevationSplits`) under a point of the canvas, within the width of the object and a little above and below. */
export function inViewSplitAt(c: Canvas, at: Vec2): { view: NodeOf<'elevation'>; item: ElevationItem; index: number; y: number } | null {
  let best: { view: NodeOf<'elevation'>; item: ElevationItem; index: number; y: number; off: number } | null = null
  for (const { view, item, splits } of c.inViewGrips) {
    const [left, right] = [onScreen({ x: item.box.minX, y: 0 }).x, onScreen({ x: item.box.maxX, y: 0 }).x]
    if (at.x < left || at.x > right) continue
    for (const [index, y] of splits.entries()) {
      const off = Math.abs(onScreen({ x: 0, y }).y - at.y)
      if (off <= 4 && (!best || off < best.off)) best = { view, item, index, y, off }
    }
  }
  return best && { view: best.view, item: best.item, index: best.index, y: best.y }
}

/** Which temporary dimension's length is written under a point of the canvas, by its place among those shown (`clearanceLabels`). */
export function clearanceAt(c: Canvas, at: Vec2): number | null {
  const index = c.clearanceLabels.findIndex((box) => at.x >= box.x && at.x <= box.x + box.width && at.y >= box.y && at.y <= box.y + box.height)
  return index < 0 ? null : index
}

/**
 * Whether what is selected holds something locked. It can still be selected from the Structure
 * panel, to be unlocked or changed in the Properties panel; on the drawing it has nothing to drag.
 */
export const lockedAmong = (doc: Document, ids: string[]): boolean => ids.some((id) => doc.nodes[id] && isLocked(doc, doc.nodes[id]))

/** The corner of a draggable modifier outline under a point of the canvas. */
export function frameCornerAt(c: Canvas, at: Vec2): { index: number; corner: number; outline: Vec2[] } | null {
  const { view } = get()
  for (const frame of c.frames) {
    if (!frame.handles) continue
    const corner = frame.outline.findIndex((p) => dist({ x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y }, at) < 7)
    if (corner >= 0) return { index: frame.index, corner, outline: frame.outline }
  }
  return null
}

/**
 * The one picture of a mosaic selected, framed in its cell (`framedInCell`), when a point of the
 * drawing is on the part of it its cell does not show: pressed there, the picture moves in its cell.
 */
export function framingAt(world: Vec2): NodeOf<'image'> | null {
  const { doc, selection, tool } = get()
  const node = tool === 'select' && selection.length === 1 ? doc.nodes[selection[0]] : undefined
  if (!framedInCell(doc, node) || isLocked(doc, node)) return null
  const whole = pictureExtent(node)
  const inside = (b: { x: number; y: number; width: number; height: number }) => world.x >= b.x && world.x <= b.x + b.width && world.y >= b.y && world.y <= b.y + b.height
  return inside(whole) && !inside(node) ? node : null
}

/** The point of `points` nearest a point of the canvas, as its index, within the few pixels it is taken from; -1 for none. Of two in one place, the first. */
function nearestPoint(points: Vec2[], at: Vec2): number {
  let best = -1
  let nearest = 7
  points.forEach((p, index) => {
    const off = dist(onScreen(p), at)
    if (off < nearest) {
      nearest = off
      best = index
    }
  })
  return best
}

/**
 * The wall corner (or free wall end) under a point of the canvas, as the point it is at: an end of
 * the wall selected, else the nearest. What is selected comes before a wall that is not, whose
 * corner shows nothing (the owner's choice): none on a handle of the one thing selected (a slab's
 * corner beside a wall's), nor where that thing is what a press takes (a cupboard in the corner of a room).
 */
export function cornerAt(c: Canvas, at: Vec2): Vec2 | null {
  const { view, selection, tool } = get()
  const own = selection.length === 1 ? c.scene.find((item) => item.id === selection[0] && !item.locked) : undefined
  const nearest = (items: SceneItem[]): Vec2 | null => {
    const ends = items.flatMap((item) => (item.node.type === 'wall' && !item.locked ? [item.node.a, item.node.b] : []))
    return ends[nearestPoint(ends, at)] ?? null
  }
  const mine = own && nearest([own])
  if (mine) return mine
  const corner = nearest([...c.scene].reverse())
  if (!corner || !own || own.node.type === 'wall' || tool !== 'select') return corner
  return handleAt(c, at) >= 0 || hitTest(c.scene, toWorld(at, view), 5 / view.zoom)?.id === own.id ? null : corner
}

/**
 * The end of the one wall selected under the pointer (0 for its start, 1 for its end, as its
 * handles go) where other walls end without being joined to it: set loose, or a lining stopping
 * against them. -1 where there is none, or that end is joined to the walls there, or is alone.
 */
export function looseEndAt(c: Canvas, at: Vec2): number {
  const { view, selection, doc, scope } = get()
  const wall = selection.length === 1 ? doc.nodes[selection[0]] : undefined
  if (wall?.type !== 'wall' || isLocked(doc, wall)) return -1
  for (const [index, end] of (['a', 'b'] as const).entries()) {
    const p = wall[end]
    if (dist({ x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y }, at) >= 7) continue
    const there = wallEndsAt(doc, scope, p)
    if (there.length > 0 && !there.some((one) => one.wall.id === wall.id && one.end === end)) return index
  }
  return -1
}

/**
 * What a move of `nodes` can be lined up by: the box around them with their points, and the
 * same for each other thing in view, inside groups too, taken once, as the move begins. Only what
 * lies on the same sheet as what is moved counts, and the sheet itself; off every sheet, only what
 * is off them all, the sheets among it: a plan, its elevations and its title block on sheets side by
 * side lined up with everything on all of them, and the lines crossed the screen at every move.
 * "Lined up across sheets", in the list of snapping, takes in every sheet in view again.
 */
export function lineUp(c: Canvas, nodes: Node[]): { moving: Alignable | null; others: Alignable[] } {
  const { view, viewport, base, doc } = get()
  const seen = visibleArea(view, viewport)
  const inSight = (box: Bounds) => !seen || (box.maxX >= seen.minX && box.minX <= seen.maxX && box.maxY >= seen.minY && box.minY <= seen.maxY)
  const ids = new Set(nodes.map((n) => n.id))
  const lined = alignables(c.snappable, base ?? doc, registry, ids, inSight)
  if (!lined.moving || usePrefs.getState().alignAcrossSheets) return lined
  const sheets = c.snappable.filter((item): item is SceneItem & { bounds: Bounds } => item.node.type === 'paper' && !!item.bounds && !ids.has(item.id))
  /** The sheet something lies wholly on, the one on top where they overlap, as what moves with a sheet is found; a sheet is not on itself. */
  const sheetOf = (box: Bounds, self?: string) => {
    let on: string | null = null
    for (const sheet of sheets) if (sheet.id !== self && boundsContain(sheet.bounds, box)) on = sheet.id
    return on
  }
  const mine = sheetOf(lined.moving.bounds)
  return { moving: lined.moving, others: lined.others.filter((other) => other.id === mine || sheetOf(other.bounds, other.id) === mine) }
}

/**
 * The box around the selection, when it is one that carries grips: a single object with handles
 * of its own has none. It is upright unless it is the box of one turned object.
 */
export function gripBox(c: Canvas): ResizeFrame | null {
  const s = get()
  // A picture of a mosaic is sized and turned by its cell: it has no grips to do either.
  if (s.tool !== 'select' || s.selection.length === 0 || lockedAmong(s.doc, s.selection) || laidOutAmong(s.doc, s.selection) || (s.selection.length === 1 && (c.handles.length > 0 || c.frame)) || roomsOnly(s.doc, s.selection)) return null
  if (c.ownBox) return c.ownBox
  const bounds = sceneBounds(c.scene.filter((item) => s.selection.includes(item.id)))
  return bounds && boundsFrame(bounds)
}

/** Which grip of that box is under a point of the canvas: a corner (0 to 3), the knob, or none. */
export function gripAt(c: Canvas, at: Vec2): { box: ResizeFrame; corner: number | 'knob' } | null {
  const box = gripBox(c)
  if (!box) return null
  const { corners, knob } = boxGrips(box, get().view)
  if (dist(knob, at) < 8) return { box, corner: 'knob' }
  const corner = corners.findIndex((p) => dist(p, at) < 8)
  return corner >= 0 ? { box, corner } : null
}

/** Where the frame's knob is on the screen. */
function frameKnob(f: BoxFrame): Vec2 {
  const top = onScreen(f.grips[4])
  return { x: top.x + f.up.x * 22, y: top.y + f.up.y * 22 }
}

/** Which grip of the frame of the selected box is under a point of the canvas: one of the eight, the knob, or none. */
export function frameGripAt(c: Canvas, at: Vec2): number | 'knob' | null {
  const { frame } = c
  if (!frame || get().tool !== 'select') return null
  if (dist(frameKnob(frame), at) < 8) return 'knob'
  const index = frame.grips.findIndex((p) => dist(onScreen(p), at) < 7)
  return index >= 0 ? index : null
}

/** The pointer that says which way a grip of the frame resizes, whatever the frame's turn. */
export const frameCursor = (c: Canvas, grip: number): string => (c.frame ? resizeCursor(sub(c.frame.grips[grip], c.frame.centre)) : 'move')

/**
 * The long face of the one selected wall under a point of the canvas, which a press drags to
 * change the wall's thickness from that side. A wall too thin on screen to tell its faces from
 * its middle offers none: it is moved, and zoomed in on to be made thicker.
 */
export function faceAt(c: Canvas, at: Vec2): { wall: NodeOf<'wall'>; side: 'left' | 'right' } | null {
  const s = get()
  const wall = s.tool === 'select' && s.selection.length === 1 ? s.doc.nodes[s.selection[0]] : undefined
  if (wall?.type !== 'wall' || wall.thickness * s.view.zoom < FACE_MIN) return null
  if (c.scene.find((item) => item.id === wall.id)?.locked) return null
  // Within a few pixels of the face, and never so far in that nothing of the middle is left to move the wall by.
  const reach = Math.min(5, (wall.thickness * s.view.zoom) / 4) / s.view.zoom
  // The nearer face, as it is drawn: along its whole length to the corners, and not across doors.
  const p = toWorld(at, s.view)
  const off = (side: 'left' | 'right') => Math.min(Infinity, ...faceOf(wall, s.doc, side).flatMap((line) => line.slice(1).map((q, i) => distToSegment(p, line[i], q))))
  const side = off('right') <= off('left') ? 'right' : 'left'
  return off(side) <= reach ? { wall, side } : null
}

/**
 * The edge of the one selected parametric object dragged as a wall's are (`stretchEdges`: a lintel's
 * ends and long sides) under a point of the canvas, as near as a wall's face is taken; none on one
 * too thin on screen to tell its sides from its middle, which is moved.
 */
export function stretchEdgeAt(c: Canvas, at: Vec2): { node: NodeOf<'parametric'>; edge: StretchEdge; line: [Vec2, Vec2] } | null {
  const s = get()
  const node = s.tool === 'select' && s.selection.length === 1 ? s.doc.nodes[s.selection[0]] : undefined
  if (node?.type !== 'parametric' || c.scene.find((item) => item.id === node.id)?.locked) return null
  const edges = stretchEdges(node, registry)
  if (edges.length === 0) return null
  const p = toWorld(at, s.view)
  const width = Math.min(...edges.map(({ line }) => dist(line[0], line[1])))
  if (width * s.view.zoom < FACE_MIN) return null
  let best: { node: NodeOf<'parametric'>; edge: StretchEdge; line: [Vec2, Vec2] } | null = null
  let nearest = Math.min(5, (width * s.view.zoom) / 4) / s.view.zoom
  for (const { edge, line } of edges) {
    const off = distToSegment(p, line[0], line[1])
    if (off <= nearest) {
      nearest = off
      best = { node, edge, line }
    }
  }
  return best
}

/**
 * The end of the one selected wall whose line across is under a point of the canvas, which a
 * press drags along the wall to make it longer or shorter, its direction kept: a free end, or one
 * where it meets another wall and that line is drawn (the step between two walls in line), the
 * corner then going with it. Only a straight wall's end. The point at the end still moves it anywhere.
 */
export function endAt(c: Canvas, at: Vec2): { wall: NodeOf<'wall'>; end: 'a' | 'b' } | null {
  const s = get()
  const wall = s.tool === 'select' && s.selection.length === 1 ? s.doc.nodes[s.selection[0]] : undefined
  if (wall?.type !== 'wall' || wall.bulge || wall.thickness * s.view.zoom < FACE_MIN || dist(wall.a, wall.b) < 1e-6) return null
  if (c.scene.find((item) => item.id === wall.id)?.locked) return null
  const p = toWorld(at, s.view)
  const reach = Math.min(5, (wall.thickness * s.view.zoom) / 4) / s.view.zoom
  for (const end of ['a', 'b'] as const) {
    if (wallEndsOf(s.doc, wall, end).length !== 1 && !endLineShown(s.doc, wall, end)) continue
    if (dist({ x: wall[end].x * s.view.zoom + s.view.x, y: wall[end].y * s.view.zoom + s.view.y }, at) <= END_POINT) continue
    if (wallEdgeLines(wall, s.doc, registry, end).some((line) => line.slice(1).some((q, i) => distToSegment(p, line[i], q) <= reach))) return { wall, end }
  }
  return null
}

/** The extension line at an end of a dimension: from the point measured to the dimension line. */
export function dimensionEndLine(node: NodeOf<'dimension'>, end: 'a' | 'b'): [Vec2, Vec2] {
  const n = perp(norm(sub(node.b, node.a)))
  return [node[end], add(node[end], scale(n, node.offset))]
}

/**
 * The end of the one selected dimension whose extension line is under a point of the canvas (not
 * its point, which `handleAt` takes first and which moves the end anywhere): a press drags it along
 * what is measured, to measure longer or shorter, the dimension keeping its direction.
 */
export function dimensionEndAt(c: Canvas, at: Vec2): { node: NodeOf<'dimension'>; end: 'a' | 'b' } | null {
  const s = get()
  const node = s.tool === 'select' && s.selection.length === 1 ? s.doc.nodes[s.selection[0]] : undefined
  // Its handles are shown, so it is not locked; one drawn in a view is in the view's own coordinates.
  if (node?.type !== 'dimension' || c.handles.length === 0 || dist(node.a, node.b) < 1e-6) return null
  if (node.parent && s.doc.nodes[node.parent]?.type === 'elevation') return null
  for (const end of ['a', 'b'] as const) {
    const [from, to] = dimensionEndLine(node, end).map(onScreen)
    if (distToSegment(at, from, to) <= 5) return { node, end }
  }
  return null
}

/**
 * The edge of what the one selected view line sees under a point of the canvas, within a few
 * pixels: its handle (0 its far side, 7 the line, 8 and 9 the sides at its start and end) and its
 * two ends, dragged across as a wall's face is.
 */
export function viewEdgeAt(c: Canvas, at: Vec2): { index: number; edge: [Vec2, Vec2] } | null {
  const { view, doc, selection } = get()
  const node = selection.length === 1 ? doc.nodes[selection[0]] : undefined
  if (node?.type !== 'elevation' || c.handles.length !== 10) return null
  const toScreen = (p: Vec2) => ({ x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y })
  const [a, b, farB, farA] = c.handles.slice(3, 7)
  const edges: [number, Vec2, Vec2][] = [[7, a, b], [0, farA, farB], [8, farA, a], [9, b, farB]]
  let best: { index: number; edge: [Vec2, Vec2] } | null = null
  let nearest = 6
  for (const [index, p, q] of edges) {
    const off = distToSegment(at, toScreen(p), toScreen(q))
    if (off < nearest) {
      nearest = off
      best = { index, edge: [p, q] }
    }
  }
  return best
}

/** Whether a point of the canvas is on a handle of the one selected view line: a corner, an arrow or an edge of what it sees. */
export function viewLineHandleAt(c: Canvas, at: Vec2): boolean {
  const { doc, selection, tool } = get()
  return tool === 'select' && selection.length === 1 && doc.nodes[selection[0]]?.type === 'elevation' && handleAt(c, at) >= 0
}

/**
 * The one selected view whose line a knob turns (`viewKnob`): an elevation whose handles are shown,
 * so on the plan it looks at and not locked, with the select tool.
 */
export function knobbedView(doc: Document, selection: string[], handles: Vec2[], tool: string): NodeOf<'elevation'> | null {
  const node = selection.length === 1 ? doc.nodes[selection[0]] : undefined
  return tool === 'select' && node?.type === 'elevation' && handles.length === 10 ? node : null
}

/** The selected view whose knob is under a point of the canvas, which a press turns about the middle of its line. */
export function viewKnobAt(c: Canvas, at: Vec2): NodeOf<'elevation'> | null {
  const { doc, selection, tool, view } = get()
  const node = knobbedView(doc, selection, c.handles, tool)
  const knob = node && viewKnob(node.a, node.b, view.zoom, onScreen)
  return knob && dist(knob.knob, at) < 8 ? node : null
}

/** The handle of the one selected object under a point of the canvas, as its index, or -1. */
export function handleAt(c: Canvas, at: Vec2): number {
  const { view, doc, selection } = get()
  const toScreen = (p: Vec2) => ({ x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y })
  // The ends of a selected view line are taken by the arrow drawn at each, anywhere along it (`viewArrow`).
  const node = selection.length === 1 ? doc.nodes[selection[0]] : undefined
  if (node?.type === 'elevation' && c.handles.length === 10) {
    // The corners of what it sees first, taken a little further off than an edge is, so that the
    // edges meeting there do not take them; then the arrows at its ends, then its edges, anywhere along.
    const point = [3, 4, 5, 6].find((index) => dist(toScreen(c.handles[index]), at) < 10)
    if (point !== undefined) return point
    for (const [index, end] of [[1, 'a'], [2, 'b']] as const) {
      const arrow = viewArrow(node.a, node.b, end, toScreen)
      if (arrow && distToSegment(at, arrow.from, arrow.tip) < 7) return index
    }
    return viewEdgeAt(c, at)?.index ?? -1
  }
  // A plan view's last handle is its area whole, taken by its outline (`gestures/select.ts`), not by a point.
  const handles = node?.type === 'planview' ? c.handles.slice(0, 8) : c.handles
  return nearestPoint(handles, at)
}

/** The flip control of the one selected door or window under a point of the canvas (`flipArrows`), or null. */
export function flipAt(at: Vec2): FlipArrow['what'] | null {
  const { doc, selection, tool } = get()
  if (tool !== 'select' || selection.length !== 1 || lockedAmong(doc, selection)) return null
  return flipArrowAt(flipArrows(doc, doc.nodes[selection[0]], registry, onScreen), at)
}
