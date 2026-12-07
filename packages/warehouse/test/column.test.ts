import { describe, expect, it } from 'vitest'
import { applyOps, buildScene, createDocument, CUT_FILL, paintOrder, type Document, type Op } from '@opencalque/core'
import { column } from '../../ext-architecture/src/column'
import { standardRegistry } from '../src'

/** A column (#79): of a material as a wall is, painted with the walls of it on the plan, cut in a section. */

const registry = standardRegistry()

const CONCRETE: Op = { op: 'add_material', material: { id: 'concrete', name: 'Concrete', fill: '#d6d3d1', pattern: { kind: 'Concrete' } } }

const plan = (...nodes: Record<string, unknown>[]): Document =>
  applyOps(createDocument('Plan'), [CONCRETE, ...nodes.map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never }))])

const WALL = { type: 'wall', id: 'w', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200, material: 'concrete' }
const COLUMN = { type: 'parametric', id: 'c', kind: 'arch.column', props: {}, x: 3000, y: 0 }

const drawn = (doc: Document, id: string) => buildScene(doc, 'page_1', registry).find((item) => item.id === id)!.prims

describe('a column', () => {
  it('is painted with the walls of its material, in its colour and pattern, as one shape', () => {
    const doc = plan(WALL, { ...COLUMN, material: 'concrete' })
    const mass = drawn(doc, 'c').filter((p) => p.kind === 'path' && p.union !== undefined)
    expect(mass).toHaveLength(1)
    expect(mass[0]).toMatchObject({ union: 'wall:concrete', fill: '#d6d3d1' })
    expect(drawn(doc, 'w').some((p) => p.kind === 'path' && p.union === 'wall:concrete')).toBe(true)
    // Its pattern is laid on it, painted with the walls' masses, under their one outline.
    expect(drawn(doc, 'c').some((p) => p.kind === 'path' && p.texture && p.merged)).toBe(true)
    const all = [...drawn(doc, 'w'), ...drawn(doc, 'c')]
    expect(paintOrder(all).filter((step) => step.fill && step.prim.kind === 'path' && step.prim.union === 'wall:concrete')).toHaveLength(2)
  })

  it('of no material is not specified: white, with the walls of none', () => {
    const mass = drawn(plan(COLUMN), 'c').filter((p) => p.kind === 'path' && p.union !== undefined)
    expect(mass).toHaveLength(1)
    expect(mass[0]).toMatchObject({ union: 'wall:', fill: '#ffffff' })
  })

  it('refuses a material the drawing does not have, and loses the one taken out of it', () => {
    expect(() => plan({ ...COLUMN, material: 'brick' })).toThrow(/unknown material "brick"/)
    const doc = applyOps(plan({ ...COLUMN, material: 'concrete' }), [{ op: 'remove_material', id: 'concrete' }])
    expect(doc.nodes.c).not.toHaveProperty('material')
  })

  it('is seen whole beyond the line of a view, cut in grey where the line goes through it, and not at all in front of it', () => {
    // The view looks towards -Y: what is beyond its line has a smaller y.
    const through = column.front!({}, { toward: { x: 0, y: 1 }, at: 0 })
    expect(through.find((p) => p.fill === CUT_FILL)).toMatchObject({ kind: 'path', closed: true })
    const cut = through.find((p) => p.fill === CUT_FILL)! as { points: { x: number; y: number }[] }
    expect(Math.min(...cut.points.map((p) => p.x))).toBeCloseTo(-150)
    expect(Math.max(...cut.points.map((p) => p.x))).toBeCloseTo(150)
    expect(Math.min(...cut.points.map((p) => p.y))).toBeCloseTo(-2500)
    // Wholly beyond: seen, not cut.
    expect(column.front!({}, { toward: { x: 0, y: 1 }, at: 1000 }).some((p) => p.fill === CUT_FILL)).toBe(false)
    expect(column.front!({}, { toward: { x: 0, y: 1 }, at: 1000 })).toHaveLength(1)
    // Wholly in front: nothing.
    expect(column.front!({}, { toward: { x: 0, y: 1 }, at: -1000 })).toEqual([])
    // A round one is cut across its diameter.
    const round = column.side!({ shape: 'Round', diameter: 400 }, { toward: { x: 1, y: 0 }, at: 0 }).find((p) => p.fill === CUT_FILL)! as { points: { x: number }[] }
    expect(Math.max(...round.points.map((p) => p.x)) - Math.min(...round.points.map((p) => p.x))).toBeCloseTo(400, 0)
  })
})
