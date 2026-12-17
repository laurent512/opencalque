import { goTo } from './instances'
import { entryName, entryTarget, isModel, placementsOf } from '../entries'
import {
  layersModifier,
  levelsModifier,
  levelsOn,
  pageOf,
  alikeTo,
  floorMaterialOf,
  wallMaterialOf,
  applyOps,
  buildScene,
  canExplode,
  canJoin,
  childrenOf,
  explodeOps,
  joinOps,
  clonesOps,
  componentsOf,
  createComponent,
  detachInstance,
  duplicatePageOps,
  groupNodes,
  modifierKind,
  moveOps,
  newId,
  orderAfter,
  pagesOf,
  orderBefore,
  ordersAt,
  placeInOps,
  removeOps,
  reorderOps,
  sceneBounds,
  transformOps,
  vectorizeOps,
  ungroupNode,
  unusedComponents,
  wallFollowOps,
  type Likeness,
  type Modifier,
  type Node,
  type Op,
  replaceWithOps,
  lookedAt, looksAtPlan, madeLikeWall,
  elevationItemIn,
  elevationMovePatch,
  lineOf,
  norm,
  sub,
  viewInside,
  viewScale,
  planOfPage,
  pasteNodes,
  sendToPlanOps,
  layerIn,
  rootOf,
  type Document,
  type NodeOf,
} from '@opencalque/core'
import { zoomToFit } from './view'
import { registry } from '../extensions'
import { t, tn } from '../i18n'
import { showPage } from '../navigation'
import { apply, cancel, commit, layerHere, pickedInView, select, setTool, useStore } from '../store'
import { materialInOps, unfilledPatch, withoutFill } from '../materials'
import { gridStep } from '../view'
import { ask, toast } from '../windows'
import { clipForPage, withPaperContents } from './clipboard'
import { renameNext } from '../renaming'
import { labelOf } from '../ui'
import { guarded } from './common'

/* What is done to the selection and to pages: delete, duplicate, transform, group, components, stacking order, alignment, styles. */

const get = useStore.getState

/**
 * The settings of the dimension tool, for the dimensions it draws next in this drawing: the style
 * among them only if this drawing has it, since the settings outlive the drawing they were made in.
 */
export function dimensionToolLook(): Record<string, unknown> {
  const { doc, dimensionTemplate } = get()
  const { dimensionStyle, ...look } = dimensionTemplate
  return typeof dimensionStyle === 'string' && doc.dimensionStyles?.[dimensionStyle] ? { ...look, dimensionStyle } : look
}

/**
 * Ends typing into a text. A text left empty is removed (or never added, when it was new), since
 * an empty text cannot be seen or clicked. Afterwards the text is selected with the select tool.
 */
export function finishTextEdit(): void {
  const { editingText, doc } = get()
  if (!editingText) return
  useStore.setState({ editingText: null })
  const node = doc.nodes[editingText.id]
  // A text with no words cannot be seen; an annotation with none is still an arrow, a grid line still a line.
  const empty = node?.type === 'annotation' || node?.type === 'gridline' ? false : node?.type !== 'text' || node.text.trim() === ''
  if (!empty) commit()
  else {
    cancel()
    if (!editingText.create && get().doc.nodes[editingText.id]) apply([{ op: 'remove_node', id: editingText.id }])
  }
  setTool('select')
  select(empty ? [] : [editingText.id])
}

export function deleteSelection(): void {
  const { doc, selection } = get()
  apply(removeOps(doc, selection))
}

export function duplicateSelection(): void {
  const { doc, selection } = get()
  // A paper is duplicated with what is on it, beside the original rather than over it.
  const all = withPaperContents(selection)
  const papers = selection.map((id) => doc.nodes[id]).filter((node) => node?.type === 'paper')
  const d = papers.length > 0 ? { x: Math.max(...papers.map((p) => (p.type === 'paper' ? p.width : 0))) * 1.1, y: 0 } : { x: 200, y: 200 }
  const { ops, copies } = clonesOps(doc, all, d)
  if (apply(ops)) select(selection.flatMap((id) => (copies.has(id) ? [copies.get(id)!] : [])))
}

/**
 * Turns, mirrors or resizes the selection as one thing, about the middle of the box around it.
 * A paper takes what is on it along.
 */
export function transformSelection(change: { rotation?: number; mirror?: 'horizontal' | 'vertical'; scale?: number }): void {
  const { doc, scope, selection } = get()
  const box = sceneBounds(buildScene(doc, scope, registry).filter((item) => selection.includes(item.id)))
  if (!box || (change.scale !== undefined && !(change.scale > 0))) return
  const pivot = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 }
  const nodes = selection.map((id) => doc.nodes[id])
  // Top to bottom is left to right followed by a half turn.
  const rotation = (change.rotation ?? 0) + (change.mirror === 'vertical' ? 180 : 0)
  apply(transformOps(doc, nodes, { pivot, mirror: change.mirror !== undefined, rotation, scale: change.scale }, registry))
}

/**
 * Adds a modifier of the given kind to each selected object. One with a width and a height, such
 * as a crop, starts a little inside the selection, so that it is seen to do something; its corners
 * can then be dragged on the drawing.
 */
export function addModifier(type: string): void {
  const { doc, scope, selection } = get()
  const kind = modifierKind(registry, type)
  // A view's layers or levels: one of each to a view, at the head of its list, every layer as on the plan
  // until set otherwise. An elevation's or a section's levels, every other level of its building shown,
  // which is what it is added for (it shows the level it is on alone without it); a 3D view's, none yet.
  if (kind?.views) {
    const views = selection.filter((id) => !doc.nodes[id]?.modifiers?.some((m) => m.type === type))
    const paramsOf = (node: Node) => {
      if (type === layersModifier.type) return { layers: {} }
      if (type !== levelsModifier.type) return {}
      const own = node.type === 'elevation' ? lookedAt(doc, node) : undefined
      const page = own ? pageOf(doc, own) : undefined
      const others = page?.type === 'page' ? levelsOn(doc, page.id).filter((level) => level.id !== own) : []
      return { levels: Object.fromEntries(others.map((level) => [level.id, true])) }
    }
    // After those of a view already there, so that they read in the order they were added.
    const placed = (node: Node) => {
      const list = node.modifiers ?? []
      const added = { type, params: paramsOf(node) }
      const at = list.findIndex((m) => !modifierKind(registry, m.type)?.views)
      return at < 0 ? [...list, added] : [...list.slice(0, at), added, ...list.slice(at)]
    }
    apply(views.map((id): Op => ({ op: 'update_node', id, patch: { modifiers: placed(doc.nodes[id]) } })))
    return
  }
  const box = sceneBounds(buildScene(doc, scope, registry).filter((item) => selection.includes(item.id)))
  if (!kind || !box) return
  const sized = kind.params.some((p) => p.key === 'width') && kind.params.some((p) => p.key === 'height')
  // A little inside the selection along its length; across something thin (a line), comfortably around it, so there are corners to drag.
  const longest = Math.max(box.maxX - box.minX, box.maxY - box.minY, 1)
  const span = (min: number, max: number) => (max - min < longest * 0.2 ? { from: (min + max) / 2 - longest * 0.15, size: longest * 0.3 } : { from: min + (max - min) * 0.15, size: (max - min) * 0.7 })
  const across = span(box.minX, box.maxX)
  const down = span(box.minY, box.maxY)
  const added: Modifier = {
    type,
    frame: sized ? { x: across.from, y: down.from } : { x: box.minX, y: box.minY },
    // A repeat starts with steps that clear the object by a fifth of its size, rounded to a tidy length.
    params: sized ? { width: across.size, height: down.size } : type === 'array' ? { dx: Math.ceil(((box.maxX - box.minX) * 1.2) / 10) * 10 || 1000, dy: Math.ceil(((box.maxY - box.minY) * 1.2) / 10) * 10 || 1000 } : {},
  }
  apply(selection.map((id): Op => ({ op: 'update_node', id, patch: { modifiers: [...(doc.nodes[id].modifiers ?? []), added] } })))
}

/** The polylines and polygons among the selection. */
const selectedPolylines = () => {
  const { doc, selection } = get()
  return selection.flatMap((id) => {
    const node = doc.nodes[id]
    return node?.type === 'polyline' ? [node] : []
  })
}
export const canClosePolylines = () => selectedPolylines().some((n) => !n.closed && n.points.length >= 3)
export const canOpenPolylines = () => selectedPolylines().some((n) => n.closed)
export const canCurvePolylines = () => selectedPolylines().some((n) => n.smooth !== true)
export const canSplinePolylines = () => selectedPolylines().some((n) => n.smooth !== 'spline')
export const canStraightenPolylines = () => selectedPolylines().some((n) => !!n.smooth)
/** Closes or opens the selected polylines, or curves or straightens them; null takes the property away. */
export function setPolylines(patch: { closed?: true | null; smooth?: true | 'spline' | null }): void {
  apply(selectedPolylines().map((n): Op => ({ op: 'update_node', id: n.id, patch })))
}

/** Whether two of the selected lines and polylines can be joined (whether their ends meet is found on joining). */
export const canJoinSelection = () => {
  const { doc, selection } = get()
  return selection.filter((id) => canJoin(doc.nodes[id])).length >= 2
}
export const canExplodeSelection = () => {
  const { doc, selection } = get()
  return selection.some((id) => canExplode(doc.nodes[id]))
}

/** Joins the selected lines and polylines whose ends meet into one polyline for each run they make (`joinOps`), and selects what they became with what was left. */
export function joinSelection(): void {
  const { doc, selection } = get()
  const made = joinOps(doc, selection)
  if (!made) return void toast(t('None of the selected lines meet end to end.'))
  if (apply(made.ops)) select([...made.ids, ...selection.filter((id) => get().doc.nodes[id] && !made.ids.includes(id))])
}

/** Takes the selected polylines, polygons and rectangles apart into their lines (`explodeOps`), and selects the lines with the rest of the selection. */
export function explodeSelection(): void {
  const { doc, selection } = get()
  const made = explodeOps(doc, selection)
  if (made && apply(made.ops)) select([...made.ids, ...selection.filter((id) => get().doc.nodes[id])])
}

/** Adds an empty page after the others and shows it. */
export function addPage(): void {
  const id = newId('page')
  const name = t('Page {n}', { n: pagesOf(get().doc).length + 1 })
  if (!apply([{ op: 'add_node', node: { id, type: 'page', name } }])) return
  showPage(id)
  // Its name ready to type in the Pages panel.
  renameNext(id)
}

/** Makes a copy of a page, with what is on it, and shows the copy. */
export function duplicatePage(id: string): void {
  const { doc } = get()
  const page = doc.nodes[id]
  if (!page) return
  const copy = duplicatePageOps(doc, id, t('{name} (copy)', { name: page.name ?? '' }))
  if (apply(copy.ops)) showPage(copy.id, { keepView: true })
}

/** The scene items of the selection, each with the box it takes up. */
function selectedBoxes() {
  const { doc, scope, selection } = get()
  return buildScene(doc, scope, registry).flatMap((item) => (selection.includes(item.id) && item.bounds ? [{ node: item.node, box: item.bounds }] : []))
}

/** The operations that move one selected object by `d`. */
const shift = (node: Node, d: { x: number; y: number }): Op[] => (d.x === 0 && d.y === 0 ? [] : moveOps(get().doc, node, d))

/** Lines the selected objects up on one side, or on the middle, of the box around them all. */
export function alignSelection(to: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'): void {
  const items = selectedBoxes()
  if (items.length < 2) return
  const all = sceneBounds(items.map((item) => ({ bounds: item.box }) as never))!
  apply(
    items.flatMap(({ node, box }) => {
      const dx = to === 'left' ? all.minX - box.minX : to === 'right' ? all.maxX - box.maxX : to === 'center' ? (all.minX + all.maxX - box.minX - box.maxX) / 2 : 0
      const dy = to === 'top' ? all.minY - box.minY : to === 'bottom' ? all.maxY - box.maxY : to === 'middle' ? (all.minY + all.maxY - box.minY - box.maxY) / 2 : 0
      return shift(node, { x: dx, y: dy })
    }),
  )
}

/** Spaces the selected objects evenly between the first and the last, which stay where they are. */
export function distributeSelection(along: 'x' | 'y'): void {
  const [min, max] = along === 'x' ? (['minX', 'maxX'] as const) : (['minY', 'maxY'] as const)
  const items = selectedBoxes().sort((p, q) => p.box[min] + p.box[max] - q.box[min] - q.box[max])
  if (items.length < 3) return
  // The same gap between each object and the next, whatever their sizes.
  const taken = items.reduce((sum, item) => sum + item.box[max] - item.box[min], 0)
  const gap = (items[items.length - 1].box[max] - items[0].box[min] - taken) / (items.length - 1)
  let at = items[0].box[min]
  apply(
    items.flatMap(({ node, box }) => {
      const d = at - box[min]
      at += box[max] - box[min] + gap
      return shift(node, along === 'x' ? { x: d, y: 0 } : { x: 0, y: d })
    }),
  )
}

/**
 * Takes the look of an object (colours, weight, dashes, fill). With objects selected they are given
 * it; with none, its line colour and fill become those of what is drawn next.
 */
/**
 * What the eyedropper gives `target` of the look of `source`: its style, and between walls, or
 * between rooms, its material. A wall, or a floor of a material, takes no fill of its own: its
 * material gives it.
 */
function lookFrom(source: Node, target: Node): Record<string, unknown> {
  const material = target.type === source.type && (target.type === 'wall' || target.type === 'room') ? { material: (source as { material?: string }).material ?? null } : {}
  const made = 'material' in material ? material.material : (target as { material?: string }).material
  const style = target.type === 'wall' || (target.type === 'room' && made) ? withoutFill(source.style) : source.style
  return { style: style ?? null, ...material }
}

/** Starts the eyedropper for a material only: the wall or the floor clicked gives the selected walls and floors its material. */
export function pickMaterialTool(): void {
  setTool('eyedropper')
  useStore.setState({ eyedropMaterial: true })
}

/**
 * Gives the selected walls and floors the material of `source`, a wall or a room, as shown over the
 * pointer: none, for one not specified. Their fill of
 * their own goes, as when a material is chosen.
 */
export function pickMaterial(source: Node): void {
  const { selection, doc } = get()
  // A column is made of a material as a wall is, and gives it and takes it as one.
  if (!madeLikeWall(source, registry) && source.type !== 'room') return toast(t('Click a wall or a floor to take its material'))
  // One not specified gives none.
  const material = (source.type === 'room' ? floorMaterialOf(doc, source) : wallMaterialOf(doc, source)) ?? null
  const targets = selection.map((id) => doc.nodes[id]).filter((node): node is Node => !!node && node.id !== source.id && (madeLikeWall(node, registry) || node.type === 'room'))
  const ops = targets.map((node): Op => ({ op: 'update_node', id: node.id, patch: { material, ...(material ? unfilledPatch(node) : {}) } }))
  if (ops.length > 0 && apply([...(material ? materialInOps(doc, material) : []), ...ops])) toast(tn(ops.length, 'Material given to {n} object', 'Material given to {n} objects'))
  setTool('select')
}

export function pickStyle(source: Node): void {
  const { selection, doc } = get()
  // A placed component looks as its component does and takes no look of its own.
  const targets = selection.filter((id) => id !== source.id && doc.nodes[id]?.type !== 'instance')
  if (targets.length === 0 && selection.some((id) => doc.nodes[id]?.type === 'instance')) {
    toast(t('A component looks as it is drawn, in the colour of its layer: change the component, or put it on another layer.'))
  } else if (targets.length > 0) {
    if (apply(targets.map((id): Op => ({ op: 'update_node', id, patch: lookFrom(source, doc.nodes[id]) })))) toast(tn(targets.length, 'Style given to {n} object', 'Style given to {n} objects'))
  } else {
    // What the bar above the tools shows, which is what the next shapes take: their lines and
    // their fill. The tool stays, as a brush: each click now gives that look.
    useStore.setState({ drawColor: source.style?.stroke ?? null, drawWidth: source.style?.strokeWidth ?? null, drawDash: source.style?.dash ?? null, drawFill: source.style?.fill ?? null, drawPattern: source.style?.pattern ?? null, brush: source.id })
    return
  }
  setTool('select')
}

/** The eyedropper as a brush (`brush` in the store): gives `target` the look taken. */
export function paintLook(target: Node): void {
  const { doc, brush } = get()
  const source = brush ? doc.nodes[brush] : undefined
  if (!source) return useStore.setState({ brush: null })
  if (target.id === source.id) return
  if (target.type === 'instance') return toast(t('A component looks as it is drawn, in the colour of its layer: change the component, or put it on another layer.'))
  apply([{ op: 'update_node', id: target.id, patch: lookFrom(source, target) }])
}

/**
 * Adds to the selection what is alike to it in the way said (`alikeTo`), among what can be picked
 * where the editing is: the walls of one material and thickness, the placements of one component…
 */
export function selectAlike(by: Likeness): void {
  const { doc, scope, selection } = get()
  const chosen = selection.map((id) => doc.nodes[id]).filter(Boolean)
  const pickable = buildScene(doc, scope, registry)
    .filter((item) => !item.locked)
    .map((item) => item.node)
  const found = alikeTo(chosen, pickable, by, registry).map((node) => node.id)
  const ids = [...new Set([...selection, ...found])]
  select(ids)
  toast(tn(ids.length, '{n} object selected', '{n} objects selected'))
}

/**
 * Moves the selection by whole steps of the grid as it is shown; `dx` and `dy` count steps. Picked
 * in an elevation, or in one gone into, it moves as it is seen there (`nudgeInViewOps`).
 */
export function nudgeSelection(dx: number, dy: number): void {
  const { doc, view } = get()
  const step = gridStep(view.zoom, doc.settings?.grid)
  moveSelectionBy({ x: dx * step, y: dy * step })
}

/** Moves the selection by `d`, as a drag would, joined walls following: from the arrow keys, or its X and Y typed in Properties. */
export function moveSelectionBy(d: { x: number; y: number }): void {
  const { doc, selection } = get()
  if (d.x === 0 && d.y === 0) return
  const nodes = selection.map((id) => doc.nodes[id]).filter(Boolean)
  apply(nudgeInViewOps(doc, nodes, d) ?? [...nodes.flatMap((node) => moveOps(doc, node, d)), ...wallFollowOps(doc, nodes, d, registry)])
}

/**
 * The selection moved by `d` (in the drawing, as the canvas shows it) where an elevation shows it:
 * the one it was picked in, or the one gone into. Up and down raise or lower what can be (a socket,
 * a wall cabinet, a window by its sill), as a drag there does (`elevationMovePatch`), rather than
 * moving it back or forth on the plan, which the view does not show; left and right slide it along
 * the view. What cannot be raised (a wall) only slides; the view's own notes and dimensions move in
 * it as drawn. Null when the selection was not picked in a view.
 */
function nudgeInViewOps(doc: Document, nodes: Node[], d: { x: number; y: number }): Op[] | null {
  const { scope } = get()
  const id = pickedInView() ?? (doc.nodes[scope]?.type === 'elevation' ? scope : null)
  const holder = id ? doc.nodes[id] : undefined
  if (holder?.type !== 'elevation') return null
  // Gone into, the canvas is in the view's own coordinates; on the page, the view is drawn where and as large as it says.
  const seen: NodeOf<'elevation'> = id === scope ? viewInside(holder) : holder
  const line = lineOf(doc, seen)
  const along = line ? norm(sub(line.b, line.a)) : null
  const slid = nodes.filter((node) => node.parent !== holder.id && !elevationItemIn(seen, doc, registry, node.id))
  const slide = along && d.x !== 0 ? { x: (along.x * d.x) / viewScale(seen), y: (along.y * d.x) / viewScale(seen) } : null
  const ops = nodes.flatMap((node): Op[] => {
    if (node.parent === holder.id) return moveOps(doc, node, d)
    const item = elevationItemIn(seen, doc, registry, node.id)
    if (item) {
      const patch = elevationMovePatch(seen, doc, registry, item.node, d.x, item.raises ? -d.y : 0)
      return patch ? [{ op: 'update_node', id: node.id, patch }] : []
    }
    return slide ? moveOps(doc, node, slide) : []
  })
  return [...ops, ...(slide && slid.length > 0 ? wallFollowOps(doc, slid, slide, registry) : [])]
}

export const groupSelection = () =>
  guarded(() => {
    const { doc, selection } = get()
    const result = groupNodes(doc, selection)
    if (apply(result.ops)) select([result.groupId])
  })

/**
 * Dissolves every selected group, and turns every selected component into objects of the drawing
 * that no longer follow it, leaving what was inside selected.
 */
export const ungroupSelection = () =>
  guarded(() => {
    let { doc } = get()
    const ops: Op[] = []
    const freed: string[] = []
    for (const id of get().selection) {
      const type = doc.nodes[id]?.type
      if (type === 'group' || type === 'mosaic') {
        const result = ungroupNode(doc, id)
        doc = result.doc
        ops.push(...result.ops)
        freed.push(...result.childIds)
      } else if (type === 'instance') {
        const result = detachInstance(doc, id, registry)
        doc = result.doc
        ops.push(...result.ops)
        freed.push(...result.ids)
      } else freed.push(id)
    }
    if (apply(ops)) select(freed)
  })

/**
 * Vectorizes the one selected parametric object: the shapes it draws become a group in its place,
 * to be edited one by one, over the white it was backed with (`vectorizeOps`).
 */
export const vectorizeSelection = () =>
  guarded(() => {
    const { doc, selection } = get()
    const node = doc.nodes[selection[0]]
    if (selection.length === 1 && node?.type === 'table') {
      const made = vectorizeOps(doc, node.id, registry, { group: t('Table of quantities'), backing: '' })
      if (!made || !apply(made.ops)) return
      select([made.id])
      return toast(t('Vectorized into a group of lines and texts. It no longer follows the drawing.'))
    }
    if (selection.length !== 1 || node?.type !== 'parametric') return
    const kind = registry.parametric.get(node.kind)
    const made = vectorizeOps(doc, node.id, registry, { group: kind ? t(kind.label) : node.kind, backing: t('White background') })
    if (!made || !apply(made.ops)) return
    select([made.id])
    toast(kind?.opening ? t('Vectorized into a group of its shapes. It no longer cuts the wall it is in.') : t('Vectorized into a group of its shapes.'))
  })

/**
 * Makes every placement of one entry of the Components panel (a component, or a model of
 * parametric objects) a placement of another, saying how many; a component left so is placed
 * nowhere any more, which it says too.
 */
export function replaceInstances(from: string, to: string): void {
  const { doc } = get()
  const target = entryTarget(doc, to)
  if (!target) return
  const { ops, skipped } = replaceWithOps(doc, placementsOf(doc, from).map((node) => node.id), target)
  const names = { from: entryName(doc, from), to: entryName(doc, to) }
  if (ops.length > 0 && !apply(ops)) return
  const replaced = placementsOf(doc, from).length - skipped
  const done = tn(replaced, 'One instance of “{from}” now places “{to}”.', '{n} instances of “{from}” now place “{to}”.', names)
  const kept = skipped > 0 ? ` ${tn(skipped, 'One inside “{to}” itself was kept.', '{n} inside “{to}” itself were kept.', names)}` : ''
  const left = skipped === 0 && !isModel(from) ? ` ${t('“{from}” is placed nowhere any more: delete it if it is not wanted.', names)}` : ''
  toast(`${done}${kept}${left}`)
}

/** Deletes an entry: a component with its placements, or every object of a model, once the user has said yes. */
export function deleteEntry(entry: string): void {
  if (!isModel(entry)) return deleteComponent(entry)
  const { doc } = get()
  const objects = placementsOf(doc, entry)
  if (objects.length === 0) return
  const name = entryName(doc, entry)
  ask({
    title: t('Delete them'),
    message: tn(objects.length, 'The one “{name}” in the drawing will be deleted.', 'The {n} “{name}” in the drawing will be deleted.', { name }),
    action: t('Delete'),
    run: () => apply(removeOps(get().doc, objects.map((node) => node.id))),
  })
}

/**
 * Selects the objects of a model together, to be changed at once from the Properties panel: there
 * where most of them lie (a page, a group or a component), saying how many lie elsewhere.
 */
export function editModel(entry: string): void {
  const { doc } = get()
  const objects = placementsOf(doc, entry)
  if (objects.length === 0) return
  const by = new Map<string, string[]>()
  for (const node of objects) if (node.parent !== null) by.set(node.parent, [...(by.get(node.parent) ?? []), node.id])
  const [, most] = [...by.entries()].reduce((best, next) => (next[1].length > best[1].length ? next : best))
  if (!goTo(most[0])) return
  select(most)
  const elsewhere = objects.length - most.length
  if (elsewhere > 0) toast(tn(elsewhere, 'One more lies elsewhere: the eye beside it goes to it.', '{n} more lie elsewhere: the eye beside them goes to each.'))
}

export const makeComponent = () =>
  guarded(() => {
    const { doc, selection } = get()
    // A viewpoint stays on the page, whose plan it looks at and where its view is shown (`createComponent` leaves it there).
    if (selection.every((id) => doc.nodes[id]?.type === 'camera')) return toast(t('A viewpoint stays on the page, whose plan it looks at: it cannot go in a component.'))
    const name = t('Component {n}', { n: componentsOf(doc).length + 1 })
    const result = createComponent(doc, registry, selection, name)
    if (apply(result.ops)) select([result.instanceId])
  })

/**
 * Whether the selection can be sent to another page: something selected on a page or a level of
 * one, not inside a component or a view; or a view alone, selected where it is or by its mark on
 * the plan it looks at.
 */
export function canSendToPage(): boolean {
  const { doc, scope, selection } = get()
  const first = doc.nodes[selection[0]]
  if (!first) return false
  const root = rootOf(doc, first.parent)?.type
  if (root !== 'page' && root !== 'level') return false
  if (selection.length === 1 && looksAtPlan(first)) return true
  return doc.nodes[scope]?.type !== 'elevation' && selection.every((id) => doc.nodes[id]?.parent === scope)
}

/** The plans the selection can be sent to: every page but the one it is on, or each level of a page that has levels, with their names. */
export function sendTargets(): { id: string; name: string }[] {
  const { doc, selection } = get()
  const here = rootOf(doc, doc.nodes[selection[0]]?.parent ?? null)?.id
  return pagesOf(doc).flatMap((page) => {
    const levels = levelsOn(doc, page.id)
    const plans = levels.length > 0 ? levels.map((level) => ({ id: level.id, name: `${labelOf(doc, page)} › ${labelOf(doc, level)}` })) : [{ id: page.id, name: labelOf(doc, page) }]
    return plans.filter((plan) => plan.id !== here)
  })
}

/**
 * Moves or copies the selection to another page (`to`, a page or a level of one), or to a new page
 * when `to` is null, at the same place: one undo step. Then goes there with what was sent selected.
 * Moved, it is the same objects (`sendToPlanOps`), a view still looking at its plan; copied, new ones.
 * A view moved alone is put in sight there: on a sheet it is what is looked at next.
 */
export const sendToPage = (to: string | null, move: boolean) =>
  guarded(() => {
    if (!canSendToPage()) return
    const { doc, selection, activeLayer } = get()
    const ids = withPaperContents(selection)
    const target = to ?? newId('page')
    const page: Op[] = to ? [] : [{ op: 'add_node', node: { id: target, type: 'page', name: t('Page {n}', { n: pagesOf(doc).length + 1 }) } }]
    const there = page.length > 0 ? applyOps(doc, page) : doc
    if (!there.nodes[target]) return
    // A page that has levels takes it on its lowest.
    const plan = there.nodes[target].type === 'page' ? planOfPage(there, target) : target
    const sent = move ? sendToPlanOps(there, ids, plan) : pasteNodes(there, clipForPage(ids), plan, { x: 0, y: 0 }, layerIn(there, plan, activeLayer))
    if (sent.ids.length === 0 || !apply([...page, ...sent.ops])) return
    const view = move && sent.ids.length === 1 && looksAtPlan(sent.doc.nodes[sent.ids[0]])
    showPage(plan, view ? undefined : { keepView: true })
    select(sent.ids)
    if (view) zoomToFit()
  })

/** Deletes a component of the drawing and every placement of it, once the user has said yes. */
export function deleteComponent(id: string): void {
  const { doc } = get()
  const component = doc.nodes[id]
  if (component?.type !== 'component') return
  const name = component.name ?? id
  const placed = Object.values(doc.nodes).filter((node) => node.type === 'instance' && node.component === id).length
  ask({
    title: t('Delete component'),
    message:
      placed === 0
        ? t('“{name}” is placed nowhere in the drawing.', { name })
        : tn(placed, '“{name}” is placed once in the drawing, and that placement goes with it.', '“{name}” is placed {n} times in the drawing, and those placements go with it.', { name }),
    action: t('Delete'),
    run: () => apply([{ op: 'remove_node', id }]),
  })
}

/** Deletes the components the drawing shows nowhere (`unusedComponents`), once the user has said yes. */
export function deleteUnusedComponents(): void {
  const unused = unusedComponents(get().doc)
  if (unused.length === 0) return
  ask({
    title: t('Delete unused components'),
    message: tn(unused.length, '{n} component is placed nowhere in the drawing.', '{n} components are placed nowhere in the drawing.'),
    action: t('Delete'),
    run: () => apply(removeOps(get().doc, unused)),
  })
}

/**
 * Changes what the selection is drawn over: all the way to the front or back, or one step past
 * the next object in that direction. The selected objects keep their order among themselves.
 */
export function reorderSelection(to: 'front' | 'forward' | 'backward' | 'back'): void {
  const { scope, selection } = get()
  let { doc } = get()
  const ops: Op[] = []
  const up = to === 'front' || to === 'forward'
  // Bottom to top. Moving up starts with the topmost so one selected object never jumps another;
  // sending to the front or back is done in the order that keeps them as they were.
  const picked = childrenOf(doc, scope).filter((n) => selection.includes(n.id))
  const sequence = to === 'forward' || to === 'back' ? [...picked].reverse() : picked
  for (const node of sequence) {
    const siblings = childrenOf(doc, scope)
    const at = siblings.findIndex((n) => n.id === node.id)
    const neighbour = siblings[at + (up ? 1 : -1)]
    if (!neighbour || ((to === 'forward' || to === 'backward') && selection.includes(neighbour.id))) continue
    const order =
      to === 'front'
        ? orderAfter(siblings.map((n) => n.order))
        : to === 'back'
          ? orderBefore(siblings.map((n) => n.order))
          : // Just past its neighbour, among the others: above it going up, under it going down.
            ordersAt(
              siblings.filter((n) => n.id !== node.id),
              at + (up ? 1 : -1),
              1,
              up ? 'below' : 'above',
            )[0]
    // Each is placed among the others as they are once those before it have moved.
    const op: Op = { op: 'update_node', id: node.id, patch: { order } }
    doc = applyOps(doc, [op])
    ops.push(op)
  }
  apply(ops)
}

/**
 * Puts objects in a group, or next to an object wherever it is (in a group or not), from the
 * Structure list. What is selected afterwards is what can be selected where the selection is
 * made: the objects, if they are now among what is being edited; else the group they went into,
 * or the group holding it.
 */
export function placeIn(ids: string[], parent: string, target?: { id: string; after: boolean }): void {
  const { doc, scope } = get()
  const ops = placeInOps(doc, ids, parent, target, registry)
  if (ops.length === 0 || !apply(ops)) return
  if (parent === scope) return select(ids)
  let outer = parent
  while (get().doc.nodes[outer]?.parent && get().doc.nodes[outer]!.parent !== scope) outer = get().doc.nodes[outer]!.parent!
  select(get().doc.nodes[outer]?.parent === scope ? [outer] : [])
}

/** Puts objects, or pages, just before or just after another, keeping their own order (as dragged in a list). */
export function moveInOrder(ids: string[], target: string, after: boolean): void {
  const ops = reorderOps(get().doc, ids, target, after)
  if (ops.length > 0) apply(ops)
}

export function runCommand(id: string): void {
  const { doc, scope, selection } = get()
  guarded(() => registry.commands.get(id)?.run({ doc, scope, selection, activeLayer: layerHere().layer, apply }))
}
