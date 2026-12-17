import { applyOps, createDocument, type Camera } from '@opencalque/core'
import { describe, expect, it } from 'vitest'
import { boxOf, cameraFor } from './eye'
import { LABEL_HEIGHT, ladderOf } from './ladder'

/** Two levels of 2.50 m under the slab above, Level 1 on a slab of 25 cm; a house of 10 by 8 m. */
const doc = applyOps(createDocument('House'), [
  { op: 'add_node', node: { type: 'level', id: 'l0', parent: 'page_1', name: 'Level 0', height: 2500, ceiling: 2400 } as never },
  { op: 'add_node', node: { type: 'level', id: 'l1', parent: 'page_1', name: 'Level 1', height: 2500, slab: 250 } as never },
])
const box = { ...boxOf([], [{ base: 0, height: 5250 }]), centre: { x: 5000, y: 4000 }, corners: [{ x: 0, y: 0 }, { x: 10000, y: 0 }, { x: 10000, y: 8000 }, { x: 0, y: 8000 }], reach: 7000 }
const [width, height] = [1200, 800]
const camera = cameraFor(box, width / height)

describe('the ladder of the levels in 3D', () => {
  it('stands beside the building, each level in three stretches from its slab up, the numbers apart', () => {
    const ladder = ladderOf(doc, 'page_1', 'l0', 0, box, camera, width, height, { open: new Set(['l1']) })!
    expect(ladder.bands.map((band) => `${band.level.id} ${band.part} ${band.mm}`)).toEqual(['l0 slab 0', 'l0 ceiling 2400', 'l0 void 100', 'l1 slab 250', 'l1 ceiling 2500', 'l1 void 0'])
    // Up the screen as it goes up the building, each stretch on from the one under it.
    for (const [i, band] of ladder.bands.entries()) {
      expect(band.to.y).toBeLessThanOrEqual(band.from.y + 1e-6)
      if (i > 0) expect(band.from.y).toBeCloseTo(ladder.bands[i - 1].to.y, 6)
    }
    expect(ladder.labels).toHaveLength(8)
    const ys = ladder.labels.map((label) => label.y).sort((a, b) => a - b)
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(LABEL_HEIGHT - 1e-6)
    expect(ladder.opacity).toBe(1)
    // Read from the top as the ladder goes, a stretch of nothing (Level 1's void, Level 0's slab)
    // never over the name pointing at the same place.
    expect([...ladder.labels].sort((a, b) => a.y - b.y).map((label) => `${label.level.id} ${label.part}`)).toEqual(['l1 name', 'l1 void', 'l1 ceiling', 'l1 slab', 'l0 name', 'l0 void', 'l0 ceiling', 'l0 slab'])
    // Each stretch, and each whole level, laid over the building as it is pointed at.
    expect([...ladder.zones.keys()].sort()).toEqual(['l0 ceiling', 'l0 name', 'l0 slab', 'l0 void', 'l1 ceiling', 'l1 name', 'l1 slab', 'l1 void'])
    // At the right of the building, its numbers on its right, where there is room for them.
    expect(ladder.side).toBe('right')
    expect(ladder.bands[0].from.x).toBeGreaterThan(width / 2)
  })

  it('writes the numbers of the level shown and of one opened, only the name and total of the others', () => {
    const ladder = ladderOf(doc, 'page_1', 'l0', 0, box, camera, width, height)!
    expect(ladder.labels.map((label) => `${label.level.id} ${label.part}`).sort()).toEqual(['l0 ceiling', 'l0 name', 'l0 slab', 'l0 void', 'l1 name'])
    // Still measured from end to end: its stretches drawn, its ends ticked.
    expect(ladder.bands).toHaveLength(6)
    const opened = ladderOf(doc, 'page_1', 'l1', 0, box, camera, width, height, { open: new Set(['l0']) })!
    expect(opened.labels).toHaveLength(8)
  })

  it('leaves out the levels the 3D leaves out, never the level shown', () => {
    const ladder = ladderOf(doc, 'page_1', 'l0', 0, box, camera, width, height, { hidden: new Set(['l1']), open: new Set(['l1']) })!
    expect(new Set(ladder.bands.map((band) => band.level.id))).toEqual(new Set(['l0']))
    expect(ladder.labels.every((label) => label.level.id === 'l0')).toBe(true)
    const shown = ladderOf(doc, 'page_1', 'l1', 0, box, camera, width, height, { hidden: new Set(['l1']) })!
    expect(shown.labels.some((label) => label.level.id === 'l1')).toBe(true)
  })

  it('spreads with the levels, and is not drawn looking straight down on it', () => {
    const together = ladderOf(doc, 'page_1', 'l0', 0, box, camera, width, height)!
    const apart = ladderOf(doc, 'page_1', 'l0', 3000, box, camera, width, height)!
    expect(apart.bands[3].from.y).toBeLessThan(together.bands[3].from.y - 10)
    const above = { ...camera, a: { x: 5000, y: 4001 }, b: { x: 5000, y: 4000 }, eyeHeight: 60000, pitch: -89.9 } as Camera
    expect(ladderOf(doc, 'page_1', 'l0', 0, box, above, width, height)).toBeNull()
  })
})
