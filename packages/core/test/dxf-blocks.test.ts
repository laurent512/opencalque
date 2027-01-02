import { describe, expect, it } from 'vitest'
import { applyOps, createDocument, nodePrimitives, toDXF, type NodeInput, type Op } from '../src'
import { standardRegistry } from '../../warehouse/src'
import { dxfEntities } from './dxf-read'

/* Furniture and components written to a DXF as CAD programs place their own: a block each, inserted wherever it is placed (#144). */

const registry = standardRegistry()
const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as NodeInput })

/** The blocks a DXF defines, by name, each with the types of what it draws. */
function blocksOf(dxf: string): Map<string, string[]> {
  const rows = dxf.split('\n').map((row) => row.trim())
  const pairs: [number, string][] = []
  for (let i = 0; i + 1 < rows.length; i += 2) pairs.push([Number(rows[i]), rows[i + 1]])
  const found = new Map<string, string[]>()
  let current: string[] | null = null
  pairs.forEach(([code, value], i) => {
    if (code !== 0) return
    if (value === 'BLOCK') {
      const name = pairs.slice(i + 1).find(([c]) => c === 2)![1]
      found.set(name, (current = []))
    } else if (value === 'ENDBLK') current = null
    else if (current) current.push(value)
  })
  return found
}

describe('objects in a DXF', () => {
  const doc = applyOps(createDocument(), [
    { op: 'add_layer', layer: { id: 'furniture', name: 'Furniture', color: '#3366cc' } },
    { op: 'add_node', node: { type: 'component', id: 'chair', name: 'Chair' } } as Op,
    { op: 'add_node', node: { type: 'rect', id: 'seat', parent: 'chair', x: -250, y: -250, width: 500, height: 500 } } as Op,
    add({ type: 'instance', id: 'one', component: 'chair', x: 1000, y: 1000, layer: 'furniture' }),
    add({ type: 'instance', id: 'two', component: 'chair', x: 3000, y: 1000, rotation: 90, flipX: true, scale: 2, layer: 'furniture' }),
    add({ type: 'parametric', id: 'bed', kind: 'furn.bed', props: {}, x: 0, y: 4000, layer: 'layer_1' }),
    add({ type: 'parametric', id: 'bed2', kind: 'furn.bed', props: {}, x: 4000, y: 4000, rotation: 180, layer: 'layer_1' }),
    add({ type: 'line', id: 'l', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 }, layer: 'layer_1' }),
  ])

  it('writes each component and each model once as a block, inserted wherever it is placed', () => {
    const dxf = toDXF(doc, 'page_1', registry)
    const blocks = blocksOf(dxf)
    expect(blocks.get('Chair')).toEqual(['LWPOLYLINE'])
    const beds = [...blocks.keys()].filter((name) => name.startsWith('Double bed') || name.startsWith('Bed'))
    expect(beds).toHaveLength(1)
    const inserts = dxfEntities(dxf).filter((e) => e.type === 'INSERT')
    expect(inserts.map((e) => e.value(2))).toEqual(['Chair', 'Chair', beds[0], beds[0]])
    // At its place, Y up; turned a quarter clockwise on screen (anticlockwise once Y is up), mirrored, twice as large.
    expect([inserts[0].value(10), inserts[0].value(20), inserts[0].value(8)]).toEqual(['1000', '-1000', 'Furniture'])
    expect([inserts[1].value(41), inserts[1].value(42), inserts[1].value(50)]).toEqual(['-2', '2', '270'])
    // What is not an object stays a line.
    expect(dxfEntities(dxf).filter((e) => e.type === 'LINE')).toHaveLength(1)
  })

  it('draws, once inserted, exactly what the object draws on the plan', () => {
    const dxf = toDXF(doc, 'page_1', registry)
    const rows = dxf.split('\n').map((row) => row.trim())
    const pairs: [number, string][] = []
    for (let i = 0; i + 1 < rows.length; i += 2) pairs.push([Number(rows[i]), rows[i + 1]])
    // The ends of the lines and the corners of the polylines of each block, in the block's own coordinates (Y up).
    const corners = new Map<string, number[][]>()
    let block: string | null = null
    let shape = ''
    pairs.forEach(([code, value], i) => {
      if (code === 0) shape = value
      if (code === 0 && value === 'BLOCK') corners.set((block = pairs.slice(i + 1).find(([c]) => c === 2)![1]), [])
      else if (code === 0 && value === 'ENDBLK') block = null
      else if (block && (shape === 'LWPOLYLINE' || shape === 'LINE') && (code === 10 || code === 11)) corners.get(block)!.push([Number(value), Number(pairs[i + 1][1])])
    })
    const inserts = dxfEntities(dxf).filter((e) => e.type === 'INSERT')
    const placed = (e: (typeof inserts)[number]) => {
      const [sx, sy, turn] = [41, 42, 50].map((code) => Number(e.value(code)))
      const a = (turn * Math.PI) / 180
      return corners.get(e.value(2)!)!.map(([x, y]) => {
        const [u, v] = [x * sx, y * sy]
        // Back to the drawing's Y down.
        return [Math.round(Number(e.value(10)) + u * Math.cos(a) - v * Math.sin(a)), Math.round(-(Number(e.value(20)) + u * Math.sin(a) + v * Math.cos(a)))]
      })
    }
    const drawnOf = (id: string) =>
      nodePrimitives(doc.nodes[id], { doc, registry, depth: 0 }).flatMap((p) => (p.kind === 'path' ? p.points.map((q) => [Math.round(q.x), Math.round(q.y)]) : []))
    // Each point of one within a millimetre of a point of the other, both ways (the DXF keeps a thousandth of a millimetre).
    const covers = (one: number[][], other: number[][]) => one.every(([x, y]) => other.some(([u, v]) => Math.abs(x - u) <= 1 && Math.abs(y - v) <= 1))
    const same = (one: number[][], other: number[][]) => covers(one, other) && covers(other, one)
    // The chair turned, mirrored and twice as large; the second bed turned round.
    expect(same(placed(inserts[1]), drawnOf('two'))).toBe(true)
    expect(same(placed(inserts[3]), drawnOf('bed2'))).toBe(true)
    expect(same(placed(inserts[2]), drawnOf('bed2'))).toBe(false)
  })

  it('draws in a block what is of its layer colour in the colour of the layer it is inserted on', () => {
    const dxf = toDXF(doc, 'page_1', registry)
    const rows = dxf.split('\n').map((row) => row.trim())
    const start = rows.findIndex((row, i) => row === 'Chair' && rows[i - 1] === '2' && rows.slice(i - 20, i).includes('BLOCK'))
    const block = rows.slice(start, rows.indexOf('ENDBLK', start))
    // On layer 0, with no colour of its own: it takes the insert's, Furniture's blue.
    const polyline = block.slice(block.indexOf('LWPOLYLINE'))
    expect(polyline[polyline.indexOf('8') + 1]).toBe('0')
    expect(polyline.slice(0, polyline.indexOf('AcDbPolyline'))).not.toContain('62')
  })

  it('writes only the layers chosen, hidden ones too', () => {
    const hidden = applyOps(doc, [{ op: 'update_layer', id: 'furniture', patch: { visible: false } }])
    expect(dxfEntities(toDXF(hidden, 'page_1', registry)).filter((e) => e.type === 'INSERT')).toHaveLength(2)
    const chosen = dxfEntities(toDXF(hidden, 'page_1', registry, { layers: ['furniture'] }))
    expect(chosen.map((e) => e.type)).toEqual(['INSERT', 'INSERT'])
    expect(chosen.every((e) => e.value(8) === 'Furniture')).toBe(true)
  })
})
