import { autoMosaicOps, isMosaicPiece, mosaicMoveOps, mosaicOfOps, moveOps, wallFollowOps, type Document, type Node, type NodeOf, type Op, type Vec2 } from '@opencalque/core'
import { registry } from '../extensions'
import { t } from '../i18n'
import { apply, select, useStore } from '../store'
import { guarded } from './common'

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
 * Things dragged `d` with the pointer at `p`, as a drag on the canvas moves them: pictures and views
 * over a mosaic go in it at the place under the pointer, or out of the one they leave
 * (`mosaicMoveOps`); else they move, and the walls joined to those moved stretch to stay joined.
 */
export function draggedOps(before: Document, nodes: Node[], p: Vec2, d: Vec2): Op[] {
  return mosaicMoveOps(before, nodes, p, d, registry) ?? [...nodes.flatMap((node) => moveOps(before, node, d)), ...wallFollowOps(before, nodes, d, registry)]
}
