import { isPlan, levelsOn, planOfPage, type Document } from '@opencalque/core'
import { categoriesFrom, SHOWN_2D, SHOWN_3D, type Category } from './categories'
import type { Look } from './store'

/*
 * Which plan the editor shows (the store's `page`): a page, or a level of one, gone to as a page is.
 * A page that has levels holds only them and is never shown itself: going to it goes to its lowest
 * level (the owner's choice, after the page was shown as its building in 3D, a second kind of 3D
 * beside the 3D views, which now do all it did).
 */

/** Whether the editor can show `id` as its plan: a page or a level. */
export const showable = (doc: Document, id: string): boolean => isPlan(doc.nodes[id])

/** The plan shown for `id`: a page that has levels, its lowest level; anything else, itself. */
export const planFor = (doc: Document, id: string): string => (doc.nodes[id]?.type === 'page' ? planOfPage(doc, id) : id)

/** How opaque a level is drawn faint when first drawn so: as what is around a group being edited. */
export const FAINT = 0.3

/**
 * How a page's levels are shown when nothing says otherwise: in 3D, the level shown and those under
 * it, solid, open above (`below3d` is then every level under it: `solidBelow`); the level under it faint.
 */
export const LOOK: Look = { closed: false, spread: 0, plans: false, below: [FAINT], above: [], below3d: [], above3d: [], faintShows: null, shows3d: null, others3d: { shows: null, closed: false, plans: false } }

/** The levels under the one shown that the 3D of the page `pageId` shows when nothing says otherwise: all of them, solid, as many as can be under one. */
export function solidBelow(doc: Document, pageId: string): number[] {
  return doc.nodes[pageId]?.type === 'page' ? Array<number>(Math.max(0, levelsOn(doc, pageId).length - 1)).fill(1) : []
}

/** How opaque each level on one side is drawn, as read from a file or set: numbers from 0 to 1, no more than a building has. */
const fades = (value: unknown, byDefault: readonly number[]): readonly number[] =>
  Array.isArray(value) ? value.slice(0, 200).map((one) => (typeof one === 'number' && Number.isFinite(one) ? Math.min(1, Math.max(0, one)) : 0)) : byDefault

/**
 * How the levels of the page `pageId` are shown (`Look`): as changed while the drawing is open
 * (`looks`), else as saved on the page, else `LOOK`.
 */
export function lookOf(doc: Document, looks: Readonly<Record<string, Partial<Look>>>, pageId: string | undefined): Look {
  const page = pageId ? doc.nodes[pageId] : undefined
  if (page?.type !== 'page') return LOOK
  const saved = page.view3d ?? {}
  const faint = page.faint ?? {}
  const own = looks[page.id] ?? {}
  // The other levels as saved, each as the level shown where it says nothing (a drawing saved before they were set apart).
  const others = saved.others ?? {}
  const savedShows = categoriesFrom(saved.shows)
  return {
    closed: own.closed ?? saved.closed ?? LOOK.closed,
    spread: own.spread ?? saved.spread ?? LOOK.spread,
    plans: own.plans ?? saved.plans ?? LOOK.plans,
    below: fades(own.below ?? faint.below, LOOK.below),
    above: fades(own.above ?? faint.above, LOOK.above),
    below3d: fades(own.below3d ?? saved.below, solidBelow(doc, page.id)),
    above3d: fades(own.above3d ?? saved.above, LOOK.above3d),
    faintShows: own.faintShows !== undefined ? own.faintShows : categoriesFrom(faint.shows),
    shows3d: own.shows3d !== undefined ? own.shows3d : savedShows,
    others3d: own.others3d ?? {
      shows: others.shows !== undefined ? categoriesFrom(others.shows) : savedShows,
      closed: others.closed ?? saved.closed ?? LOOK.closed,
      plans: others.plans ?? saved.plans ?? LOOK.plans,
    },
  }
}

/**
 * How opaque the 3D of the plan `shown` shows each level of its page, lowest first, as `look`
 * says (`below3d`, `above3d`): the level shown solid, 0 for a level it leaves out; and what it shows
 * of each (`shows`): of the level shown, its own list (`shows3d`); of the others, one list for all of
 * them (`others3d`; the owner's choice, against a list for each level, then against one list for
 * the whole building, which read as the other levels' as it does on the plan). A page without
 * levels, itself alone, as a level shown.
 */
export function levelsIn3d(doc: Document, shown: string, look: Pick<Look, 'below3d' | 'above3d' | 'shows3d' | 'others3d'>): { id: string; fade: number; shows: readonly Category[] }[] {
  const level = doc.nodes[shown]
  const own = look.shows3d ?? SHOWN_3D
  const others = look.others3d.shows ?? SHOWN_3D
  if (level?.type !== 'level' || level.parent === null) return [{ id: shown, fade: 1, shows: own }]
  const levels = levelsOn(doc, level.parent)
  const at = levels.findIndex((one) => one.id === shown)
  return levels.map((one, i) => ({
    id: one.id,
    fade: i < at ? (look.below3d[at - 1 - i] ?? 0) : i > at ? (look.above3d[i - at - 1] ?? 0) : 1,
    shows: i === at ? own : others,
  }))
}

/**
 * The levels drawn faint under the plan of the level `shown` (`surroundings`), lowest first, each
 * with how opaque it is drawn (`fade`) and what it draws (`shows`, the same for all: `faintShows`;
 * none is drawn when that is nothing), as `look` says, counted from the level shown: they follow it
 * (the owner's choice, against a list kept with each level). None for a plan that is not a level.
 */
export function faintLevels(doc: Document, shown: string, look: Pick<Look, 'below' | 'above' | 'faintShows'>): FaintLevel[] {
  const level = doc.nodes[shown]
  if (level?.type !== 'level' || level.parent === null) return []
  const levels = levelsOn(doc, level.parent)
  const at = levels.findIndex((one) => one.id === shown)
  return levels.flatMap((one, i) => {
    const fade = i < at ? (look.below[at - 1 - i] ?? 0) : i > at ? (look.above[i - at - 1] ?? 0) : 0
    const shows = look.faintShows ?? SHOWN_2D
    return fade > 0 && shows.length > 0 ? [{ id: one.id, fade, shows }] : []
  })
}

/** A level drawn faint under a plan: how opaque, and what of what it holds (`categories.ts`). */
export interface FaintLevel {
  id: string
  fade: number
  shows: readonly Category[]
}

/**
 * The opacity the levels drawn faint share (the owner's choice: one for all, each level only shown
 * or not): that of the first shown among the `count` nearest on each side, else `FAINT`. Kept in
 * the list of each level as before, so that a drawing saved with several keeps them until it is set.
 */
export function sharedFade(below: readonly number[], above: readonly number[], under: number, over: number): number {
  return [...below.slice(0, under), ...above.slice(0, over)].find((fade) => fade > 0) ?? FAINT
}

/** How opaque a level seen through in 3D is when nothing says otherwise. */
export const SEEN_THROUGH = 0.5

/** The opacity the levels the 3D sees through share: that of the first, else `SEEN_THROUGH`. */
export function sharedSeenThrough(below: readonly number[], above: readonly number[], under: number, over: number): number {
  return [...below.slice(0, under), ...above.slice(0, over)].find((fade) => fade > 0 && fade < 1) ?? SEEN_THROUGH
}

/** `fades` with every one that `which` picks set to `fade`, the others as they are. */
export const fadesSet = (fades: readonly number[], which: (fade: number) => boolean, fade: number): number[] => fades.map((one) => (which(one) ? fade : one))

/** `fades` set at `index` to `fade`, with no zeros left at its end: what is not said is not drawn. */
export function fadesWith(fades: readonly number[], index: number, fade: number): number[] {
  const out = [...fades]
  while (out.length <= index) out.push(0)
  out[index] = fade
  while (out.length > 0 && out[out.length - 1] === 0) out.pop()
  return out
}
