import { levelModifier, levelsModifier, levelsOn, levelsShown, lookedAt, overhead, pageOf, wellWall, type Camera, type Document, type Modifier, type Solid } from '@opencalque/core'
import { CATEGORIES_3D, categoriesFrom, categoryOf, SHOWN_3D, type Category } from '../categories'
import { registry } from '../extensions'
import { levelsIn3d } from '../plans'
import type { Look } from '../store'

/*
 * What a 3D shows of each level, as its viewpoint's two Visibility modifiers say (`levelsShown`), the
 * level it stands on and the others: a 3D
 * view on the plan, the picture it keeps, and the page's 3D, whose viewpoint is made from how the
 * page is seen (`stageCamera`) and says it the same way. One reading for all of them, so that a view
 * kept from the 3D shows what the 3D showed.
 */

/** A level as a 3D shows it. */
export interface Storey3D {
  id: string
  name: string
  /** How opaque: 0 not shown, 1 solid, between seen through. */
  fade: number
  /** What it shows of what it holds, by category. */
  shows: readonly Category[]
  /** Whether it raises its walls and objects: shown, and something of it. */
  model: boolean
  /** Whether it lays its plan flat on its floor: solid (a plan seen through a floor seen through read as neither). */
  plan: boolean
  /** Whether its ceilings and roofs close it; else it is open above, to see into its rooms. */
  closed: boolean
  /** The level the view stands on (the page's 3D: the level shown). */
  current: boolean
}

/**
 * The plans `camera` shows, lowest first: the levels of the page it looks at, or that plan alone, as
 * the level it stands on; that one as its Visibility of the current level says, the others as its
 * Visibility of other levels says (always solid, the one it stands on: it names only the others).
 */
export function storeysIn3d(doc: Document, camera: Camera): Storey3D[] {
  const shown = levelsShown(camera)
  const looked = lookedAt(doc, camera)
  const root = looked ? doc.nodes[looked] : undefined
  if (!looked || !root) return []
  const page = pageOf(doc, looked)
  const levels = page?.type === 'page' ? levelsOn(doc, page.id) : []
  const list = levels.length > 0 ? levels : [root]
  return list.map((level) => {
    const current = level.id === looked || levels.length === 0
    const set = current ? shown.own : shown.others
    // The others only once named: a level added to the building later is not in a view drawn before.
    const fade = current ? 1 : (shown.fades[level.id] ?? 0)
    const shows = set.shows === null ? SHOWN_3D : (categoriesFrom(set.shows) ?? SHOWN_3D).filter((one) => CATEGORIES_3D.includes(one))
    return { id: level.id, name: level.name ?? '', fade, shows, model: fade > 0 && shows.length > 0, plan: fade === 1 && set.plans, closed: set.ceilings, current }
  })
}

/** What of `storeys` changes what is drawn, as text: the same while what is drawn is. */
export const storeysKey = (storeys: readonly Storey3D[]): string => storeys.map((one) => `${one.id}=${one.fade}:${one.shows.join(',')}:${one.closed ? 1 : 0}`).join(' ')

/**
 * What a 3D leaves out of the solids it raised, plan by plan, as `storeys` say (a level not shown,
 * what it does not show of what it holds, the ceilings and roofs of one open above), and how opaque
 * it draws those of each level seen through. The stairwell built under a stair going down (`wellWall`)
 * stands for a floor below that is not drawn: where the level under it is, it is left out, and the
 * stair comes down into its room.
 */
export function drawnOf(doc: Document, raised: readonly { id: string; solids: Solid[] }[], storeys: readonly Storey3D[]): { hidden: Set<Solid>; fades: Map<Solid, number> } {
  const of = new Map(storeys.map((one) => [one.id, one]))
  const hidden = new Set<Solid>()
  const fades = new Map<Solid, number>()
  storeys.forEach((one, i) => {
    if (!(i > 0 && storeys[i - 1].fade > 0 && storeys[i - 1].model)) return
    for (const solid of raised.find(({ id }) => id === one.id)?.solids ?? []) if (wellWall(doc, solid)) hidden.add(solid)
  })
  for (const storey of raised) {
    const one = of.get(storey.id)
    // The page's own, beside its levels: shown as it is.
    if (!one) continue
    if (!one.model) {
      for (const solid of storey.solids) hidden.add(solid)
      continue
    }
    const all = CATEGORIES_3D.every((category) => one.shows.includes(category))
    for (const solid of storey.solids) {
      if (!one.closed && overhead(doc, solid)) hidden.add(solid)
      else if (!all) {
        const node = doc.nodes[solid.node]
        if (node && !one.shows.includes(categoryOf(node, registry))) hidden.add(solid)
      }
      if (one.fade < 1) fades.set(solid, one.fade)
    }
  }
  return { hidden, fades }
}

/** The plans a 3D lays flat on their floors, by level id (or the page's own). */
export const plansOf = (storeys: readonly Storey3D[]): ReadonlySet<string> => new Set(storeys.filter((one) => one.plan).map((one) => one.id))

/** The categories a 3D shows, as a Visibility modifier writes them: left out when all. */
const listed = (shows: readonly Category[] | null): Category[] | undefined => (shows === null || CATEGORIES_3D.every((one) => shows.includes(one)) ? undefined : [...shows])

/** What of a level a Visibility modifier writes: only what differs from the whole level, closed, no plan laid. */
const lookParams = (shows: readonly Category[] | null, closed: boolean, plans: boolean) => ({ ...(listed(shows) ? { shows: listed(shows) } : {}), ...(closed ? {} : { ceilings: false }), ...(plans ? { plans: true } : {}) })

/**
 * How the page of `level` is seen in 3D (`look`, counted from the level shown), as the two
 * Visibility modifiers of a viewpoint standing on `level` say it, the other levels by id: what a
 * view kept from it keeps. The level it stands on, then, on a page with levels, the others; only
 * what differs from what a view shows when nothing says (the level it stands on alone, whole, closed).
 */
export function lookModifiers(doc: Document, level: string, look: Look): Modifier[] {
  const own: Modifier = { type: levelModifier.type, params: lookParams(look.shows3d, look.closed, look.plans) }
  if (doc.nodes[level]?.type !== 'level') return [own]
  // Each shown named, solid (true) or seen through: one not named is not shown.
  const levels = Object.fromEntries(levelsIn3d(doc, level, look).flatMap(({ id, fade }) => (id === level || fade <= 0 ? [] : [[id, fade >= 1 ? true : fade]])))
  const others = {
    ...(Object.keys(levels).length > 0 ? { levels } : {}),
    ...lookParams(look.others3d.shows, look.others3d.closed, look.others3d.plans),
    ...(look.spread ? { spread: look.spread } : {}),
  }
  return [own, { type: levelsModifier.type, params: others }]
}

/** The levels of its building a 3D view does not show at all, false by id, not to be raised; undefined when it shows them all. */
export function levelsLeftOut(doc: Document, camera: Camera): Record<string, false> | undefined {
  const out = storeysIn3d(doc, camera).flatMap((one) => (one.fade > 0 ? [] : [[one.id, false] as const]))
  return out.length > 0 ? Object.fromEntries(out) : undefined
}
