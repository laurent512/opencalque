import { describe, expect, it } from 'vitest'
import { applyOps, buildScene, createDocument, kindOf, massing, nextCaptionNumber, quantities, tableColumnsOf, tableContent, type Document, type NodeOf, type Op } from '@opencalque/core'
import { standardRegistry } from '../src'

/*
 * Openings and slots through walls, ceilings and floors (#78), as DIN 1356-1 draws them: each writes
 * its code, its number and its sizes beside itself, is numbered with the others, is listed in a
 * table of its own, and what goes through is cut in 3D.
 */

const registry = standardRegistry()

const add = (doc: Document, ...nodes: Record<string, unknown>[]): Document => applyOps(doc, nodes.map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never })))
const plan = (...nodes: Record<string, unknown>[]) => add(createDocument('Plan'), ...nodes)

/** A room 4 × 3 m of four walls, on `parent`. */
const room = (parent: string, id = 'w') => {
  const corners = [
    { x: 0, y: 0 },
    { x: 4000, y: 0 },
    { x: 4000, y: 3000 },
    { x: 0, y: 3000 },
  ]
  return corners.map((a, i) => ({ type: 'wall', id: `${id}${i}`, parent, a, b: corners[(i + 1) % 4], thickness: 200 }))
}

const texts = (doc: Document, id: string) => buildScene(doc, 'page_1', registry).find((item) => item.id === id)!.prims.flatMap((p) => (p.kind === 'text' ? [p.text] : []))

describe('an opening or a slot', () => {
  it('writes its code, its number and its sizes beside itself, as German plans write them', () => {
    const doc = plan({ type: 'parametric', id: 'o', kind: 'arch.slabopening', name: '3', props: { width: 300, length: 1200 }, x: 2000, y: 1500 })
    expect(texts(doc, 'o')).toEqual(['DD 3', '30 × 1.20'])
    const floor = plan({ type: 'parametric', id: 'o', kind: 'arch.slabopening', props: { type: 'Floor opening', width: 365, length: 400 }, x: 0, y: 0 })
    expect(texts(floor, 'o')).toEqual(['BD', '36⁵ × 40'])
  })

  it('has what it writes dragged by a grip of its own, which stays where it is put as the object turns', () => {
    const doc = plan({ type: 'parametric', id: 'o', kind: 'arch.slabopening', name: '1', props: {}, x: 1000, y: 1000, rotation: 90 })
    const node = doc.nodes.o as NodeOf<'parametric'>
    const grips = kindOf(node).handles!(node, registry, doc)
    expect(grips).toHaveLength(1)
    const patch = kindOf(node).moveHandle!(node, 0, { x: 1000, y: 2000 }, registry, doc)
    const moved = applyOps(doc, [{ op: 'update_node', id: 'o', patch }])
    const at = kindOf(moved.nodes.o).handles!(moved.nodes.o, registry, moved)[0]
    expect(at.x).toBeCloseTo(1000, 0)
    expect(at.y).toBeCloseTo(2000, 0)
  })

  it('in a wall keeps the two grips of its ends, its words a third', () => {
    const doc = plan(...room('page_1'), { type: 'parametric', id: 'o', kind: 'arch.wallopening', props: {}, x: 1000, y: 0 })
    expect(kindOf(doc.nodes.o).handles!(doc.nodes.o, registry, doc)).toHaveLength(3)
  })

  it('is numbered after the highest number of any of them', () => {
    const doc = plan(
      { type: 'parametric', id: 'a', kind: 'arch.slabopening', name: '4', props: {}, x: 0, y: 0 },
      { type: 'parametric', id: 'b', kind: 'arch.wallslot', name: '7', props: {}, x: 0, y: 0 },
      // A door's mark is not one of their numbers.
      { type: 'parametric', id: 'c', kind: 'arch.door', name: '12', props: {}, x: 0, y: 0 },
    )
    expect(nextCaptionNumber(doc, registry)).toBe('8')
    expect(nextCaptionNumber(createDocument('Empty'), registry)).toBe('1')
  })
})

describe('the table of openings and slots', () => {
  const doc = plan(
    ...room('page_1'),
    { type: 'parametric', id: 'wd', kind: 'arch.wallopening', name: '10', props: { width: 400, height: 250, sillHeight: 1800 }, x: 1000, y: 0 },
    { type: 'parametric', id: 'dd', kind: 'arch.slabopening', name: '2', props: { width: 300, length: 600 }, x: 2000, y: 1500 },
    { type: 'parametric', id: 'bs', kind: 'arch.slabopening', props: { type: 'Floor slot', width: 100, length: 2000, depth: 40 }, x: 3000, y: 1500 },
    { type: 'table', id: 't', schedule: 'breakthroughs', x: 6000, y: 0 },
  )

  it('lists each one by its number, those of none last, with its type, sizes, depth and underside', () => {
    const content = tableContent(doc.nodes.t as NodeOf<'table'>, doc, registry)
    expect(content.headings).toEqual(['No.', 'Type', 'Width (m)', 'Length or height (m)', 'Depth (m)', 'Underside (m)'])
    expect(content.rows).toEqual([
      ['2', 'DD Ceiling opening', '0.30', '0.60', '', ''],
      ['10', 'WD Wall opening', '0.40', '0.25', '', '1.80'],
      ['—', 'BS Floor slot', '0.10', '2.00', '0.04', ''],
    ])
  })

  it('says the level of each on a building of several levels, and none on one of a single floor', () => {
    expect(tableColumnsOf(doc, doc.nodes.t as NodeOf<'table'>)).not.toContain('level')
    const levels = add(
      createDocument('Levels'),
      { type: 'level', id: 'l0', name: 'Ground floor', height: 2500 },
      { type: 'level', id: 'l1', name: 'First floor', height: 2500 },
      { type: 'parametric', id: 'o', kind: 'arch.slabopening', parent: 'l1', name: '1', props: { type: 'Floor opening' }, x: 1000, y: 1000 },
      { type: 'table', id: 't', schedule: 'breakthroughs', x: 6000, y: 0 },
    )
    const content = tableContent(levels.nodes.t as NodeOf<'table'>, levels, registry)
    expect(content.headings.at(-1)).toBe('Level')
    expect(content.rows[0].at(-1)).toBe('First floor')
  })

  it('takes an opening through a wall out of the doors and windows, not out of the wall', () => {
    const q = quantities(doc, 'page_1', registry)
    expect(q.openings).toEqual([])
    expect(q.walls.find((wall) => wall.id === 'w0')!.openings).toBe(1)
  })
})

describe('in 3D', () => {
  const ceilingHoles = (doc: Document, page: string) => massing(doc, page, registry).filter((solid) => solid.role === 'ceiling').flatMap((solid) => solid.holes ?? [])

  it('an opening in a ceiling is cut out of the ceiling over it', () => {
    const doc = plan(...room('page_1'), { type: 'parametric', id: 'o', kind: 'arch.slabopening', props: {}, x: 2000, y: 1500 })
    expect(ceilingHoles(doc, 'page_1')).toHaveLength(1)
  })

  it('an opening in a floor is cut out of the ceiling of the level under it, and of nothing on the lowest', () => {
    const doc = add(
      createDocument('Levels'),
      { type: 'level', id: 'l0', height: 2500 },
      { type: 'level', id: 'l1', height: 2500 },
      ...room('l0', 'a'),
      ...room('l1', 'b'),
      { type: 'parametric', id: 'o', kind: 'arch.slabopening', parent: 'l1', props: { type: 'Floor opening' }, x: 2000, y: 1500 },
    )
    expect(ceilingHoles(doc, 'l0')).toHaveLength(1)
    expect(ceilingHoles(doc, 'l1')).toHaveLength(0)
    const lowest = add(createDocument('Levels'), { type: 'level', id: 'l0', height: 2500 }, ...room('l0', 'a'), { type: 'parametric', id: 'o', kind: 'arch.slabopening', parent: 'l0', props: { type: 'Floor opening' }, x: 2000, y: 1500 })
    expect(ceilingHoles(lowest, 'l0')).toHaveLength(0)
  })

  it('a pit goes down into the floor as deep as it is, and a slot is only drawn', () => {
    const pit = plan(...room('page_1'), { type: 'parametric', id: 'o', kind: 'arch.slabopening', props: { type: 'Floor pit', depth: 800 }, x: 2000, y: 1500 })
    const shaft = massing(pit, 'page_1', registry).filter((solid) => solid.node === 'o')
    expect(Math.min(...shaft.map((solid) => solid.bottom))).toBeLessThanOrEqual(-800)
    const slot = plan(...room('page_1'), { type: 'parametric', id: 'o', kind: 'arch.slabopening', props: { type: 'Floor slot' }, x: 2000, y: 1500 })
    expect(massing(slot, 'page_1', registry).filter((solid) => solid.node === 'o')).toEqual([])
  })

  it('an opening through a wall cuts it from its underside up, with nothing in it', () => {
    const doc = plan(...room('page_1'), { type: 'parametric', id: 'o', kind: 'arch.wallopening', props: { width: 400, height: 300, sillHeight: 1000 }, x: 1000, y: 0 })
    const solids = massing(doc, 'page_1', registry)
    expect(solids.filter((solid) => solid.node === 'o')).toEqual([])
    const wall = solids.filter((solid) => solid.node === 'w0')
    expect(wall.some((solid) => Math.abs(solid.top - 1000) < 1)).toBe(true)
    expect(wall.some((solid) => Math.abs(solid.bottom - 1300) < 1)).toBe(true)
  })
})
