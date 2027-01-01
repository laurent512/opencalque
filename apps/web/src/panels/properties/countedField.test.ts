import type { Document, Node } from '@opencalque/core'
import { createDocument } from '@opencalque/core'
import { describe, expect, it, vi } from 'vitest'
import { loadExtensions } from '../../extensions'
import { fieldsOf } from './fields'

vi.mock('../../platform', () => ({ platform: {} }))
loadExtensions()
const doc: Document = createDocument('Test')
const has = (node: Record<string, unknown>) => fieldsOf({ id: 'n', parent: 'page_1', order: 'a0', ...node } as Node, doc).some((field) => field.path === 'counted' && (field.when?.({ id: 'n', ...node } as Node, doc) ?? true))
const points = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 0, y: 1000 }]

describe('the choice of counting an area', () => {
  it('is offered for what closes an area, and for nothing else', () => {
    expect(has({ type: 'rect', x: 0, y: 0, width: 10, height: 10 })).toBe(true)
    expect(has({ type: 'ellipse', cx: 0, cy: 0, rx: 10, ry: 10 })).toBe(true)
    expect(has({ type: 'polyline', points, closed: true })).toBe(true)
    expect(has({ type: 'room', x: 0, y: 0 })).toBe(true)
    expect(has({ type: 'polyline', points })).toBe(false)
    expect(has({ type: 'ellipse', cx: 0, cy: 0, rx: 10, ry: 10, from: 0, to: 90 })).toBe(false)
    expect(has({ type: 'line', a: points[0], b: points[1] })).toBe(false)
  })
  it('leaves nothing behind when it is no longer counted', () => {
    const rect = { id: 'n', parent: 'page_1', order: 'a0', type: 'rect', x: 0, y: 0, width: 10, height: 10, counted: 'less' } as Node
    const field = fieldsOf(rect, doc).find((one) => one.path === 'counted')!
    expect(field.set!(rect, '', doc)).toEqual([{ op: 'update_node', id: 'n', patch: { counted: null } }])
    expect(field.set!(rect, 'add', doc)).toEqual([{ op: 'update_node', id: 'n', patch: { counted: 'add' } }])
  })
})
