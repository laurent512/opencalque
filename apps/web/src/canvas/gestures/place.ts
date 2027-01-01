import { KEPT_TURN } from '../doorWays'
import { alignables, applyOps, boundsOf, nextCaptionNumber, canSplit, canTrim, DEFAULT_SITE, floorMaterialOf, wallMaterialOf, hitTest, newId, nodePrimitives, rootOf, outerFaces, outerSide, placeAgainstWall, placeBeside, buildingWallsAt, ROOF_KIND, roofOverWalls, roofTurnAt, roomAt, roomFaces, roomViews, snapOpeningToWall, type Alignable, splitOps, splitPlace, trimOps, trimPlace, viewOfFace, wallFaceAt, wallSides, type Document, type Node, type NodeInput, type Op, type Vec2 } from '@opencalque/core'
import { libraryOps, paintLook, pickMaterial, pickStyle } from '../../actions'
import { floorAt, showEyedropped } from '../../materialDrag'
import { toast } from '../../windows'
import { elevateSides, roomViewsName } from '../../actions/walls'
import { registry } from '../../extensions'
import { t } from '../../i18n'
import { apply, cancel, commit, layerHere, placesObject, preview, select, setTool, useStore, type Placing } from '../../store'
import { guessedSite, newSunMoment } from '../../site'
import { formatLength, unit } from '../../units'
import { usePrefs } from '../../prefs'
import { gridStep } from '../../view'
import { snap } from '../aim'
import { pointedAt } from '../picking'
import type { SizeLabel } from '../draw'
import { ALIGN_REACH, MOUNT_REACH, TOUCH_REACH, TWO_POINT, type Keys } from '../gesture'
import { get, type Canvas, type Move, type Press } from '../runtime'
import { offsetHover } from './offset'
import { extendHover, filletHover } from './fit'
import { connectHover } from './connect'
import { tagHover } from './tag'
import { fillHover } from './fill'

/*
 * The tools that act where they are clicked, with nothing to drag: the eyedropper, putting down
 * what the place tool or the room tool holds (it follows the pointer as a preview), and the split
 * tool. With nothing in progress, the pointer also shows where a drawing tool's point would go.
 */

/** The look of what is clicked goes to the selection, or to what is drawn next. */
/** The wall under the pointer, else the room whose floor it is on: what has a material to take. A floor is under what the pointer finds, and found where it is. */
function materialUnder(c: Canvas, world: Vec2): Extract<Node, { type: 'wall' | 'room' }> | undefined {
  const source = hitTest(c.scene, world, 5 / get().view.zoom)
  const node = source && (source.node.type === 'wall' || source.node.type === 'room') ? source.node : floorAt(c.scene, world, get().doc, new Map())?.node
  return node && (node.type === 'wall' || node.type === 'room') ? node : undefined
}


/**
 * What an object being placed against a wall can be set against (`placeAgainstWall`): what is
 * drawn, as the canvas has it, worked out again only when the drawing changes, not as the object
 * being placed is shown where it would go (it is left out); nothing while snapping to objects is off.
 */
let around: { doc: Document; others: Alignable[] } | null = null
function aroundPlaced(c: Canvas): Alignable[] {
  if (!usePrefs.getState().snapToObjects) return []
  const { base, doc } = get()
  const before = base ?? doc
  if (around?.doc !== before) around = { doc: before, others: alignables(c.snappable, before, registry, new Set([c.placed])).others }
  return around.others
}

/**
 * Where what is being placed from the library is held, from its insertion point: the middle of what
 * it draws, turned as it is, so that a unit, a bed or a television, whose insertion point is a
 * corner or an end, follows the pointer by its middle. Worked out once for what is placed and how it
 * is turned, not at every move.
 */
let held: { placing: Placing; rotation: number; doc: Document; at: Vec2 } | null = null
function heldBy(doc: Document, placing: Placing, node: NodeInput, ops: Op[], rotation: number): Vec2 {
  if (held?.placing === placing && held.rotation === rotation && held.doc === doc) return held.at
  // A library's component is not in the drawing yet: it is measured as it would come in.
  const within = ops.length > 0 ? applyOps(doc, ops) : doc
  const drawn = boundsOf(nodePrimitives({ ...node, x: 0, y: 0, order: 'a0' } as Node, { doc: within, registry, depth: 0 }).filter((p) => p.kind !== 'text'))
  const at = drawn ? { x: (drawn.minX + drawn.maxX) / 2, y: (drawn.minY + drawn.maxY) / 2 } : { x: 0, y: 0 }
  held = { placing, rotation, doc, at }
  return at
}

/** Whether the tool in use draws what it places by two corners: an opening or a slot of a ceiling or a floor, neither in a wall nor on its face; a roof opening. */
export function byCorners(): boolean {
  const { tool, placing } = get()
  if (tool === 'roofopening') return true
  const kind = (tool === 'breakthrough' || tool === 'slot') && placing?.type === 'parametric' ? registry.parametric.get(placing.kind) : undefined
  return !!kind && !kind.opening && !kind.mount
}

export const eyedropperDown: Press = (c, _e, _at, world) => {
  const source = hitTest(c.scene, world, 5 / get().view.zoom)
  if (get().eyedropMaterial) {
    const taken = materialUnder(c, world)
    if (taken) pickMaterial(taken)
    else toast(t('Click a wall or a floor to take its material'))
    return
  }
  if (!source) return
  if (get().brush) paintLook(source.node)
  else pickStyle(source.node)
}

/**
 * What follows the pointer is put down, and the next one follows it. A library's component comes
 * in with the first: the next ones are placements of that same one, not further copies. A table of
 * quantities, an elevation, the group of a room's elevations, or a roof (one to a building, the
 * owner's choice), is put down once, and selected, to be set up.
 */
export const placeDown: Press = (c) => {
  const { base, placing } = get()
  if (!base) return
  if (placing?.type === 'table' || placing?.type === 'elevation' || placing?.type === 'views' || (placing?.type === 'parametric' && placing.kind === ROOF_KIND)) {
    const id = c.placed
    commit()
    setTool('select')
    select([id])
    c.placed = newId()
    return
  }
  const brought = placing?.type === 'library' ? fromLibrary(base, placing).id : null
  commit()
  // Placing it again later (Enter in the Select tool) takes the one brought in, not another copy.
  if (brought) useStore.setState({ placing: { type: 'instance', component: brought, carried: placing?.carried }, lastTool: { tool: 'place', placing: { type: 'instance', component: brought } } })
  c.placed = newId()
}

/**
 * The roof the place tool fits over the building at `p` (`buildingWallsAt`, `roofOverWalls`), of the
 * parameters set for it but its size, and the outer faces of its walls, to light; null where no
 * building is.
 */
function roofFitAt(doc: Document, scope: string, p: Vec2, id: string, props: Record<string, unknown>, reach: number): { ops: Op[]; faces: Vec2[][] } | null {
  const walls = buildingWallsAt(doc, scope, p, reach)
  const fitted = walls && roofOverWalls(doc, walls.map((wall) => wall.id), { parent: scope, ...layerHere(), id, props })
  if (!walls || !fitted) return null
  const ids = new Set(walls.map((wall) => wall.id))
  const faces = outerFaces(doc, scope).filter((face) => ids.has(face.wall.id))
  return { ops: fitted.ops, faces: faces.length > 0 ? faces.map((face) => [face.a, face.b]) : walls.map((wall) => [wall.a, wall.b]) }
}

/** A sun is put down once where it is clicked, and selected, to set its day and hour. */
export const sunDown: Press = (c) => {
  const { base } = get()
  if (!base) return
  const id = c.placed
  commit()
  setTool('select')
  select([id])
  c.placed = newId()
}

/**
 * The sun the tool would put down at `p`, for today at the hour it is: a sun goes on the plan of a
 * page, never in a component nor inside a view. In a drawing that does not say where its building
 * is, the place of the computer's time zone is written in with the first sun, to be corrected.
 */
function sunHere(doc: Document, scope: string, p: Vec2, id: string, layer: Record<string, unknown>): Op[] | null {
  const root = rootOf(doc, scope)
  if (!root || root.type === 'component' || doc.nodes[scope]?.type === 'elevation') return null
  const guessed = doc.settings?.site ? null : guessedSite()
  const moment = newSunMoment(doc.settings?.site ?? guessed ?? DEFAULT_SITE)
  return [
    ...(guessed ? [{ op: 'set_document', settings: { site: guessed } } as Op] : []),
    { op: 'add_node', node: { id, type: 'sun', parent: scope, ...layer, x: Math.round(p.x), y: Math.round(p.y), ...moment } as NodeInput },
  ]
}

/** A section's line, its ends swapped so that it is seen from the side `p` is on: its right, which is where a view is seen from. */
function facing<T extends { a: Vec2; b: Vec2 }>(view: T, p: Vec2): T {
  const right = (view.b.x - view.a.x) * (p.y - view.a.y) - (view.b.y - view.a.y) * (p.x - view.a.x) >= 0
  return right ? view : { ...view, a: view.b, b: view.a }
}

/**
 * The tool of views. A click beside an inner face of a wall makes an elevation of it, seen from
 * that side, which then follows the pointer to be put down; beside an outer face, the elevation of
 * that whole side of the building (`sideViews`), and with Shift of all four, put down at once round
 * the plan, and selected; inside a room, an elevation of each of its walls (`roomViews`), in a row
 * that follows the pointer to be put down where one is looking, not below the whole plan. A click elsewhere starts a section line, which the next click ends, wherever it is,
 * and whose view is put down on the side of its line it is seen from.
 */
export const elevationDown: Press = (c, e, at, world) => {
  const s = get()
  if (c.gesture.kind !== 'section') {
    const doc = s.base ?? s.doc
    const face = wallFaceAt(doc, s.scope, world, MOUNT_REACH / s.view.zoom)
    const side = face && outerSide(doc, s.scope, face)
    if (side) {
      setTool('select')
      return elevateSides(e.shiftKey ? undefined : side)
    }
    if (face) {
      // Its line 1 m in front of the face, where whoever looks at it stands, and its far side on the face.
      setTool('place', viewPlacing(s.doc, viewOfFace(face), t('Elevation {n}', { n: String(count(s.doc, 'elevation') + 1) })))
      return
    }
    const room = roomViews(doc, s.scope, world)
    if (room.length > 0) {
      // Their row as `roomViews` lays it out, from the floor of the first under the pointer.
      const views = room.map((view) => ({ ...view, x: view.x - room[0].x, y: view.y - room[0].y }))
      setTool('place', { type: 'views', name: roomViewsName(world), views })
      return
    }
  }
  sectionDown(c, e, at, world)
}

/** A section line, drawn by its two ends: the first starts it, the second puts its view on the pointer. */
const sectionDown: Press = (c, e, _at, world) => {
  const s = get()
  const p = snap(c, world, e, []).p
  if (c.gesture.kind !== 'section') {
    c.gesture = { kind: 'section', from: p }
    return
  }
  const from = c.gesture.from
  if (Math.hypot(p.x - from.x, p.y - from.y) < 1) return
  c.gesture = { kind: 'idle' }
  setTool('place', { ...viewPlacing(s.doc, { a: from, b: p }, t('Section {n}', { n: String(count(s.doc, 'elevation') + 1) })), sided: true })
}

const count = (doc: Document, type: 'elevation') => Object.values(doc.nodes).filter((n) => n.type === type).length

/** A view to put down, named `name`, holding its line, seen from it as it says. */
function viewPlacing(_doc: Document, line: { a: Vec2; b: Vec2; depth?: number }, name: string): Extract<Placing, { type: 'elevation' }> {
  return { type: 'elevation', name, line }
}

/** The section line drawn so far, from where it starts to the pointer. */
export const sectionMove: Move<'section'> = (c, g, e, _at, world, out) => {
  const target = snap(c, world, e, [])
  out.marker = target.marker
  out.face = [[g.from, target.p]]
}

/**
 * Where the split tool would cut, for a pointer at `world`: on the wall, line or polyline under
 * it, at the place another object lines up with, or else at a whole number of grid steps from
 * its start (Alt: exactly under the pointer).
 */
function splitAim(c: Canvas, world: Vec2, e: Keys) {
  const { view, doc } = get()
  const hit = c.scene.filter((item) => canSplit(item.node)).find((item) => item === hitTest(c.scene.filter((other) => canSplit(other.node)), world, 6 / view.zoom))
  if (!hit) return null
  const snapped = e.altKey ? null : snap(c, world, e, [hit.id])
  const place = snapped?.marker ? splitPlace(hit.node, snapped.p) : splitPlace(hit.node, world, e.altKey ? undefined : gridStep(view.zoom, doc.settings?.grid))
  return place && { node: hit.node, place, marker: snapped?.marker ?? null }
}

export const splitDown: Press = (c, e, _at, world) => {
  const aim = splitAim(c, world, e)
  const ops = aim && splitOps(aim.node, aim.place, newId())
  if (ops) apply(ops)
  c.setOverlay({})
}

/** What the trim tool would take away for a pointer at `world`: the stretch of the wall, line, curve or arc under it between the nearest things crossing it. */
function trimAim(c: Canvas, world: Vec2) {
  const { view, doc } = get()
  const hit = hitTest(c.scene.filter((item) => canTrim(item.node)), world, 6 / view.zoom)
  const place = hit && trimPlace(doc, hit.node, world)
  return place && { node: hit.node, place }
}

export const trimDown: Press = (c, _e, _at, world) => {
  const aim = trimAim(c, world)
  const ops = aim && trimOps(aim.node, aim.place, newId())
  if (ops) apply(ops)
  c.setOverlay({})
}

/**
 * What brings a library's component into the drawing to be placed, worked out once for the drawing
 * as it is: the pointer moves over the same one until a placement is put down.
 */
let brought: { doc: Document; placing: Placing; ops: Op[]; id: string } | null = null

/** The operations that bring the component of a library placing into `doc`, a component of its own, and its id there. */
function fromLibrary(doc: Document, placing: Extract<Placing, { type: 'library' }>): { ops: Op[]; id: string } {
  if (brought?.doc !== doc || brought.placing !== placing) {
    const { ops, imported } = libraryOps(doc, placing.library, [placing.component], placing.names)
    brought = { doc, placing, ops, id: imported[placing.component] }
  }
  return brought
}

/** With nothing in progress: what the tool in use would do where the pointer is, shown before any click. */
export const toolHover: Move<'idle'> = (c, _g, e, _at, world, out) => {
  const s = get()
  if (s.tool === 'eyedropper' && !s.eyedropMaterial) {
    // What a click takes the look of, or gives it to, is outlined as the select tool outlines it.
    const pointed = pointedAt(c, _at, world)
    if (pointed) out.hovered = { thing: pointed.thing }
  } else if (s.tool === 'eyedropper' && s.eyedropMaterial) {
    // The material that a click would take, over the pointer: of a wall or of the floor under it, or that it is not specified.
    const taken = materialUnder(c, world)
    showEyedropped(taken && { material: (taken.type === 'wall' ? wallMaterialOf(s.doc, taken) : floorMaterialOf(s.doc, taken)) ?? '', of: taken.type === 'wall' ? 'walls' : 'floors' }, e.clientX, e.clientY)
  } else if (s.tool === 'room') {
    // A room is offered wherever the pointer is inside closed walls, as it would be: floor, name and area.
    const before = s.base ?? s.doc
    if (roomAt(before, s.scope, world)) {
      const count = Object.values(before.nodes).filter((n) => n.type === 'room').length
      const name = t('Room {n}', { n: String(count + 1).padStart(2, '0') })
      out.previewed = preview([{ op: 'add_node', node: { id: c.placed, type: 'room', parent: s.scope, ...layerHere(s), name, x: Math.round(world.x), y: Math.round(world.y) } }])
    } else {
      cancel()
      out.status = t('No closed space here: the walls around it must meet all the way round')
    }
  } else if (s.tool === 'sun') {
    const target = snap(c, world, e, [c.placed])
    out.marker = target.marker
    const ops = sunHere(s.base ?? s.doc, s.scope, target.p, c.placed, layerHere(s))
    if (ops) out.previewed = preview(ops)
    else {
      cancel()
      out.status = t('A sun goes on the plan of a page, not inside a component or a view')
    }
  } else if (s.tool === 'elevation') {
    // What a click makes an elevation of is lit: beside an inner face, that face; beside an outer
    // one, every outer face on that side of the building, or with Shift on all four; inside a room,
    // its walls. Elsewhere, a click starts a section line, from the point marked.
    const doc = s.base ?? s.doc
    const face = wallFaceAt(doc, s.scope, world, MOUNT_REACH / s.view.zoom)
    const side = face && outerSide(doc, s.scope, face)
    const room = face ? [] : roomFaces(doc, s.scope, world)
    if (side) out.face = outerFaces(doc, s.scope).filter((f) => e.shiftKey || f.side === side).map((f) => [f.a, f.b])
    else if (face) out.face = [[face.a, face.b]]
    else if (room.length > 0) out.face = room.map((f) => [f.a, f.b])
    else out.marker = snap(c, world, e, []).marker
  } else if (s.tool === 'place' && s.placing?.type === 'views') {
    // A room's elevations, in a group, their row from the pointer; each with its automatic dimensions.
    const target = snap(c, world, e, [c.placed])
    out.marker = target.marker
    const before = count(s.base ?? s.doc, 'elevation')
    out.previewed = preview([
      { op: 'add_node', node: { id: c.placed, type: 'group', parent: s.scope, ...layerHere(s), name: s.placing.name } as NodeInput },
      ...s.placing.views.flatMap(({ x, y, ...line }, i): Op[] => [
        { op: 'add_node', node: { id: `${c.placed}_${i}`, type: 'elevation', parent: c.placed, ...layerHere(s), name: t('Elevation {n}', { n: String(before + i + 1) }), ...line, x: target.p.x + x, y: target.p.y + y } as NodeInput },
        { op: 'add_node', node: { id: `${c.placed}_${i}_dimensions`, type: 'autodimensions', parent: `${c.placed}_${i}`, unit: unit(), ...layerHere(s) } as NodeInput },
      ]),
    ])
  } else if (placesObject(s.tool) && s.placing && s.placing.type !== 'views' && !byCorners()) {
    // A roof fits itself over the building under the pointer, whose outer faces are lit, as Roof over
    // the walls fits one; elsewhere, or with Alt, it is placed as it is.
    const fitted = s.placing.type === 'parametric' && s.placing.kind === ROOF_KIND && !e.altKey ? roofFitAt(s.base ?? s.doc, s.scope, world, c.placed, s.placing.props ?? {}, MOUNT_REACH / s.view.zoom) : null
    if (fitted) {
      out.marker = null
      out.face = fitted.faces
      out.previewed = preview(fitted.ops)
    } else {
      // A library's component comes in with its first placement, in the same step.
      const library = s.placing.type === 'library' ? fromLibrary(s.base ?? s.doc, s.placing) : null
      // An object or a component is held by its middle, a table of quantities or a view by its corner.
      const middle =
        s.placing.type === 'parametric' || s.placing.type === 'instance' || s.placing.type === 'library'
          ? heldBy(
              s.base ?? s.doc,
              s.placing,
              s.placing.type === 'parametric'
                ? { id: c.placed, type: 'parametric', parent: s.scope, kind: s.placing.kind, props: s.placing.props ?? {}, x: 0, y: 0, rotation: s.placingRotation }
                : { id: c.placed, type: 'instance', parent: s.scope, component: library ? library.id : (s.placing as { component: string }).component, x: 0, y: 0, rotation: s.placingRotation },
              library?.ops ?? [],
              s.placingRotation,
            )
          : { x: 0, y: 0 }
      // Its insertion point, where the pointer has it, is what snaps: to the grid and to points, as it
      // did when it was held by that point, so that a unit or a stair still lands on whole steps.
      const target = snap(c, { x: world.x - middle.x, y: world.y - middle.y }, e, [c.placed])
      out.marker = target.marker
      const common = { id: c.placed, rotation: s.placingRotation, parent: s.scope, ...layerHere(s), x: target.p.x, y: target.p.y }
      // Doors and windows jump onto the wall under the cursor and turn to follow it; what is fixed
      // on walls (a socket, a switch) goes on the face beside the cursor, standing out of the wall.
      const placed = s.placing.type === 'parametric' ? { kind: s.placing.kind, props: s.placing.props ?? {} } : null
      const onWall =
        placed && !e.altKey
          ? (snapOpeningToWall(s.base ?? s.doc, s.scope, registry, placed, world, 10 / s.view.zoom, gridStep(s.view.zoom, s.doc.settings?.grid), s.placingKept ? KEPT_TURN : undefined) ??
            placeAgainstWall(s.base ?? s.doc, s.scope, registry, { ...placed, rotation: s.placingRotation }, world, aroundPlaced(c), MOUNT_REACH / s.view.zoom, TOUCH_REACH / s.view.zoom, gridStep(s.view.zoom, s.doc.settings?.grid)))
          : null
      if (onWall) out.marker = null
      // Away from walls, it is set beside what is next to it and in line with it, as when it is moved.
      const at = { x: common.x, y: common.y }
      const beside = placed && !onWall && !e.altKey ? placeBeside(registry, { ...placed, rotation: s.placingRotation }, at, aroundPlaced(c), ALIGN_REACH / s.view.zoom, TOUCH_REACH / s.view.zoom) : null
      if (beside && (beside.x !== at.x || beside.y !== at.y)) {
        common.x = beside.x
        common.y = beside.y
        out.marker = null
      }
      // A roof window turns down the slope of the roof under the cursor, its foot to the eaves.
      const downSlope = placed && !e.altKey && registry.parametric.get(placed.kind)?.roof ? roofTurnAt(s.base ?? s.doc, s.scope, registry, { x: common.x, y: common.y }) : null
      if (downSlope !== null) common.rotation = downSlope
      // A table is not turned: it stays upright to be read.
      const { rotation: _, ...upright } = common
      // What is made of a material as a wall is (a column) is of the one the wall tool draws walls of, as they would be.
      const made = s.placing.type === 'parametric' && registry.parametric.get(s.placing.kind)?.material && s.wallMaterial && (s.base ?? s.doc).materials?.[s.wallMaterial] ? { material: s.wallMaterial } : {}
      // An opening or a slot is numbered after the others, its number its name.
      const numbered = s.placing.type === 'parametric' && registry.parametric.get(s.placing.kind)?.caption ? { name: nextCaptionNumber(s.base ?? s.doc, registry) } : {}
      const node: NodeInput =
        s.placing.type === 'parametric'
          ? { ...common, ...onWall, ...made, ...numbered, type: 'parametric', kind: s.placing.kind, props: s.placing.props ?? {} }
          : s.placing.type === 'table'
            ? { ...upright, ...s.placing.table }
            : s.placing.type === 'elevation'
              ? { ...upright, type: 'elevation', ...(s.placing.sided ? facing(s.placing.line, target.p) : s.placing.line), name: s.placing.name }
              : { ...common, type: 'instance', component: library ? library.id : s.placing.component }
      // A view comes with its automatic dimensions, what it holds: one may remove them. They read in the unit the user works in, as new dimensions do.
      const held: Op[] = s.placing.type === 'elevation' ? [{ op: 'add_node', node: { type: 'autodimensions', id: `${c.placed}_dimensions`, parent: c.placed, unit: unit(), ...layerHere(s) } as NodeInput }] : []
      out.previewed = preview([...(library?.ops ?? []), { op: 'add_node', node }, ...held])
    }
  } else if (TWO_POINT.includes(s.tool) || byCorners() || s.tool === 'measure' || s.tool === 'angle' || ((s.tool === 'rotate' || s.tool === 'move' || s.tool === 'copy' || s.tool === 'mirror') && s.selection.length > 0)) {
    out.marker = snap(c, world, e, []).marker
  } else if (s.tool === 'connect') {
    connectHover(c, e, _at, world, out)
  } else if (s.tool === 'tag') {
    tagHover(c, e, _at, world, out)
  } else if (s.tool === 'fill') {
    fillHover(c, world, out)
  } else if (s.tool === 'offset') {
    offsetHover(c, world, out)
  } else if (s.tool === 'extend') {
    extendHover(c, world, out)
  } else if (s.tool === 'fillet') {
    filletHover(c, world, out)
  } else if (s.tool === 'trim') {
    const aim = trimAim(c, world)
    if (aim) out.trim = { piece: aim.place.piece, width: aim.node.type === 'wall' ? aim.node.thickness * s.view.zoom : 0 }
    else out.status = t('Point at a wall or a line where something crosses it')
  } else if (s.tool === 'split') {
    // A mark across where the cut would be, and the length of each part beside it.
    const aim = splitAim(c, world, e)
    if (aim) {
      out.marker = aim.marker
      const { place, node } = aim
      const half = (node.type === 'wall' ? Math.max(wallSides(node).left, wallSides(node).right) : 0) + 8 / s.view.zoom
      // Each length beside a line with arrows that runs along what it measures, from an end to the cut.
      const gap = half * s.view.zoom + 6
      out.cut = { at: place.at, dir: place.dir, half, parts: place.parts, gap }
      const side = (at: Vec2, length: number): SizeLabel => {
        const n = { x: -place.dir.y, y: place.dir.x }
        const turn = (Math.atan2(place.dir.y, place.dir.x) * 180) / Math.PI
        return { at, dx: n.x * (gap + 14), dy: n.y * (gap + 14), text: formatLength(length), rotation: Math.abs(turn) > 90 ? turn - 180 * Math.sign(turn) : turn, measure: true }
      }
      out.labels = [side(place.beforeMiddle, place.before), side(place.afterMiddle, place.after)]
    }
  }
}
