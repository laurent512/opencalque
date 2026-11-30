import { describe, expect, it } from 'vitest'
import { applyOps, createDocument, enclosedMeasure, MAX_JOINED, shapeMeasure, type Node, type Op } from '../src'

const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } }) as Op
const line = (id: string, ax: number, ay: number, bx: number, by: number) => add({ type: 'line', id, a: { x: ax, y: ay }, b: { x: bx, y: by } })
const points = (...xy: number[]) => Array.from({ length: xy.length / 2 }, (_, i) => ({ x: xy[2 * i], y: xy[2 * i + 1] }))
const shape = (node: Record<string, unknown>) => ({ id: 'n', parent: 'page_1', order: 'a0', ...node }) as unknown as Node

describe('the area a shape encloses', () => {
  it('measures a rectangle, turned or not, a circle and an ellipse', () => {
    expect(shapeMeasure(shape({ type: 'rect', x: 0, y: 0, width: 4000, height: 3000, rotation: 30 }))).toMatchObject({ area: 12e6 })
    expect(shapeMeasure(shape({ type: 'rect', x: 0, y: 0, width: 4000, height: 3000 }))!.perimeter).toBeCloseTo(14000)
    const circle = shapeMeasure(shape({ type: 'ellipse', cx: 0, cy: 0, rx: 1000, ry: 1000 }))!
    expect(circle.area).toBeCloseTo(Math.PI * 1e6)
    expect(circle.perimeter).toBeCloseTo(2000 * Math.PI)
    expect(shapeMeasure(shape({ type: 'ellipse', cx: 0, cy: 0, rx: 2000, ry: 1000 }))!.area).toBeCloseTo(2 * Math.PI * 1e6)
  })

  it('measures a polygon, and a polyline drawn back to its first point, but not an open one, a line or an arc', () => {
    // An L of 3 × 2 m less a square metre.
    const l = points(0, 0, 3000, 0, 3000, 1000, 1000, 1000, 1000, 2000, 0, 2000)
    expect(shapeMeasure(shape({ type: 'polyline', points: l, closed: true }))).toEqual({ area: 4e6, perimeter: 10000 })
    expect(shapeMeasure(shape({ type: 'polyline', points: [...l, l[0]] }))?.area).toBe(4e6)
    expect(shapeMeasure(shape({ type: 'polyline', points: l }))).toBeNull()
    expect(shapeMeasure(shape({ type: 'line', a: { x: 0, y: 0 }, b: { x: 1, y: 1 } }))).toBeNull()
    expect(shapeMeasure(shape({ type: 'ellipse', cx: 0, cy: 0, rx: 1000, ry: 1000, from: 0, to: 90 }))).toBeNull()
  })

  it('counts all a polygon crossing itself covers', () => {
    // A bow tie of two triangles of 1 m² each, whose signed areas would cancel out.
    const bowtie = points(0, 0, 2000, 2000, 2000, 0, 0, 2000)
    expect(shapeMeasure(shape({ type: 'polyline', points: bowtie, closed: true }))!.area).toBeCloseTo(2e6, -2)
  })

  it('measures lines meeting end to end all round as the shape they close, and adds up several shapes', () => {
    const doc = applyOps(createDocument(), [
      // A room of 4 × 3 m traced with lines, drawn in any direction.
      line('top', 0, 0, 4000, 0),
      line('right', 4000, 3000, 4000, 0),
      line('bottom', 4000, 3000, 0, 3000),
      line('left', 0, 0, 0, 3000),
      add({ type: 'rect', id: 'terrace', x: 5000, y: 0, width: 2000, height: 1000 }),
      line('stray', 0, 5000, 1000, 5000),
    ])
    expect(enclosedMeasure(doc, ['top', 'right', 'bottom', 'left'])).toMatchObject({ area: 12e6, perimeter: 14000, shapes: 1 })
    expect(enclosedMeasure(doc, ['top', 'right', 'bottom', 'left', 'terrace', 'stray'])).toMatchObject({ area: 14e6, shapes: 2 })
    // Three sides of it close nothing; nor does the drawing change.
    expect(enclosedMeasure(doc, ['top', 'right', 'bottom'])).toBeNull()
    expect(doc.nodes.top).toBeDefined()
  })

  it('joins no more than MAX_JOINED lines to measure them: a DXF imported is selected whole', () => {
    const loop = (sides: number) => {
      const corners = Array.from({ length: sides }, (_, i) => ({ x: Math.round(10000 * Math.cos((2 * Math.PI * i) / sides)), y: Math.round(10000 * Math.sin((2 * Math.PI * i) / sides)) }))
      const doc = applyOps(createDocument(), corners.map((p, i) => line(`l${i}`, p.x, p.y, corners[(i + 1) % sides].x, corners[(i + 1) % sides].y)))
      return enclosedMeasure(doc, corners.map((_, i) => `l${i}`))
    }
    expect(loop(MAX_JOINED)?.area).toBeCloseTo(Math.PI * 1e8, -6)
    expect(loop(MAX_JOINED + 1)).toBeNull()
  })
})
