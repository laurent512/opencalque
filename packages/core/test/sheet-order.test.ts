import { describe, expect, it } from 'vitest'
import { applyOps, createDocument, movePaperOps, papersInOrder, type Op } from '../src'

const paper = (id: string, x: number, parent = 'page_1'): Op => ({ op: 'add_node', node: { type: 'paper', id, parent, x, y: 0, width: 42000, height: 29700, scale: 100 } }) as Op

describe('the order sheets are printed in', () => {
  // Three sheets on the first page, the second in a group, and one on a page of its own.
  const doc = applyOps(createDocument(), [
    paper('a', 0),
    { op: 'add_node', node: { type: 'group', id: 'g', parent: 'page_1' } } as Op,
    paper('b', 50000, 'g'),
    paper('c', 100000),
    { op: 'add_node', node: { type: 'page', id: 'page_2', name: 'Details' } } as Op,
    paper('d', 0, 'page_2'),
  ])
  const order = (d = doc) => papersInOrder(d).map((p) => p.id)

  it('is page by page, each page in the order of its tree, through groups', () => {
    expect(order()).toEqual(['a', 'b', 'c', 'd'])
  })

  it('changes when a sheet is put before or after another of the same page, in a group or not', () => {
    expect(order(applyOps(doc, movePaperOps(doc, 'c', 'a', false)))).toEqual(['c', 'a', 'b', 'd'])
    expect(order(applyOps(doc, movePaperOps(doc, 'a', 'c', true)))).toEqual(['b', 'c', 'a', 'd'])
    // Before the one in the group: into the group, where it is printed.
    const moved = applyOps(doc, movePaperOps(doc, 'c', 'b', false))
    expect(order(moved)).toEqual(['a', 'c', 'b', 'd'])
    expect(moved.nodes.c.parent).toBe('g')
  })

  it('never takes a sheet to another page, where it would show another plan', () => {
    expect(movePaperOps(doc, 'd', 'a', false)).toEqual([])
    expect(movePaperOps(doc, 'a', 'a', true)).toEqual([])
  })
})
