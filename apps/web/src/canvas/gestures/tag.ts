import { hitTest, openingSpan, tagOps, tagsOf, type SceneItem, type Vec2 } from '@opencalque/core'
import { registry } from '../../extensions'
import { language, t } from '../../i18n'
import { apply, cancel, layerHere, preview, useStore } from '../../store'
import { labelOf } from '../../ui'
import type { PointerAt } from '../gesture'
import { get, type Canvas, type Press, type Shown } from '../runtime'

/*
 * The tag tool: a click on a door or a window puts its tag beside it (`tagOps`, ARCHITECTURE,
 * "Tags"), where the pointer showed it, and the tool goes on to the next. A tag is then an object of
 * its own, dragged anywhere with the select tool; one that has a tag already is left as it is.
 */

/** How near, in screen pixels, the pointer must be to a door or a window for the tool to take it. */
const REACH = 6

/** The door or window under the pointer, if any. */
function openingAt(c: Canvas, world: Vec2): SceneItem | null {
  const openings = c.scene.filter((item) => openingSpan(item.node, registry) !== null)
  return hitTest(openings, world, REACH / get().view.zoom)
}

/** The tag a click would put down, for the door or window `id`: its operations, none when it has one already. */
function tagging(id: string) {
  const s = get()
  return tagOps(s.base ?? s.doc, [id], registry, { name: t('Tag'), ...layerHere(s), language: language() })
}

export const tagDown: Press = (c, _e, _at, world) => {
  const hit = openingAt(c, world)
  cancel()
  if (!hit) {
    useStore.setState({ status: t('Click a door or a window to tag it') })
    return
  }
  const made = tagging(hit.id)
  if (made.ops.length === 0) {
    useStore.setState({ status: t('{name} has a tag already: drag it with the select tool to move it', { name: labelOf(get().doc, hit.node) }) })
    return
  }
  apply(made.ops)
}

/** What a click would do: the door or window under the pointer lit, and its tag shown where it would go. */
export function tagHover(c: Canvas, _e: PointerAt, _at: Vec2, world: Vec2, out: Shown): void {
  const hit = openingAt(c, world)
  if (!hit) {
    cancel()
    return
  }
  out.lit = hit.id
  const made = tagging(hit.id)
  if (made.ops.length === 0) {
    cancel()
    out.status = t('{name} has a tag already: drag it with the select tool to move it', { name: labelOf(get().doc, hit.node) })
    return
  }
  out.previewed = preview(made.ops)
  out.status = t('Click to tag {name}', { name: labelOf(get().doc, hit.node) })
}
