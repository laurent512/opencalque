import { buildScene, levelModifier, levelsModifier, levelsOn, lookedAt, modifierKind, pageOf, sceneBounds, type Document, type Modifier, type Node, type NodeOf, type Op, type Vec2 } from '@opencalque/core'
import { registry } from '../extensions'
import { tn, t } from '../i18n'
import { apply, useStore } from '../store'
import { toast } from '../windows'

const get = useStore.getState

/*
 * A modifier given to other objects as it is (ARCHITECTURE, "Modifiers"): dragged by its name onto an
 * object on the plan or a row of Structure, or copied (Ctrl+C on it in Properties) and pasted on the
 * objects selected (Ctrl+V, `paste` in clipboard.ts). Where it applies (its `frame`) is put as far
 * from the top left corner of each object as it was from that of the one it came from, so that a
 * crop or a hatch lands on the new object where it was on the old one. A view's own (layers,
 * levels) goes only to a view that can take one and has none.
 */

/** What a view is, which the modifiers of views (layers, levels) are given to. */
export const isView = (node: Node): boolean => node.type === 'elevation' || node.type === 'camera' || node.type === 'planview'

/** The levels of the building a view looks at, the highest first: none when its page has none. */
export function levelsSeen(doc: Document, view: Node): NodeOf<'level'>[] {
  if (view.type !== 'elevation' && view.type !== 'camera') return []
  const looked = lookedAt(doc, view)
  const page = looked ? pageOf(doc, looked) : undefined
  return page?.type === 'page' ? [...levelsOn(doc, page.id)].reverse() : []
}

/** Which view modifiers `node` can be given: Visibility of the current level to a 3D view, of the levels to a view of a building that has some; Layers to any view. */
export function offered(doc: Document, node: Node, type: string): boolean {
  if (!isView(node)) return false
  if (type === levelModifier.type) return node.type === 'camera'
  if (type === levelsModifier.type) return node.type !== 'planview' && levelsSeen(doc, node).length > 0
  return true
}

/** What holds or is not drawn, and has no modifiers. */
const NOT_MODIFIED = new Set(['page', 'level', 'component'])

/** Whether `node` can be given `modifier` as it is. */
export function canTake(doc: Document, node: Node | undefined, modifier: Modifier): boolean {
  if (!node || NOT_MODIFIED.has(node.type)) return false
  if (!modifierKind(registry, modifier.type)?.views) return true
  return offered(doc, node, modifier.type) && !node.modifiers?.some((m) => m.type === modifier.type)
}

/** The top left corner of what an object draws, on the plan shown, which its modifiers are placed from. */
export function cornerOf(doc: Document, id: string): Vec2 | null {
  const box = sceneBounds(buildScene(doc, get().scope, registry).filter((item) => item.id === id))
  return box ? { x: box.minX, y: box.minY } : null
}

/**
 * The operations that give `modifier`, which was on an object whose corner was `from`, to those of
 * `ids` that can take it: a view's own at the head of its list, after those of a view already there;
 * any other at its end, where it applies moved with the object. With the ids given it.
 */
export function giveModifierOps(doc: Document, modifier: Modifier, from: Vec2 | null, ids: readonly string[]): { ops: Op[]; given: string[] } {
  const views = modifierKind(registry, modifier.type)?.views === true
  const given = ids.filter((id) => canTake(doc, doc.nodes[id], modifier))
  const ops = given.map((id): Op => {
    const node = doc.nodes[id]
    const list = node.modifiers ?? []
    if (views) {
      const at = list.findIndex((m) => !modifierKind(registry, m.type)?.views)
      return { op: 'update_node', id, patch: { modifiers: at < 0 ? [...list, modifier] : [...list.slice(0, at), modifier, ...list.slice(at)] } }
    }
    const to = cornerOf(doc, id)
    const frame = modifier.frame && from && to ? { ...modifier.frame, x: modifier.frame.x - from.x + to.x, y: modifier.frame.y - from.y + to.y } : modifier.frame
    return { op: 'update_node', id, patch: { modifiers: [...list, { ...modifier, ...(frame ? { frame } : {}) }] } }
  })
  return { ops, given }
}

/** Gives `modifier` to `ids` (see `giveModifierOps`), in one step of undo, and says to how many, or that none could take it. */
export function giveModifier(modifier: Modifier, from: Vec2 | null, ids: readonly string[]): void {
  const { ops, given } = giveModifierOps(get().doc, modifier, from, ids)
  if (given.length === 0) return toast(t('The selection cannot take this modifier.'))
  if (apply(ops)) toast(tn(given.length, 'The modifier was added to one object.', 'The modifier was added to {n} objects.'))
}

/** The modifier being dragged by its name, and the corner of the object it is on; null when none is. */
let dragged: { modifier: Modifier; from: Vec2 | null } | null = null

/** What a drag of a modifier carries, for what it is dragged over to know it from other drags. */
export const MODIFIER_DRAG = 'application/x-opencalque-modifier'

export function startModifierDrag(node: string, index: number): void {
  const { doc } = get()
  const modifier = doc.nodes[node]?.modifiers?.[index]
  dragged = modifier ? { modifier, from: cornerOf(doc, node) } : null
}

export function endModifierDrag(): void {
  dragged = null
}

/** Whether a modifier dragged now could be dropped on `id`. */
export function canDropModifier(id: string | null | undefined): boolean {
  return !!dragged && !!id && canTake(get().doc, get().doc.nodes[id], dragged.modifier)
}

/** The modifier dragged is let go on `ids` (an object, or the selection it is in): given to them. */
export function dropModifier(ids: readonly string[]): void {
  const now = dragged
  dragged = null
  if (now) giveModifier(now.modifier, now.from, ids)
}

/** The modifier of Properties that has the focus (its name clicked), which Ctrl+C copies: by the node it is on and its place in its list. */
export function focusedModifier(): { node: string; index: number } | null {
  const held = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-modifier]')?.dataset.modifier
  if (!held) return null
  const [node, index] = [held.slice(0, held.lastIndexOf(':')), Number(held.slice(held.lastIndexOf(':') + 1))]
  return get().doc.nodes[node]?.modifiers?.[index] ? { node, index } : null
}
