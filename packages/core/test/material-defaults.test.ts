import { describe, expect, it } from 'vitest'
import { applyOps, buildScene, createDocument, floorDefault, FLOOR_MATERIAL, OpError, quantities, wallDefault, wallMaterialOf, type Op } from '../src'
import { registry } from './support/house'

const wall = (id: string, material?: string): Op => ({ op: 'add_node', node: { type: 'wall', id, parent: 'page_1', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 200, ...(material ? { material } : {}) } as never })
const concrete: Op = { op: 'add_material', material: { id: 'concrete', name: 'Concrete', fill: '#cccccc', pattern: { kind: 'Concrete' } } }

describe('the materials walls and floors of none are made of', () => {
  it('are the built-in ones until the drawing makes another the default', () => {
    const doc = applyOps(createDocument(), [concrete, wall('w')])
    expect(wallDefault(doc)).toBe('default')
    expect(floorDefault(doc)).toBe(FLOOR_MATERIAL)
    expect(wallMaterialOf(doc, doc.nodes.w as never)).toBe('default')
  })

  it('draw a wall of none in the material made the default of walls, and count it under it', () => {
    const doc = applyOps(createDocument(), [concrete, wall('w'), { op: 'set_document', settings: { defaults: { walls: 'concrete' } } }])
    expect(wallMaterialOf(doc, doc.nodes.w as never)).toBe('concrete')
    const prims = buildScene(doc, 'page_1', registry).find((item) => item.id === 'w')!.prims
    expect(prims.some((p) => p.kind === 'path' && p.fill === '#cccccc')).toBe(true)
    expect(quantities(doc, 'page_1', registry).walls[0].material).toBe('Concrete')
  })

  it('refuse a default that is no material of the drawing, and fall back to the built-in one when it is deleted', () => {
    expect(() => applyOps(createDocument(), [{ op: 'set_document', settings: { defaults: { walls: 'nothing' } } }])).toThrow(OpError)
    const doc = applyOps(createDocument(), [concrete, { op: 'set_document', settings: { defaults: { walls: 'concrete', floors: 'concrete' } } }, { op: 'remove_material', id: 'concrete' }])
    expect(doc.settings?.defaults).toBeUndefined()
    expect(wallDefault(doc)).toBe('default')
  })
})
