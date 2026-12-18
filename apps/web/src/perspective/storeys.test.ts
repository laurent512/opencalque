import { applyOps, createDocument, raisedStoreys, wellWall, type Camera, type Modifier } from '@opencalque/core'
import { describe, expect, it } from 'vitest'
import { loadExtensions, registry } from '../extensions'
import { LOOK } from '../plans'
import { drawnOf, levelsLeftOut, lookModifiers, plansOf, storeysIn3d } from './storeys'

/*
 * What a 3D shows of each level, read from its viewpoint's two Visibility modifiers, of the level it
 * stands on and of the others: a 3D view on the plan as they say, the page's 3D as the page is seen,
 * written the same way, so that a view kept from the 3D shows what the 3D showed.
 */
const building = applyOps(
  createDocument('House'),
  ['l0', 'l1', 'l2'].map((id) => ({ op: 'add_node', node: { type: 'level', id, parent: 'page_1', name: id, height: 2700 } as never })),
)
const view = (modifiers: Modifier[] | null, parent = 'l1'): Camera => ({ id: 'c', type: 'camera', parent, order: 'a0', a: { x: 0, y: 5000 }, b: { x: 0, y: 0 }, ...(modifiers ? { modifiers } : {}) }) as Camera
const how = (camera: Camera) => storeysIn3d(building, camera).map(({ id, fade, shows, model, plan, closed, current }) => ({ id, fade, shows: shows.join(','), model, plan, closed, current }))
const ALL = 'structure,openings,floors,objects'

describe('what a 3D view shows of its building', () => {
  it('is the level it stands on alone, whole, closed, no plan laid, until its Visibility of other levels names others', () => {
    const alone = ['l0', 'l1', 'l2'].map((id) => ({ id, fade: id === 'l1' ? 1 : 0, shows: ALL, model: id === 'l1', plan: false, closed: true, current: id === 'l1' }))
    expect(how(view(null))).toEqual(alone)
    expect(how(view([{ type: 'level', params: {} }, { type: 'levels', params: {} }]))).toEqual(alone)
    // Named, shown: solid (true or 1) or seen through.
    expect(how(view([{ type: 'levels', params: { levels: { l0: true, l2: 0.3 } } }])).map(({ fade }) => fade)).toEqual([1, 1, 0.3])
  })

  it('stays as it was when a level is added to the building after it was drawn', () => {
    const camera = view([{ type: 'levels', params: { levels: { l0: true } } }])
    const before = how(camera)
    const grown = applyOps(building, [{ op: 'add_node', node: { type: 'level', id: 'l3', parent: 'page_1', name: 'l3', height: 2700 } as never }])
    expect(storeysIn3d(grown, camera).map(({ id, fade }) => [id, fade])).toEqual([...before.map(({ id, fade }) => [id, fade]), ['l3', 0]])
  })

  it('is as its modifiers say, each alone: the level it stands on as its own, the others as theirs; a plan laid only on a level shown solid', () => {
    const own: Modifier = { type: 'level', params: { shows: ['structure', 'openings'], plans: true } }
    const others: Modifier = { type: 'levels', params: { levels: { l0: 0.5, l1: false }, ceilings: false, plans: true } }
    expect(how(view([own, others]))).toEqual([
      { id: 'l0', fade: 0.5, shows: ALL, model: true, plan: false, closed: false, current: false },
      // It names only the others: the level it stands on stays solid.
      { id: 'l1', fade: 1, shows: 'structure,openings', model: true, plan: true, closed: true, current: true },
      { id: 'l2', fade: 0, shows: ALL, model: false, plan: false, closed: false, current: false },
    ])
    expect([...plansOf(storeysIn3d(building, view([own, others])))]).toEqual(['l1'])
    expect(levelsLeftOut(building, view([own, others]))).toEqual({ l2: false })
    // The other levels' switched off, the level it stands on is alone again, and keeps its own.
    expect(how(view([own, { ...others, enabled: false }])).map(({ fade, plan }) => ({ fade, plan }))).toEqual([
      { fade: 0, plan: false },
      { fade: 1, plan: true },
      { fade: 0, plan: false },
    ])
  })

  it('of the page’s 3D, is how the page is seen, counted from the level shown, written by level id: what a view kept from it keeps', () => {
    const look = { ...LOOK, below3d: [0.4], above3d: [1], closed: true, shows3d: ['structure' as const], others3d: { shows: null, closed: false, plans: true }, spread: 2000 }
    const kept = lookModifiers(building, 'l1', look)
    expect(kept).toEqual([
      { type: 'level', params: { shows: ['structure'] } },
      { type: 'levels', params: { levels: { l0: 0.4, l2: true }, ceilings: false, plans: true, spread: 2000 } },
    ])
    expect(how(view(kept))).toEqual([
      { id: 'l0', fade: 0.4, shows: ALL, model: true, plan: false, closed: false, current: false },
      { id: 'l1', fade: 1, shows: 'structure', model: true, plan: false, closed: true, current: true },
      { id: 'l2', fade: 1, shows: ALL, model: true, plan: true, closed: false, current: false },
    ])
    // Nothing else shown: no level named, open above.
    expect(lookModifiers(building, 'l1', LOOK)).toEqual([
      { type: 'level', params: { ceilings: false } },
      { type: 'levels', params: { ceilings: false } },
    ])
    // A plan that is not a level: the level it stands on alone.
    expect(lookModifiers(createDocument('Plan'), 'page_1', LOOK)).toEqual([{ type: 'level', params: { ceilings: false } }])
  })
})

describe('the stairwell built under a stair going down', () => {
  loadExtensions()
  const doc = applyOps(building, [{ op: 'add_node', node: { type: 'parametric', id: 'down', parent: 'l1', kind: 'arch.stair', props: { goes: 'Down' }, x: 0, y: 0 } as never }])
  const raised = raisedStoreys(doc, 'l1', registry)
  const built = raised.flatMap(({ solids }) => solids).filter((solid) => wellWall(doc, solid))
  const hidden = (levels: Record<string, number | boolean>) => {
    const out = drawnOf(doc, raised, storeysIn3d(doc, view([{ type: 'levels', params: { levels } }])))
    return built.filter((solid) => out.hidden.has(solid)).length
  }

  it('is left out where the level under it is shown, solid or seen through: the stair comes down into it', () => {
    expect(built).toHaveLength(2)
    expect([hidden({}), hidden({ l2: true }), hidden({ l0: true }), hidden({ l0: 0.4 })]).toEqual([0, 0, 2, 2])
  })
})
