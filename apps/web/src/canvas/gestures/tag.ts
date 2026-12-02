import { hitTest, openingSpan, tagOps, type SceneItem, type Vec2 } from '@opencalque/core'
import { registry } from '../../extensions'
import { language, t } from '../../i18n'
import { apply, cancel, layerHere, preview, useStore } from '../../store'
import { labelOf } from '../../ui'
import type { PointerAt } from '../gesture'
import { heldIn } from '../picking'
import { get, syncStep, type Canvas, type Move, type Press, type Shown } from '../runtime'

/*
 * The tag tool, by two clicks: the first takes a door or a window, however deeply it is grouped,
 * whose tag then follows the pointer, a line from it to what it is the tag of; the second puts the
 * tag down there (`tagOps`, ARCHITECTURE, "Tags"), and the tool goes on to the next. Esc lets the
 * one taken go. Over a door or a window, its name is written beside the pointer. A tag is then an
 * object of its own, dragged anywhere with the select tool; one that has a tag already is left as
 * it is.
 */

/** How near, in screen pixels, the pointer must be to a door or a window for the tool to take it. */
const REACH = 6

/** The door or window under the pointer, if any, looked for inside groups too: a click tags the door, never its group. */
function openingAt(c: Canvas, world: Vec2): SceneItem | null {
  const doc = get().base ?? get().doc
  const openings = c.scene.flatMap((item) => (item.node.type === 'group' ? heldIn(doc, item.id) : [item])).filter((item) => openingSpan(item.node, registry) !== null)
  return hitTest(openings, world, REACH / get().view.zoom)
}

/** The item of the scene that draws the door or window `id`, found inside groups too: in the drawing without the tag shown, whose groups' items stay cached while it is moved. */
function itemFor(c: Canvas, id: string): SceneItem | undefined {
  const doc = get().base ?? get().doc
  return c.scene.flatMap((item) => (item.node.type === 'group' ? heldIn(doc, item.id) : [item])).find((item) => item.id === id)
}

/** The tag of the door or window `id` put down at `at`: its operations, none when it has one already. */
function tagging(id: string, at?: Vec2) {
  const s = get()
  return tagOps(s.base ?? s.doc, [id], registry, { name: t('Tag'), ...layerHere(s), language: language(), ...(at ? { at } : {}) })
}

/** What a door or a window that has a tag already says. */
const tagged = (hit: SceneItem) => t('{name} has a tag already: drag it with the select tool to move it', { name: labelOf(get().doc, hit.node) })

export const tagDown: Press = (c, _e, _at, world) => {
  const g = c.gesture
  // The second click: the tag goes where the pointer is.
  if (g.kind === 'tag') {
    const made = get().doc.nodes[g.of] ? tagging(g.of, world) : { ops: [] }
    cancel()
    c.gesture = { kind: 'idle' }
    c.setOverlay({})
    syncStep(c)
    if (made.ops.length > 0) apply(made.ops)
    return
  }
  const hit = openingAt(c, world)
  cancel()
  if (!hit) {
    useStore.setState({ status: t('Click a door or a window to tag it') })
    return
  }
  if (tagging(hit.id).ops.length === 0) {
    useStore.setState({ status: tagged(hit) })
    return
  }
  c.gesture = { kind: 'tag', of: hit.id }
  syncStep(c)
}

/** With nothing taken: the door or window under the pointer, outlined, its name beside the pointer. */
export function tagHover(c: Canvas, _e: PointerAt, _at: Vec2, world: Vec2, out: Shown): void {
  cancel()
  const hit = openingAt(c, world)
  if (!hit) return
  const name = labelOf(get().doc, hit.node)
  // Outlined as the select tool outlines what it points at, which finds it inside a group, where `lit` would not.
  out.hovered = { thing: hit }
  const done = tagging(hit.id).ops.length === 0
  out.note = { at: world, text: done ? t('{name}, tagged already', { name }) : name }
  out.status = done ? tagged(hit) : t('Click to tag {name}', { name })
}

/** Once a door or a window is taken: its tag shown at the pointer, a line to it from the middle of its opening. */
export const tagMove: Move<'tag'> = (c, g, _e, _at, world, out) => {
  const s = get()
  const before = s.base ?? s.doc
  const node = before.nodes[g.of]
  const made = node ? tagging(g.of, world) : { ops: [] }
  if (!node || made.ops.length === 0) {
    cancel()
    return
  }
  out.previewed = preview(made.ops)
  const taken = itemFor(c, g.of)
  if (taken) out.hovered = { thing: taken }
  const span = openingSpan(node, registry)
  if (span) out.link = [{ x: (span[0].x + span[1].x) / 2, y: (span[0].y + span[1].y) / 2 }, world]
  out.status = t('Click where the tag of {name} goes', { name: labelOf(before, node) })
}
