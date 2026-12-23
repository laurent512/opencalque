import { numbersOps, type Document } from '@opencalque/core'
import { create } from 'zustand'
import type { StoredFile } from './platform'
import { isDirty, loadDocument, restate, sessionNow, showSession, useStore, type Session } from './store'
import { readNumbers } from './units'

/**
 * The drawings open in the window, one to a tab (#132): the one shown lives in the store, as it
 * always has; the others are kept aside whole, their history with them, until shown again. What is
 * the person's (preferences, how the tools draw, the panels) is one for every tab.
 */
interface Tabs {
  /** Every tab, in the order of the strip. */
  order: string[]
  /** The tab shown. */
  active: string
  /** The drawings of the tabs not shown, by tab. */
  parked: Readonly<Record<string, Session>>
}

export const useTabs = create<Tabs>(() => ({ order: ['tab-1'], active: 'tab-1', parked: {} }))

let made = 1

/** How numbers were read when each drawing was put aside: one shown again after the unit changed writes them anew (`followNumbers`). */
const readWith = new WeakMap<Session, string>()
const numbersNow = () => JSON.stringify(readNumbers())

function park(): Session {
  const kept = sessionNow()
  readWith.set(kept, numbersNow())
  return kept
}

function show(kept: Session): void {
  showSession(kept)
  if (readWith.get(kept) !== numbersNow()) restate((doc) => numbersOps(doc, readNumbers()))
}

/**
 * Whether the drawing shown is one nothing was done to yet, a new one with nothing in it and no
 * file: a drawing opened then takes its tab rather than a tab of its own.
 */
function untouched(): boolean {
  const s = useStore.getState()
  return !s.file && s.past.length === 0 && !isDirty(s) && Object.values(s.doc.nodes).every((node) => node.type === 'page')
}

/**
 * Opens a drawing in a tab of its own, after the others, or in the tab shown when that holds an
 * untouched drawing (`untouched`) and `own` does not ask for a tab all the same (a new drawing asked
 * for with + or File › New drawing: the owner's choice).
 */
export function openInTab(doc: Document, file: StoredFile | null, own = false): void {
  if (own || !untouched()) {
    const { order, active, parked } = useTabs.getState()
    const id = `tab-${++made}`
    useTabs.setState({ order: [...order, id], active: id, parked: { ...parked, [active]: park() } })
  }
  loadDocument(doc, file)
}

/** Shows the drawing of another tab, as it was left. */
export function switchTab(id: string): void {
  const { active, parked } = useTabs.getState()
  const next = parked[id]
  if (id === active || !next) return
  const { [id]: _, ...others } = parked
  const now = park()
  useTabs.setState({ active: id, parked: { ...others, [active]: now } })
  show(next)
}

/** Shows the tab `step` places along the strip from the one shown, round from the last to the first. */
export function stepTab(step: number): void {
  const { order, active } = useTabs.getState()
  if (order.length < 2) return
  switchTab(order[(order.indexOf(active) + step + order.length) % order.length])
}

/**
 * Takes the tab shown away, with its drawing, whatever is unsaved in it (asked about before, by
 * `closeTab`), and shows the one after it, or before it when it was the last; the last tab of all
 * is given `blank` instead.
 */
export function dropShownTab(blank: () => Document): void {
  const { order, active, parked } = useTabs.getState()
  if (order.length === 1) return loadDocument(blank(), null)
  const at = order.indexOf(active)
  const next = order[at + 1] ?? order[at - 1]
  const { [next]: shown, ...others } = parked
  useTabs.setState({ order: order.filter((id) => id !== active), active: next, parked: others })
  show(shown)
}

/** Takes a tab not shown away, with its drawing. */
export function dropParkedTab(id: string): void {
  const { order, parked } = useTabs.getState()
  if (!parked[id]) return
  const { [id]: _, ...others } = parked
  useTabs.setState({ order: order.filter((other) => other !== id), parked: others })
}

/** Marks the drawing of a tab not shown as saved as `doc`, when it still is `doc` (saved automatically, `autosave.ts`). */
export function savedAside(id: string, doc: Document): void {
  const { parked } = useTabs.getState()
  const kept = parked[id]
  if (kept?.doc !== doc) return
  const now = { ...kept, saved: doc }
  readWith.set(now, readWith.get(kept) ?? numbersNow())
  useTabs.setState({ parked: { ...parked, [id]: now } })
}

