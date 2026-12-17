import { isGroupLike, planOfPage, rootOf, sendToPlanOps, type Document, type Op } from '@opencalque/core'
import { create } from 'zustand'
import { showPage } from './navigation'
import { select, useStore } from './store'

const get = useStore.getState

/*
 * Things dragged onto another page (ARCHITECTURE §10, "Views", Send to page): a drag on the plan (the canvas, a
 * view's name, a 3D view's frame) that comes over a row of the Pages panel lights it; held there a
 * moment, that page is shown and what is dragged is on it, still under the pointer, to be put down
 * where it is let go; let go on the row itself, it goes there at the same place. Either way it is
 * moved, the same objects (`sendToPlanOps`), in the same step of undo as the drag.
 *
 * Each drag says it started (`startCarry`), hands every pointer position over (`carryOver`), works
 * out what it moves from `carriedBase` and previews `carried(...)` of it, and says it ended
 * (`endCarry`). What it moves is worked out as if the things were on the page they are carried to:
 * the walls they join, the mosaics they go in, are those of that page.
 */

/** How long the pointer rests on a page's row before that page is shown, in milliseconds. */
export const CARRY_DWELL = 600

/** The row of the Pages panel the pointer is over while something is dragged, lit as where it would go: the page's or the level's id, each row its own. */
export const useCarry = create<{ over: string | null }>(() => ({ over: null }))

type Carry = {
  /** What is dragged, top-level nodes of one parent. */
  ids: string[]
  /** The plan they were on when the drag began. */
  from: string
  /** The plan they are on now. */
  plan: string
  timer: ReturnType<typeof setTimeout> | null
  /** Previews the drag again where the pointer is, once the things are on another page. */
  refresh: () => void
  /** Kept for the base it was worked out from. */
  sent: { base: Document; plan: string; ops: Op[]; doc: Document } | null
}

let carry: Carry | null = null

/** The row of the Pages panel under a point of the window: the page or the level it is (`data-carry-row`). */
function rowAt(x: number, y: number): string | null {
  const element = document.elementFromPoint(x, y)
  return element?.closest<HTMLElement>('[data-carry-row]')?.dataset.carryRow ?? null
}

/** The plan a row takes what is dragged to: a level, a page, or the ground floor of a page that has levels. */
const planOf = (row: string): string => planOfPage(get().doc, row)

/**
 * A drag of `ids` begins: from now on it can be carried to another page, if they can be sent there
 * (on a page or a level of one, not inside a component or a view, and not a component's insides).
 */
export function startCarry(ids: string[], refresh: () => void): void {
  endCarry()
  const doc = get().base ?? get().doc
  const first = doc.nodes[ids[0]]
  const from = first ? rootOf(doc, first.parent) : undefined
  if (!first || !from || (from.type !== 'page' && from.type !== 'level')) return
  if (!ids.every((id) => doc.nodes[id]?.parent === first.parent)) return
  const holder = first.parent ? doc.nodes[first.parent] : undefined
  if (holder && holder.type !== 'page' && holder.type !== 'level' && !isGroupLike(holder)) return
  carry = { ids, from: from.id, plan: from.id, timer: null, refresh, sent: null }
}

/** Whether something is being dragged that can be carried to another page. */
export const carrying = (): boolean => carry !== null

/** Whether a drag is carrying things to `plan`, shown for it: the change of page that does not abandon the drag. */
export const carryingTo = (plan: string): boolean => carry?.plan === plan

/** The plan what is dragged is on now, or null when nothing is carried. */
export const carriedTo = (): string | null => (carry && carry.plan !== carry.from ? carry.plan : null)

function sentFrom(base: Document): { ops: Op[]; doc: Document } | null {
  if (!carry || carry.plan === carry.from) return null
  if (carry.sent?.base === base && carry.sent.plan === carry.plan) return carry.sent
  const done = sendToPlanOps(base, carry.ids, carry.plan)
  carry.sent = { base, plan: carry.plan, ops: done.ops, doc: done.doc }
  return carry.sent
}

/** The drawing a drag works out its operations from: the one before it, with what is dragged on the page it is carried to. */
export const carriedBase = (base: Document): Document => sentFrom(base)?.doc ?? base

/** What a drag previews: its operations, after those that carry what it drags to another page. */
export function carried(ops: Op[]): Op[] {
  const s = get()
  const sent = sentFrom(s.base ?? s.doc)
  return sent ? [...sent.ops, ...ops] : ops
}

/** The pointer at a point of the window during the drag: over a page's row, that row is lit, and held there, that page is shown with what is dragged. */
export function carryOver(x: number, y: number): void {
  if (!carry) return
  const row = rowAt(x, y)
  const over = row && planOf(row) !== carry.plan ? row : null
  if (over === useCarry.getState().over) return
  if (carry.timer) clearTimeout(carry.timer)
  carry.timer = over ? setTimeout(() => switchTo(over), CARRY_DWELL) : null
  useCarry.setState({ over })
}

/** Whether the pointer is over a page's row, where letting go sends what is dragged. */
export const overRow = (): string | null => useCarry.getState().over

function switchTo(row: string): void {
  const now = carry
  const plan = planOf(row)
  if (!now || !get().doc.nodes[plan]) return
  now.timer = null
  now.plan = plan
  useCarry.setState({ over: null })
  // Previewed there as the page changes, so that nothing dragged is ever on neither.
  now.refresh()
  showPage(plan, { keepView: true })
  select(now.ids.filter((id) => get().doc.nodes[id]))
}

/**
 * Let go over a page's row: what is dragged goes to that page, at the same place, as the whole of the
 * step (the drag's own moves dropped), and that page is shown with it selected. Returns whether it
 * was, so that the drag commits and does nothing more.
 */
export function dropOnRow(preview: (ops: Op[]) => boolean): boolean {
  const row = overRow()
  if (!carry || !row) return false
  const plan = planOf(row)
  const base = get().base ?? get().doc
  preview(plan === carry.from ? [] : sendToPlanOps(base, carry.ids, plan).ops)
  carry.plan = plan
  showPage(plan, { keepView: true })
  select(carry.ids.filter((id) => get().doc.nodes[id]))
  return true
}

/** The drag is over (let go, or given up: then the page it began on is shown again). */
export function endCarry(givenUp = false): void {
  const now = carry
  carry = null
  if (now?.timer) clearTimeout(now.timer)
  if (useCarry.getState().over) useCarry.setState({ over: null })
  if (givenUp && now && now.plan !== now.from && get().doc.nodes[now.from]) {
    showPage(now.from, { keepView: true })
    useStore.setState({ selection: now.ids.filter((id) => get().doc.nodes[id]) })
  }
}
