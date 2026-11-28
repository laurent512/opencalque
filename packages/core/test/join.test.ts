import { describe, expect, it } from 'vitest'
import { applyOps, childrenOf, createDocument, explodeOps, joinOps, type Document, type Op } from '../src'

const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } }) as Op
const line = (id: string, ax: number, ay: number, bx: number, by: number, more: Record<string, unknown> = {}) => add({ type: 'line', id, a: { x: ax, y: ay }, b: { x: bx, y: by }, ...more })
const joined = (doc: Document, ids: string[]) => {
  const made = joinOps(doc, ids)!
  return { doc: applyOps(doc, made.ops), ids: made.ids }
}

describe('joining', () => {
  it('joins lines meeting end to end into one polyline, whichever way each was drawn, with the look of the first', () => {
    const doc = applyOps(createDocument(), [
      line('one', 0, 0, 1000, 0, { style: { stroke: '#f00' }, startMarker: 'arrow' }),
      // Drawn backwards, and listed out of order.
      line('three', 1000, 1000, 1000.2, 0),
      line('two', 2000, 1000, 1000, 1000, { startMarker: 'dot' }),
    ])
    const result = joined(doc, ['three', 'one', 'two'])
    expect(result.ids).toHaveLength(1)
    const made = result.doc.nodes[result.ids[0]]
    expect(made).toMatchObject({ type: 'polyline', style: { stroke: '#f00' } })
    const points = (made as { points: { x: number; y: number }[] }).points
    expect(points).toHaveLength(4)
    expect([points[0], points[3]]).toEqual(expect.arrayContaining([{ x: 0, y: 0 }, { x: 2000, y: 1000 }]))
    // The symbols stay at the ends they were on.
    const atStart = points[0].x === 0 ? 'startMarker' : 'endMarker'
    expect(made).toMatchObject({ [atStart]: 'arrow', [atStart === 'startMarker' ? 'endMarker' : 'startMarker']: 'dot' })
    expect(['one', 'two', 'three'].filter((id) => result.doc.nodes[id])).toEqual([])
  })

  it('keeps a polyline of the run and closes a run that comes back to its start', () => {
    const doc = applyOps(createDocument(), [
      add({ type: 'polyline', id: 'p', name: 'Plot', points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }] }),
      line('l', 1000, 1000, 0, 0),
    ])
    const result = joined(doc, ['l', 'p'])
    expect(result.ids).toEqual(['p'])
    expect(result.doc.nodes.p).toMatchObject({ name: 'Plot', closed: true, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }] })
    expect(result.doc.nodes.l).toBeUndefined()
  })

  it('makes one polyline for each run, leaves what meets nothing, and joins nothing across groups', () => {
    const doc = applyOps(createDocument(), [
      line('a1', 0, 0, 1000, 0),
      line('a2', 1000, 0, 1000, 1000),
      line('b1', 5000, 0, 6000, 0),
      line('b2', 6000, 0, 7000, 500),
      line('alone', 0, 5000, 1000, 5000),
      add({ type: 'group', id: 'g' }),
      line('inside', 1000, 1000, 0, 1000, { parent: 'g' }),
      add({ type: 'polyline', id: 'curve', smooth: true, points: [{ x: 7000, y: 500 }, { x: 8000, y: 0 }] }),
    ])
    const result = joined(doc, ['a1', 'a2', 'b1', 'b2', 'alone', 'inside', 'curve'])
    expect(result.ids).toHaveLength(2)
    expect(result.doc.nodes.alone).toBeDefined()
    expect(result.doc.nodes.inside).toBeDefined()
    expect(result.doc.nodes.curve).toBeDefined()
    expect(joinOps(doc, ['alone', 'curve'])).toBeNull()
  })

  it('puts the polyline where the first line was in the stacking order', () => {
    const doc = applyOps(createDocument(), [line('under', 0, 0, 1000, 0), line('between', 0, 500, 1, 500), line('over', 1000, 0, 2000, 0)])
    const result = joined(doc, ['under', 'over'])
    expect(childrenOf(result.doc, 'page_1').map((node) => (node.id === result.ids[0] ? 'joined' : node.id))).toEqual(['joined', 'between'])
  })
})

describe('exploding', () => {
  it('takes a polyline apart into its lines, in its place, the symbols on the first and the last', () => {
    const doc = applyOps(createDocument(), [
      add({ type: 'polyline', id: 'p', style: { stroke: '#00f' }, startMarker: 'arrow', endMarker: 'dot', points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }] }),
      line('over', 0, 500, 1, 500),
    ])
    const made = explodeOps(doc, ['p'])!
    const after = applyOps(doc, made.ops)
    // The stretch of no length between the two points on one another makes no line.
    expect(made.ids).toHaveLength(2)
    expect(after.nodes.p).toBeUndefined()
    expect(after.nodes[made.ids[0]]).toMatchObject({ type: 'line', a: { x: 0, y: 0 }, b: { x: 1000, y: 0 }, startMarker: 'arrow', style: { stroke: '#00f' } })
    expect(after.nodes[made.ids[0]]).not.toHaveProperty('endMarker')
    expect(after.nodes[made.ids[1]]).toMatchObject({ a: { x: 1000, y: 0 }, b: { x: 1000, y: 1000 }, endMarker: 'dot' })
    expect(childrenOf(after, 'page_1').map((node) => node.id)).toEqual([...made.ids, 'over'])
  })

  it('takes a polygon and a turned rectangle apart into a line for each side', () => {
    const doc = applyOps(createDocument(), [
      add({ type: 'polyline', id: 'tri', closed: true, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 0, y: 1000 }] }),
      add({ type: 'rect', id: 'r', x: 0, y: 0, width: 2000, height: 1000, rotation: 90 }),
      add({ type: 'ellipse', id: 'e', cx: 0, cy: 0, rx: 100, ry: 100 }),
    ])
    const made = explodeOps(doc, ['tri', 'r', 'e'])!
    const after = applyOps(doc, made.ops)
    expect(made.ids).toHaveLength(7)
    expect(after.nodes[made.ids[2]]).toMatchObject({ a: { x: 0, y: 1000 }, b: { x: 0, y: 0 } })
    const sides = made.ids.slice(3).map((id) => after.nodes[id] as unknown as { a: { x: number; y: number } })
    // Turned a quarter about its corner, it runs down from it and to the left.
    expect(sides[1].a.x).toBeCloseTo(0)
    expect(sides[1].a.y).toBeCloseTo(2000)
    expect(after.nodes.e).toBeDefined()
    expect(explodeOps(doc, ['e'])).toBeNull()
  })

  it('puts back what it took apart when its lines are joined again', () => {
    const doc = applyOps(createDocument(), [add({ type: 'polyline', id: 'p', closed: true, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }, { x: 0, y: 1000 }] })])
    const apart = explodeOps(doc, ['p'])!
    const again = joined(applyOps(doc, apart.ops), apart.ids)
    expect(again.doc.nodes[again.ids[0]]).toMatchObject({ type: 'polyline', closed: true, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }, { x: 0, y: 1000 }] })
  })
})
