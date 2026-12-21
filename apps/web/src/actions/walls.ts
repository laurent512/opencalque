import { boxingAround } from '@opencalque/ext-architecture'
import { applyOps, dimensionChainOps, heightAboveFloor, roofOverWalls, tagOps, extendWallOps, flipWallOps, leavesOf, newId, openingSpan, planDimensions, roomAt, rootOf, sideViews, splitWallOps, trimWallOps, wallContains, wallEndsAt, wallMiddle, wallsIn, type BuildingSide, type Node, type NodeInput, type NodeOf, type Op, type Vec2 } from '@opencalque/core'
import { drawing } from '../canvas/drawing'
import { flipPatch } from '../canvas/flips'
import { registry } from '../extensions'
import { language, t } from '../i18n'
import { apply, layerHere, select, selectCorner, useStore } from '../store'
import { unit } from '../units'
import { toast } from '../windows'
import { dimensionToolLook } from './edit'

/* What is done to the selected walls: dimension them, split one, extend or trim them, turn them round, flip them over, see the building they make from its four sides. */

const get = useStore.getState

/** Dimensions the selected walls: a chain along each, through its doors and windows, on the outside of the plan. */
export function dimensionWalls(): void {
  const { doc, selection } = get()
  const walls = selection.flatMap((id) => (doc.nodes[id]?.type === 'wall' ? [doc.nodes[id] as Extract<Node, { type: 'wall' }>] : []))
  if (walls.length === 0) return toast(t('Select the walls to dimension first.'))
  apply(dimensionChainOps(doc, walls, registry, dimensionToolLook(), t('Dimension chain')))
}

/**
 * Views put down in one step, each as one the Elevation tool makes: named after the views already
 * there, with its automatic dimensions; in a group named `group` when given (the views of a room,
 * the four sides), to be moved and found together. Then selected, the group or the views.
 */
export function putViews(views: { a: Vec2; b: Vec2; depth: number; x: number; y: number }[], group?: string): void {
  const { doc, scope } = get()
  const before = Object.values(doc.nodes).filter((node) => node.type === 'elevation').length
  const ids = views.map(() => newId())
  const holder = group ? newId() : null
  const done = apply([
    ...(holder ? [{ op: 'add_node', node: { id: holder, type: 'group', parent: scope, ...layerHere(), name: group } as NodeInput } as Op] : []),
    ...views.flatMap((line, i): Op[] => [
      { op: 'add_node', node: { id: ids[i], type: 'elevation', parent: holder ?? scope, ...layerHere(), name: t('Elevation {n}', { n: String(before + i + 1) }), ...line } as NodeInput },
      { op: 'add_node', node: { id: `${ids[i]}_dimensions`, type: 'autodimensions', parent: ids[i], unit: unit(), ...layerHere() } as NodeInput },
    ]),
  ])
  if (done) select(holder ? [holder] : ids)
}

/** The name of the group of the views of the room at `p`: after the room there, if it has one. */
export function roomViewsName(p: Vec2): string {
  const { doc, scope } = get()
  const space = roomAt(doc, scope, p)
  const room = space ? Object.values(doc.nodes).find((node): node is NodeOf<'room'> => node.type === 'room' && roomAt(doc, scope, node) === space) : undefined
  return room?.name ? t('Elevations – {room}', { room: room.name }) : t('Elevations of the room')
}

/**
 * The dimensions of the plan being edited, round its building (`planDimensions`): ordinary
 * dimensions, in a group, drawn as the Dimension tool draws them, their ends on the corners of
 * the walls and the sides of the doors and windows, so that they follow them
 * (`dimensionFollowOps`). Selected, the group, to be moved, or taken apart to change one.
 */
export function dimensionPlan(): void {
  const { doc, scope } = get()
  const lines = planDimensions(doc, scope, registry)
  if (lines.length === 0) return toast(t('Draw the walls of the building first.'))
  const group = newId()
  const look = dimensionToolLook()
  const done = apply([
    { op: 'add_node', node: { id: group, type: 'group', parent: scope, ...layerHere(), name: t('Dimensions of the plan') } as NodeInput },
    ...lines.map((line): Op => ({ op: 'add_node', node: { ...look, type: 'dimension', parent: group, ...layerHere(), ...line } as NodeInput })),
  ])
  if (done) select([group])
}

/** Whether the plan being edited has walls to dimension. */
export const canDimensionPlan = () => wallsIn(get().doc, get().scope).length > 0

/**
 * The elevations of the sides of the building, seen from outside (`sideViews`), put down round
 * the plan, as the Elevation tool makes them beside an outer face: the one `side`, or all four
 * (with Shift); of the selected walls, else of every wall of the plan.
 */
export function elevateSides(side?: BuildingSide): void {
  const { doc, scope, selection } = get()
  const chosen = selection.flatMap((id) => (doc.nodes[id]?.type === 'wall' ? [doc.nodes[id] as Extract<Node, { type: 'wall' }>] : []))
  const views = sideViews(doc, scope, chosen.length > 0 ? chosen : undefined).filter((view) => !side || view.side === side)
  if (views.length === 0) return toast(t('Draw the walls of the building first.'))
  putViews(
    views.map(({ side: _, ...line }) => line),
    side ? undefined : t('Façades'),
  )
}


/** The walls an extend or a trim is about, and which of their ends: the selected wall end, or else every free end of the selected walls. */
function wallsToFit(): { walls: Extract<Node, { type: 'wall' }>[]; end?: 'a' | 'b' } {
  const { doc, scope, selection, corner } = get()
  const ends = corner ? wallEndsAt(doc, scope, corner) : []
  if (ends.length === 1) return { walls: [ends[0].wall], end: ends[0].end }
  return { walls: selection.flatMap((id) => (doc.nodes[id]?.type === 'wall' ? [doc.nodes[id] as Extract<Node, { type: 'wall' }>] : [])) }
}

export const canFitWalls = () => wallsToFit().walls.length > 0

/** The one wall that is selected, if that is all that is. */
const oneWall = (): Extract<Node, { type: 'wall' }> | null => {
  const { doc, selection } = get()
  const node = selection.length === 1 ? doc.nodes[selection[0]] : undefined
  return node?.type === 'wall' ? node : null
}

export const canSplitWall = () => oneWall() !== null

/**
 * Makes the selected wall two, with a corner between them: where it was right-clicked when the
 * command comes from that menu, otherwise in its middle. Split twice, the part in between is a
 * wall of its own, to delete or to change.
 */
export function splitWall(): void {
  const wall = oneWall()
  if (!wall) return
  const { menuPoint } = get()
  // A right-click made elsewhere, earlier, says nothing about this wall.
  const at = menuPoint && wallContains(wall, menuPoint, 1) ? menuPoint : wallMiddle(wall)
  useStore.setState({ menuPoint: null })
  const split = splitWallOps(wall, at, newId())
  if (!split) return toast(t('A wall cannot be split at one of its ends.'))
  if (apply(split.ops)) selectCorner(split.at)
}

/** Lengthens the selected walls, or the selected wall end, to the next wall in their way; or cuts back what sticks out past a wall. */
export function fitWalls(how: 'extend' | 'trim'): void {
  const { doc, corner } = get()
  const { walls, end } = wallsToFit()
  const ops = how === 'extend' ? extendWallOps(doc, walls, end) : trimWallOps(doc, walls, end)
  if (ops.length === 0) return toast(how === 'extend' ? t('No wall lies ahead to extend to.') : t('Nothing sticks out past another wall to trim.'))
  if (!apply(ops)) return
  // The end that was selected has moved: select it where it is now.
  if (corner && end) {
    const moved = get().doc.nodes[walls[0].id]
    if (moved?.type === 'wall') selectCorner(moved[end])
  }
}

/** The selected doors and windows that open to one side of their wall (a boolean `flip`). */
function sided(): Node[] {
  const { doc, selection, tool } = get()
  if (tool !== 'select') return []
  return selection.flatMap((id) => {
    const node = doc.nodes[id]
    const kind = node?.type === 'parametric' ? registry.parametric.get(node.kind) : undefined
    return kind?.opening && kind.params.some((p) => p.key === 'flip' && p.type === 'boolean') ? [node] : []
  })
}

export const canOpenOtherSide = () => sided().length > 0

/** Opens the selected doors and windows to the other side of their walls (`flip`), hinge kept: one step of undo. */
export function openOtherSide(): void {
  const ops: Op[] = sided().flatMap((node) => {
    const props = flipPatch(node, 'side', registry)
    return props ? [{ op: 'update_node' as const, id: node.id, patch: { props } }] : []
  })
  if (ops.length > 0) apply(ops)
}

/** Whether a node is a door or a window: what cuts a wall. */
/** A door or a window: not an opening made through a wall (`caption`), which is numbered with the other openings and slots as it is placed. */
const isOpening = (node: Node | undefined): node is NodeOf<'parametric'> => node?.type === 'parametric' && registry.parametric.get(node.kind)?.opening !== undefined && !registry.parametric.get(node.kind)?.caption

/** The doors and windows of the plan being edited, wherever they are among its groups. */
function openingsHere(): NodeOf<'parametric'>[] {
  const { doc, scope } = get()
  const root = rootOf(doc, scope)
  return root ? leavesOf(doc, root.id).filter(isOpening) : []
}

/** The doors and windows to number: those selected, or else, with nothing selected, all those of the plan being edited. */
function toNumber(): NodeOf<'parametric'>[] {
  const { doc, selection, tool } = get()
  if (tool !== 'select') return []
  return selection.length > 0 ? selection.map((id) => doc.nodes[id]).filter(isOpening) : openingsHere()
}

export const canNumberOpenings = () => toNumber().length > 0

/** The walls to put a roof over: those selected, or else, with nothing selected, all those of the plan being edited. */
function toRoof(): string[] {
  const { doc, selection, scope } = get()
  if (selection.length > 0) return selection.filter((id) => doc.nodes[id]?.type === 'wall')
  const root = rootOf(doc, scope)
  return root ? leavesOf(doc, root.id).flatMap((node) => (node.type === 'wall' ? [node.id] : [])) : []
}

export const canRoofWalls = () => toRoof().length > 0

/** A roof over the walls (`roofOverWalls`): their outer faces boxed, its eaves at the top of the highest. Then selected, to set its shape and overhang. */
export function roofWalls(): void {
  const { doc, scope } = get()
  const roof = roofOverWalls(doc, toRoof(), { parent: scope, ...layerHere() })
  if (!roof) return toast(t('Select the walls to put a roof over first.'))
  if (apply(roof.ops)) select([roof.id])
}

/** The selected lintels, when every object selected is one. */
const lintelsSelected = (): NodeOf<'parametric'>[] => {
  const { doc, selection } = get()
  const nodes = selection.map((id) => doc.nodes[id])
  return nodes.length > 0 && nodes.every((n) => n?.type === 'parametric' && n.kind === 'arch.lintel') ? (nodes as NodeOf<'parametric'>[]) : []
}

export const canBoxLintels = () => lintelsSelected().length > 0

/**
 * A boxing round the selected lintels (`boxingAround`): one box along the first, holding them all,
 * its top flush with theirs, an object of its own beside them. Then selected, to be set.
 */
export function boxLintels(): void {
  const lintels = lintelsSelected()
  const kind = registry.parametric.get('arch.lintel')
  const first = lintels[0]
  if (!kind || !first) return
  const box = boxingAround(lintels.map((n) => ({ x: n.x, y: n.y, rotation: n.rotation ?? 0, z: heightAboveFloor(n, registry) ?? 0, props: registry.resolveProps(kind, n.props) })))
  if (!box) return
  const id = newId()
  const node = { id, parent: first.parent, ...layerHere(), type: 'parametric', kind: 'arch.boxing', ...box } as NodeInput
  if (apply([{ op: 'add_node', node }])) select([id])
}

/** How far apart, in mm, two openings may be up the plan and still be numbered as one row, from left to right. */
const NUMBERED_ROW = 1000

/**
 * Gives the selected doors and windows, or all those of the plan when nothing is selected, a mark
 * each, as their name, and a tag beside those that have none (`tagOps`): each kind numbered apart, after the first letter of its
 * name in the user's language (D01, D02… and W01… in English; T and F in German), down the plan in
 * rows and along each row from left to right, after the highest number of that letter the others of
 * the plan already have. One step of undo.
 */
export function numberOpenings(): void {
  const chosen = toNumber()
  if (chosen.length === 0) return
  const ids = new Set(chosen.map((node) => node.id))
  const others = openingsHere().filter((node) => !ids.has(node.id))
  const byKind = new Map<string, NodeOf<'parametric'>[]>()
  for (const node of chosen) byKind.set(node.kind, [...(byKind.get(node.kind) ?? []), node])
  const where = (node: NodeOf<'parametric'>) => {
    const span = openingSpan(node, registry)
    return span ? { x: (span[0].x + span[1].x) / 2, y: (span[0].y + span[1].y) / 2 } : { x: node.x, y: node.y }
  }
  const ops: Op[] = []
  for (const [kind, nodes] of byKind) {
    const letter = t(registry.parametric.get(kind)?.label ?? kind).trim().charAt(0).toLocaleUpperCase() || '#'
    const numbered = new RegExp(`^${letter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)$`)
    const highest = Math.max(0, ...others.map((node) => Number(numbered.exec(node.name?.trim() ?? '')?.[1] ?? 0)))
    const ordered = nodes
      .map((node) => ({ node, at: where(node) }))
      .sort((p, q) => Math.round(p.at.y / NUMBERED_ROW) - Math.round(q.at.y / NUMBERED_ROW) || p.at.x - q.at.x || p.at.y - q.at.y)
    ordered.forEach(({ node }, i) => ops.push({ op: 'update_node', id: node.id, patch: { name: `${letter}${String(highest + i + 1).padStart(2, '0')}` } }))
  }
  const { doc } = get()
  ops.push(...tagOps(doc, chosen.map((node) => node.id), registry, { name: t('Tag'), ...layerHere(), language: language() }).ops)
  apply(ops)
}


/**
 * What a click on a flip control of the selected door or window does (`flipArrows`): `side` opens
 * it to the other side of its wall, `hinge` hangs it on its other hinge. One step of undo.
 */
export function flipOpening(what: 'side' | 'hinge'): void {
  const { doc, selection } = get()
  const node = selection.length === 1 ? doc.nodes[selection[0]] : undefined
  const props = node && flipPatch(node, what, registry)
  if (node && props) apply([{ op: 'update_node', id: node.id, patch: { props } }])
}

/** The other of the two values a parameter of a parametric kind offers (a door's hinge), or null when it does not offer exactly two. */
function otherOption(kind: string, key: string, value: unknown): string | null {
  const param = registry.parametric.get(kind)?.params.find((p) => p.key === key)
  if (!param?.options || param.options.length !== 2) return null
  const now = value ?? param.default
  return param.options.find((option) => option !== now) ?? null
}

/** What flipping turns over now: the wall being drawn, the door being placed, or the selected walls, doors and windows. */
function flippable(): 'wall tool' | 'placing' | 'selection' | null {
  const { tool, placing, doc, selection } = get()
  if (tool === 'wall' || tool === 'railing') return 'wall tool'
  if (tool === 'place') return placing?.type === 'parametric' && otherOption(placing.kind, 'hinge', placing.props?.hinge) !== null ? 'placing' : null
  if (tool !== 'select') return null
  return selection.some((id) => {
    const node = doc.nodes[id]
    return node?.type === 'wall' || (node?.type === 'parametric' && Boolean(registry.parametric.get(node.kind)?.opening))
  })
    ? 'selection'
    : null
}

export const canFlipSide = () => flippable() !== null

/**
 * Turns over what is being drawn or is selected, as the space bar does in Revit: the wall being
 * drawn goes to the other side of the points clicked, the door being placed is hinged on its other
 * side, a selected wall drawn by a face goes over to the other side of that face, its corners
 * staying, and a selected door changes hinge (a window, with none, changes the side its sill is on).
 */
export function flipSide(): void {
  const { doc, selection, placing, wallJustify } = get()
  const what = flippable()
  if (what === 'wall tool') {
    if (wallJustify === 'center') return toast(t('A wall drawn by its middle lies on both sides of the points: choose a face in the bar to draw it on one side.'))
    useStore.setState({ wallJustify: wallJustify === 'left' ? 'right' : 'left' })
    drawing.refresh?.()
  } else if (what === 'placing' && placing?.type === 'parametric') {
    useStore.setState({ placing: { ...placing, props: { ...placing.props, hinge: otherOption(placing.kind, 'hinge', placing.props?.hinge) } } })
    drawing.refresh?.()
  } else if (what === 'selection') {
    // Each wall from the drawing the one before left, so that the doors moved across with one are where the next sees them.
    let now = doc
    const ops: Op[] = []
    let centred = 0
    for (const id of selection) {
      const node = now.nodes[id]
      let step: Op[] = []
      if (node?.type === 'wall') {
        step = flipWallOps(now, node, registry)
        if (step.length === 0) centred++
      } else if (node?.type === 'parametric' && registry.parametric.get(node.kind)?.opening) {
        const hinge = otherOption(node.kind, 'hinge', node.props.hinge)
        step = [{ op: 'update_node', id, patch: { props: hinge ? { ...node.props, hinge } : { ...node.props, flip: !node.props.flip } } }]
      }
      if (step.length === 0) continue
      now = applyOps(now, step)
      ops.push(...step)
    }
    if (ops.length > 0) apply(ops)
    if (centred > 0) toast(t('A wall drawn by its middle has nothing to flip: give it a face as its reference line first.'))
  }
}
