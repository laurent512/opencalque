import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import {
  applyOps,
  buildScene,
  createDocument,
  elevationPrimitives,
  enclosedMeasure,
  FORMAT_VERSION,
  hitTest,
  massing,
  NewerFormatError,
  parseDocument,
  primitiveBounds,
  Registry,
  serializeDocument,
  slabUnderRoom,
  transformOps,
  type Document,
  type NodeOf,
  type Op,
  type Primitive,
} from '../src'

/*
 * Slabs (#107): a floor drawn by its outline, as thick as it says, its top `height` over the floor
 * of its plan. A thin outline on the plan; a band at its height in elevations and sections, cut in
 * its material; a solid in 3D, cut where a stair or an opening goes through it.
 */
const registry = new Registry().use(architecture)

const wall = (id: string, parent: string, a: [number, number], b: [number, number], thickness = 200): Op => ({
  op: 'add_node',
  node: { type: 'wall', id, parent, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness } as never,
})
const square = (prefix: string, parent: string): Op[] => [
  wall(`${prefix}n`, parent, [0, 0], [5000, 0]),
  wall(`${prefix}e`, parent, [5000, 0], [5000, 4000]),
  wall(`${prefix}s`, parent, [5000, 4000], [0, 4000]),
  wall(`${prefix}w`, parent, [0, 4000], [0, 0]),
]
/** Out to the outer faces of `square`'s walls. */
const footprint = [
  { x: -100, y: -100 },
  { x: 5100, y: -100 },
  { x: 5100, y: 4100 },
  { x: -100, y: 4100 },
]
const slab = (id: string, parent: string, extra: Record<string, unknown> = {}): Op => ({ op: 'add_node', node: { type: 'slab', id, parent, points: footprint, thickness: 250, ...extra } as never })

/** Two levels of 2.70 m, the same square of walls on each, a slab under each. */
const house = (extra: Record<string, unknown> = {}): Document =>
  applyOps(createDocument('House'), [
    { op: 'add_node', node: { type: 'level', id: 'l0', parent: 'page_1', name: 'Level 0', height: 2700 } as never },
    { op: 'add_node', node: { type: 'level', id: 'l1', parent: 'page_1', name: 'Level 1', height: 2700 } as never },
    slab('s0', 'l0'),
    ...square('g', 'l0'),
    slab('s1', 'l1', extra),
    ...square('u', 'l1'),
  ])

/** A section across the house at x = 2500, looking west, showing the level above too. */
const withSection = (doc: Document): Document =>
  applyOps(doc, [{ op: 'add_node', node: { type: 'elevation', id: 'cut', parent: 'l0', a: { x: 2500, y: 5000 }, b: { x: 2500, y: -1000 }, depth: 6000, x: 0, y: 10000, modifiers: [{ type: 'levels', params: { levels: { l1: true } } }] } as never }])

/** The boxes of the closed shapes a view draws filled with `fill`, up from its floor line (mm, Y up), rounded. */
function bands(doc: Document, fill: string): [number, number][] {
  const view = doc.nodes.cut as NodeOf<'elevation'>
  return elevationPrimitives(view, doc, registry)
    .filter((p): p is Extract<Primitive, { kind: 'path' }> => p.kind === 'path' && !!p.closed && p.fill === fill)
    .map((p) => primitiveBounds(p)!)
    .filter((box) => box.maxX - box.minX > 3000)
    .map((box): [number, number] => [Math.round(view.y - box.maxY), Math.round(view.y - box.minY)])
    .sort((a, b) => a[0] - b[0])
}

describe('a slab', () => {
  it('is drawn on the plan as its outline alone, thin and unfilled, picked by its edge', () => {
    const doc = house()
    const item = buildScene(doc, 'l0', registry).find((one) => one.id === 's0')!
    expect(item.prims).toHaveLength(1)
    expect(item.prims[0]).toMatchObject({ kind: 'path', closed: true, fill: 'none' })
    expect((item.prims[0] as { strokeWidth?: number }).strokeWidth).toBeLessThan(1)
  })

  it('of a material, is filled on the plan with its colour and pattern, laid as a floor, under what is on it and not clicked', () => {
    const doc = { ...house(), materials: { conc: { id: 'conc', name: 'Concrete', fill: '#d0d0d0', pattern: { kind: 'Concrete' } } } } as Document
    const made = applyOps(doc, [{ op: 'update_node', id: 's0', patch: { material: 'conc' } }])
    const scene = buildScene(made, 'l0', registry)
    const prims = scene.find((one) => one.id === 's0')!.prims
    const paths = prims.filter((p): p is Extract<Primitive, { kind: 'path' }> => p.kind === 'path')
    // Its floor, in the material's colour, painted with the floors of rooms.
    expect(paths.filter((p) => p.fill === '#d0d0d0')).toEqual([expect.objectContaining({ closed: true, backdrop: 'floor', stroke: 'none' })])
    // The strokes of its pattern, as a floor's, and once only: not laid again on its outline.
    const strokes = paths.filter((p) => p.texture)
    expect(strokes.length).toBeGreaterThan(0)
    expect(strokes.every((p) => p.backdrop === 'floor')).toBe(true)
    expect(new Set(strokes.map((p) => JSON.stringify(p.points))).size).toBe(strokes.length)
    // Its outline still thin and unfilled.
    expect(paths.filter((p) => p.fill === 'none' && !p.texture && !p.backdrop)).toEqual([expect.objectContaining({ closed: true, strokeWidth: 0.75 })])
    // A click inside it is for what lies on it; on its edge, it is the slab.
    expect(hitTest(scene.filter((one) => one.id === 's0'), { x: 2500, y: 2000 }, 5)).toBeNull()
    expect(hitTest(scene.filter((one) => one.id === 's0'), { x: 2500, y: -100 }, 5)?.id).toBe('s0')
  })

  it('is cut in a section as a band from its top down its thickness: in the grey of cut walls, or in its material', () => {
    const doc = withSection(house())
    // The slab of the ground floor under its floor; the one of the floor above under that floor, 2.70 m up.
    const grey = bands(doc, '#e8ecf1')
    expect(grey).toContainEqual([-250, 0])
    expect(grey).toContainEqual([2450, 2700])
    // Of a material: its colour, and the strokes of its pattern inside the band.
    const made = { ...withSection(house({ material: 'conc' })), materials: { conc: { id: 'conc', name: 'Concrete', fill: '#d0d0d0', pattern: { kind: 'Concrete' } } } } as Document
    expect(bands(made, '#d0d0d0')).toEqual([[2450, 2700]])
    const view = made.nodes.cut as NodeOf<'elevation'>
    const strokes = elevationPrimitives(view, made, registry).filter((p) => p.kind === 'path' && p.texture && p.clip)
    expect(strokes.length).toBeGreaterThan(0)
  })

  it('stands at its height: raised, it is a platform over the floor', () => {
    const doc = withSection(house({ height: 600, thickness: 150 }))
    expect(bands(doc, '#e8ecf1')).toContainEqual([2700 + 450, 2700 + 600])
  })

  it('is seen beyond the line of an elevation as a face is, over the walls it runs along', () => {
    // Looking north at the house from the south, outside it: every slab is beyond the line.
    const doc = applyOps(house(), [{ op: 'add_node', node: { type: 'elevation', id: 'cut', parent: 'l0', a: { x: -1000, y: 5000 }, b: { x: 6000, y: 5000 }, depth: 7000, x: 0, y: 10000, modifiers: [{ type: 'levels', params: { levels: { l1: true } } }] } as never }])
    expect(bands(doc, '#e8ecf1')).toEqual([])
    const seen = bands(doc, '#ffffff')
    expect(seen).toContainEqual([-250, 0])
    expect(seen).toContainEqual([2450, 2700])
    // Painted after the face of the wall under it, which it hides where it runs across.
    const view = doc.nodes.cut as NodeOf<'elevation'>
    const prims = elevationPrimitives(view, doc, registry)
    const at = (lo: number, hi: number) => prims.findIndex((p) => p.kind === 'path' && p.closed && p.fill === '#ffffff' && Math.round(view.y - primitiveBounds(p)!.maxY) === lo && Math.round(view.y - primitiveBounds(p)!.minY) === hi)
    expect(at(2450, 2700)).toBeGreaterThan(at(0, 2700))
  })

  it('changes the views that see it when it changes', () => {
    const doc = withSection(house())
    const view = () => doc.nodes.cut as NodeOf<'elevation'>
    const before = bands(doc, '#e8ecf1')
    elevationPrimitives(view(), doc, registry)
    const thicker = applyOps(doc, [{ op: 'update_node', id: 's1', patch: { thickness: 400 } }])
    expect(bands(thicker, '#e8ecf1')).not.toEqual(before)
    expect(bands(thicker, '#e8ecf1')).toContainEqual([2300, 2700])
  })

  it('is raised in 3D from its top down its thickness, cut where a stair or an opening comes up through it', () => {
    const opening = (id: string, parent: string, type: string, x: number): Op => ({ op: 'add_node', node: { type: 'parametric', id, parent, kind: 'arch.slabopening', x, y: 2000, props: { type, width: 400, length: 400 } } as never })
    const doc = applyOps(house(), [
      // Through the ceiling of the ground floor, which is the floor above: it cuts the slab of the level above.
      opening('dd', 'l0', 'Ceiling opening', 1000),
      // Through the floor of the level above: its own slab.
      opening('bd', 'l1', 'Floor opening', 3000),
    ])
    const lower = massing(doc, 'l0', registry).filter((solid) => solid.role === 'slab')
    expect(lower).toMatchObject([{ node: 's0', bottom: -250, top: 0 }])
    expect(lower[0].holes).toBeUndefined()
    const upper = massing(doc, 'l1', registry).filter((solid) => solid.role === 'slab')
    expect(upper).toHaveLength(1)
    expect(upper[0].holes?.map((hole) => Math.round(hole.reduce((sum, p) => sum + p.x, 0) / hole.length)).sort()).toEqual([1000, 3000])
  })

  it('moves, turns and scales by its outline, its thickness scaled with it', () => {
    const doc = house()
    const turned = applyOps(doc, transformOps(doc, [doc.nodes.s0], { pivot: { x: 0, y: 0 }, rotation: 90 }, registry))
    expect((turned.nodes.s0 as NodeOf<'slab'>).points[1]).toMatchObject({ x: 100 })
    const scaled = applyOps(doc, transformOps(doc, [doc.nodes.s0], { pivot: { x: 0, y: 0 }, scale: 2 }, registry))
    expect((scaled.nodes.s0 as NodeOf<'slab'>).thickness).toBe(500)
  })

  it('says its area and perimeter as a shape does', () => {
    expect(enclosedMeasure(house(), ['s0'])).toMatchObject({ area: 5200 * 4200, perimeter: 2 * (5200 + 4200) })
  })

  it('is written as format 18, which 2.22 refuses rather than half-read; a drawing without one, as before', () => {
    expect(FORMAT_VERSION).toBe(19)
    expect(JSON.parse(serializeDocument(house())).version).toBe(18)
    const without = applyOps(house(), [{ op: 'remove_node', id: 's0' }, { op: 'remove_node', id: 's1' }])
    expect(JSON.parse(serializeDocument(without)).version).toBe(17)
    expect(parseDocument(JSON.parse(serializeDocument(house()))).nodes.s1).toMatchObject({ type: 'slab', thickness: 250 })
    expect(() => parseDocument({ ...JSON.parse(serializeDocument(house())), version: FORMAT_VERSION + 1 })).toThrow(NewerFormatError)
  })

  it('refuses an outline of fewer than three points, and no thickness', () => {
    expect(() => applyOps(house(), [{ op: 'add_node', node: { type: 'slab', parent: 'l0', points: footprint.slice(0, 2), thickness: 200 } as never }])).toThrow()
    expect(() => applyOps(house(), [{ op: 'add_node', node: { type: 'slab', parent: 'l0', points: footprint, thickness: 0 } as never }])).toThrow()
  })
})

describe('the slab under a room', () => {
  const plan = (ops: Op[]) => applyOps(createDocument('Plan'), ops)
  const box = (points: { x: number; y: number }[] | null) => points && [Math.min(...points.map((p) => p.x)), Math.min(...points.map((p) => p.y)), Math.max(...points.map((p) => p.x)), Math.max(...points.map((p) => p.y))]

  it('goes out to the outer faces of the walls round it, the outer corners filled', () => {
    const doc = plan(square('w', 'page_1'))
    const outline = slabUnderRoom(doc, 'page_1', { x: 2500, y: 2000 })!
    expect(outline).toHaveLength(4)
    expect(box(outline)).toEqual([-100, -100, 5100, 4100])
  })

  it('takes each wall at its own thickness, the wall between two rooms whole', () => {
    const doc = plan([
      wall('n', 'page_1', [0, 0], [8000, 0], 300),
      wall('e', 'page_1', [8000, 0], [8000, 4000], 300),
      wall('s', 'page_1', [8000, 4000], [0, 4000], 300),
      wall('w', 'page_1', [0, 4000], [0, 0], 300),
      wall('m', 'page_1', [5000, 0], [5000, 4000], 100),
    ])
    expect(box(slabUnderRoom(doc, 'page_1', { x: 2000, y: 2000 }))).toEqual([-150, -150, 5050, 4150])
    expect(box(slabUnderRoom(doc, 'page_1', { x: 6000, y: 2000 }))).toEqual([4950, -150, 8150, 4150])
  })

  it('follows a room of any shape: an L keeps its inner corner', () => {
    const doc = plan([
      wall('a', 'page_1', [0, 0], [6000, 0]),
      wall('b', 'page_1', [6000, 0], [6000, 3000]),
      wall('c', 'page_1', [6000, 3000], [3000, 3000]),
      wall('d', 'page_1', [3000, 3000], [3000, 6000]),
      wall('e', 'page_1', [3000, 6000], [0, 6000]),
      wall('f', 'page_1', [0, 6000], [0, 0]),
    ])
    const outline = slabUnderRoom(doc, 'page_1', { x: 1000, y: 1000 })!
    expect(outline).toHaveLength(6)
    expect(outline).toContainEqual({ x: 3100, y: 3100 })
    expect(box(outline)).toEqual([-100, -100, 6100, 6100])
  })

  it('is none outside every room', () => {
    expect(slabUnderRoom(plan(square('w', 'page_1')), 'page_1', { x: -2000, y: 2000 })).toBeNull()
  })
})
