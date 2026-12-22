import { arcMiddleOfRadius, boundsOfPoints, roomAt, slabUnderRoom, dist, groupNodes, len, newId, nextGridLabel, norm, paperSize, perp, sub, type Document, type Node, type NodeInput, type Op, type Primitive, type SceneItem, type Vec2 } from '@opencalque/core'
import { t } from '../../i18n'
import { apply, cancel, commit, layerHere, preview, select, setTool, useStore } from '../../store'
import { showPanel } from '../../dock'
import { formatLength, formatNumber } from '../../units'
import { gridStep } from '../../view'
import { heldAxis, heldBySteps, lineEnd, snap, type Target } from '../aim'
import { BOXES, CHAINED, DRAG_DISTANCE, DRAG_TIME, SAME_POINT, SNAP_REACH, type DimensionChain, type GestureOf, type Keys } from '../gesture'
import { get, reset, syncStep, type Canvas, type Move, type Press, type Release } from '../runtime'
import { usePrefs } from '../../prefs'
import { newFrame } from '../../perspective/seen'
import { arcNode, axisOf, constrain, currentStyle, paperFormats, polyline, shape, sizes, slabNode, wallOps } from '../shapes'

/*
 * The tools that add to the drawing point by point: the line and curve tools, whose points make a
 * line, a polyline or a polygon, straight or flowing through them (`poly`); the two-point shapes,
 * walls and dividers chaining one after the other (`draw`), a dimension then taking a third point
 * for its line (`offset`), and in a chain the next one starting from its second point and an arc one that it goes through (`arc`); and text.
 */

/** The most points of a run of walls kept to line up with (`run`): the first is `origin`, kept apart. */
const MOST_RUN = 8

/** How near, in pixels, a run of walls has to come back to its first point to close on it, before anything else nearby. */
const CLOSE_REACH = 2 * SNAP_REACH

/** Where the second point of the two-point shape being drawn goes, for the pointer where it is. */
export function aim(c: Canvas, g: GestureOf<'draw'>, world: Vec2, e: Keys): Target {
  const { tool } = get()
  // Back near where a run of walls started, the wall ends there and closes the run: on the first
  // point clicked, whichever line the walls are drawn by (their middle or a face), not on a corner
  // of the first wall's faces nor on a line carried on past it, which are as near and are not what
  // closing a room means. Alt still lets the pointer go where it is.
  if ((tool === 'wall' || tool === 'railing') && g.segments >= 2 && !e.altKey && dist(world, g.origin) * get().view.zoom < CLOSE_REACH) return { p: g.origin, marker: { p: g.origin, kind: 'point' } }
  // A lintel is held by Shift to steps of 15° from its start, as a turn is.
  if (tool === 'lintel' && e.shiftKey && !e.altKey && !heldAxis(g.start, world)) return heldBySteps(c, world, g.start, 15, [g.id]).target
  // Ortho holds the lines that are not chained as well: a dimension, an axis of the grid.
  if (CHAINED.includes(tool) || tool === 'construction' || tool === 'lintel' || (usePrefs.getState().ortho && (tool === 'dimension' || tool === 'gridline'))) return lineEnd(c, world, e, [g.id], g.start)
  // From a circle's centre, the foot of a perpendicular onto a line is where a circle touching it goes through.
  return snap(c, world, e, [g.id], tool === 'dimension' || tool === 'gridline' || tool === 'arc' || tool === 'circle' ? g.start : undefined)
}

/**
 * The point the arc being drawn goes through, for the pointer where it is: on a radius typed in
 * the quick bar, which wins; on the top of a half circle with Shift; else snapped.
 */
function arcAim(c: Canvas, g: GestureOf<'arc'>, world: Vec2, e: Keys): Target {
  const { a: radius } = get().drawLocks
  if (radius !== undefined) return { p: arcMiddleOfRadius(g.a, g.b, radius, world), marker: null }
  if (e.shiftKey) return { p: arcMiddleOfRadius(g.a, g.b, 0, world), marker: null }
  return snap(c, world, e, [g.id])
}

/** Keeps the arc being drawn, through the point the pointer gives. */
export function finishArc(c: Canvas, g: GestureOf<'arc'>, world: Vec2, e: Keys): void {
  if (preview([{ op: 'add_node', node: arcNode(g.id, g.a, g.b, arcAim(c, g, world, e).p) }])) commit()
  else cancel()
  useStore.setState({ drawLocks: {}, drawLive: null })
  c.gesture = { kind: 'idle' }
  c.setOverlay({})
}

/** Completes the shape being drawn at `p`. Chained tools then start the next one from there. */
export function finishShape(c: Canvas, g: GestureOf<'draw'>, end: Vec2, chain: boolean): void {
  let p = end
  const { tool } = get()
  if (dist(g.start, p) < 1e-6) {
    // Clicking the last corner again ends the run. As a double-click on a run of walls, it also
    // closes the run back to where it started.
    const closable = (tool === 'wall' || tool === 'railing') && g.segments >= 2 && dist(g.start, g.origin) > 1e-6
    const closes = closable && performance.now() - g.since < 500
    reset(c)
    if (closes) apply(wallOps(newId(), g.start, g.origin, tool === 'railing'))
    // A slower double-click is still one when the system says so (its own timing, set by the user): see onDoubleClick.
    c.ended = closable && !closes ? { start: g.start, origin: g.origin, time: performance.now() } : null
    return
  }
  p = constrain(tool, g.start, p, c.lastWorld.altKey)
  useStore.setState({ drawLocks: {}, axisLock: null, drawLive: null })
  if (tool === 'dimension') {
    // Not done yet: the next click places the dimension line.
    preview([{ op: 'add_node', node: shape(tool, g.id, g.start, p) }])
    c.gesture = { kind: 'offset', id: g.id, a: g.start, b: p, segments: g.segments, chain: g.chain }
    return
  }
  if (tool === 'arc') {
    // Not done yet: the next click says what it goes through. Until then it is its straight line.
    preview([{ op: 'add_node', node: shape(tool, g.id, g.start, p) }])
    c.gesture = { kind: 'arc', id: g.id, a: g.start, b: p }
    return
  }
  if (tool === 'annotation') {
    // Not added yet: it stays a preview while its note is typed in place, then both are kept together.
    const create = shape(tool, g.id, g.start, p) as NodeInput & { id: string }
    if (preview([{ op: 'add_node', node: create }])) useStore.setState({ editingText: { id: g.id, create } })
    else cancel()
    c.gesture = { kind: 'idle' }
    c.setOverlay({})
    return
  }
  // A viewpoint puts its view in the upper right of what is on screen, in sight at once.
  const node = tool === 'camera' ? { ...shape(tool, g.id, g.start, p), frame: newFrame(useStore.getState().view, useStore.getState().viewport) } : shape(tool, g.id, g.start, p)
  if (preview(tool === 'wall' || tool === 'railing' ? wallOps(g.id, g.start, p, tool === 'railing') : [{ op: 'add_node', node }])) {
    commit()
    // A viewpoint is drawn to be looked through: it is drawn once and selected, to be dragged
    // about with its view in sight, as an elevation is put down once. A roof opening too, one to
    // a storey going through a roof (the owner's choice).
    if (tool === 'camera' || tool === 'planview' || tool === 'roofopening') {
      setTool('select')
      select([g.id])
      showPanel('properties')
      c.gesture = { kind: 'idle' }
      return
    }
    // The grid line drawn next is labelled after this one: B after A, 2 after 1.
    if (tool === 'gridline') useStore.setState((s) => ({ gridlineTemplate: { ...s.gridlineTemplate, label: nextGridLabel(String(s.gridlineTemplate.label ?? '')) } }))
  } else cancel()
  // A run that arrives back at its first point is complete.
  const continues = chain && CHAINED.includes(tool) && !(g.segments >= 1 && dist(p, g.origin) < 1e-6)
  c.gesture = continues ? { kind: 'draw', id: newId(), start: p, press: null, origin: g.origin, segments: g.segments + 1, since: performance.now(), run: [...(g.run ?? [g.start]), p].slice(-MOST_RUN) } : { kind: 'idle' }
}

/**
 * The points of the line being drawn, placed before the last, to snap to: the line itself is left
 * out of the scene while it is drawn, as its last stretch follows the pointer. A straight line also
 * gives the stretches between them; a curve or a spline only its points, as the stretches between
 * them are not what it draws. The last point is left out: snapped onto, it would end the line.
 */
function placedSoFar(g: GestureOf<'poly'>): SceneItem | null {
  const points = g.points.slice(0, -1)
  if (points.length === 0) return null
  const prims: Primitive[] = get().tool === 'line' ? [{ kind: 'path', points }] : points.map((p) => ({ kind: 'path', points: [p] }))
  return { id: `${g.id}:placed`, node: { id: `${g.id}:placed`, type: 'polyline', parent: null, points } as unknown as Node, prims, bounds: boundsOfPoints(points), locked: false }
}

/**
 * Where the next point of a polyline goes, and what it snapped to: on its own first point when the
 * pointer is near it (to close), else snapped (to what is drawn, its own points placed so far
 * included) and constrained.
 */
export function polyPoint(c: Canvas, g: GestureOf<'poly'>, world: Vec2, e: Keys): Target {
  const last = g.points[g.points.length - 1]
  if (g.points.length >= 3 && get().tool !== 'divider' && dist(world, g.points[0]) * get().view.zoom < 10) return { p: g.points[0], marker: { p: g.points[0], kind: 'point' } }
  const own = placedSoFar(g)
  const scene = c.snappable
  if (own) c.snappable = [...scene, own]
  try {
    const target = lineEnd(c, world, e, [g.id], last)
    const p = constrain('line', last, target.p)
    // A length or an angle typed takes the point off what it snapped to.
    return p === target.p ? target : { p, marker: null }
  } finally {
    c.snappable = scene
  }
}

/**
 * Ends the line being drawn, keeping it when it has at least one segment: one segment is a line,
 * several a polyline, and closed it is a polygon, which can be filled.
 */
export function finishPoly(c: Canvas, g: GestureOf<'poly'>, closed: boolean): void {
  const divider = get().tool === 'divider'
  // A slab is always closed, kept once it has three corners.
  const node = g.slab ? slabNode(g.id, g.points) : g.points.length === 2 && !closed && !divider ? shape('line', g.id, g.points[0], g.points[1]) : polyline(g.id, g.points, closed && g.points.length >= 3 && !divider)
  if (g.points.length >= (g.slab ? 3 : 2) && preview([{ op: 'add_node', node }])) commit()
  else cancel()
  c.gesture = { kind: 'idle' }
  c.setOverlay({})
  useStore.setState({ drawLocks: {}, axisLock: null, drawLive: null })
  syncStep(c)
}

/**
 * The slab under the room at `world`, out to its walls (`slabUnderRoom`); for a floor opening, the
 * room's floor itself, up to its walls (a double-height space). Nothing outside every room, but a
 * word in the status bar.
 */
function roomSlab(c: Canvas, g: GestureOf<'poly'>, world: Vec2): void {
  const s = get()
  const hole = s.tool === 'hole'
  const outline = hole ? (roomAt(s.doc, s.scope, world)?.outline ?? null) : slabUnderRoom(s.doc, s.scope, world)
  g.points = outline ?? []
  finishPoly(c, g, true)
  if (!outline) useStore.setState({ status: hole ? t('Double-click inside a room closed by walls to open all its floor') : t('Double-click inside a room closed by walls for a slab under it') })
}

/** The text starts empty and is typed in place; see TextEditor. */
export const textDown: Press = (c, e, _at, world) => {
  const s = get()
  const { p } = snap(c, world, e, [])
  // In a plan view gone into, a text is the view's own, in the plan's coordinates: drawn in it only.
  const own = s.openPlan && s.doc.nodes[s.openPlan.id]?.type === 'planview' ? s.openPlan.id : s.scope
  const create: NodeInput & { id: string } = { id: newId(), type: 'text', parent: own, ...layerHere(s), x: p.x, y: p.y, text: '', size: 200, ...currentStyle(false, false) }
  if (preview([{ op: 'add_node', node: create }])) useStore.setState({ editingText: { id: create.id, create } })
}

export const lineDown: Press = (c, e, at, world) => {
  const s = get()
  const g = c.gesture
  if (g.kind !== 'poly') {
    c.endedLine = null
    c.lastClick = at
    c.gesture = { kind: 'poly', id: newId(), points: [snap(c, world, e, []).p], since: performance.now(), press: { ...at, time: performance.now() }, ...(s.tool === 'slab' || s.tool === 'hole' ? { slab: true } : {}) }
    return
  }
  const { p } = polyPoint(c, g, world, e)
  const last = g.points[g.points.length - 1]
  // Clicking the last point again, give or take the wobble of a double-click, ends the line; as a
  // double-click it closes the shape, when it has two segments to close. Coming back to the first point closes it too.
  const typed = s.drawLocks.a !== undefined || s.drawLocks.b !== undefined
  const near = !typed && (dist(world, last) * s.view.zoom < SAME_POINT || (c.lastClick !== null && dist(at, c.lastClick) < SAME_POINT))
  c.lastClick = at
  // A slab's first corner clicked again, a double-click: the slab under the room there, if it is in one.
  if (g.slab && g.points.length === 1 && (near || dist(p, last) < 1e-6)) return roomSlab(c, g, world)
  if (near || dist(p, last) < 1e-6) {
    // A divider runs from wall to wall: it is never closed.
    const closable = g.points.length >= 3 && s.tool !== 'divider'
    const closes = closable && performance.now() - g.since < 500
    finishPoly(c, g, closes)
    c.endedLine = closable && !closes ? { id: g.id, time: performance.now() } : null
    return
  }
  if (g.points.length >= 3 && p === g.points[0] && s.tool !== 'divider') return finishPoly(c, g, true)
  g.points.push(p)
  g.since = performance.now()
  useStore.setState({ drawLocks: {}, axisLock: null })
}

/**
 * The operations that add `node`, a dimension of a chain, and the group the chain is in: the second
 * dimension puts the first in a new group, named as the chains Dimension the selected walls makes,
 * and goes in with it; those after it go in too. One drawn on a view (whose parent is the view) or
 * after the first was undone stays out of it.
 */
function chained(doc: Document, chain: DimensionChain | undefined, node: NodeInput): { ops: Op[]; group?: string } {
  const add = (parent?: string): Op => ({ op: 'add_node', node: parent ? ({ ...node, parent } as NodeInput) : node })
  if (!chain || node.parent !== get().scope) return { ops: [add()] }
  if (chain.group && doc.nodes[chain.group]?.type === 'group') return { ops: [add(chain.group)], group: chain.group }
  if (doc.nodes[chain.first]?.parent !== node.parent) return { ops: [add()] }
  const made = groupNodes(doc, [chain.first], t('Dimension chain'))
  return { ops: [...made.ops, add(made.groupId)], group: made.groupId }
}

/** The two-point tools: the first click starts a shape, the next finishes it (and, for a dimension, a third places its line). */
export const drawDown: Press = (c, e, at, world) => {
  const s = get()
  const g = c.gesture
  if (g.kind === 'offset') {
    // Its line placed, the dimension is kept. In a chain (the tool's bar says), the next one starts
    // from its second point: In line, a click more for each, on this one's line; as a Chain, two,
    // its own end and where its own line stands.
    const line = offsetAt(g.a, g.b, world, e)
    const placed = chained(s.base ?? s.doc, g.chain, shape('dimension', g.id, g.a, g.b, line))
    if (preview(placed.ops)) commit()
    else return reset(c)
    c.lastClick = at
    const chain = { first: g.chain?.first ?? g.id, group: placed.group }
    const mode = usePrefs.getState().dimensionMode
    if (mode === 'line' && dist(g.a, g.b) > 1e-6) c.gesture = { kind: 'chain', id: newId(), last: g.b, from: g.a, dir: norm(sub(g.b, g.a)), line, chain }
    else if (mode === 'corners') c.gesture = { kind: 'draw', id: newId(), start: g.b, press: null, origin: g.b, segments: g.segments + 1, since: performance.now(), chain }
    else c.gesture = { kind: 'idle' }
  } else if (g.kind === 'chain') {
    // A click back on the last point, or the second click of a double-click, ends the chain.
    const p = snap(c, world, e, [g.id], g.last).p
    const near = dist(world, g.last) * s.view.zoom < SAME_POINT || (c.lastClick !== null && dist(at, c.lastClick) < SAME_POINT)
    c.lastClick = at
    const link = near ? null : chainLink(g, p)
    if (!link) return reset(c)
    const placed = chained(s.base ?? s.doc, g.chain, shape('dimension', g.id, link.a, link.b, link.offset))
    if (preview(placed.ops)) commit()
    else cancel()
    c.gesture = { ...g, id: newId(), last: p, chain: { ...g.chain, group: placed.group ?? g.chain.group } }
  } else if (g.kind === 'arc') {
    finishArc(c, g, world, e)
  } else if (g.kind === 'draw') {
    // A click back on the point just placed, give or take the wobble of a double-click, is that
    // point: it ends the run (and, as a double-click, closes it) rather than drawing a tiny wall
    // to wherever snapping took the pointer. A length typed in the quick bar still goes from there.
    const typed = s.drawLocks.a !== undefined || s.drawLocks.b !== undefined
    const near = dist(world, g.start) * s.view.zoom < SAME_POINT || (c.lastClick !== null && dist(at, c.lastClick) < SAME_POINT)
    // So does a click back on where the last dimension of a chain ended.
    const back = (CHAINED.includes(s.tool) || (s.tool === 'dimension' && g.segments > 0)) && !typed && near
    c.lastClick = at
    finishShape(c, g, back ? g.start : aim(c, g, world, e).p, true)
  } else {
    c.ended = null
    c.lastClick = at
    const start = snap(c, world, e, []).p
    if (s.tool === 'paper') {
      // Sheets are large next to what is usually on screen. Step back, keeping the clicked corner
      // where it is, until an A3 fits in half the width, so the formats on offer can be seen.
      const fits = (0.5 * s.viewport.width) / paperSize('A3', true, s.paperScale)!.width
      if (s.view.zoom > fits) useStore.setState({ view: { zoom: fits, x: at.x - start.x * fits, y: at.y - start.y * fits } })
    }
    const drawn: GestureOf<'draw'> = { kind: 'draw', id: newId(), start, press: { ...at, time: performance.now() }, origin: start, segments: 0, since: 0 }
    c.gesture = drawn
    // A box whose width and height were both typed needs no second point: one click places it; so
    // does a circle whose radius was typed, by its centre.
    const { a, b } = s.drawLocks
    if ((BOXES.includes(s.tool) && a !== undefined && b !== undefined) || (s.tool === 'circle' && a !== undefined)) finishShape(c, drawn, { x: start.x + 1, y: start.y + 1 }, false)
  }
}

export const drawMove: Move<'draw'> = (c, g, e, _at, world, out) => {
  const s = get()
  const constrained = CHAINED.includes(s.tool) || s.tool === 'dimension' || s.tool === 'gridline' || s.tool === 'arc'
  const target = aim(c, g, world, e)
  out.marker = target.marker
  out.link = target.link
  // The line it is held to is shown across the view, as when Shift holds a wall end on its line.
  const lock = heldAxis(g.start, world)
  if (lock && CHAINED.includes(s.tool)) out.guide = { at: g.start, angle: lock === 'x' ? 0 : Math.PI / 2 }
  const end = constrain(s.tool, g.start, target.p, e.altKey)
  // The formats on offer follow the pointer itself, so one stays lit while the paper is held on it.
  if (s.tool === 'paper' && s.drawLocks.a === undefined && s.drawLocks.b === undefined && !e.altKey) out.ghosts = paperFormats(g.start, target.p)
  out.previewed = preview(s.tool === 'wall' || s.tool === 'railing' ? wallOps(g.id, g.start, end, s.tool === 'railing') : [{ op: 'add_node', node: shape(s.tool, g.id, g.start, end) }])
  const d = sub(end, g.start)
  if (constrained) out.axis = axisOf(g.start, end)
  out.status = s.tool === 'circle' ? t('Radius {value}', { value: formatLength(len(d)) }) : constrained ? t('Length {value}', { value: formatLength(len(d)) }) : `${formatNumber(Math.abs(d.x))} × ${formatLength(Math.abs(d.y))}`
  if (s.tool !== 'dimension' && s.tool !== 'annotation') Object.assign(out, sizes(s.tool, g.start, end))
}

export const polyMove: Move<'poly'> = (c, g, e, _at, world, out) => {
  const s = get()
  const last = g.points[g.points.length - 1]
  const target = polyPoint(c, g, world, e)
  const end = target.p
  // What the point snapped to is shown, as it is before the first click and for the other tools.
  out.marker = target.marker
  out.link = target.link
  const lock = heldAxis(last, world)
  if (lock) out.guide = { at: last, angle: lock === 'x' ? 0 : Math.PI / 2 }
  out.previewed = preview([{ op: 'add_node', node: polyline(g.id, [...g.points, end], false, !!g.slab) }])
  out.status = t('Length {value}', { value: formatLength(dist(last, end)) })
  out.axis = axisOf(last, end)
  Object.assign(out, sizes(s.tool, last, end))
}

/** How far from a-b the line of a dimension stands for the pointer at `world`: in steps of the grid, or anywhere with Alt. */
function offsetAt(a: Vec2, b: Vec2, world: Vec2, e: Keys): number {
  const n = perp(norm(sub(b, a)))
  const step = e.altKey ? 1 : gridStep(get().view.zoom)
  return Math.round(((world.x - a.x) * n.x + (world.y - a.y) * n.y) / step) * step
}

export const offsetMove: Move<'offset'> = (_c, g, e, _at, world, out) => {
  const offset = offsetAt(g.a, g.b, world, e)
  out.previewed = preview([{ op: 'add_node', node: shape('dimension', g.id, g.a, g.b, offset) }])
  out.status = t('Offset {value}', { value: formatLength(Math.abs(offset)) })
}

/**
 * The next dimension of a chain on one line, from its last point to `p`: what it measures is how
 * far `p` is along the chain, and its line is where the first one's is. Its two points are put on
 * a line along the chain through whichever of them is nearer the dimension line, so neither
 * extension line runs past what it starts from: the one further away stops short of it, as in a
 * drawing by hand. Null when `p` is not further along, either way.
 */
function chainLink(g: GestureOf<'chain'>, p: Vec2): { a: Vec2; b: Vec2; offset: number; length: number } | null {
  const n = perp(g.dir)
  const across = (q: Vec2) => (q.x - g.from.x) * n.x + (q.y - g.from.y) * n.y
  const along = (p.x - g.last.x) * g.dir.x + (p.y - g.last.y) * g.dir.y
  if (Math.abs(along) < 1e-6) return null
  const u = Math.abs(g.line - across(p)) < Math.abs(g.line - across(g.last)) ? across(p) : across(g.last)
  const onto = (q: Vec2): Vec2 => ({ x: q.x + n.x * (u - across(q)), y: q.y + n.y * (u - across(q)) })
  // Going back the other way, the dimension runs the other way round, and its line is on its other side.
  return { a: onto(g.last), b: onto(p), offset: (g.line - u) * Math.sign(along), length: Math.abs(along) }
}

/** The dimension of a chain on one line about to be added, to the point the pointer gives. */
export const chainMove: Move<'chain'> = (c, g, e, _at, world, out) => {
  const target = snap(c, world, e, [g.id], g.last)
  out.marker = target.marker
  out.link = target.link
  const link = chainLink(g, target.p)
  if (!link) return cancel()
  out.previewed = preview([{ op: 'add_node', node: shape('dimension', g.id, link.a, link.b, link.offset) }])
  out.status = t('Length {value}', { value: formatLength(link.length) })
}

export const arcMove: Move<'arc'> = (c, g, e, _at, world, out) => {
  const target = arcAim(c, g, world, e)
  out.marker = target.marker
  const node = arcNode(g.id, g.a, g.b, target.p)
  out.previewed = preview([{ op: 'add_node', node }])
  const radius = node.type === 'ellipse' ? (node.rx as number) : 0
  out.live = { a: radius, b: 0 }
  if (radius > 0) out.status = t('Radius {value}', { value: formatLength(radius) })
}

/** A line can be drawn by dragging from its first point to its second, and is then done. */
export const polyUp: Release<'poly'> = (c, g, e, at, world) => {
  if (g.points.length === 1 && g.press && dist(at, g.press) > DRAG_DISTANCE && performance.now() - g.press.time > DRAG_TIME) {
    g.points.push(polyPoint(c, g, world, e).p)
    finishPoly(c, g, false)
  } else g.press = undefined
}

/** Dragging from the first point to the second sets both at once; a plain click waits for the next click. */
export const drawUp: Release<'draw'> = (c, g, e, at, world) => {
  if (g.press && dist(at, g.press) > DRAG_DISTANCE && performance.now() - g.press.time > DRAG_TIME) {
    finishShape(c, g, aim(c, g, world, e).p, true)
  } else g.press = null
}
