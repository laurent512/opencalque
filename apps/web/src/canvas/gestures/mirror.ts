import { applyOps, clonesOps, dist, hitTest, transformOps, type Op, type Snap, type Vec2 } from '@opencalque/core'
import { withPaperContents } from '../../actions/clipboard'
import { registry } from '../../extensions'
import { t } from '../../i18n'
import { cancel, commit, preview, select, useStore } from '../../store'
import { snap } from '../aim'
import type { GestureOf, Keys } from '../gesture'
import { get, type Canvas, type Move, type Press } from '../runtime'

/*
 * The mirror tool, as in CAD: two points of an axis, and the selection is mirrored across it, a
 * copy on the other side, the original left where it is, for what is drawn symmetrical. With Alt,
 * the selection itself goes across, with no copy. The axis's points always snap: Alt says no copy.
 */

/** What the mirror tool does for the pointer at `world`: the copy, or the selection, mirrored across the line from the first point to where the pointer snaps. */
function mirrorAim(c: Canvas, g: GestureOf<'mirror'>, world: Vec2, e: Keys): { ops: Op[]; made: string[]; marker: Snap | null; angle: number | null; status: string } {
  const s = get()
  const before = s.base ?? s.doc
  // Shift keeps the axis to 45° steps; Alt is not left to snapping, which it would turn off.
  const target = snap(c, world, { altKey: false, shiftKey: e.shiftKey }, g.copies, g.from)
  if (dist(target.p, g.from) < 1e-6) return { ops: [], made: [], marker: target.marker, angle: null, status: t('Click a second point of the axis to mirror across') }
  const angle = Math.atan2(target.p.y - g.from.y, target.p.x - g.from.x)
  // Across a line at an angle: flipped left to right about the first point, then turned by twice the axis's angle from upright.
  const across = { pivot: g.from, mirror: true, rotation: (angle * 360) / Math.PI - 180 }
  const ids = g.ids.filter((id) => before.nodes[id])
  if (e.altKey) return { ops: transformOps(before, ids.map((id) => before.nodes[id]), across, registry), made: ids, marker: target.marker, angle, status: t('Mirror, with no copy') }
  const copied = clonesOps(before, g.copies.filter((id) => before.nodes[id]), { x: 0, y: 0 })
  const after = applyOps(before, copied.ops)
  const copies = [...copied.copies.values()]
  const made = g.ids.flatMap((id) => copied.copies.get(id) ?? [])
  return { ops: [...copied.ops, ...transformOps(after, copies.map((id) => after.nodes[id]), across, registry)], made, marker: target.marker, angle, status: t('Mirrored copy') }
}

/** Mirrors as shown, selects what was made, and is ready to mirror it again. */
function finishMirror(c: Canvas, g: GestureOf<'mirror'>, world: Vec2, e: Keys): void {
  const aimed = mirrorAim(c, g, world, e)
  if (aimed.ops.length > 0 && preview(aimed.ops)) {
    commit()
    select(aimed.made.filter((id) => get().doc.nodes[id]))
  } else cancel()
  c.gesture = { kind: 'idle' }
  c.setOverlay({})
  useStore.setState({ drawLocks: {}, drawLive: null })
}

/** Two clicks: a point of the axis, then another. With nothing selected, a click picks what to mirror. */
export const mirrorDown: Press = (c, e, _at, world) => {
  const s = get()
  const g = c.gesture
  if (g.kind === 'mirror') return finishMirror(c, g, world, e)
  if (s.selection.length === 0) {
    const hit = hitTest(c.scene, world, 5 / s.view.zoom)
    if (hit) select([hit.id])
    return
  }
  c.gesture = { kind: 'mirror', ids: [...s.selection], copies: withPaperContents(s.selection), from: snap(c, world, { altKey: false, shiftKey: false }, []).p }
}

export const mirrorMove: Move<'mirror'> = (c, g, e, _at, world, out) => {
  const aimed = mirrorAim(c, g, world, e)
  out.previewed = preview(aimed.ops)
  out.marker = aimed.marker
  out.status = aimed.status
  // The axis, across the whole view.
  if (aimed.angle !== null) out.guide = { at: g.from, angle: aimed.angle }
}
