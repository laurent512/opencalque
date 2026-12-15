import { describe, expect, it } from 'vitest'
import { applyOps, createDocument, PRINT_MM_PER_PIXEL, Registry, sheetSVG, svgBox, svgScale, toSVG, type Op } from '../src'

const registry = new Registry()
const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } } as Op)

// An A3 at 1:50, a line on it and one off it, and another A3 at 1:100.
const doc = applyOps(createDocument('Sheets'), [
  add({ type: 'paper', id: 'a3', x: 0, y: 0, width: 21000, height: 14850, scale: 50 }),
  add({ type: 'paper', id: 'other', x: 0, y: 30000, width: 42000, height: 29700, scale: 100 }),
  add({ type: 'paper', id: 'third', x: 50000, y: 0, width: 21000, height: 14850, scale: 50 }),
  add({ type: 'line', id: 'on', a: { x: 1000, y: 1000 }, b: { x: 9000, y: 1000 }, style: { stroke: '#ff0000', strokeWidth: 2 } }),
  add({ type: 'line', id: 'over', a: { x: 20000, y: 5000 }, b: { x: 25000, y: 5000 } }),
])

describe('a sheet as a picture', () => {
  it('is the size of its paper, its lines as wide as they print, cut at its edge', () => {
    const svg = sheetSVG(doc, 'a3', registry)
    expect(svg).toContain('width="420mm" height="297mm" viewBox="0 0 21000 14850"')
    expect(svgBox(svg)).toEqual({ minX: 0, minY: 0, maxX: 21000, maxY: 14850 })
    // Two pixels of line: half a millimetre on paper, 25 mm of drawing at 1:50.
    expect(svg).toContain(`stroke="#ff0000" stroke-width="${2 * PRINT_MM_PER_PIXEL * 50}"`)
    expect(svg).not.toContain('non-scaling-stroke')
    expect(svg).toContain('<g clip-path="url(#sheet)">')
    // What lies on the other sheets is not on it.
    expect(sheetSVG(doc, 'other', registry)).not.toContain('#ff0000')
  })

  it('states the size of a page at the scale most of its sheets have, and only when asked', () => {
    expect(svgScale(doc, 'page_1')).toBe(50)
    expect(svgScale(createDocument('Empty'), 'page_1')).toBe(100)
    const page = toSVG(doc, 'page_1', registry, { scale: 50 })
    const box = svgBox(page)
    expect(page).toContain(`width="${Math.round(((box.maxX - box.minX) / 50) * 1000) / 1000}mm"`)
    expect(toSVG(doc, 'page_1', registry)).not.toMatch(/<svg[^>]* width=/)
    expect(toSVG(doc, 'page_1', registry)).toContain('non-scaling-stroke')
  })
})
