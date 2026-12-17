import { create } from 'zustand'
import { autoMosaicOps, boundsOf, isMosaicPiece, mosaicDropOf, mosaicOfOps, moveOps, nodePrimitives, wallFollowOps, type Bounds, type Box, type Document, type Node, type NodeOf, type Op, type Vec2 } from '@opencalque/core'
import { registry } from '../extensions'
import { t } from '../i18n'
import { apply, preview, select, useStore } from '../store'
import { guarded } from './common'
import { carried } from '../pageCarry'

/*
 * Mosaics, as the editor makes and arranges them: boards that lay out pictures and views in cells
 * (`mosaic.ts` and `mosaic-layout.ts` in the core, which lay them out after every edit).
 */

const get = useStore.getState

/** The mosaic in hand: the one selected, the one a selected picture or view is in, or the one being edited. */
export function mosaicInHand(): NodeOf<'mosaic'> | null {
  const { doc, selection, scope } = get()
  for (const id of [...selection, scope]) {
    const node = doc.nodes[id]
    if (node?.type === 'mosaic') return node
    const holder = node?.parent ? doc.nodes[node.parent] : undefined
    if (holder?.type === 'mosaic' && selection.includes(id)) return holder
  }
  return null
}

/** Whether a mosaic can be made of the selection: it holds a picture or a view. */
export const canMakeMosaic = (): boolean => get().selection.some((id) => isMosaicPiece(get().doc.nodes[id]))

/** A mosaic of the pictures and views selected, over the place they take, which is then selected. */
export const makeMosaic = () =>
  guarded(() => {
    const { doc, selection } = get()
    const count = Object.values(doc.nodes).filter((n) => n.type === 'mosaic').length
    const made = mosaicOfOps(doc, selection, registry, t('Mosaic {n}', { n: String(count + 1).padStart(2, '0') }))
    if (made && apply(made.ops)) select([made.id])
  })

/** Gives each picture and view of the mosaic in hand the cells that suit its shape (Auto). */
export const arrangeMosaic = () =>
  guarded(() => {
    const mosaic = mosaicInHand()
    if (mosaic) apply(autoMosaicOps(get().doc, mosaic.id, registry))
  })

/** The mosaic a picture or a view is in, if it is in one. */
export function mosaicOf(doc: Document, id: string): NodeOf<'mosaic'> | null {
  const parent = doc.nodes[id]?.parent
  const holder = parent ? doc.nodes[parent] : undefined
  return holder?.type === 'mosaic' ? holder : null
}

/** Whether a mosaic is open to a click on one of its pieces: it, or one of what it holds, is selected. */
export function mosaicOpen(doc: Document, selection: string[], mosaicId: string): boolean {
  return selection.some((id) => id === mosaicId || doc.nodes[id]?.parent === mosaicId)
}

/**
 * What a press on a picture or a view takes, as a click on the canvas does (`throughMosaic`): its
 * mosaic first, itself once the mosaic is open. Anything else, itself.
 */
export function pressTakes(id: string): string {
  const { doc, selection } = get()
  const mosaic = mosaicOf(doc, id)
  return mosaic && !mosaicOpen(doc, selection, mosaic.id) ? mosaic.id : id
}

/** Whether the one thing selected is the mosaic `id` is in: a press on `id` then drags the mosaic, and a click picks `id`. */
export function holderSelected(id: string): boolean {
  const { doc, selection } = get()
  const mosaic = mosaicOf(doc, id)
  return !!mosaic && selection.length === 1 && selection[0] === mosaic.id
}

/** The point of the drawing under a point of the window, as the canvas reads it. */
export function worldAtClient(clientX: number, clientY: number): Vec2 {
  const { view } = get()
  const rect = document.querySelector<HTMLCanvasElement>('.stage canvas.canvas')?.getBoundingClientRect()
  return { x: ((clientX - (rect?.left ?? 0)) - view.x) / view.zoom, y: ((clientY - (rect?.top ?? 0)) - view.y) / view.zoom }
}

/**
 * How far a drag pressed at (`clientX`, `clientY`) has gone, in millimetres of the drawing: what the
 * pointer is over now less what it was over then, read at the zoom of each moment, so that what is
 * dragged stays under the pointer when the wheel zooms during the drag. A distance in pixels divided
 * by the zoom of the press left it behind, slower, once zoomed out.
 */
export function dragDistance(clientX: number, clientY: number): (x: number, y: number) => Vec2 {
  const from = worldAtClient(clientX, clientY)
  return (x, y) => {
    const to = worldAtClient(x, y)
    return { x: to.x - from.x, y: to.y - from.y }
  }
}

/**
 * What a drag of pictures and views over a mosaic, or out of one, shows while it lasts (`mosaicDropOf`):
 * the cells of the mosaic they would go in, as it would be laid out, theirs among them; and the
 * boxes of those already in a mosaic, which stay in their cells until they are let go, moved where
 * the drag takes them. The canvas draws it over the drawing.
 */
export interface MosaicDropShown {
  cells: Box[]
  targets: Box[]
  ghosts: Bounds[]
}

export const useMosaicDrop = create<{ shown: MosaicDropShown | null }>(() => ({ shown: null }))

/** What letting go of the drag in progress does to mosaics (`mosaicDropOf`), done only then (`dropOnMosaics`). */
let dropping: Op[] | null = null

/** Where a piece of a mosaic is drawn, worked out once for each node a drag starts from. */
const drawnBoxes = new WeakMap<Node, Bounds | null>()
function drawnBox(doc: Document, node: Node): Bounds | null {
  if (!drawnBoxes.has(node)) drawnBoxes.set(node, boundsOf(nodePrimitives(node, { doc, registry, depth: 0 }).filter((p) => !p.screen && !p.aside)))
  return drawnBoxes.get(node) ?? null
}

/**
 * Pictures and views dragged `d` with the pointer at `p`, over a mosaic or out of the one they are
 * in: nothing of the mosaic moves until they are let go. Those that come from outside follow the
 * pointer; those in a mosaic stay in their cells, their boxes shown where they are taken, and the
 * cells they would take are shown (`useMosaicDrop`). Null when no mosaic is concerned: they are then
 * moved as anything is.
 */
export function mosaicDragOps(before: Document, nodes: Node[], p: Vec2, d: Vec2): Op[] | null {
  const drop = mosaicDropOf(before, nodes, p, d, registry)
  if (!drop) {
    letDropGo()
    return null
  }
  dropping = drop.ops
  const held = new Set(nodes.filter((node) => mosaicOf(before, node.id) !== null).map((node) => node.id))
  const ghosts = nodes.flatMap((node) => {
    const box = held.has(node.id) ? drawnBox(before, node) : null
    return box ? [{ minX: box.minX + d.x, minY: box.minY + d.y, maxX: box.maxX + d.x, maxY: box.maxY + d.y }] : []
  })
  useMosaicDrop.setState({ shown: { cells: drop.cells, targets: drop.targets, ghosts } })
  return nodes.flatMap((node) => (held.has(node.id) ? [] : moveOps(before, node, d)))
}

/** Things dragged `d` with the pointer at `p`: over a mosaic or out of one, as `mosaicDragOps` says; else moved, the walls joined to them stretching to stay joined. */
export function draggedOps(before: Document, nodes: Node[], p: Vec2, d: Vec2): Op[] {
  return mosaicDragOps(before, nodes, p, d) ?? [...nodes.flatMap((node) => moveOps(before, node, d)), ...wallFollowOps(before, nodes, d, registry)]
}

/** A drag let go: what it does to mosaics is done now, as what it previews, before the step is committed. */
export function dropOnMosaics(): void {
  // Carried to another page, after what carries it there.
  if (dropping) preview(carried(dropping))
  letDropGo()
}

/** A drag over: nothing more is shown of what it would do to mosaics, nor done when the step is committed. */
export function letDropGo(): void {
  dropping = null
  if (useMosaicDrop.getState().shown) useMosaicDrop.setState({ shown: null })
}
