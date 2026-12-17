import { duplicateLevelOps, intoLevelsOps, levelCeiling, levelsOn, levelToPageOps, newLevelOps, pageOf, pagesOf } from '@opencalque/core'
import { t } from '../i18n'
import { showPage } from '../navigation'
import { renameNext } from '../renaming'
import { apply, select, useStore } from '../store'

const get = useStore.getState

/*
 * Levels: the storeys of a building on one page, gone to from the Pages panel as pages are. The
 * first made on a page takes what it holds as its lowest (Level 0); the page is then a folder of
 * its levels, and is seen in 3D from the 2D / 3D switch (`stage3d.ts`).
 */

/** The page the plan shown is on, or of `id`. */
const pageFor = (id?: string): string | undefined => pageOf(get().doc, id ?? get().page)?.id

/**
 * Adds a level over `on` (a level: those above it move up; or a page: over its highest level), as
 * high as the one under it, and goes to it. The walls of the level under it are copied onto it,
 * unless not `walls`: a floor over another mostly keeps its walls, and those it does not are quicker
 * deleted than drawn again (the owner's choice).
 */
export function addLevel(on?: string, walls = true): void {
  const { doc } = get()
  const page = pageFor(on)
  if (!page || doc.nodes[page]?.type !== 'page') return
  const from = on && doc.nodes[on]?.type === 'level' ? on : (levelsOn(doc, page).at(-1)?.id ?? page)
  const { ops, id } = newLevelOps(doc, from, levelLabel, walls)
  if (!apply(ops)) return
  showPage(id)
  // Its name ready to type in the Pages panel, as a page's is.
  renameNext(id)
}

/** A level's name by its storey: Level 2 over Level 1, Level -1 under Level 0 (`newLevelOps` numbers it from those around it). */
const levelLabel = (n: number): string => t('Level {n}', { n })

/**
 * Changes one of the three heights of a level, in mm, one step of undo, the other two kept: the slab
 * it stands on (`slab`; 0 takes it out), the height of its ceiling, or the void between its ceiling
 * and the slab of the level above. The levels over it move with it.
 */
export function setLevelHeights(id: string, change: { slab?: number; ceiling?: number; void?: number }): void {
  const { doc } = get()
  const level = doc.nodes[id]
  if (level?.type !== 'level') return
  const ok = (value: number | undefined, least: number) => value !== undefined && Number.isFinite(value) && value >= least
  const ceiling = levelCeiling(level)
  const gap = level.height - ceiling
  const patch: Record<string, number | null> = {}
  if (ok(change.slab, 0)) patch.slab = Math.round(change.slab!) > 0 ? change.slab! : null
  // The height up to the slab and the ceiling under it: a ceiling as high as the level is not written.
  const heights = (under: number, room: number) => {
    patch.height = under
    patch.ceiling = room < under ? room : null
  }
  if (ok(change.ceiling, 1)) heights(change.ceiling! + gap, change.ceiling!)
  if (ok(change.void, 0)) heights(ceiling + change.void!, ceiling)
  if (Object.keys(patch).length > 0) apply([{ op: 'update_node', id, patch }])
}

/**
 * Goes to the heights of a level, to change one (from the Auto of what follows it): nothing
 * selected, so that Properties has the level, which is shown, and its field `which` taken, its
 * number chosen to type over.
 */
export function editLevelHeight(id: string, which: 'slab' | 'ceiling'): void {
  if (get().doc.nodes[id]?.type !== 'level') return
  select([])
  if (get().page !== id) showPage(id)
  // Once Properties has the level instead of what was selected.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const input = document.querySelector<HTMLInputElement>(`input[name="level-${which}"]`)
      input?.focus()
      input?.select()
    }),
  )
}

/**
 * Adds a level under the lowest of the page shown (or of `on`), as high as it and with its walls, and
 * goes to it: a basement, or the crawl space under a raised floor. There is no ground apart from the
 * levels (the owner's choice), so this is how a building goes down. Named one under the lowest: Level
 * -1 under Level 0.
 */
export function addLevelUnder(on?: string): void {
  const { doc } = get()
  const page = pageFor(on)
  if (!page || doc.nodes[page]?.type !== 'page') return
  const { ops, id } = newLevelOps(doc, page, levelLabel, true, true)
  if (!apply(ops)) return
  showPage(id)
  // Its name ready to type in the Pages panel, as a page's is.
  renameNext(id)
}

/**
 * Adds a level just under `id`, and goes to it: between it and the one under it, standing on that one
 * with its walls (`addLevel`), or, under the lowest, a basement (`addLevelUnder`).
 */
export function addLevelBelow(id: string): void {
  const { doc } = get()
  const level = doc.nodes[id]
  if (level?.type !== 'level' || level.parent === null) return
  const levels = levelsOn(doc, level.parent)
  const under = levels[levels.findIndex((one) => one.id === id) - 1]
  if (under) addLevel(under.id)
  else addLevelUnder(level.parent)
}

/** Copies a level with what it holds just over it, and goes to the copy. */
export function duplicateLevel(id: string): void {
  const { doc } = get()
  const level = doc.nodes[id]
  if (level?.type !== 'level') return
  const copy = duplicateLevelOps(doc, id, t('{name} (copy)', { name: level.name ?? '' }))
  if (apply(copy.ops)) showPage(copy.id)
}

/**
 * Puts `id`, dragged in the Pages panel, among the levels of the page `building`, `at` (0 under the
 * lowest): a page becomes a level of it there, an intermediate floor, or brings its own levels; a
 * level moves there. What was shown, if it was that page, is shown where it went.
 */
export function dropAmongLevels(id: string, building: string, at: number): void {
  const { doc, page } = get()
  const { ops, ids } = intoLevelsOps(doc, id, building, at)
  if (ops.length === 0 || !apply(ops)) return
  if (page === id && ids[0]) showPage(ids[0])
}

/** Takes the level `id`, dragged in the Pages panel, out of its building as a page of its own, `at` among the pages (0 the first). */
export function dropAmongPages(id: string, at: number): void {
  const { doc, page } = get()
  if (doc.nodes[id]?.type !== 'level') return
  const made = levelToPageOps(doc, id, at, t('Page {n}', { n: pagesOf(doc).length + 1 }))
  if (apply(made.ops) && page === id) showPage(made.id)
}

/** Goes to the level above the one shown (`by` 1) or below it (-1), on its page. */
export function stepLevel(by: 1 | -1): void {
  const { doc, page } = get()
  const level = doc.nodes[page]
  if (level?.type !== 'level' || level.parent === null) return
  const levels = levelsOn(doc, level.parent)
  const next = levels[levels.findIndex((one) => one.id === level.id) + by]
  if (next) showPage(next.id)
}
