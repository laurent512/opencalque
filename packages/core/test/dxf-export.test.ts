import { describe, expect, it } from 'vitest'
import { applyOps, buildScene, createDocument, dxfOps, hatchStrokes, PATTERNS, patternAsLines, Registry, segmentsInside, toDXF, type NodeInput, type Op, type Vec2 } from '../src'
import { dxfEntities, dxfLines, polylinePoints } from './dxf-read'

const registry = new Registry()
const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as NodeInput })
const square = (size: number): Vec2[] => [{ x: 0, y: 0 }, { x: size, y: 0 }, { x: size, y: size }, { x: 0, y: size }]

/** Segments cut to an outline, each as x1 y1 x2 y2 from its lower end, the visible ones only. */
function drawn(strokes: [Vec2, Vec2][], outline: Vec2[]): number[][] {
  return strokes
    .flatMap(([a, b]) => segmentsInside(a, b, outline))
    .filter(([a, b]) => Math.hypot(a.x - b.x, a.y - b.y) > 0.5)
    .map(([a, b]) => (a.x < b.x || (a.x === b.x && a.y < b.y) ? [a.x, a.y, b.x, b.y] : [b.x, b.y, a.x, a.y]))
}
/** Whether two sets of strokes draw the same, each stroke of one within a twentieth of a millimetre of one of the other. */
function same(one: number[][], other: number[][]): boolean {
  if (one.length !== other.length) return false
  const near = (a: number[], b: number[]) => a.every((value, i) => Math.abs(value - b[i]) < 0.05)
  const left = [...other]
  return one.every((stroke) => {
    const i = left.findIndex((each) => near(each, stroke))
    if (i === -1) return false
    left.splice(i, 1)
    return true
  })
}
const total = (strokes: [Vec2, Vec2][], outline: Vec2[]) => strokes.flatMap(([a, b]) => segmentsInside(a, b, outline)).reduce((sum, [a, b]) => sum + Math.hypot(a.x - b.x, a.y - b.y), 0)

/** The lines a hatch of a DXF draws inside a rectangle, from the definition of its pattern, in the drawing's coordinates (Y down again). */
function hatchDraws(hatch: ReturnType<typeof dxfEntities>[number], outline: Vec2[]): [Vec2, Vec2][] {
  const codes = hatch.codes.slice(hatch.codes.findIndex(([code]) => code === 78) + 1)
  const out: [Vec2, Vec2][] = []
  for (let i = 0; i < codes.length; i++) {
    if (codes[i][0] !== 53) continue
    const value = (k: number) => Number(codes[i + k][1])
    const angle = (value(0) * Math.PI) / 180
    const [base, step] = [{ x: value(1), y: value(2) }, { x: value(3), y: value(4) }]
    const dashes = Array.from({ length: value(5) }, (_, k) => value(6 + k))
    const d = { x: Math.cos(angle), y: Math.sin(angle) }
    const period = dashes.reduce((sum, length) => sum + Math.abs(length), 0)
    // Far enough each way to cover the outline, which is near the origin.
    for (let k = -400; k <= 400; k++) {
      const start = { x: base.x + k * step.x, y: base.y + k * step.y }
      const at = (t: number): Vec2 => ({ x: start.x + d.x * t, y: -(start.y + d.y * t) })
      if (period === 0) {
        out.push([at(-50000), at(50000)])
        continue
      }
      const along = -(start.x * d.x + start.y * d.y)
      for (let t = along - 20000 - ((along - 20000) % period) - period * 2; t < along + 20000; ) {
        for (const length of dashes) {
          if (length > 0) out.push([at(t), at(t + length)])
          t += Math.abs(length)
        }
      }
    }
  }
  return out.filter((stroke) => segmentsInside(stroke[0], stroke[1], outline).length > 0)
}

describe('patterns as families of lines', () => {
  // Those whose strokes run along their lattice draw exactly what they draw; the scattered ones nearly.
  const exact = ['Lines', 'Cross', 'Earth', 'Stone', 'Steel', 'Glass', 'Zigzag', 'Dots', 'Planks', 'Tiles', 'Bricks', 'Herringbone', 'Basketweave', 'Hexagons']

  it.each(exact)('draws %s as its tile does', (kind) => {
    const definition = PATTERNS[kind]
    const lines = patternAsLines(definition)!
    const inner = square(2000).map((p) => ({ x: p.x + 500, y: p.y + 500 }))
    const frame = { x: 13, y: 7, rotation: 20 }
    const params = { spacing: definition.spacing, angle: definition.angle ?? 0 }
    const asTile = hatchStrokes(square(3000), definition, params, frame)
    const asLines = hatchStrokes(square(3000), { spacing: definition.spacing, lines }, params, frame)
    expect(same(drawn(asLines, inner), drawn(asTile, inner))).toBe(true)
  })

  it.each(Object.keys(PATTERNS).filter((kind) => !exact.includes(kind)))('draws %s nearly as its tile does, every stroke turned onto its lattice', (kind) => {
    const definition = PATTERNS[kind]
    const lines = patternAsLines(definition)
    expect(lines).not.toBeNull()
    // Two units each way, small enough for neither to be drawn coarser than asked (HATCH_LIMIT).
    const unit = definition.spacing
    const inner = square(1.5 * unit).map((p) => ({ x: p.x + unit / 4, y: p.y + unit / 4 }))
    const params = { spacing: unit, angle: definition.angle ?? 0 }
    const [tile, family] = [{ step: 0 }, { step: 0 }]
    const asTile = total(hatchStrokes(square(2 * unit), definition, params, { x: 0, y: 0 }, tile), inner)
    const asLines = total(hatchStrokes(square(2 * unit), { spacing: unit, lines: lines! }, params, { x: 0, y: 0 }, family), inner)
    expect([tile.step, family.step]).toEqual([unit, unit])
    expect(Math.abs(asLines - asTile) / asTile).toBeLessThan(0.01)
  })

  it('has none for a lattice of no area', () => {
    expect(patternAsLines({ spacing: 100, tile: { u: [1, 0], v: [2, 0], strokes: [[0, 0, 0.5, 0.5]] } })).toBeNull()
  })
})

describe('DXF export as CAD entities', () => {
  it('writes a pattern as one hatch of its shape, which draws what the app draws', () => {
    const doc = applyOps(createDocument(), [add({ type: 'rect', id: 'floor', x: 100, y: 200, width: 3000, height: 2000, style: { fill: '#ffffff', pattern: { kind: 'Bricks', angle: 30 } } })])
    const dxf = toDXF(doc, 'page_1', registry)
    const [hatch, ...more] = dxfEntities(dxf).filter((entity) => entity.type === 'HATCH')
    expect(more).toEqual([])
    expect(hatch.value(2)).toBe('OPENCALQUE_BRICKS')
    // The boundary, Y up.
    expect(polylinePoints({ ...hatch, codes: hatch.codes.slice(hatch.codes.findIndex(([code]) => code === 93), hatch.codes.findIndex(([code]) => code === 97)) })).toEqual([
      [100, -200],
      [3100, -200],
      [3100, -2200],
      [100, -2200],
    ])
    // No stroke of the pattern is a line of its own: the outline of the rectangle is all.
    expect(dxfLines(dxf)).toHaveLength(4)
    // Its lines, worked out from the definition as a CAD program does, are the strokes the app draws.
    const strokes = buildScene(doc, 'page_1', registry)[0].prims.filter((prim) => prim.kind === 'path' && prim.texture).map((prim) => (prim as { points: Vec2[] }).points as [Vec2, Vec2])
    const inner = [{ x: 300, y: 400 }, { x: 2900, y: 400 }, { x: 2900, y: 2000 }, { x: 300, y: 2000 }]
    expect(drawn(strokes, inner).length).toBeGreaterThan(100)
    expect(same(drawn(hatchDraws(hatch, inner), inner), drawn(strokes, inner))).toBe(true)
  })

  it('lays the hatch of a wall from its material, and reads it back as a pattern', () => {
    const doc = applyOps(createDocument(), [
      { op: 'add_material', material: { id: 'concrete', name: 'Concrete', fill: '#ffffff', pattern: { kind: 'Concrete' } } },
      add({ type: 'wall', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 200, material: 'concrete' }),
    ])
    const dxf = toDXF(doc, 'page_1', registry)
    const hatches = dxfEntities(dxf).filter((entity) => entity.type === 'HATCH')
    expect(hatches.map((hatch) => hatch.value(2))).toEqual(['OPENCALQUE_CONCRETE'])
    // The stones are not written one by one: the wall is its outline and its hatch.
    expect(dxfLines(dxf)).toHaveLength(4)
    const back = applyOps(createDocument(), dxfOps(createDocument(), 'page_1', dxf).ops)
    expect(Object.values(back.nodes).some((node) => node.type === 'polyline' && node.style?.pattern !== undefined)).toBe(true)
  })

  it('writes a line drawn as a whole as a polyline, closed when it is', () => {
    const doc = applyOps(createDocument(), [
      add({ type: 'polyline', points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 500 }], closed: true }),
      add({ type: 'polyline', points: [{ x: 0, y: 2000 }, { x: 1000, y: 2500 }, { x: 2000, y: 2000 }], smooth: true }),
      add({ type: 'ellipse', cx: 0, cy: 5000, rx: 800, ry: 400, rotation: 30 }),
    ])
    const entities = dxfEntities(toDXF(doc, 'page_1', registry))
    const polylines = entities.filter((entity) => entity.type === 'LWPOLYLINE')
    expect(polylines.map((polyline) => polyline.value(70))).toEqual(['1', '0'])
    expect(polylinePoints(polylines[0])).toEqual([[0, 0], [1000, 0], [1000, -500]])
    // A curve is one polyline through many points.
    expect(polylinePoints(polylines[1]).length).toBeGreaterThan(10)
    expect(entities.filter((entity) => entity.type === 'LINE')).toEqual([])
    // An ellipse is one: its centre, its major axis turned (Y up) and the ratio of its axes.
    const [ellipse] = entities.filter((entity) => entity.type === 'ELLIPSE')
    expect([10, 20, 11, 21, 40].map((code) => Number(ellipse.value(code)))).toEqual([0, -5000, 692.82, -400, 0.5])
  })

  it('writes dimensions as dimensions, each with its picture, in a style named after its own, and reads them back', () => {
    const doc = applyOps(createDocument(), [
      { op: 'add_layer', layer: { id: 'notes', name: 'Cotes' } },
      { op: 'add_dimension_style', dimensionStyle: { id: 'metres', name: 'Plan à 1:50', unit: 'm', decimals: 2, size: 120, startMarker: 'tick', endMarker: 'tick', markerSize: 80 } },
      add({ type: 'group', id: 'chain', name: 'Dimension chain' }),
      { op: 'add_node', node: { type: 'dimension', parent: 'chain', layer: 'notes', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, offset: -600, dimensionStyle: 'metres' } as NodeInput },
      { op: 'add_node', node: { type: 'dimension', parent: 'chain', layer: 'notes', a: { x: 4000, y: 0 }, b: { x: 6500, y: 0 }, offset: -600, dimensionStyle: 'metres' } as NodeInput },
      add({ type: 'radialDimension', centre: { x: 0, y: 5000 }, at: { x: 1000, y: 5000 } }),
      add({ type: 'angleDimension', centre: { x: 0, y: 9000 }, a: { x: 1000, y: 9000 }, b: { x: 0, y: 8000 }, radius: 600 }),
    ])
    const dxf = toDXF(doc, 'page_1', registry)
    const entities = dxfEntities(dxf)
    const dimensions = entities.filter((entity) => entity.type === 'DIMENSION')
    expect(dimensions.map((dimension) => [dimension.value(8), dimension.value(2), Number(dimension.value(70)) & 7, dimension.value(3)])).toEqual([
      ['Cotes', '*D1', 1, 'Plan a 1_50'],
      ['Cotes', '*D2', 1, 'Plan a 1_50'],
      ['0', '*D3', 4, 'OpenCalque'],
      ['0', '*D4', 5, 'OpenCalque'],
    ])
    // What it measures, Y up, and the length the program shows, its own.
    expect([13, 23, 14, 24, 10, 20, 42].map((code) => Number(dimensions[1].value(code)))).toEqual([4000, 0, 6500, 0, 6500, 600, 2500])
    expect(dimensions[1].value(1)).toBe('')
    // Their lines, ticks and texts are in their pictures, not loose in the drawing.
    expect(entities.filter((entity) => entity.type !== 'DIMENSION')).toEqual([])
    expect(dxf).toContain('\n2\n*D1\n70\n1\n')
    // The style shows metres with two decimals, ticks, and the text above the line.
    const style = dxf.slice(dxf.indexOf('\n2\nPlan a 1_50\n'))
    for (const [code, value] of [[144, '0.001'], [271, '2'], [142, '40'], [77, '1'], [140, '86.4']]) expect(style).toContain(`\n${code}\n${value}\n`)
    // Read back: the same dimensions, in metres, with ticks.
    const back = applyOps(createDocument(), dxfOps(createDocument(), 'page_1', dxf).ops)
    const linear = Object.values(back.nodes).filter((node) => node.type === 'dimension')
    expect(linear.map((node) => ({ a: (node as any).a, b: (node as any).b, offset: (node as any).offset, unit: (node as any).unit, startMarker: (node as any).startMarker }))).toEqual([
      { a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, offset: -600, unit: 'm', startMarker: 'tick' },
      { a: { x: 4000, y: 0 }, b: { x: 6500, y: 0 }, offset: -600, unit: 'm', startMarker: 'tick' },
    ])
  })

  it('writes the text of a dimension the DXF cannot work out as it is, the height of an opening under the line', () => {
    const doc = applyOps(createDocument(), [
      add({ type: 'dimension', a: { x: 0, y: 0 }, b: { x: 2015, y: 0 }, offset: 500, unit: 'din' }),
      add({ type: 'dimension', a: { x: 0, y: 2000 }, b: { x: 3000, y: 2000 }, offset: 500, text: 'Façade' }),
    ])
    const dimensions = dxfEntities(toDXF(doc, 'page_1', registry)).filter((entity) => entity.type === 'DIMENSION')
    expect(dimensions.map((dimension) => dimension.value(1))).toEqual(['2,01\\U+2075', 'Fa\\U+00E7ade'])
  })

  it('puts each thing of a group on its own layer', () => {
    const doc = applyOps(createDocument(), [
      { op: 'add_layer', layer: { id: 'walls', name: 'Walls' } },
      { op: 'add_layer', layer: { id: 'furniture', name: 'Furniture' } },
      add({ type: 'group', id: 'g' }),
      { op: 'add_node', node: { type: 'line', parent: 'g', layer: 'walls', a: { x: 0, y: 0 }, b: { x: 1000, y: 0 } } as NodeInput },
      { op: 'add_node', node: { type: 'line', parent: 'g', layer: 'furniture', a: { x: 0, y: 500 }, b: { x: 1000, y: 500 } } as NodeInput },
    ])
    expect(dxfEntities(toDXF(doc, 'page_1', registry)).map((entity) => entity.value(8))).toEqual(['Walls', 'Furniture'])
  })

  it('joins the outline of walls into one polyline round them', () => {
    const doc = applyOps(createDocument(), [
      add({ type: 'wall', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 200 }),
      add({ type: 'wall', a: { x: 4000, y: 0 }, b: { x: 4000, y: 3000 }, thickness: 200 }),
      add({ type: 'wall', a: { x: 4000, y: 3000 }, b: { x: 0, y: 3000 }, thickness: 200 }),
      add({ type: 'wall', a: { x: 0, y: 3000 }, b: { x: 0, y: 0 }, thickness: 200 }),
    ])
    const polylines = dxfEntities(toDXF(doc, 'page_1', registry)).filter((entity) => entity.type === 'LWPOLYLINE')
    // Outside and inside, each one closed polyline of four corners.
    expect(polylines.map((polyline) => [polyline.value(70), polylinePoints(polyline).length])).toEqual([
      ['1', 4],
      ['1', 4],
    ])
  })
})
