import { describe, expect, it } from 'vitest'
import { applyOps, hostWall, moveOps, wallOpenings, type Document, type NodeOf } from '../src'
import { houseDoc, registry, wall } from './support/house'

/*
 * The doors and windows of a plan are placed in its walls once for each drawing (`openingIndex`),
 * what each gave kept from the drawing before where no wall changed within its reach. Whatever
 * moves, what is found must be what placing every one of them again finds.
 */

// A wall with a door, its plaster laid against it (which the door goes through), and a wall far off with a door of its own.
const start = houseDoc([
  wall('w', [0, 0], [6000, 0], 200, 'brick'),
  wall('lining', [0, -150], [6000, -150], 100, 'plaster'),
  wall('far', [20000, 0], [26000, 0], 200, 'brick'),
  { type: 'parametric', id: 'door', kind: 'test.door', props: {}, x: 1000, y: 0 },
  { type: 'parametric', id: 'door2', kind: 'test.door', props: {}, x: 21000, y: 0 },
])

/** Each wall's doors and windows, and the wall each door is in. */
const placed = (doc: Document) => ({
  walls: ['w', 'lining', 'far'].map((id) => wallOpenings(doc, doc.nodes[id] as NodeOf<'wall'>, registry).map((o) => `${o.node.id} ${o.from.toFixed(3)} ${o.to.toFixed(3)}`)),
  hosts: ['door', 'door2'].map((id) => hostWall(doc, doc.nodes[id], registry)?.id ?? null),
})

describe('the doors and windows of walls that change', () => {
  for (const [id, d] of [['lining', { x: 0, y: -40 }], ['far', { x: 30, y: 15 }], ['w', { x: 0, y: 30 }], ['door', { x: 200, y: 0 }]] as const) {
    it(`are where they are found from nothing as ${id} is dragged`, () => {
      let doc = start
      placed(doc)
      for (let step = 1; step <= 5; step++) {
        doc = applyOps(start, moveOps(start, start.nodes[id], { x: d.x * step, y: d.y * step }))
        placed(doc)
      }
      // A copy of the drawing, none of whose walls or doors are those placed before, places every one again.
      expect(placed(doc)).toEqual(placed(structuredClone(doc)))
    })
  }

  it('go through the plaster laid against their wall, and no longer once it is moved off it', () => {
    expect(placed(start).walls[1]).toHaveLength(1)
    const moved = applyOps(start, moveOps(start, start.nodes.lining, { x: 0, y: -200 }))
    placed(start)
    expect(placed(moved).walls[1]).toEqual([])
  })
})
