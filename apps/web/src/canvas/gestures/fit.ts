import { boundsOf, canFillet, canSplit, dist, extendOps, extendPlace, filletEnds, hitTest, nearerEnd, newId, nodePrimitives, type Filleted, type FilletRefusal, type Node, type Op, type SceneItem, type Vec2 } from '@opencalque/core'
import { registry } from '../../extensions'
import { t } from '../../i18n'
import { usePrefs } from '../../prefs'
import { cancel, commit, preview } from '../../store'
import { formatLength, formatNumber } from '../../units'
import type { GestureOf } from '../gesture'
import { get, type Canvas, type Move, type Press, type Shown } from '../runtime'

/*
 * The tools that fit lines to one another: Extend carries the end of a line, a polyline or a wall
 * on to the next thing in its way, as Trim takes a stretch away; Fillet makes two lines, or two
 * walls, meet, at their crossing or, with a radius typed, by an arc (a curved wall) between them.
 */

/** The node of the drawing as it is (not as shown) under the pointer, of those `which` takes. */
function under(c: Canvas, world: Vec2, which: (node: Node) => boolean): Node | null {
  const { base, doc, view } = get()
  const hit = hitTest(c.scene.filter((item) => which(item.node)), world, 6 / view.zoom)
  const node = hit && (base ?? doc).nodes[hit.id]
  return node && which(node) ? node : null
}

/** What extending would do for a pointer at `world`: the thing under it, and the operations that carry its nearer end on. */
function extendAim(c: Canvas, world: Vec2) {
  const { base, doc } = get()
  const node = under(c, world, canSplit)
  const place = node && extendPlace(base ?? doc, node, world)
  const ops = node && place && extendOps(node, place)
  return node && { node, place, ops }
}

/** Before a click: the end that would be carried on, carried on, and by how much. */
export function extendHover(c: Canvas, world: Vec2, out: Shown): void {
  const aim = extendAim(c, world)
  if (!aim) return void cancel()
  out.lit = aim.node.id
  if (!aim.ops || !aim.place) {
    cancel()
    out.status = t('Nothing lies ahead of this end to extend it to')
    return
  }
  out.previewed = preview(aim.ops)
  out.status = t('Longer by {value}', { value: formatLength(dist(aim.place.from, aim.place.to)) })
}

export const extendDown: Press = (c, _e, _at, world) => {
  const aim = extendAim(c, world)
  if (aim?.ops && preview(aim.ops)) commit()
  else cancel()
  c.setOverlay({})
}

/** What was typed for the fillet's radius: a length, or with `filletPercent` a share of the largest radius that fits. None: the lines meet at a sharp corner. */
const typed = () => get().drawLocks.a ?? 0
const inPercent = () => usePrefs.getState().filletPercent

/** The largest radius that fits at the corner last pointed at, which a radius typed in percent is a share of. */
let reach: number | null = null

/** The radius last pointed at a corner, for turning a radius typed in percent into a length and back (the quick bar's % and unit). */
export const filletReach = (): number | null => reach

/** The radius a fillet uses where `limit` is the largest that fits: the share of it typed, or the length typed, never more than it. */
const radiusFor = (limit: number) => (inPercent() ? (limit * Math.min(typed(), 100)) / 100 : Math.min(typed(), limit))

/** The ids an edit changes, makes or removes, among the nodes. */
const touched = (ops: Op[]) => ops.flatMap((op) => (op.op === 'add_node' ? [op.node.id ?? ''] : op.op === 'update_node' || op.op === 'remove_node' ? [op.id] : []))

/**
 * The scene as the drawing is, under the corner previewed: what it changes (`ids`) drawn as it
 * was, what it makes left out. The second line or wall is looked for there, so the corner shown,
 * which shortens or lengthens it, does not take it from under the pointer and give it back.
 */
function asDrawn(c: Canvas, ids: string[]): SceneItem[] {
  const { base } = get()
  if (!base || ids.length === 0) return c.scene
  return c.scene.flatMap((item) => {
    if (!ids.includes(item.id)) return [item]
    const was = base.nodes[item.id]
    if (!was) return []
    const prims = nodePrimitives(was, { doc: base, registry, depth: 0 })
    return [{ ...item, node: was, prims, bounds: boundsOf(prims) }]
  })
}

/** How near the end crossed out the pointer is to be on it, in pixels. */
const ON_END = 12

/** Why two ends cannot be joined, said beside the end crossed out. */
function refusal(why: FilletRefusal): string {
  switch (why.refused) {
    case 'kinds':
      return t('A wall is filleted with a wall, and a line with a line')
    case 'inline':
      return t('In line with each other: no corner to make')
    case 'away':
      return t('These ends face away from each other')
    case 'tight':
      return t('Too close together to turn between them')
    case 'beyond':
      return t('This end points away from where they would meet')
    case 'short':
      return t('Too short to meet there')
  }
}

/**
 * What a fillet with `g`'s first line or wall would do with the one under the pointer, by the end
 * of each it joins (the first's picked, the second's nearer the pointer), or why it cannot: two
 * that meet make a corner, rounded with the radius typed or, when that is more than they can hold,
 * the largest that fits (a radius typed in metres is soon too large); two side by side a half circle.
 */
function filletAim(c: Canvas, g: GestureOf<'fillet'>, world: Vec2) {
  const which = (node: Node) => canFillet(node) && node.id !== g.first.id
  const { base, doc, view } = get()
  const hit = hitTest(asDrawn(c, g.shown?.ids ?? []).filter((item) => which(item.node)), world, 6 / view.zoom)
  const found = hit && (base ?? doc).nodes[hit.id]
  const second = found && which(found) ? (found as Filleted) : null
  if (!second) return null
  const end = nearerEnd(second, world)
  const join = filletEnds(g.first, g.end, second, end, radiusFor, newId())
  if ('refused' in join) {
    // The ends to cross out: those pointing away from the corner, else the second's.
    const blocked = join.refused === 'beyond' ? join.ends.map((which) => (which === 'first' ? g.first[g.end] : second[end])) : [second[end]]
    return { second, end, join: null, blocked, why: refusal(join) }
  }
  if (!join.turn) reach = join.limit
  return { second, end, join, blocked: [], why: '' }
}

/** Whether the pointer is on what the corner previewed shows: what it lengthened, or the arc it made. */
function onShown(c: Canvas, g: GestureOf<'fillet'>, world: Vec2): boolean {
  if (!g.shown || !get().base) return false
  const ids = g.shown.ids
  const tolerance = 6 / get().view.zoom
  const hit = hitTest(c.scene.filter((item) => ids.includes(item.id)), world, tolerance)
  if (!hit) return false
  // On the first line or wall, only where the corner lengthened it: on the rest, it is the first again.
  return hit.id !== g.first.id || hitTest(asDrawn(c, ids).filter((item) => item.id === g.first.id), world, tolerance) === null
}

/** With nothing in progress: the line or wall a click would take, by the end nearer the pointer, or why what is under the pointer cannot be. */
export function filletHover(c: Canvas, world: Vec2, out: Shown): void {
  const line = under(c, world, canFillet) as Filleted | null
  if (line) {
    out.lit = line.id
    out.ends = [line[nearerEnd(line, world)]]
  }
  else {
    const why = under(c, world, (node) => node.type === 'polyline') ? t('A polyline is filleted once taken apart into lines (Object › Explode into lines)') : under(c, world, () => true) ? t('Only straight lines and walls can be filleted') : ''
    if (why) {
      out.status = why
      out.note = { at: world, text: why }
    }
  }
}

export const filletMove: Move<'fillet'> = (c, g, _e, _at, world, out) => {
  const aim = filletAim(c, g, world)
  // Off the second line or wall but still on the corner shown (the part it lengthened, the arc), the
  // corner stays, and so does what the status says of it.
  if (!aim && onShown(c, g, world)) {
    out.ends = g.shown!.ends
    return void (out.previewed = false)
  }
  const picked = g.first[g.end]
  const near = (ends: Vec2[]) => ends.find((end) => dist(world, end) * get().view.zoom < ON_END)
  // On an end crossed out, off the second line or wall (the first's own end, picked wrong): it stays, saying why.
  const kept = !aim && g.refused ? near(g.refused.blocked) : undefined
  if (kept && g.refused) {
    out.ends = g.refused.blocked.includes(picked) ? [] : [picked]
    out.blocked = g.refused.blocked
    out.status = g.refused.why
    out.note = { at: kept, text: g.refused.why }
    return
  }
  // Forgotten once another line or wall is pointed at, not on the way to the first's end.
  if (aim) g.refused = undefined
  out.lit = aim?.second.id ?? g.first.id
  if (!aim?.join) {
    cancel()
    g.shown = undefined
    out.ends = aim?.blocked.includes(picked) ? [] : [picked]
    if (aim) {
      // The ends it cannot join, crossed out: why is in the status bar, and beside an end when the pointer is on it.
      out.blocked = aim.blocked
      out.status = aim.why
      g.refused = { blocked: aim.blocked, why: aim.why }
      const on = near(aim.blocked)
      if (on) out.note = { at: on, text: aim.why }
    }
    return
  }
  const { join } = aim
  out.previewed = preview(join.ops)
  g.shown = out.previewed ? { ops: join.ops, ids: touched(join.ops), ends: join.ends } : undefined
  out.ends = g.shown?.ends ?? [picked]
  // The largest radius that fits is offered in the radius field, faint, until one is typed.
  if (!join.turn) out.live = { a: inPercent() ? 100 : join.limit, b: 0 }
  if (join.turn === 'half') out.status = t('Joined by a half circle of radius {value}, the only one that joins them', { value: formatLength(join.radius) })
  else if (join.turn === 'ends') out.status = t('Rounded at their ends, radius {value}: nearly parallel, they would meet {distance} away', { value: formatLength(join.radius), distance: formatLength(join.distance ?? 0) })
  else if (typed() === 0) out.status = t('A sharp corner. The largest radius that fits here is {value}', { value: formatLength(join.limit) })
  else if (inPercent()) out.status = t('Radius {value}: {percent}% of the largest that fits here', { value: formatLength(join.radius), percent: formatNumber(Math.min(typed(), 100)) })
  else if (join.radius < typed()) out.status = t('Radius {value} at most here: the corner is rounded with that', { value: formatLength(join.radius) })
  else out.status = t('Radius {value}', { value: formatLength(typed()) })
}

export const filletDown: Press = (c, _e, _at, world) => {
  const g = c.gesture
  if (g.kind !== 'fillet') {
    const first = under(c, world, canFillet) as Filleted | null
    if (first) c.gesture = { kind: 'fillet', first, end: nearerEnd(first, world) }
    return
  }
  const aim = filletAim(c, g, world)
  // A click on the corner shown makes it, wherever on it; one on nothing, or on a line or wall that
  // cannot meet the first, leaves the first taken.
  const ops = aim?.join?.ops ?? (onShown(c, g, world) ? g.shown!.ops : null)
  if (!ops) return
  if (preview(ops)) commit()
  else cancel()
  c.gesture = { kind: 'idle' }
  c.setOverlay({})
}
