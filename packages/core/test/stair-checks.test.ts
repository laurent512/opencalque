import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import { applyOps, checkDrawing, createDocument, Registry, type Document, type Op } from '../src'

/*
 * A stair is checked like other objects: its flight must not cross the body of a wall, and its
 * opening must not clash with another stair or a floor opening on the same plan, unless the two
 * are the same stairwell (a stair drawn on both of its floors).
 */
const registry = new Registry().use(architecture)

const wall = (id: string, parent: string, a: [number, number], b: [number, number]): Op => ({
  op: 'add_node',
  node: { type: 'wall', id, parent, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200 } as never,
})
/** A straight stair of 12 treads of 270 mm and 900 mm wide, drawn from its foot upwards (y decreasing). */
const stair = (id: string, parent: string, x: number, y: number, more: Record<string, unknown> = {}): Op => ({
  op: 'add_node',
  node: { type: 'parametric', id, parent, kind: 'arch.stair', x, y, rotation: 0, props: {}, ...more } as never,
})
const kinds = (doc: Document) => checkDrawing(doc, registry).map((p) => p.kind)

const house = (...more: Op[]): Document => applyOps(createDocument('House'), more)

describe('a stair in a plan', () => {
  it('is silent when it stands free, or against the face of a wall', () => {
    const doc = house(stair('s', 'page_1', 1000, 3000))
    expect(kinds(doc)).toEqual([])
    // Back against a wall's face: the wall at y = 3240 is 200 thick (faces at 3140 and 3340);
    // the stair's foot at y = 3140 touches the face, it does not cross the wall.
    const walled = house(wall('w', 'page_1', [0, 3240], [5000, 3240]), stair('s', 'page_1', 1000, 3140))
    expect(kinds(walled)).toEqual([])
    // The same wall with the foot 100 mm in: it is in the wall's body and is reported.
    const inside = house(wall('w', 'page_1', [0, 3240], [5000, 3240]), stair('s', 'page_1', 1000, 3240))
    expect(kinds(inside)).toEqual(['stair-in-wall'])
  })

  it('says a stair goes through a wall', () => {
    // A wall crossing the stair's flight.
    const doc = house(wall('w', 'page_1', [0, 1500], [5000, 1500]), stair('s', 'page_1', 1000, 4000))
    const problems = checkDrawing(doc, registry)
    expect(problems.map((p) => p.kind)).toContain('stair-in-wall')
    const hit = problems.find((p) => p.kind === 'stair-in-wall')!
    expect(hit.nodes).toEqual(['s', 'w'])
    expect(hit.message).toContain('crosses wall')
    expect(hit.lengths?.length).toBeGreaterThan(0)
  })

  it('says nothing when the person said the crossing is meant', () => {
    const doc = house(wall('w', 'page_1', [0, 1500], [5000, 1500]), stair('s', 'page_1', 1000, 4000))
    const accepted = applyOps(doc, [{ op: 'update_node', id: 's', patch: { accepted: ['stair-in-wall'] } }, { op: 'update_node', id: 'w', patch: { accepted: ['stair-in-wall'] } }])
    expect(kinds(accepted)).toEqual([])
    // Accepted on one node only is not enough: every node the problem names must accept it.
    const half = applyOps(doc, [{ op: 'update_node', id: 's', patch: { accepted: ['stair-in-wall'] } }])
    expect(kinds(half)).toContain('stair-in-wall')
  })

  it('says two stairs of one plan overlap unless they share the same opening', () => {
    // Two stairs crossing partly.
    const overlap = house(stair('a', 'page_1', 1000, 4000), stair('b', 'page_1', 1500, 4000))
    expect(kinds(overlap)).toContain('stair-over-floor-opening')
    // The same stair on both floors (one up, one down, same place): meant, as plans draw it.
    const both = house(
      stair('up', 'page_1', 1000, 4000),
      stair('down', 'page_1', 1000, 4000, { props: { goes: 'Down' } }),
    )
    expect(kinds(both)).toEqual([])
    // Clear of each other: nothing.
    const apart = house(stair('a', 'page_1', 1000, 4000), stair('b', 'page_1', 4000, 4000))
    expect(kinds(apart)).toEqual([])
  })

  it('says a stair clashes with a floor opening that does not cover it', () => {
    const hole = (points: { x: number; y: number }[], parent = 'page_1'): Op => ({ op: 'add_node', node: { type: 'slab', id: 'hole', parent, points, hole: true } as never })
    const rect = (x0: number, y0: number, x1: number, y1: number) => [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ]
    // A stair 900 wide and 12 × 270 = 3240 long from its foot at y: outline x 1000–1900, y 760–4000.
    // An opening that covers only part of it.
    const partial = house(stair('s', 'page_1', 1000, 4000), hole(rect(1000, 3000, 1900, 4000)))
    expect(kinds(partial)).toContain('stair-over-floor-opening')
    // An opening larger than the stair, covering it wholly: meant.
    const cover = house(stair('s', 'page_1', 1000, 4000), hole(rect(800, 500, 2200, 4500)))
    expect(kinds(cover)).toEqual([])
    // Clear of each other: nothing.
    const clear = house(stair('s', 'page_1', 1000, 4000), hole(rect(3000, 500, 4000, 1000)))
    expect(kinds(clear)).toEqual([])
  })
})
