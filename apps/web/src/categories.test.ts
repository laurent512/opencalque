import { applyOps, buildScene, createDocument, Registry, type Node } from '@opencalque/core'
import { architecture } from '@opencalque/ext-architecture'
import { describe, expect, it } from 'vitest'
import { categoriesFrom, categoryOf, shownItems, type Category } from './categories'

/*
 * What a level drawn faint, or shown in 3D, shows of what it holds: each thing by what it is.
 */
const registry = new Registry().use(architecture)

const node = (fields: Record<string, unknown>) => ({ id: 'n', parent: 'page_1', order: 'a0', ...fields }) as unknown as Node

describe('the category of a thing', () => {
  it('is that of its type', () => {
    expect(categoryOf(node({ type: 'wall' }), registry)).toBe('structure')
    expect(categoryOf(node({ type: 'room' }), registry)).toBe('floors')
    expect(categoryOf(node({ type: 'instance' }), registry)).toBe('objects')
    expect(categoryOf(node({ type: 'text' }), registry)).toBe('notes')
    expect(categoryOf(node({ type: 'dimension' }), registry)).toBe('notes')
    expect(categoryOf(node({ type: 'polyline' }), registry)).toBe('lines')
    expect(categoryOf(node({ type: 'image' }), registry)).toBe('lines')
  })

  it('is, for a parametric object, what its kind is', () => {
    const of = (kind: string) => categoryOf(node({ type: 'parametric', kind, props: {} }), registry)
    expect(of('arch.door')).toBe('openings')
    expect(of('arch.window')).toBe('openings')
    expect(of('arch.stair')).toBe('floors')
    expect(of('arch.stair.spiral')).toBe('floors')
    expect(of('arch.column')).toBe('structure')
    expect(of('arch.roof')).toBe('structure')
    expect(of('arch.roofwindow')).toBe('openings')
    expect(of('arch.roofopening')).toBe('structure')
    expect(of('arch.compass')).toBe('notes')
    expect(of('arch.bathtub')).toBe('objects')
    // Of an extension not in use: an object.
    expect(of('someone.else')).toBe('objects')
  })

  it('of a group, draws it whole when all it holds is shown, else only what is, and never a sheet of paper', () => {
    const doc = applyOps(createDocument('Plan'), [
      { op: 'add_node', node: { id: 'g', type: 'group', parent: 'page_1' } as never },
      { op: 'add_node', node: { id: 't', type: 'text', parent: 'g', x: 0, y: 0, text: 'Hall', size: 200 } as never },
      { op: 'add_node', node: { id: 'r', type: 'rect', parent: 'g', x: 0, y: 0, width: 10, height: 10 } as never },
      { op: 'add_node', node: { id: 'h', type: 'group', parent: 'page_1' } as never },
      { op: 'add_node', node: { id: 'sheet', type: 'paper', parent: 'h', x: -2000, y: -3000, width: 8000, height: 6000, scale: 50 } as never },
      { op: 'add_node', node: { id: 's', type: 'rect', parent: 'h', x: 0, y: 0, width: 10, height: 10 } as never },
    ])
    const scene = buildScene(doc, 'page_1', registry)
    const drawn = (...shows: Category[]) => scene.flatMap((item) => shownItems(doc, item, registry, new Set(shows))).map((item) => item.id)
    expect(drawn('lines', 'notes')).toEqual(['g', 's'])
    expect(drawn('lines')).toEqual(['r', 's'])
    expect(drawn('structure')).toEqual([])
    // Asked again, the same items: the canvas paints nothing anew.
    const once = scene.flatMap((item) => shownItems(doc, item, registry, new Set(['lines'])))
    const again = scene.flatMap((item) => shownItems(doc, item, registry, new Set(['lines'])))
    expect(again.length === once.length && again.every((item, i) => item === once[i])).toBe(true)
  })
})

describe('the categories shown', () => {
  it('are read from a file keeping only those known, each once, in their order', () => {
    expect(categoriesFrom(['walls', 'openings', 'structure', 'structure'])).toEqual(['structure', 'openings'])
    expect(categoriesFrom('structure')).toBeNull()
  })
})
