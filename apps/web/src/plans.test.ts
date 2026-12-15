import { applyOps, createDocument } from '@opencalque/core'
import { describe, expect, it } from 'vitest'
import { SHOWN_2D, SHOWN_3D } from './categories'
import { faintLevels, fadesSet, fadesWith, levelsIn3d, LOOK, lookOf, sharedFade, sharedSeenThrough } from './plans'

/*
 * The levels drawn faint under the plan of the level shown: each with how opaque it is, counted from
 * the level shown, so that the rule follows it from level to level.
 */
const building = applyOps(
  createDocument('House'),
  ['l0', 'l1', 'l2', 'l3'].map((id) => ({ op: 'add_node', node: { type: 'level', id, parent: 'page_1', name: id, height: 2700 } as never })),
)

describe('the levels drawn faint', () => {
  it('are by default the level just under the one shown, and none under the lowest', () => {
    expect(faintLevels(building, 'l2', LOOK)).toEqual([{ id: 'l1', fade: 0.3, shows: SHOWN_2D }])
    expect(faintLevels(building, 'l0', LOOK)).toEqual([])
  })

  it('follow the level shown, the lowest first, each as faint as it is set, those set to 0 left out', () => {
    const look = { below: [0.5, 0, 0.2], above: [0.4], faintShows: null }
    expect(faintLevels(building, 'l3', look)).toEqual([
      { id: 'l0', fade: 0.2, shows: SHOWN_2D },
      { id: 'l2', fade: 0.5, shows: SHOWN_2D },
    ])
    expect(faintLevels(building, 'l1', look)).toEqual([
      { id: 'l0', fade: 0.5, shows: SHOWN_2D },
      { id: 'l2', fade: 0.4, shows: SHOWN_2D },
    ])
  })

  it('all draw the same elements, as set; none is drawn when that is nothing', () => {
    const look = { below: [0.5, 0.3], above: [0.4], faintShows: ['structure'] as const }
    expect(faintLevels(building, 'l2', look)).toEqual([
      { id: 'l0', fade: 0.3, shows: ['structure'] },
      { id: 'l1', fade: 0.5, shows: ['structure'] },
      { id: 'l3', fade: 0.4, shows: ['structure'] },
    ])
    expect(faintLevels(building, 'l2', { ...look, faintShows: [] })).toEqual([])
  })

  it('read what they draw from the page, keeping only the categories known', () => {
    const page = (faint: unknown) => ({ ...building, nodes: { ...building.nodes, page_1: { ...building.nodes.page_1, faint } as never } })
    expect(lookOf(page({ shows: ['walls', 'openings', 'structure'] }), {}, 'page_1').faintShows).toEqual(['structure', 'openings'])
    expect(lookOf(page({ shows: 3 }), {}, 'page_1').faintShows).toBeNull()
  })

  it('share one opacity, that of the first shown, set on all of them at once', () => {
    expect(sharedFade([0, 0.5], [0.2], 2, 1)).toBe(0.5)
    expect(sharedFade([], [], 2, 1)).toBe(0.3)
    // Only as far as the building goes.
    expect(sharedFade([0, 0, 0.8], [], 2, 0)).toBe(0.3)
    expect(fadesSet([0.5, 0, 0.2], (fade) => fade > 0, 0.6)).toEqual([0.6, 0, 0.6])
  })

  it('are set one at a time, with nothing left over at the end of the list', () => {
    expect(fadesWith([0.3], 2, 0.6)).toEqual([0.3, 0, 0.6])
    expect(fadesWith([0.3, 0, 0.6], 2, 0)).toEqual([0.3])
    expect(fadesWith([0.3], 0, 0)).toEqual([])
  })

  it('are read from the page, whatever a file holds there', () => {
    const page = (faint: unknown) => ({ ...building, nodes: { ...building.nodes, page_1: { ...building.nodes.page_1, faint } as never } })
    expect(lookOf(page({ below: [2, -1, 'x'], above: [0.5] }), {}, 'page_1')).toMatchObject({ below: [1, 0, 0], above: [0.5] })
    expect(lookOf(page({ below: true }), {}, 'page_1')).toMatchObject({ below: LOOK.below, above: [] })
  })
})

describe('the levels the 3D shows', () => {
  const page = (view3d: unknown) => ({ ...building, nodes: { ...building.nodes, page_1: { ...building.nodes.page_1, view3d } as never } })

  it('are by default the level shown and every level under it, solid, open above', () => {
    const look = lookOf(building, {}, 'page_1')
    expect(look).toMatchObject({ closed: false, below3d: [1, 1, 1], above3d: [] })
    expect(levelsIn3d(building, 'l2', look)).toEqual([
      { id: 'l0', fade: 1, shows: SHOWN_3D },
      { id: 'l1', fade: 1, shows: SHOWN_3D },
      { id: 'l2', fade: 1, shows: SHOWN_3D },
      { id: 'l3', fade: 0, shows: SHOWN_3D },
    ])
  })

  it('follow the level shown, each as opaque as it is set, the level shown solid', () => {
    const look = lookOf(page({ below: [0.5], above: [0.25, 1], closed: true }), {}, 'page_1')
    expect(look.closed).toBe(true)
    expect(levelsIn3d(building, 'l1', look).map((one) => one.fade)).toEqual([0.5, 1, 0.25, 1])
    expect(levelsIn3d(building, 'l0', look).map((one) => one.fade)).toEqual([1, 0.25, 1, 0])
    // None: the level shown alone.
    expect(levelsIn3d(building, 'l2', lookOf(page({ below: [] }), {}, 'page_1')).map((one) => one.fade)).toEqual([0, 0, 1, 0])
  })

  it('are a page without levels alone', () => {
    const flat = createDocument('Flat')
    expect(levelsIn3d(flat, 'page_1', lookOf(flat, {}, 'page_1'))).toEqual([{ id: 'page_1', fade: 1, shows: SHOWN_3D }])
  })

  it('show of the level shown its own list and of the others theirs, as the level shown where they say nothing', () => {
    // Set apart: the level shown with its furniture, the others their walls alone, closed, their plans laid.
    const apart = lookOf(page({ shows: ['structure', 'objects'], others: { shows: ['structure'], closed: true, plans: true } }), {}, 'page_1')
    expect(levelsIn3d(building, 'l2', apart).map((one) => one.shows)).toEqual([['structure'], ['structure'], ['structure', 'objects'], ['structure']])
    expect([apart.closed, apart.plans, apart.others3d.closed, apart.others3d.plans]).toEqual([false, false, true, true])
    // A drawing saved before they were set apart: the others as the level shown.
    const before = lookOf(page({ shows: ['structure', 'floors'], closed: true, plans: true }), {}, 'page_1')
    expect(levelsIn3d(building, 'l2', before).map((one) => one.shows)).toEqual([['structure', 'floors'], ['structure', 'floors'], ['structure', 'floors'], ['structure', 'floors']])
    expect(before.others3d).toEqual({ shows: ['structure', 'floors'], closed: true, plans: true })
    expect(levelsIn3d(building, 'l2', lookOf(page({}), {}, 'page_1')).map((one) => one.shows)).toEqual([SHOWN_3D, SHOWN_3D, SHOWN_3D, SHOWN_3D])
  })

  it('see through those between 0 and 1, all as much as the first', () => {
    expect(sharedSeenThrough([1, 0.4], [0.7], 2, 1)).toBe(0.4)
    expect(sharedSeenThrough([1, 1], [], 2, 0)).toBe(0.5)
    expect(fadesSet([1, 0.4, 0], (fade) => fade > 0 && fade < 1, 0.2)).toEqual([1, 0.2, 0])
  })
})
