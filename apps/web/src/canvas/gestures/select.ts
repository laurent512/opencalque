import { goIntoViewAt } from '../../navigation'
import {
  add,
  clearanceOps,
  elevationEdges,
  elevationItemAt,
  elevationItemIn,
  viewInside,
  elevationSideOps,
  elevationSplitOps,
  elevationWallAt,
  elevationWallEdgeAt,
  elevationWallHeight,
  elevationWallSideOps,
  type ElevationWall,
  type ElevationWallEdge,
  type MoveGuides,
  nearestEdge,
  elevationMovePatch,
  heightAboveFloor,
  isLocked,
  alignMove,
  boundsOfPoints,
  dist,
  frameContains,
  frameGrips,
  frameHeight,
  frameMiddle,
  hitTest,
  itemsInside,
  itemsTouching,
  kindOf,
  moveCornerOps,
  moveViewCorner,
  perp,
  keptViewPatch,
  turnViewPatch,
  viewTurn,
  boundsContainPoint,
  moveGuides,
  type MoveSnap,
  type AlignCandidate,
  moveOps,
  norm,
  openingSpan,
  paperScaleTo,
  resizeFrame,
  resizePatch,
  rotate,
  moveAgainstWall,
  snapOpeningToWall,
  snapTo,
  stretchEdgePatch,
  stretchEdges,
  sub,
  transformOps,
  wallEdgeLines,
  wallEndFollowOps,
  wallEndsAt,
  wallEndsOf,
  wallFollowOps,
  wallSpot,
  wallThicknessOps,
  type Modifier,
  type Node,
  type NodeOf,
  turnedBox,
  type Document,
  type Op,
  type Vec2,
  framingOps,
  pictureExtent,
  planViewFrame,
  planViewHandles,
} from '@opencalque/core'
import { flipOpening } from '../../actions/walls'
import { dropOnMosaics, letDropGo, mosaicDragOps } from '../../actions/mosaic'
import { carried, carriedBase, carriedTo, carryOver, dropOnRow, endCarry, overRow, startCarry } from '../../pageCarry'
import { registry } from '../../extensions'
import { msg, t } from '../../i18n'
import { usePrefs } from '../../prefs'
import { commit, preview, select, selectCorner, selectInView, useStore, cancel } from '../../store'
import { gridStep, visibleArea } from '../../view'
import { formatLength, formatNumber } from '../../units'
import { heldAxis, heldBySteps, heldNearest, lineEnd, outlineCorners, snap, squareFrom, type Target } from '../aim'
import { edgeGripAt } from './edge'
import { ALIGN_REACH, MOUNT_REACH, SNAP_REACH, TOUCH_REACH, type ElevationEdges, type GestureOf } from '../gesture'
import { clearanceAt, cornerAt, dimensionEndAt, dimensionEndLine, endAt, faceAt, stretchEdgeAt, flipAt, looseEndAt, frameCornerAt, frameCursor, frameGripAt, framingAt, gripAt, gripBox, handleAt, inViewGripAt, inViewSplitAt, lineUp, pointedAt, slabUnder, throughMosaic, titleAt, viewEdgeAt, viewKnobAt, viewLineHandleAt } from '../picking'
import { clearancesOf } from '../clearances'
import { drawing } from '../drawing'
import { AXES, candidateKey, lineKey, refusalsOf, SETTLE, STILL, wallKey } from '../refusals'
import { get, type Canvas, type Move, type Press, type Release } from '../runtime'
import { logMoveEnd, logMoveStart, logMoveStep } from '../snapLog'
import { faceAcross, faceOf, paperLabel, resizeCursor, round, sizes, thicknessLabel, thicknessStep, wallNormal } from '../shapes'

/*
 * The select tool: what a press picks or takes hold of, and each drag that follows. Every drag is a
 * preview from the drawing as it was when the press came (`base`), committed on release.
 */

/** Whether a point of the page is in a viewpoint's view, where it is shown there (`frame`), not on its eye. */
function inFrame(camera: Extract<Node, { type: 'camera' }>, p: Vec2): boolean {
  const f = camera.frame
  return !!f && p.x >= f.x && p.x <= f.x + f.width && p.y >= f.y && p.y <= f.y + frameHeight(f)
}

/** Whether a point is in the frame a plan view is drawn in, rather than on the outline of its area on the plan. */
function inPlanViewFrame(view: NodeOf<'planview'>, p: Vec2): boolean {
  const [nw, , se] = planViewFrame(view)
  return p.x >= nw.x && p.x <= se.x && p.y >= nw.y && p.y <= se.y
}

/** The points of a polyline on either side of its point `i`, round past its ends when it is closed. */
function neighbours(points: Vec2[], i: number, closed: boolean): Vec2[] {
  const n = points.length
  return [i - 1, i + 1].flatMap((j) => {
    const k = closed ? (j + n) % n : j
    return k >= 0 && k < n && k !== i ? [points[k]] : []
  })
}

export const selectDown: Press = (c, e, at, world) => {
  const s = get()
  const { frame, ownBox } = c
  // A click on the length of a temporary dimension opens it, to type another (`ClearanceEditor`).
  // Opened where it is written, and by its place in the whole list: some are not shown.
  const measuring = clearanceAt(c, at)
  if (measuring !== null) {
    const { index, at: written } = c.clearanceLabels[measuring]
    // With Alt, a drag on it changes it, as Alt does on a number field (`scrub`).
    const measured = e.altKey ? clearancesOf(s) : null
    if (measured?.list[index]) {
      c.gesture = { kind: 'clearance', node: measured.node, measured: measured.list[index], index, from: e.clientX }
      useStore.setState({ clearanceDrag: true })
      return
    }
    useStore.setState({ measuring: { index, at: written } })
    return
  }
  // A click on a flip control of the selected door or window turns it over (`flipArrows`).
  const flip = flipAt(at)
  if (flip) {
    flipOpening(flip)
    return
  }
  const cropped = frameCornerAt(c, at)
  // A corner of the whole of a picture framed in its cell (the frame of index -1): it is made larger from there.
  const framedPicture = s.doc.nodes[s.selection[0]]
  if (cropped && cropped.index === -1 && framedPicture?.type === 'image') {
    c.gesture = { kind: 'framing', node: framedPicture, fixed: cropped.outline[(cropped.corner + 2) % 4], start: world }
    return
  }
  // The part of it its cell does not show: it moves in its cell.
  const framing = framingAt(world)
  if (framing) {
    c.gesture = { kind: 'framing', node: framing, fixed: null, start: world }
    return
  }
  if (cropped) {
    c.gesture = { kind: 'crop', node: s.doc.nodes[s.selection[0]], index: cropped.index, fixed: cropped.outline[(cropped.corner + 2) % 4] }
    return
  }
  const framed = frameGripAt(c, at)
  if (framed !== null && frame) {
    if (framed === 'knob') {
      c.setGripCursor('grabbing')
      c.gesture = { kind: 'rotate', nodes: [frame.node], pivot: frame.centre, from: Math.atan2(world.y - frame.centre.y, world.x - frame.centre.x), start: frame.box.rotation }
    } else c.gesture = { kind: 'resize', node: frame.node, grip: framed }
    return
  }
  const grip = gripAt(c, at)
  if (grip) {
    const { box, corner } = grip
    const nodes = s.selection.map((id) => s.doc.nodes[id])
    const points = frameGrips(box).slice(0, 4)
    const middle = frameMiddle(box)
    if (corner === 'knob') c.setGripCursor('grabbing')
    // A turned object's own box turns with it; the box around anything else is turned by the gesture.
    c.gesture =
      corner === 'knob'
        ? { kind: 'rotate', nodes, pivot: middle, from: Math.atan2(world.y - middle.y, world.x - middle.x), start: box.rotation, box: ownBox ? undefined : box }
        : { kind: 'scale', nodes, pivot: points[(corner + 2) % 4], corner: points[corner] }
    return
  }
  // The knob of the selected view's line: the line turns about its middle.
  const turning = viewKnobAt(c, at)
  if (turning) {
    const pivot = { x: (turning.a.x + turning.b.x) / 2, y: (turning.a.y + turning.b.y) / 2 }
    c.setGripCursor('grabbing')
    c.gesture = { kind: 'viewTurn', node: turning, pivot, from: Math.atan2(world.y - pivot.y, world.x - pivot.x), start: viewTurn(turning) }
    return
  }
  // The line across an end of the selected wall (not the point on it): the end goes along the wall,
  // and the ends of the walls it meets there with it.
  const ending = endAt(c, at)
  if (ending) {
    const joined = wallEndsOf(s.doc, ending.wall, ending.end).flatMap(({ wall, end }) => (wall.id === ending.wall.id ? [] : [{ id: wall.id, end }]))
    c.gesture = { kind: 'end', wall: ending.wall, end: ending.end, joined }
    useStore.setState({ wallFace: 'end drag' })
    return
  }
  // The end of the selected wall where other walls end without being joined to it (it was set
  // loose, or it is a lining stopping against them) is that wall's own: the corner there is theirs,
  // and dragging it moves the selected wall alone.
  const loose = looseEndAt(c, at)
  if (loose >= 0) {
    c.gesture = { kind: 'handle', node: s.doc.nodes[s.selection[0]], index: loose }
    return
  }
  // A wall end is a corner of the plan, shared by the walls that meet there: pressing on one
  // selects the corner, and dragging takes them all. With Alt, only the wall that was selected.
  // The selected view line's own points and edges come first: its far corners lie at the corners of a room.
  const corner = viewLineHandleAt(c, at) ? null : cornerAt(c, at)
  if (corner) {
    const alone = e.altKey && s.selection.length === 1 && s.doc.nodes[s.selection[0]]?.type === 'wall' ? s.selection[0] : undefined
    selectCorner(corner)
    c.gesture = { kind: 'corner', from: corner, only: alone }
    return
  }
  // The middle of an edge of the selected polyline: the edge moves as it is.
  const edge = edgeGripAt(at)
  if (edge >= 0) {
    c.gesture = { kind: 'edge', node: s.doc.nodes[s.selection[0]] as NodeOf<'polyline'>, index: edge, start: world }
    return
  }
  const index = handleAt(c, at)
  if (index >= 0) {
    const node = s.doc.nodes[s.selection[0]]
    // An end of a view line is taken by its arrow, anywhere along it: the end keeps that far from the pointer.
    const end = node.type === 'elevation' && (index === 1 || index === 2) ? (index === 1 ? node.a : node.b) : null
    c.gesture = { kind: 'handle', node, index, ...(end ? { grab: sub(world, end) } : {}) }
    return
  }
  // The extension line at an end of the selected dimension (not the point on it): the end goes along what is measured.
  const measured = dimensionEndAt(c, at)
  if (measured) {
    c.gesture = { kind: 'dimensionEnd', node: measured.node, end: measured.end }
    return
  }
  // An end or a long side of the selected lintel: as a wall's, longer or shorter, wider or narrower.
  const stretched = stretchEdgeAt(c, at)
  if (stretched) {
    c.gesture = { kind: 'stretch', node: stretched.node, edge: stretched.edge }
    return
  }
  const face = faceAt(c, at)
  if (face) {
    const moving = (wallThicknessOps(s.doc, face.wall, face.wall.thickness + 10, face.side, registry) ?? []).flatMap((op) => (op.op === 'update_node' ? [op.id] : []))
    c.gesture = { kind: 'face', wall: face.wall, side: face.side, moving }
    useStore.setState({ wallFace: 'drag' })
    return
  }
  // Several things selected, a view among them: pressed in its picture, they all move together, as
  // anything selected does. What a view shows is picked in it once it is selected alone.
  if (!(e.shiftKey || e.ctrlKey || e.metaKey) && s.selection.length > 1 && selectedPictureAt(c, world)) {
    c.gesture = { kind: 'press', at, start: world, nodes: s.selection.map((id) => s.doc.nodes[id]) }
    return
  }
  // A socket, a switch, a door shown in an elevation is the one of the plan: pressed there, it is
  // selected, and dragged, it moves on the plan, along its wall and up or down.
  // A side of what is selected, where a view shows it, dragged: the side across stays where it is.
  const side = e.shiftKey || e.ctrlKey || e.metaKey ? null : inViewGripAt(c, at)
  if (side) {
    c.gesture = { kind: 'grip', view: side.view, item: side.item, side: side.side, start: world, edges: edgesInSight(side.view, side.item.node.id) }
    return
  }
  // A line across it there (a tall unit's between two sections), dragged up and down.
  const split = e.shiftKey || e.ctrlKey || e.metaKey ? null : inViewSplitAt(c, at)
  if (split) {
    c.gesture = { kind: 'split', ...split, start: world, edges: edgesInSight(split.view, split.item.node.id) }
    return
  }
  const shown = e.shiftKey || e.ctrlKey || e.metaKey ? null : elevationAt(c, world)
  if (shown) {
    // Picked in the view: a copy of it pasted goes there too.
    selectInView([shown.item.node.id], shown.view.id)
    const edges = edgesInSight(shown.view, shown.item.node.id)
    c.gesture = { kind: 'elevated', view: shown.view, node: shown.item.node, start: world, role: shown.item.role, raises: shown.item.raises, box: shown.item.box, levels: shown.item.levels, edges }
    return
  }
  // The top of a wall's face in a view, or one of its sides: its height, or its end there.
  const walled = e.shiftKey || e.ctrlKey || e.metaKey ? null : wallEdgeInView(c, world)
  if (walled) {
    select([walled.seen.wall.id])
    c.gesture = { kind: 'wallEdge', view: walled.view, seen: walled.seen, edge: walled.edge, start: world }
    return
  }
  // Inside the face of a wall in a view (or where the view cuts one): a click selects that wall.
  const wallIn = e.shiftKey || e.ctrlKey || e.metaKey ? null : wallInView(c, world)
  if (wallIn) {
    select([wallIn.id])
    return
  }
  // A picture of a mosaic is the mosaic at the first click, itself at the second (`throughMosaic`).
  const hit = throughMosaic(c, titleAt(c, at) ?? hitTest(c.scene, world, 5 / s.view.zoom))
  // On the drawing there is no "in between", so Shift and Ctrl (or Cmd) both add to or take from the selection.
  const adding = e.shiftKey || e.ctrlKey || e.metaKey
  if (!hit) {
    // The box around a selection is the selection: a press in an empty part of it, between the
    // things selected, takes hold of them all, as a right-click there is about them all. Only
    // a click that does not become a drag lets them go.
    const box = adding ? null : gripBox(c)
    if (box && frameContains(box, world, 6 / s.view.zoom)) {
      c.gesture = { kind: 'press', at, start: world, nodes: s.selection.map((id) => s.doc.nodes[id]), beside: true }
      return
    }
    // Inside a slab with nothing else there: a click picks it, a drag still draws a box (rooms lie
    // on slabs, and a box drawn from inside one would otherwise take the slab), and once it is
    // selected, a drag moves it.
    const slab = slabUnder(c, world)
    if (slab && !adding && s.selection.includes(slab.id)) {
      c.gesture = { kind: 'press', at, start: world, nodes: s.selection.map((id) => s.doc.nodes[id]) }
      return
    }
    if (!adding) select([])
    c.gesture = { kind: 'marquee', start: world, keep: adding ? s.selection : [], ...(slab ? { slab: slab.id } : {}) }
    return
  }
  // Inside the box around several things selected, a drag moves them all, even when it starts on
  // something else (the name of a room whose walls are selected): a click there still picks it.
  if (!adding && s.selection.length > 1 && !s.selection.includes(hit.id)) {
    const box = gripBox(c)
    if (box && frameContains(box, world, 6 / s.view.zoom)) {
      c.gesture = { kind: 'press', at, start: world, nodes: s.selection.map((id) => s.doc.nodes[id]), picks: hit.id }
      return
    }
  }
  // The mosaic selected, a press on one of its pictures still drags the mosaic; a click picks the picture.
  const holder = hit.node.parent ? s.doc.nodes[hit.node.parent] : undefined
  if (!adding && holder?.type === 'mosaic' && s.selection.length === 1 && s.selection[0] === holder.id) {
    c.gesture = { kind: 'press', at, start: world, nodes: [holder], picks: hit.id }
    return
  }
  // Shift on something selected: a click takes it out of the selection, a drag moves them all, held level or upright.
  if (e.shiftKey && !e.ctrlKey && !e.metaKey && s.selection.includes(hit.id)) {
    c.gesture = { kind: 'press', at, start: world, nodes: s.selection.map((id) => s.doc.nodes[id]), drops: hit.id }
    return
  }
  let ids = s.selection
  if (adding) ids = ids.includes(hit.id) ? ids.filter((id) => id !== hit.id) : [...ids, hit.id]
  else if (!ids.includes(hit.id)) ids = [hit.id]
  select(ids)
  // A view pressed by its line or its eye on the plan, not by its picture: Properties opens on its
  // line of view or its camera (`viewPart`).
  const byLine = hit.node.type === 'camera' || (hit.node.type === 'elevation' && (hit.foreign || (!!hit.bounds && !boundsContainPoint(hit.bounds, world))))
  if (!adding && ids.length === 1 && byLine) useStore.setState({ viewPart: 'line' })
  // Dragged by its line, an elevation's line moves across, as by its edge (7), and the drawing stays where it is.
  if (!adding && byLine && hit.node.type === 'elevation' && kindOf(hit.node).handles!(hit.node, registry, s.doc).length === 10) {
    c.gesture = { kind: 'handle', node: hit.node, index: 7 }
    return
  }
  // Taken by the outline of its area on the plan, a plan view shows another part of it, in the same
  // frame: the area moves by its corner (handle 8), held where the pointer took it.
  if (!adding && ids.length === 1 && hit.node.type === 'planview' && (hit.foreign || !inPlanViewFrame(hit.node, world))) {
    c.gesture = { kind: 'handle', node: hit.node, index: 8, grab: sub(world, planViewHandles(hit.node)[8]) }
    return
  }
  // Dragged alone by its eye, a viewpoint stands elsewhere, looking the same way (its handle 0), unless
  // its camera is fixed; moved with others, its view goes with them, its eye only with the plan it looks at.
  if (!adding && ids.length === 1 && hit.node.type === 'camera' && (hit.foreign || !inFrame(hit.node, world))) {
    if (!hit.node.fixed) c.gesture = { kind: 'handle', node: hit.node, index: 0 }
    return
  }
  // Selected alone already, an elevation or a plan view pressed in its picture is gone into at the
  // click, what it shows there selected, as a double-click does from further out; a drag still moves it.
  const view = hit.node.type === 'elevation' || hit.node.type === 'planview' ? hit.node : null
  const enters = view && !adding && !hit.foreign && hit.id === view.id && s.selection.length === 1 && s.selection[0] === hit.id ? view : undefined
  // A paper moves alone, over the drawing: that is how a sheet is put where it frames what it should.
  if (ids.includes(hit.id)) c.gesture = { kind: 'press', at, start: world, nodes: ids.map((id) => s.doc.nodes[id]), ...(enters ? { enters } : {}) }
}

export const pressMove: Move<'press'> = (c, g, _e, at) => {
  if (dist(at, g.at) <= 3) return
  const lined = lineUp(c, g.nodes)
  c.gesture = { kind: 'move', start: g.start, nodes: g.nodes, ...lined }
  // Over a row of the Pages panel, it can go to that page (`pageCarry.ts`).
  startCarry(
    g.nodes.map((n) => n.id),
    () => drawing.refresh?.(),
  )
  const { view, base, doc } = get()
  logMoveStart(base ?? doc, g.nodes, lined.moving, lined.others, view.zoom, ALIGN_REACH / view.zoom, TOUCH_REACH / view.zoom)
}

export const moveMove: Move<'move'> = (c, g, e, _at, world, out) => {
  const s = get()
  // Over a page's row, what is dragged waits there, to go to that page; carried to it, it is worked
  // out on that page, and lines up with what is there once it is drawn.
  carryOver(e.clientX, e.clientY)
  if (overRow()) return
  const to = carriedTo()
  if ((to ?? null) !== (g.carriedTo ?? null)) {
    g.carriedTo = to
    Object.assign(g, { moving: null, others: [] })
    setTimeout(() => c.gesture === g && Object.assign(g, lineUp(c, g.nodes)), 0)
  }
  const base = carriedBase(s.base ?? s.doc)
  // A room's name is a label: put where it reads well, by neither the grid nor what is around it.
  const label = g.nodes.every((node) => node.type === 'room')
  const step = e.altKey || label || !usePrefs.getState().snapToGrid ? 0.001 : gridStep(s.view.zoom, s.doc.settings?.grid)
  let d = { x: Math.round((world.x - g.start.x) / step) * step, y: Math.round((world.y - g.start.y) / step) * step }
  // Pictures and views over a mosaic, or off the one they were in, go in it or leave it once let go:
  // till then the cells they would take are shown, and nothing of the mosaic moves (`mosaicDragOps`).
  const placed = mosaicDragOps(base, g.nodes, world, d)
  if (placed) {
    out.previewed = preview(carried(placed))
    return
  }
  // A single door or window slides along walls instead of moving freely.
  const only = g.nodes.length === 1 ? g.nodes[0] : null
  const span = only && !e.altKey ? openingSpan(only, registry) : null
  if (only?.type === 'parametric' && span) {
    const target = { x: (span[0].x + span[1].x) / 2 + world.x - g.start.x, y: (span[0].y + span[1].y) / 2 + world.y - g.start.y }
    const onWall = snapOpeningToWall(base, s.scope, registry, only, target, 10 / s.view.zoom, step, only.rotation ?? 0)
    if (onWall) {
      logMoveStep(base, g.others, sub(world, g.start), { x: (onWall.x ?? only.x) - only.x, y: (onWall.y ?? only.y) - only.y }, 'a door or window, put on the nearest wall')
      out.previewed = preview(carried([{ op: 'update_node', id: only.id, patch: onWall }]))
      return
    }
  }
  // Moving, only what is ahead pulls; stopped, it settles on what is near. What the drag was pulled
  // off and stayed beside, or went back and forth over, is not offered again until the drop; a wall
  // lets go once pulled out of it a little (`refusals.ts`).
  const refusals = refusalsOf(g)
  const now = performance.now()
  const way = refusals.tick(world, now, (2 * TOUCH_REACH) / s.view.zoom, STILL / s.view.zoom)
  if (refusals.settling !== null) clearTimeout(refusals.settling)
  refusals.settling = way.x || way.y ? setTimeout(() => c.gesture === g && drawing.refresh?.(), SETTLE) : null
  const refusedNote = refusals.refused.size > 0 ? `; refused: ${[...refusals.refused].join(', ')}` : ''
  // Something fixed on walls, or standing against them, goes against the wall its box comes near,
  // whichever way it faced and wherever it was taken, and along the wall against the units and the
  // walls beside it, nothing else (`moveAgainstWall`). Shift, which holds it to its line, leaves walls be.
  if (only?.type === 'parametric' && !e.altKey && !e.shiftKey && g.moving) {
    const lining = usePrefs.getState().snapToObjects
    const before = base
    const against = moveAgainstWall(before, s.scope, registry, only, g.moving, lining ? g.others : [], sub(world, g.start), MOUNT_REACH / s.view.zoom, TOUCH_REACH / s.view.zoom, step, refusals.againstWall(0))
    // Its back on the line of the units over or under it holds it rather than the face: refused, it goes on the face.
    const place = against && (against.off > 0 ? lineKey(against.wall, against.off) : wallKey(against.wall))
    if (!against) refusals.free()
    if (against && refusals.holds(place!, against.wall, against.pull, TOUCH_REACH / s.view.zoom)) {
      const { patch, why, row, wall, off } = against
      const line = before.nodes[wall]
      const across = line?.type === 'wall' && dist(line.a, line.b) > 0 ? perp(norm(sub(line.b, line.a))) : AXES.y
      refusals.caught([...(why ? [{ key: candidateKey(why, row[why.other], 0), axis: AXES[why.axis] }] : []), { key: place!, axis: across }], world, now)
      const moved = { x: patch.x - only.x, y: patch.y - only.y }
      const how = `against the face of the nearest wall${off > 0 ? `, ${off} mm out in line with the units over or under it` : ''}${lining ? `, along it against what is beside it (${row.length} things in sight: units and walls)` : ', snapping to objects is off'}${refusedNote}`
      logMoveStep(before, row, sub(world, g.start), moved, how, { d: moved, x: false, y: false, why: { x: why?.axis === 'x' ? why : null, y: why?.axis === 'y' ? why : null } })
      out.previewed = preview(carried([{ op: 'update_node', id: only.id, patch }]))
      return
    }
  }
  // What is moved lines up with what is around it, and keeps equal gaps with its neighbours;
  // along an axis where nothing is near enough for that, it goes by the grid.
  let fit: MoveSnap | undefined
  if (g.moving && !e.altKey && !label && usePrefs.getState().snapToObjects) {
    const raw = sub(world, g.start)
    const lo = { x: g.moving.bounds.minX + raw.x, y: g.moving.bounds.minY + raw.y }
    fit = alignMove(g.moving, g.others, raw, ALIGN_REACH / s.view.zoom, TOUCH_REACH / s.view.zoom, refusals.skip(lo))
    d = { x: fit.x ? round(fit.d.x) : d.x, y: fit.y ? round(fit.d.y) : d.y }
    refusals.caught(([fit.why.x, fit.why.y].filter(Boolean) as AlignCandidate[]).map((c) => ({ key: candidateKey(c, g.others[c.other], lo[c.axis]), axis: AXES[c.axis] })), world, now)
  } else refusals.caught([], world, now)
  // Held level or upright by an arrow key, Ortho or Shift, it only moves that way; lining up still decides how far.
  const lock = heldAxis(g.start, world, e.shiftKey)
  if (lock) {
    d = lock === 'x' ? { x: d.x, y: 0 } : { x: 0, y: d.y }
    out.guide = { at: g.start, angle: lock === 'x' ? 0 : Math.PI / 2 }
  }
  // Only what it was lined up with is shown, along each axis: everything else that shares a side would draw a line too.
  if (g.moving && !e.altKey && usePrefs.getState().snapToObjects) out.smart = moveGuides(g.moving, g.others, d, fit?.why ?? { x: null, y: null })
  const before = base
  const how = e.altKey ? 'Alt held: no lining up' : !usePrefs.getState().snapToObjects ? 'snapping to objects is off' : !g.moving ? 'nothing to line up by' : `lined up${step >= 1 ? `, else by grid steps of ${step} mm` : ', else free'}`
  logMoveStep(before, g.others, sub(world, g.start), d, (lock ? `${how}; held along ${lock} by ${s.axisLock ? 'an arrow key' : e.shiftKey ? 'Shift' : 'Ortho'}` : how) + refusedNote, fit)
  // Walls joined to the ones being moved stretch to stay joined, and openings follow their wall. Alt moves only what was picked.
  out.previewed = preview(carried([...g.nodes.flatMap((n) => moveOps(before, n, d)), ...(e.altKey ? [] : wallFollowOps(before, g.nodes, d, registry))]))
}

export const handleMove: Move<'handle'> = (c, g, e, _at, world, out) => {
  const s = get()
  if (g.node.type === 'paper' && !e.altKey) {
    // A corner of a paper sets its scale: the sheet stays the sheet it is, so the corner keeps
    // to the diagonal, which is shown running across the view. Alt gives it any size instead.
    const patch = paperScaleTo(g.node, g.index, world)
    const fixed = kindOf(g.node).handles!(g.node, registry)[(g.index + 2) % 4]
    out.guide = { at: fixed, angle: Math.atan2(g.node.height, g.node.width) * (g.index % 2 === 0 ? 1 : -1) }
    out.labels = paperLabel(patch)
    out.status = out.labels[0].text
    out.previewed = preview([{ op: 'update_node', id: g.node.id, patch }])
    return
  }
  // What stays put beside the point dragged: the other end of a wall or a line, the points on
  // either side of a point of a polyline (not of a curve, whose stretches are not straight, nor of a curved divider).
  const curvedDivider = g.node.type === 'divider' && !!g.node.through?.length
  const ends = 'a' in g.node && 'b' in g.node && g.index < 2 && !curvedDivider ? { moved: g.index === 0 ? g.node.a : g.node.b, fixed: g.index === 0 ? g.node.b : g.node.a } : null
  const node = g.node
  // Of an outline with straight sides, its corners (a slab's, a floor opening's, as a polyline's).
  const outline = node.type === 'slab' || (node.type === 'polyline' && !node.smooth) ? node : null
  const beside = ends
    ? { moved: ends.moved, fixed: [ends.fixed] }
    : outline && outline.points[g.index]
      ? { moved: outline.points[g.index], fixed: neighbours(outline.points, g.index, outline.type === 'slab' || !!outline.closed) }
      : null
  // Shift holds the point to the line it already lies on, or to a level, upright or 45° line
  // through a point beside it, whichever the pointer is nearer: that line is shown running across the view.
  const own = (beside?.fixed ?? []).filter((q) => dist(beside!.moved, q) > 1e-6).map((q) => ({ at: q, angle: Math.atan2(beside!.moved.y - q.y, beside!.moved.x - q.x) }))
  const held = e.shiftKey && beside && beside.fixed.length > 0 ? heldNearest(c, world, [...own, ...beside.fixed.flatMap(squareFrom)], [g.node.id]) : null
  // The point also snaps onto the way it already goes from there, shown dashed, to make a line longer or shorter only.
  const carriedOn = ['line', 'wall', 'divider', 'gridline', 'polyline', 'slab'].includes(g.node.type) ? own.map(({ at }) => ({ from: at, dir: norm(sub(beside!.moved, at)) })) : []
  // The points beside it are where a perpendicular onto another line would be dropped from.
  // Held level or upright by an arrow key, the point stays on that line through where it was,
  // and may be brought level with something pointed at elsewhere.
  const point = s.axisLock || usePrefs.getState().ortho ? kindOf(g.node).handles?.(g.node, registry, s.base ?? s.doc)[g.index] : undefined
  const lock = point && heldAxis(point, world)
  const was = lock ? point : undefined
  // Taken by an arrow away from its point, it goes by the grid (Alt: exactly where the pointer says).
  const step = e.altKey || !usePrefs.getState().snapToGrid ? 0 : gridStep(s.view.zoom, s.doc.settings?.grid)
  const grabbed = g.grab && sub(world, g.grab)
  // An end of what lies between its two ends (a lintel) is held by Shift to steps of 15° from the other end, as a turn is.
  const freeEnds = g.node.type === 'parametric' && registry.parametric.get(g.node.kind)?.size?.free === true
  const other = freeEnds && e.shiftKey && !grabbed && !was ? kindOf(g.node).handles?.(g.node, registry, s.base ?? s.doc)[1 - g.index] : undefined
  const stepped = other ? heldBySteps(c, world, other, 15, [g.node.id]) : null
  const target: Target = grabbed
    ? { p: step > 0 ? { x: Math.round(grabbed.x / step) * step, y: Math.round(grabbed.y / step) * step } : grabbed, marker: null }
    : stepped
      ? stepped.target
      : was
        ? lineEnd(c, world, e, [g.node.id], was)
        : held
          ? held.target
          : snap(c, world, { altKey: e.altKey, shiftKey: false }, [g.node.id], beside?.fixed, carriedOn, outline ? outlineCorners(c, outline, g.index) : [])
  if (stepped && other) out.guide = { at: other, angle: stepped.angle }
  else if (was && lock) out.guide = { at: was, angle: lock === 'x' ? 0 : Math.PI / 2 }
  else if (held) out.guide = held.line
  out.link = target.link
  out.marker = target.marker
  // The other walls that end at a wall's corner come along with it, unless Alt is held.
  const joined = e.altKey ? [] : wallEndFollowOps(s.base ?? s.doc, g.node, g.index, target.p)
  // A corner of what a view's line sees turns it about the corner across; with Shift, it keeps its
  // way and sets its depth. The view keeps what it still shows where it was on the sheet (`keptViewPatch`).
  const patch = g.node.type === 'elevation' && g.index >= 3 && g.index <= 6 ? keptViewPatch(g.node, moveViewCorner(g.node, (g.index - 3) as 0 | 1 | 2 | 3, target.p, e.shiftKey ? 'stretch' : 'turn')) : kindOf(g.node).moveHandle!(g.node, g.index, target.p, registry, s.base ?? s.doc)
  out.previewed = preview([{ op: 'update_node', id: g.node.id, patch }, ...joined])
}

export const cornerMove: Move<'corner'> = (c, g, e, _at, world, out) => {
  const s = get()
  // Nothing has moved until the pointer has: a press on a corner only selects it.
  const before = s.base ?? s.doc
  const ends = wallEndsAt(before, s.scope, g.from)
  // Shift holds the corner to the line of one of the walls that meet there (of the wall itself, for
  // a free end), or to a level, upright or 45° line through the other end of one of them, so that
  // the wall comes level or upright: whichever line the pointer is nearest to, shown across the view.
  const lines = ends.flatMap(({ wall, end }) => [{ at: g.from, angle: Math.atan2(wall.b.y - wall.a.y, wall.b.x - wall.a.x) }, ...squareFrom(end === 'a' ? wall.b : wall.a)])
  const lock = heldAxis(g.from, world)
  const held = e.shiftKey && !lock && lines.length > 0 ? heldNearest(c, world, lines, ends.map((end) => end.wall.id)) : null
  const target: Target = lock ? lineEnd(c, world, e, ends.map((end) => end.wall.id), g.from) : held ? held.target : snap(c, world, e, ends.map((end) => end.wall.id))
  if (lock) out.guide = { at: g.from, angle: lock === 'x' ? 0 : Math.PI / 2 }
  else if (held) out.guide = held.line
  out.link = target.link
  out.marker = target.marker
  if (dist(target.p, g.from) < 1e-6) {
    cancel()
    return
  }
  const ops = moveCornerOps(before, s.scope, g.from, target.p).filter((op) => !g.only || (op.op === 'update_node' && op.id === g.only))
  out.previewed = preview(ops)
  if (out.previewed) useStore.setState({ corner: g.only ? null : target.p })
}

export const faceMove: Move<'face'> = (c, g, e, _at, world, out) => {
  const s = get()
  // The face follows the pointer across the wall, or a point or line of something else the
  // pointer is near, to line it up; otherwise the thickness goes by steps that suit the zoom.
  // Alt, as everywhere, leaves out both. With Ctrl (Cmd on a Mac) the wall grows both ways,
  // its middle line staying put, as Ctrl resizes from the middle in office programs.
  const both = e.ctrlKey || e.metaKey
  const hit = !e.altKey && usePrefs.getState().snapToObjects ? snapTo(c.snappable, world, SNAP_REACH / s.view.zoom, { exclude: g.moving, off: usePrefs.getState().snapsOff }) : null
  const across = wallSpot(g.wall, hit ? hit.p : world).across
  // From the face that stays to the pointer; or, both ways, twice as far as the pointer is from the middle of the thickness.
  const middle = (faceAcross(g.wall, 'right') + faceAcross(g.wall, 'left')) / 2
  const raw = both ? 2 * Math.abs(across - middle) : g.side === 'right' ? across - faceAcross(g.wall, 'left') : faceAcross(g.wall, 'right') - across
  const step = thicknessStep(s.view.zoom)
  const thickness = Math.max(1, hit || e.altKey ? round(raw) : Math.round(raw / step) * step)
  if (hit) out.marker = { p: hit.p, kind: hit.kind }
  const ops = wallThicknessOps(s.base ?? s.doc, g.wall, thickness, both ? null : g.side, registry)
  if (ops) out.previewed = preview(ops)
  const now = get().doc.nodes[g.wall.id]
  if (now?.type === 'wall') {
    out.face = faceOf(now, get().doc, g.side)
    out.labels = [thicknessLabel(now, g.side)]
    out.status = t('Thickness {value}', { value: formatLength(now.thickness) })
  }
}

export const stretchMove: Move<'stretch'> = (c, g, e, _at, world, out) => {
  const s = get()
  // As a wall's face or end: to a point or a line of something else the pointer is near, or by
  // steps that suit the zoom (a thickness's across, a length's along); Alt, as everywhere, leaves out both.
  const across = g.edge === 'left' || g.edge === 'right'
  const hit = !e.altKey && usePrefs.getState().snapToObjects ? snapTo(c.snappable, world, SNAP_REACH / s.view.zoom, { exclude: [g.node.id], off: usePrefs.getState().snapsOff }) : null
  const step = across ? thicknessStep(s.view.zoom) : gridStep(s.view.zoom, s.doc.settings?.grid)
  const rounded = (n: number) => (hit || e.altKey ? round(n) : Math.round(n / step) * step)
  if (hit) out.marker = { p: hit.p, kind: hit.kind }
  out.previewed = preview([{ op: 'update_node', id: g.node.id, patch: stretchEdgePatch(g.node, registry, g.edge, hit ? hit.p : world, rounded) }])
  const now = get().doc.nodes[g.node.id]
  const kind = registry.parametric.get(g.node.kind)
  if (now?.type !== 'parametric' || !kind) return
  const line = stretchEdges(now, registry).find((one) => one.edge === g.edge)?.line
  if (line) out.face = [line]
  const props = registry.resolveProps(kind, now.props)
  const value = across ? kind.size?.across?.(props)?.width : Number(props[kind.size?.x ?? ''])
  if (value !== undefined && Number.isFinite(value)) out.status = across ? t('Width {value}', { value: formatLength(value) }) : t('Length {value}', { value: formatLength(value) })
}

export const endMove: Move<'end'> = (c, g, e, _at, world, out) => {
  const s = get()
  // The end goes along the wall, the other staying where it is: to a point or a line of
  // something else the pointer is near, or by lengths that suit the zoom. Alt, as everywhere,
  // leaves out both. The wall keeps its direction, and so its doors and windows their places; the
  // walls it meets at that end follow it, to stay joined.
  const fixed = g.end === 'a' ? g.wall.b : g.wall.a
  const along = norm(sub(g.wall[g.end], fixed))
  const hit = !e.altKey && usePrefs.getState().snapToObjects ? snapTo(c.snappable, world, SNAP_REACH / s.view.zoom, { exclude: [g.wall.id, ...g.joined.map((other) => other.id)], off: usePrefs.getState().snapsOff }) : null
  const target = hit ? hit.p : world
  const raw = (target.x - fixed.x) * along.x + (target.y - fixed.y) * along.y
  const step = gridStep(s.view.zoom, s.doc.settings?.grid)
  const length = Math.max(1, hit || e.altKey ? round(raw) : Math.round(raw / step) * step)
  const p = { x: fixed.x + along.x * length, y: fixed.y + along.y * length }
  if (hit) out.marker = { p: hit.p, kind: hit.kind }
  out.previewed = preview([g.wall.id, ...g.joined.map((other) => other.id)].map((id, i): Op => ({ op: 'update_node', id, patch: { [i === 0 ? g.end : g.joined[i - 1].end]: p } })))
  const now = get().doc.nodes[g.wall.id]
  if (now?.type === 'wall') out.face = wallEdgeLines(now, get().doc, registry, g.end)
  out.labels = sizes('wall', fixed, p).labels
  out.status = t('Length {value}', { value: formatLength(length) })
}

export const dimensionEndMove: Move<'dimensionEnd'> = (c, g, e, _at, world, out) => {
  const s = get()
  // The end goes along what is measured, the other staying where it is, as a wall's end does by its
  // line across: to the foot of a point of something else the pointer is near, or by lengths that
  // suit the zoom. Alt, as everywhere, leaves out both. The dimension keeps its direction.
  const fixed = g.end === 'a' ? g.node.b : g.node.a
  const along = norm(sub(g.node[g.end], fixed))
  const hit = !e.altKey && usePrefs.getState().snapToObjects ? snapTo(c.snappable, world, SNAP_REACH / s.view.zoom, { exclude: [g.node.id], off: usePrefs.getState().snapsOff }) : null
  const target = hit ? hit.p : world
  const raw = (target.x - fixed.x) * along.x + (target.y - fixed.y) * along.y
  const step = gridStep(s.view.zoom, s.doc.settings?.grid)
  const length = Math.max(1, hit || e.altKey ? round(raw) : Math.round(raw / step) * step)
  const p = { x: round(fixed.x + along.x * length), y: round(fixed.y + along.y * length) }
  if (hit) out.marker = { p: hit.p, kind: hit.kind }
  out.previewed = preview([{ op: 'update_node', id: g.node.id, patch: { [g.end]: p } }])
  const now = get().doc.nodes[g.node.id]
  if (now?.type === 'dimension') out.face = [dimensionEndLine(now, g.end)]
  out.status = t('Length {value}', { value: formatLength(length) })
}

export const cropMove: Move<'crop'> =(c, g, e, _at, world, out) => {
  const target = snap(c, world, e, [g.node.id])
  out.marker = target.marker
  const width = Math.max(1, Math.abs(target.p.x - g.fixed.x))
  const height = Math.max(1, Math.abs(target.p.y - g.fixed.y))
  const modifiers = (g.node.modifiers ?? []).map((m, i): Modifier => (i === g.index ? { ...m, params: { ...m.params, width, height }, frame: { x: Math.min(target.p.x, g.fixed.x), y: Math.min(target.p.y, g.fixed.y) } } : m))
  out.previewed = preview([{ op: 'update_node', id: g.node.id, patch: { modifiers } }])
  out.status = `${formatNumber(width)} × ${formatLength(height)}`
}

/** A picture of a mosaic framed in its cell: the whole of it made larger from a corner, or moved, always covering its cell (`framingOps`). */
export const framingMove: Move<'framing'> = (_c, g, e, _at, world, out) => {
  const image = g.node
  const whole = pictureExtent(image)
  const aspect = whole.width / whole.height
  let extent = { ...whole, x: whole.x + world.x - g.start.x, y: whole.y + world.y - g.start.y }
  if (g.fixed && e.altKey) {
    // With Alt, about its middle, which stays where it is: each side goes as far as the one dragged.
    const centre = { x: whole.x + whole.width / 2, y: whole.y + whole.height / 2 }
    const reach = (side: number, from: number, to: number) => Math.max(Math.abs(side - from), Math.abs(to - from))
    // As large as covers the cell on every side from the middle, and as the pointer says.
    const half = Math.max(
      reach(image.x, centre.x, image.x + image.width),
      reach(image.y, centre.y, image.y + image.height) * aspect,
      Math.abs(world.x - centre.x),
      Math.abs(world.y - centre.y) * aspect,
    )
    extent = { x: centre.x - half, y: centre.y - half / aspect, width: 2 * half, height: (2 * half) / aspect }
  } else if (g.fixed) {
    const f = g.fixed
    // Towards the cell from the corner that stays, at least as large as reaches its far sides.
    const toward = { x: image.x + image.width / 2 >= f.x ? 1 : -1, y: image.y + image.height / 2 >= f.y ? 1 : -1 }
    const far = { x: toward.x > 0 ? image.x + image.width : image.x, y: toward.y > 0 ? image.y + image.height : image.y }
    const width = Math.max(Math.abs(far.x - f.x), Math.abs(far.y - f.y) * aspect, (world.x - f.x) * toward.x, (world.y - f.y) * toward.y * aspect)
    const height = width / aspect
    extent = { x: toward.x > 0 ? f.x : f.x - width, y: toward.y > 0 ? f.y : f.y - height, width, height }
  }
  out.previewed = preview(framingOps(image, extent))
  // How much of the picture its cell shows now, by area.
  const shown = get().doc.nodes[image.id]
  const part = shown?.type === 'image' ? (shown.crop?.width ?? 1) * (shown.crop?.height ?? 1) : 1
  out.status = g.fixed ? t('{n}% of the picture shown', { n: String(Math.max(1, Math.round(part * 100))) }) : t('Drag to choose the part of the picture its cell shows')
}

export const resizeMove: Move<'resize'> = (c, g, e, _at, world, out) => {
  const s = get()
  // The grip follows the pointer, snapped as a point would be. From a corner the proportions are
  // kept as the Properties panel keeps them (`keepProportions`), and Shift does the other.
  const target = snap(c, world, { altKey: e.altKey, shiftKey: false }, [g.node.id])
  out.marker = target.marker
  const keep = e.shiftKey !== usePrefs.getState().keepProportions
  const patch = resizePatch(g.node, g.grip, target.p, keep, registry, s.base ?? s.doc)
  if (patch) {
    out.previewed = preview([{ op: 'update_node', id: g.node.id, patch }])
    // The box as it now is, rounded as the object rounds it (a stair to whole millimetres).
    const size = resizeFrame({ ...g.node, ...patch } as Node, registry, s.base ?? s.doc)
    if (size) out.status = `${formatLength(size.width)} × ${formatLength(size.height)}`
  }
}

export const scaleMove: Move<'scale'> = (_c, g, e, _at, world, out) => {
  const s = get()
  // How far along the box's diagonal the pointer is, measured from the corner that stays put.
  const diagonal = sub(g.corner, g.pivot)
  const along = ((world.x - g.pivot.x) * diagonal.x + (world.y - g.pivot.y) * diagonal.y) / (diagonal.x ** 2 + diagonal.y ** 2 || 1)
  // In steps of 5% unless Alt is held; never down to nothing.
  const factor = Math.max(0.05, e.altKey ? along : Math.round(along * 20) / 20)
  out.previewed = preview(transformOps(s.base ?? s.doc, g.nodes, { pivot: g.pivot, scale: factor }, registry))
  out.status = t('Scale {percent} %', { percent: String(Math.round(factor * 1000) / 10) })
}

export const rotateMove: Move<'rotate'> = (_c, g, e, _at, world, out) => {
  const s = get()
  const raw = ((Math.atan2(world.y - g.pivot.y, world.x - g.pivot.x) - g.from) * 180) / Math.PI
  // Whole degrees; Shift stops at 0°, 15°, 30°… of the angle it ends at (not 15° more or less than
  // it was, which left an object at 6° unable to stand straight again); Alt turns freely.
  const step = e.shiftKey ? 15 : e.altKey ? 0.01 : 1
  const degrees = e.shiftKey ? Math.round((g.start + raw) / step) * step - g.start : Math.round(raw / step) * step
  out.previewed = preview(transformOps(s.base ?? s.doc, g.nodes, { pivot: g.pivot, rotation: degrees }, registry))
  // The box turns with what it holds, its knob staying with the pointer, rather than growing around it.
  if (g.box) out.turning = { ...g.box, origin: add(g.pivot, rotate(sub(g.box.origin, g.pivot), degrees)), rotation: g.box.rotation + degrees }
  out.status = t('Rotation {degrees}°', { degrees: String(Math.round((((degrees % 360) + 360) % 360) * 100) / 100) })
}

/**
 * A view's line turned by its knob, about its middle: by whole degrees, with Shift to the nearest
 * 15° of the way it ends up running (0° level), with Alt freely. The status says that way, as its
 * Properties do.
 */
export const viewTurnMove: Move<'viewTurn'> = (_c, g, e, _at, world, out) => {
  const raw = ((Math.atan2(world.y - g.pivot.y, world.x - g.pivot.x) - g.from) * 180) / Math.PI
  const step = e.shiftKey ? 15 : e.altKey ? 0.01 : 1
  const degrees = e.shiftKey ? Math.round((g.start + raw) / step) * step : g.start + Math.round(raw / step) * step
  out.previewed = preview([{ op: 'update_node', id: g.node.id, patch: turnViewPatch(g.node, degrees) }])
  out.status = t('Rotation {degrees}°', { degrees: String(Math.round((((degrees % 360) + 360) % 360) * 100) / 100) })
}

/** As in CAD, a box dragged leftwards picks up what it touches, and one dragged rightwards what lies wholly inside it. */
const crossing = (g: GestureOf<'marquee'>, world: Vec2) => world.x < g.start.x

/** How far, in pixels, the pointer may go between press and release for a box not drawn to be a click. */
const CLICK_SLACK = 4

/** What the box from where the drag started to `world` selects, with what was kept. */
function boxed(c: Canvas, g: GestureOf<'marquee'>, world: Vec2): string[] {
  const box = boundsOfPoints([g.start, world])!
  const found = crossing(g, world) ? itemsTouching(c.scene, box) : itemsInside(c.scene, box)
  return [...new Set([...g.keep, ...found.map((item) => item.id)])]
}

/** Shows what the box would select while it is being dragged, not only on release. */
export const marqueeMove: Move<'marquee'> = (c, g, _e, _at, world, out) => {
  const s = get()
  const next = boxed(c, g, world)
  if (next.length !== s.selection.length || next.some((id, i) => id !== s.selection[i])) select(next)
  out.marquee = { a: g.start, b: world, crossing: crossing(g, world) }
  out.status = crossing(g, world) ? t('Selects what the box touches') : t('Selects what is wholly inside the box')
}

/**
 * With nothing in progress, the pointer says what a press there would do: resize along a diagonal,
 * turn, move a point, make a wall thicker by its face or longer by its end.
 */
/**
 * The elevation gone into, as it is drawn inside it (`viewInside`: in its own coordinates, where the
 * canvas is then): the one view whose walls and objects of the plan are picked and dragged
 * (ARCHITECTURE §10, "Views: one way to work in them"). On the page, a press on a view takes the
 * view, and a drag moves it, as a group's first click does; a double-click goes into it. Locked, it
 * shows what it shows without letting it be changed.
 */
function openElevation(): NodeOf<'elevation'> | null {
  const s = get()
  const node = s.doc.nodes[s.scope]
  return node?.type === 'elevation' && !isLocked(s.doc, node) ? viewInside(node) : null
}

/** Whether what is drawn in the view gone into (a dimension, a note) is under the pointer: it is over what the view shows of the plan, and taken first. */
function drawnOnAt(c: Canvas, world: Vec2): boolean {
  return hitTest(c.scene, world, 5 / get().view.zoom) !== null
}

/**
 * The edge of a wall's face under the pointer in the view gone into: the top of the face (the
 * wall's height) or a side (its end there).
 */
function wallEdgeInView(c: Canvas, world: Vec2): { view: NodeOf<'elevation'>; seen: ElevationWall; edge: ElevationWallEdge } | null {
  const s = get()
  const view = openElevation()
  if (!view || drawnOnAt(c, world)) return null
  const hit = elevationWallEdgeAt(view, s.doc, registry, world, 5 / s.view.zoom)
  return hit && !isLocked(s.doc, hit.seen.wall) ? { view, ...hit } : null
}

/** A wall's height or one of its ends, set by the edge of its face dragged in a view: its height by tens of mm, its end by grid steps (Alt: freely). */
export const wallEdgeMove: Move<'wallEdge'> = (_c, g, e, _at, world, out) => {
  const s = get()
  const before = s.base ?? s.doc
  if (g.edge === 'top') {
    const height = elevationWallHeight(g.view, g.seen, -(world.y - g.start.y))
    out.previewed = preview([{ op: 'update_node', id: g.seen.wall.id, patch: { height } }])
    out.status = t('Height {value}', { value: formatLength(height) })
    return
  }
  const { step, free, reach } = viewSteps(e)
  const moved = lineUpInView(world.x - g.start.x, [], reach, step, free)
  const ops = elevationWallSideOps(g.view, before, g.seen, g.edge, moved.delta)
  if (!ops) return
  out.previewed = preview(ops)
  const now = get().doc.nodes[g.seen.wall.id]
  if (now?.type === 'wall') out.status = t('Length {value}', { value: formatLength(dist(now.a, now.b)) })
}

/** The wall the view gone into draws under the pointer: what a click there picks. */
function wallInView(c: Canvas, world: Vec2): NodeOf<'wall'> | null {
  const s = get()
  const view = openElevation()
  if (!view || drawnOnAt(c, world)) return null
  const seen = elevationWallAt(view, s.doc, registry, world)
  return seen && !isLocked(s.doc, seen.wall) ? seen.wall : null
}

/** Whether `world` is in the picture of a view that is selected (not on its line, on the plan). */
function selectedPictureAt(c: Canvas, world: Vec2): boolean {
  const selected = new Set(get().selection)
  return c.scene.some((item) => item.node.type === 'elevation' && item.id === item.node.id && selected.has(item.id) && !!item.bounds && boundsContainPoint(item.bounds, world))
}

/** The object of the plan the view gone into shows under the pointer, and that view; locked ones are left out. */
function elevationAt(c: Canvas, world: Vec2) {
  const s = get()
  const view = openElevation()
  if (!view || drawnOnAt(c, world)) return null
  const found = elevationItemAt(view, s.doc, registry, world, 3 / s.view.zoom)
  return found && !isLocked(s.doc, found.node) ? { view, item: found } : null
}

/**
 * How far something dragged `raw` mm one way in an elevation goes: so far that one of its edges
 * (`pairs`: edges of it, and what each may land on) lands on the nearest within `reach`, else by whole
 * steps of the grid; `free` (Alt, or lining up turned off) lines up with nothing. And where it landed.
 */
function lineUpInView(raw: number, pairs: [number[], number[]][], reach: number, step: number, free: boolean): { delta: number; at: number | null } {
  let best: { delta: number; at: number } | null = null
  if (!free) {
    for (const [own, targets] of pairs) {
      const hit = nearestEdge(own.map((edge) => edge + raw), targets, reach)
      if (hit && (!best || Math.abs(hit.delta) < Math.abs(best.delta))) best = hit
    }
  }
  return best ? { delta: raw + best.delta, at: best.at } : { delta: Math.round(raw / step) * step, at: null }
}

/**
 * What something dragged in a view lines up with: the lines it draws that are on screen, as a move
 * on the plan lines up only with what is in sight (`lineUp`), not with a level scrolled out of it.
 */
function edgesInSight(view: NodeOf<'elevation'>, except: string): ElevationEdges {
  const s = get()
  return elevationEdges(view, s.doc, registry, except, visibleArea(s.view, s.viewport))
}

/** The lines shown where something dragged in an elevation lined up: upright at `x`, level at `y`, across what the view draws in sight. */
function viewGuides(edges: ElevationEdges, x: number | null, y: number | null): MoveGuides | undefined {
  const lines: [Vec2, Vec2][] = []
  const s = get()
  const seen = visibleArea(s.view, s.viewport)
  // With nothing in sight the other way, across the screen.
  const span = (values: number[], lo: number | undefined, hi: number | undefined): [number, number] => (values.length > 0 ? [Math.min(...values), Math.max(...values)] : [lo ?? 0, hi ?? 0])
  if (x !== null) {
    const [y0, y1] = span(edges.ys, seen?.minY, seen?.maxY)
    lines.push([{ x, y: y0 }, { x, y: y1 }])
  }
  if (y !== null) {
    const [x0, x1] = span(edges.xs, seen?.minX, seen?.maxX)
    lines.push([{ x: x0, y }, { x: x1, y }])
  }
  return lines.length > 0 ? { lines, gaps: [] } : undefined
}

/** How what is dragged in an elevation goes: the grid's steps (none with Alt or the grid off), whether it lines up (not with Alt), and how near. */
function viewSteps(e: { altKey: boolean }) {
  const s = get()
  return {
    step: e.altKey || !usePrefs.getState().snapToGrid ? 0.001 : gridStep(s.view.zoom),
    free: e.altKey || !usePrefs.getState().snapToObjects,
    reach: SNAP_REACH / s.view.zoom,
  }
}

/**
 * An object dragged in an elevation: across the view along its wall and, for what can be raised, up
 * and down. Its sides and its middle line up with those of what is beside it, its top, its bottom and
 * the level lines drawn across it with theirs, the walls' and the floor, else it goes by whole steps of the grid. Shift keeps it to
 * whichever way it went further; Alt lines up with nothing and leaves the grid. Its height is said as it goes.
 */
export const elevatedMove: Move<'elevated'> = (_c, g, e, _at, world, out) => {
  const s = get()
  const { step, free, reach } = viewSteps(e)
  const { box, edges } = g
  const middle = (box.minX + box.maxX) / 2
  const across = lineUpInView(world.x - g.start.x, [[[box.minX, box.maxX], edges.xs], [[middle], edges.middles]], reach, step, free)
  const upright = g.raises ? lineUpInView(world.y - g.start.y, [[[box.minY, box.maxY, ...g.levels], edges.ys]], reach, step, free) : { delta: 0, at: null }
  let [ds, dh] = [across.delta, -upright.delta]
  let [x, y] = [across.at, upright.at]
  if (e.shiftKey) {
    if (Math.abs(world.x - g.start.x) >= Math.abs(world.y - g.start.y)) [dh, y] = [0, null]
    else [ds, x] = [0, null]
  }
  const before = s.base ?? s.doc
  const patch = elevationMovePatch(g.view, before, registry, g.node, ds, dh)
  if (!patch) return
  out.previewed = preview([{ op: 'update_node', id: g.node.id, patch }])
  out.smart = viewGuides(edges, x, y)
  if (g.role !== 'opening') out.status = t('{height} above the floor', { height: formatLength(Number('z' in patch ? (patch.z ?? 0) : (heightAboveFloor(g.node, registry) ?? 0))) })
  else if (g.raises && g.node.type === 'parametric') {
    const kind = registry.parametric.get(g.node.kind)
    const sill = kind?.sill
    const props = registry.resolveProps(kind!, (patch.props ?? g.node.props) as Record<string, unknown>)
    if (sill) out.status = t('Sill {height} above the floor', { height: formatLength(Number(props[sill])) })
  }
}

/**
 * A side of the box an elevation draws an object in, dragged (`elevationSideOps`): it lines up with
 * the sides, tops and bottoms of what is beside it, the walls and the floor, else goes by whole steps
 * of the grid; Alt lines up with nothing and leaves the grid. Its size in the view is said as it goes.
 */
export const gripMove: Move<'grip'> = (_c, g, e, _at, world, out) => {
  const s = get()
  const { step, free, reach } = viewSteps(e)
  const { box } = g.item
  const sideways = g.side === 'left' || g.side === 'right'
  const edge = g.side === 'left' ? box.minX : g.side === 'right' ? box.maxX : g.side === 'top' ? box.minY : box.maxY
  const moved = lineUpInView(sideways ? world.x - g.start.x : world.y - g.start.y, [[[edge], sideways ? g.edges.xs : g.edges.ys]], reach, step, free)
  const ops = elevationSideOps(g.view, s.base ?? s.doc, registry, g.item, g.side, sideways ? moved.delta : -moved.delta)
  if (!ops) return
  out.previewed = preview(ops)
  out.smart = viewGuides(g.edges, sideways ? moved.at : null, sideways ? null : moved.at)
  const node = get().doc.nodes[g.view.id]
  const now = node?.type === 'elevation' ? elevationItemIn(viewInside(node), get().doc, registry, g.item.node.id)?.box : undefined
  if (now) out.status = `${formatLength(now.maxX - now.minX)} × ${formatLength(now.maxY - now.minY)}`
}

/**
 * A line across what a view draws (a tall unit's between two sections), dragged up and down: it lines
 * up with the tops and bottoms of what is beside it, the walls and the floor, else goes by whole steps
 * of the grid; Alt lines up with nothing and leaves the grid. How high it is above the floor is said as it goes.
 */
export const splitMove: Move<'split'> = (_c, g, e, _at, world, out) => {
  const s = get()
  const { step, free, reach } = viewSteps(e)
  const moved = lineUpInView(world.y - g.start.y, [[[g.y], g.edges.ys]], reach, step, free)
  const y = g.y + moved.delta
  const ops = elevationSplitOps(g.view, s.base ?? s.doc, registry, g.item, g.index, y)
  if (!ops) return
  out.previewed = preview(ops)
  out.smart = viewGuides(g.edges, null, moved.at)
  out.status = t('{height} above the floor', { height: formatLength(g.view.y - y - (heightAboveFloor(g.item.node, registry) ?? 0)) })
}

/** What a press on each side of the box a view draws the selected object in does, said while the pointer is on it. */
const GRIP_HINTS = {
  left: msg('Drag the side to make it wider or narrower: the other side stays where it is'),
  right: msg('Drag the side to make it wider or narrower: the other side stays where it is'),
  top: msg('Drag the top up or down to change its height'),
  bottom: msg('Drag the bottom up or down: its top stays where it is'),
}

export const hover: Move<'idle'> = (c, _g, e, at, world, out) => {
  const s = get()
  // On a side of what is selected, where a view shows it, a press drags that side.
  const side = s.tool === 'select' ? inViewGripAt(c, at) : null
  if (side) {
    out.status = t(GRIP_HINTS[side.side])
    const cursor = side.side === 'left' || side.side === 'right' ? 'ew-resize' : 'ns-resize'
    if (c.gripCursor !== cursor) c.setGripCursor(cursor)
    if (s.wallFace !== null) useStore.setState({ wallFace: null })
    return
  }
  if (s.tool === 'select' && inViewSplitAt(c, at)) {
    out.status = t('Drag the line up or down: the parts either side of it give and take')
    if (c.gripCursor !== 'row-resize') c.setGripCursor('row-resize')
    if (s.wallFace !== null) useStore.setState({ wallFace: null })
    return
  }
  // On the top or a side of a wall's face in a view that is selected, a press drags it; not over what the view shows on it.
  const walled = s.tool === 'select' && !elevationAt(c, world) ? wallEdgeInView(c, world) : null
  if (walled) {
    out.status = walled.edge === 'top' ? t('Drag the top of the wall up or down to change its height') : t('Drag the side to move the end of the wall along it: the walls joined there follow')
    const cursor = walled.edge === 'top' ? 'ns-resize' : 'ew-resize'
    if (c.gripCursor !== cursor) c.setGripCursor(cursor)
    if (s.wallFace !== null) useStore.setState({ wallFace: null })
    return
  }
  // Over the part of a picture of a mosaic its cell does not show, a press moves it in its cell.
  if (framingAt(world)) {
    out.status = t('Drag to choose the part of the picture its cell shows; drag a corner to show less of it, with Alt about its middle')
    if (c.gripCursor !== 'move') c.setGripCursor('move')
    if (s.wallFace !== null) useStore.setState({ wallFace: null })
    return
  }
  // Over what an elevation shows of the plan, a press takes it.
  const inView = s.tool === 'select' ? elevationAt(c, world) : null
  if (inView) {
    out.status = inView.item.raises ? t('Drag it along the wall, or up and down to raise or lower it') : t('Drag it along the wall')
    if (c.gripCursor !== 'move') c.setGripCursor('move')
    if (s.wallFace !== null) useStore.setState({ wallFace: null })
    return
  }
  // Over the knob of the selected view's line, a press turns the line.
  if (viewKnobAt(c, at)) {
    out.status = t('Drag to turn the line of view about its middle; Shift by steps of 15°')
    if (c.gripCursor !== 'grab') c.setGripCursor('grab')
    if (s.wallFace !== null) useStore.setState({ wallFace: null })
    return
  }
  const { handles } = c
  const framed = frameCornerAt(c, at) ? null : frameGripAt(c, at)
  const grip = framed !== null ? null : (frameCornerAt(c, at) ?? gripAt(c, at))
  // On the line across a free end of the selected wall, a press makes it longer or shorter.
  const ending = framed === null && !grip ? endAt(c, at) : null
  const onCorner = s.tool === 'select' && framed === null && !grip && !ending && !viewLineHandleAt(c, at) && cornerAt(c, at) !== null
  const own = onCorner ? 0 : s.tool === 'select' ? handleAt(c, at) : -1
  const boxed = ['rect', 'paper', 'mosaic'].includes(s.doc.nodes[s.selection[0]]?.type ?? '')
  const sided = s.doc.nodes[s.selection[0]]?.type === 'planview' && own >= 4
  const diagonal = (corner: number, turn = 0) => resizeCursor(rotate({ x: corner === 1 || corner === 2 ? 1 : -1, y: corner >= 2 ? 1 : -1 }, turn))
  const stretched = s.doc.nodes[s.selection[0]]?.type === 'parametric' && handles.length === 2
  // On an edge of what a view line sees (not on one of its corners), a press drags it across: the edge is shown, and the pointer says across.
  const edged = own === 0 || own >= 7 ? viewEdgeAt(c, at) : null
  if (edged) out.face = [edged.edge]
  // On the extension line at an end of the selected dimension, a press measures longer or shorter: the line is shown, and the pointer says along.
  const measured = own < 0 && framed === null && !grip ? dimensionEndAt(c, at) : null
  if (measured) out.face = [dimensionEndLine(measured.node, measured.end)]
  const pointer = edgeGripAt(at) >= 0 ? 'move' : edged ? resizeCursor(perp(sub(edged.edge[1], edged.edge[0]))) : ending ? resizeCursor(sub(ending.wall.b, ending.wall.a)) : measured ? resizeCursor(sub(measured.node.b, measured.node.a)) : framed !== null ? (framed === 'knob' ? 'grab' : frameCursor(c, framed)) : grip ? (grip.corner === 'knob' ? 'grab' : diagonal(grip.corner, 'box' in grip ? grip.box.rotation : 0)) : own >= 0 ? (sided ? resizeCursor(own % 2 === 0 ? { x: 0, y: 1 } : { x: 1, y: 0 }) : boxed || s.doc.nodes[s.selection[0]]?.type === 'planview' ? diagonal(own) : stretched ? resizeCursor(sub(handles[1], handles[0])) : 'move') : null
  // On a face of the selected wall, a press makes it thicker or thinner: the face is shown, and the pointer says across.
  const faced = pointer === null ? faceAt(c, at) : null
  if (faced) out.face = faceOf(faced.wall, s.doc, faced.side)
  // On an end or a long side of the selected lintel, the same: the edge is shown, and the pointer says which way it goes.
  const edgeOver = pointer === null && !faced ? stretchEdgeAt(c, at) : null
  if (edgeOver) out.face = [edgeOver.line]
  if (ending) out.face = wallEdgeLines(ending.wall, s.doc, registry, ending.end)
  // On the length of a temporary dimension, a press opens it to type another (`clearanceAt` is asked first).
  const measuring = s.tool === 'select' ? clearanceAt(c, at) : null
  if (measuring !== null) {
    out.clearanceHover = measuring
    out.status = t('Click to type another distance, or drag it with Alt')
  }
  // On a flip control of the selected door or window, a click turns it over: the status bar says how.
  const flipping = s.tool === 'select' && measuring === null ? flipAt(at) : null
  if (flipping) out.status = flipping === 'side' ? t('Click to open it to the other side of its wall') : t('Click to hang it on its other hinge')
  // Inside a slab selected, with nothing else there, a press moves it (`selectDown`): the pointer says so.
  const slabHeld = () => {
    if (s.tool !== 'select' || s.selection.length === 0 || pointedAt(c, at, world)) return false
    const slab = slabUnder(c, world)
    return !!slab && s.selection.includes(slab.id)
  }
  const shown = measuring !== null && e.altKey ? 'ew-resize' : measuring !== null || flipping ? 'pointer' : (pointer ?? (faced ? resizeCursor(wallNormal(faced.wall, world)) : edgeOver ? resizeCursor(perp(sub(edgeOver.line[1], edgeOver.line[0]))) : slabHeld() ? 'move' : null))
  if (shown !== c.gripCursor) c.setGripCursor(shown)
  const over = ending ? 'end hover' : faced ? 'hover' : null
  if (s.wallFace !== over) useStore.setState({ wallFace: over })
  // What a click would pick up is outlined, and on a view line or a view, what it sees is shown
  // faintly, to know what it covers without selecting it. Not over a grip or a face, where a press
  // does something else, nor while words are typed in place.
  if (s.tool === 'select' && shown === null && !s.editingText) {
    // Inside a slab, with nothing else there, the slab is what a click picks.
    const direct = pointedAt(c, at, world)
    const slab = direct ? null : slabUnder(c, world)
    const pointed = direct ?? (slab && { item: slab, thing: slab })
    const hit = pointed?.item
    if (pointed) {
      const turned = turnedCorners(s.doc, pointed.thing.node)
      out.hovered = { thing: pointed.thing, ...(turned ? { turned } : {}), ...(pointed.thing !== hit ? { group: { id: hit!.id, bounds: hit!.bounds } } : {}) }
    }
    const type = hit && s.doc.nodes[hit.id]?.type
    if (type === 'elevation') out.viewHover = hit!.id
  }
}

export const pressUp: Release<'press'> = (c, g) => {
  if (g.beside) select([])
  if (g.picks) select([g.picks])
  if (g.drops) select(get().selection.filter((id) => id !== g.drops))
  c.gesture = { kind: 'idle' }
  if (g.enters) {
    enteredAt = performance.now()
    goIntoViewAt(g.enters, g.start)
  }
}

/** When a click last went into a view: the double-click it ends goes no further (`enteredJustNow`). */
let enteredAt = -Infinity
/** Whether a click has just gone into a view, so that the double-click it was the second click of does nothing more. */
export const enteredJustNow = (): boolean => performance.now() - enteredAt < 800

/** Ends any drag of the select tool: what it previewed becomes one step to undo. */
export function dragUp(c: Canvas): void {
  const s = get()
  if (c.gesture.kind === 'move') logMoveEnd(s.base ?? s.doc, c.gesture.moving, c.gesture.others)
  // The box has changed under the pointer; the next movement works out what is there now.
  c.setGripCursor(null)
  if (s.axisLock) useStore.setState({ axisLock: null })
  if (s.wallFace) useStore.setState({ wallFace: null })
  // The points rested on were for this drag; the next starts afresh.
  c.tracked = { tool: s.tool, points: [], lines: [], resting: null }
  // Let go on a page's row, it goes to that page, at the same place; else over a mosaic or off one,
  // they go in it or leave it only now.
  if (c.gesture.kind === 'move' && dropOnRow(preview)) letDropGo()
  else dropOnMosaics()
  commit()
  endCarry()
  c.gesture = { kind: 'idle' }
  c.setOverlay({})
}

/**
 * The length of a temporary dimension dragged with Alt: a millimetre a pixel across the screen, ten
 * with Shift, as in a number field; the object moves so that it stands that far (`clearanceOps`).
 */
export const clearanceMove: Move<'clearance'> = (c, g, e, _at, _world, out) => {
  const length = Math.max(0, Math.round(g.measured.length + Math.round(e.clientX - g.from) * (e.shiftKey ? 10 : 1)))
  const s = get()
  const ops = clearanceOps(s.base ?? s.doc, g.node, g.measured, length, registry)
  if (ops.length > 0) preview(ops)
  // Its length stays marked as the one being changed.
  const shown = c.clearanceLabels.findIndex((label) => label.index === g.index)
  if (shown >= 0) out.clearanceHover = shown
}

export const clearanceUp: Release<'clearance'> = (c) => {
  useStore.setState({ clearanceDrag: false })
  commit()
  c.gesture = { kind: 'idle' }
  c.setOverlay({})
}

export const marqueeUp: Release<'marquee'> = (c, g, _e, _at, world) => {
  // A click, not a drag, inside a slab picks it (`selectDown`); with Shift or Ctrl, adds or takes it.
  const clicked = g.slab && dist(g.start, world) * get().view.zoom < CLICK_SLACK
  if (clicked) select(g.keep.includes(g.slab!) ? g.keep.filter((id) => id !== g.slab) : [...g.keep, g.slab!])
  else select(boxed(c, g, world))
  c.gesture = { kind: 'idle' }
  c.setOverlay({})
}

/** The corners of a turned thing's own box, turned as it is (`turnedBox`); null for one that is not turned. Kept for each node and state of the drawing, as the pointer moves over it. */
const turnedKept = new WeakMap<Node, { nodes: Document['nodes']; corners: Vec2[] | null }>()
function turnedCorners(doc: Document, node: Node): Vec2[] | null {
  const kept = turnedKept.get(node)
  if (kept && kept.nodes === doc.nodes) return kept.corners
  const angle = (node as { rotation?: number }).rotation ?? 0
  let corners: Vec2[] | null = null
  if (angle % 360 !== 0) {
    const box = turnedBox(doc, node, registry)
    if (box) {
      const along = { x: Math.cos((box.rotation * Math.PI) / 180), y: Math.sin((box.rotation * Math.PI) / 180) }
      const across = { x: -along.y, y: along.x }
      const at = (u: number, v: number): Vec2 => ({ x: box.origin.x + along.x * u + across.x * v, y: box.origin.y + along.y * u + across.y * v })
      corners = [at(0, 0), at(box.width, 0), at(box.width, box.height), at(0, box.height)]
    }
  }
  turnedKept.set(node, { nodes: doc.nodes, corners })
  return corners
}
