import { describe, expect, it } from 'vitest'
import { applyOps, buildScene, createDocument, quantities, UNSPECIFIED_WALL_FILL, wallMaterialOf, type Op } from '../src'
import { registry } from './support/house'

const wall = (id: string, material?: string): Op => ({ op: 'add_node', node: { type: 'wall', id, parent: 'page_1', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 200, ...(material ? { material } : {}) } as never })
const concrete: Op = { op: 'add_material', material: { id: 'concrete', name: 'Concrete', fill: '#cccccc', pattern: { kind: 'Concrete' } } }
const fillsOf = (doc: ReturnType<typeof createDocument>, id: string) => buildScene(doc, 'page_1', registry).find((item) => item.id === id)!.prims.flatMap((p) => (p.kind === 'path' && p.fill && p.fill !== 'none' ? [p.fill] : []))

describe('a wall of no material', () => {
  it('is not specified: light grey, counted under no material', () => {
    const doc = applyOps(createDocument(), [concrete, wall('w'), wall('c', 'concrete')])
    expect(wallMaterialOf(doc, doc.nodes.w as never)).toBeUndefined()
    expect(fillsOf(doc, 'w')).toEqual([UNSPECIFIED_WALL_FILL])
    expect(fillsOf(doc, 'c')).toEqual(['#cccccc'])
    expect(quantities(doc, 'page_1', registry).walls.find((one) => one.id === 'w')!.material).toBe('')
  })
})
