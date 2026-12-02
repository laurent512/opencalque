import { describe, expect, it } from 'vitest'
import { applyOps, buildScene, createDocument, FORMAT_VERSION, kindOf, parseDocument, printedScene, Registry, sceneBounds, serializeDocument, toSVG, transformOps, type Document, type Op } from '../src'

/** Radius and angle dimensions, and construction lines: how they draw, turn and are written. */

const registry = new Registry()
const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } }) as Op
const one = (node: Record<string, unknown>) => applyOps(createDocument(), [add({ id: 'it', ...node })])
const prims = (doc: Document) => buildScene(doc, 'page_1', registry)[0].prims as any[]
const texts = (doc: Document) => prims(doc).filter((p) => p.kind === 'text').map((p) => p.text)

describe('radius dimension', () => {
  const radial = (extra: Record<string, unknown> = {}) => one({ type: 'radialDimension', centre: { x: 0, y: 0 }, at: { x: 1200, y: 0 }, ...extra })

  it('writes R and the radius at the end of its leader, an arrow on the arc', () => {
    expect(texts(radial())).toEqual(['R1200'])
    const [leader, arrow] = prims(radial({ leader: 500 }))
    // From the arc, out 500, then level under the words.
    expect(leader.points.slice(0, 2)).toEqual([{ x: 1200, y: 0 }, { x: 1700, y: 0 }])
    expect(arrow).toMatchObject({ kind: 'path', closed: true })
    expect(arrow.points[0]).toEqual({ x: 1200, y: 0 })
  })

  it('writes the radius in its unit, or what it is told to', () => {
    expect(texts(radial({ unit: 'm', decimals: 2 }))).toEqual(['R1.20'])
    expect(texts(radial({ text: 'R ext.' }))).toEqual(['R ext.'])
  })

  it('sets its leader by its handle, and turns and scales with what it measures', () => {
    const node = radial().nodes.it as any
    expect(kindOf(node).moveHandle!(node, 1, { x: 2000, y: 50 })).toEqual({ leader: 800 })
    const doc = radial()
    const turned = applyOps(doc, transformOps(doc, [doc.nodes.it], { pivot: { x: 0, y: 0 }, rotation: 90 }, registry)).nodes.it as any
    expect(turned.at.x).toBeCloseTo(0)
    expect(turned.at.y).toBeCloseTo(1200)
  })
})

describe('angle dimension', () => {
  // Two lines from the origin: one to the right, one down (clockwise on screen, Y down): 90°.
  const angle = (extra: Record<string, unknown> = {}) => one({ type: 'angleDimension', centre: { x: 0, y: 0 }, a: { x: 2000, y: 0 }, b: { x: 0, y: 2000 }, radius: 1000, ...extra })

  it('writes the angle clockwise from its first line to its second, in degrees', () => {
    expect(texts(angle())).toEqual(['90°'])
    expect(texts(angle({ a: { x: 0, y: 2000 }, b: { x: 2000, y: 0 } }))).toEqual(['270°'])
    expect(texts(angle({ b: { x: 1000, y: 1000 }, decimals: 1 }))).toEqual(['45.0°'])
  })

  it('draws its arc at its radius, and extension lines only where the arc lies past the points', () => {
    const arc = prims(angle()).find((p) => p.kind === 'path' && p.points.length > 2)
    for (const p of arc.points) expect(Math.hypot(p.x, p.y)).toBeCloseTo(1000)
    // The points are 2 m out and the arc 1 m: no extension line. At 3 m, one along each line.
    const paths = (doc: Document) => prims(doc).filter((p) => p.kind === 'path' && p.points.length === 2 && !p.closed)
    expect(paths(angle())).toHaveLength(0)
    expect(paths(angle({ radius: 3000 }))).toHaveLength(2)
  })

  it('measures the same angle once mirrored, and sets its radius by the handle in the middle of its arc', () => {
    const doc = angle()
    const mirrored = applyOps(doc, transformOps(doc, [doc.nodes.it], { pivot: { x: 0, y: 0 }, mirror: true }, registry))
    expect(texts(mirrored)).toEqual(['90°'])
    const node = doc.nodes.it as any
    expect(kindOf(node).handles!(node).length).toBe(4)
    expect(kindOf(node).moveHandle!(node, 3, { x: 1500, y: 0 })).toEqual({ radius: 1500 })
  })
})

describe('construction line', () => {
  const guide = () => one({ type: 'construction', a: { x: 0, y: 0 }, b: { x: 1000, y: 0 } })

  it('is drawn far past its two points, dashed, yet its box is only between them', () => {
    const scene = buildScene(guide(), 'page_1', registry)
    const [between, before, after] = scene[0].prims as any[]
    expect(between.points).toEqual([{ x: 0, y: 0 }, { x: 1000, y: 0 }])
    expect(before.points[0].x).toBeLessThan(-100000)
    expect(after.points[1].x).toBeGreaterThan(100000)
    expect(between.dash).toBeDefined()
    // Picked all along, past its points too.
    expect(scene[0].reach!.maxX).toBeGreaterThan(100000)
    expect(sceneBounds(scene)).toEqual({ minX: 0, minY: 0, maxX: 1000, maxY: 0 })
  })

  it('is never printed nor exported, not even with the marks of views', () => {
    const scene = buildScene(guide(), 'page_1', registry)
    expect(printedScene(scene)).toEqual([])
    expect(printedScene(scene, true)).toEqual([])
    expect(toSVG(guide(), 'page_1', registry)).not.toContain('100000')
  })
})

describe('the format', () => {
  it('writes a drawing with any of them as the version that knows them, and reads it back', () => {
    for (const node of [
      { type: 'radialDimension', centre: { x: 0, y: 0 }, at: { x: 1, y: 0 } },
      { type: 'angleDimension', centre: { x: 0, y: 0 }, a: { x: 1, y: 0 }, b: { x: 0, y: 1 }, radius: 10 },
      { type: 'construction', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } },
    ]) {
      const json = serializeDocument(one(node))
      expect(JSON.parse(json).version).toBe(11)
      expect(parseDocument(JSON.parse(json)).nodes.it).toMatchObject(node)
    }
    expect(FORMAT_VERSION).toBeGreaterThanOrEqual(11)
    expect(JSON.parse(serializeDocument(createDocument())).version).toBeLessThan(11)
  })
})
