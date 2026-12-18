import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import {
  applyOps,
  buildScene,
  createDocument,
  cutOut,
  elevationPrimitives,
  floorArea,
  levelFloor,
  oneRing,
  massing,
  parseDocument,
  primitiveBounds,
  quantities,
  Registry,
  roomAt,
  serializeDocument,
  type Document,
  type NodeOf,
  type Op,
  type Primitive,
} from '../src'

/*
 * Floor openings: a slab marked `hole`, an outline where the floor of its plan is open to the
 * level under it (a stairwell larger than its stair, a double-height space). Drawn on the plan
 * crossed, no floor showing in it; left out of the area of the rooms it lies in; cut out of the
 * level's own floor, of the slabs drawn on its plan and of the ceilings under it.
 */
const registry = new Registry().use(architecture)

const wall = (id: string, parent: string, a: [number, number], b: [number, number]): Op => ({
  op: 'add_node',
  node: { type: 'wall', id, parent, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200 } as never,
})
/** Walls 200 thick round 5000 × 4000 on their lines: a floor of 4800 × 3800 inside them. */
const square = (prefix: string, parent: string): Op[] => [
  wall(`${prefix}n`, parent, [0, 0], [5000, 0]),
  wall(`${prefix}e`, parent, [5000, 0], [5000, 4000]),
  wall(`${prefix}s`, parent, [5000, 4000], [0, 4000]),
  wall(`${prefix}w`, parent, [0, 4000], [0, 0]),
]
const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
]
/** An opening of 1 m × 2 m inside the room upstairs. */
const opening = (points = rect(1000, 1000, 2000, 3000), extra: Record<string, unknown> = {}): Op => ({ op: 'add_node', node: { type: 'slab', id: 'hole', parent: 'l1', points, hole: true, ...extra } as never })
/** A straight stair on the ground floor, going up under the opening. */
const stair: Op = { op: 'add_node', node: { type: 'parametric', id: 'stair', parent: 'l0', kind: 'arch.stair', x: 1500, y: 2000, rotation: 0, props: {} } as never }

/** Two levels of 2.70 m on a slab of 250, the same square of walls on each, a room in each. */
const house = (...more: Op[]): Document =>
  applyOps(createDocument('House'), [
    { op: 'add_node', node: { type: 'level', id: 'l0', parent: 'page_1', name: 'Level 0', height: 2700, slab: 250 } as never },
    { op: 'add_node', node: { type: 'level', id: 'l1', parent: 'page_1', name: 'Level 1', height: 2700, slab: 250 } as never },
    ...square('g', 'l0'),
    ...square('u', 'l1'),
    { op: 'add_node', node: { type: 'room', id: 'r0', parent: 'l0', x: 4000, y: 2000, name: 'Hall' } as never },
    { op: 'add_node', node: { type: 'room', id: 'r1', parent: 'l1', x: 4000, y: 2000, name: 'Landing' } as never },
    ...more,
  ])

/** The area a ring goes round, in mm². */
const ringArea = (ring: { x: number; y: number }[]) => Math.abs(ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0)) / 2

const paths = (prims: Primitive[]) => prims.filter((p): p is Extract<Primitive, { kind: 'path' }> => p.kind === 'path')

describe('a floor opening', () => {
  it('is drawn on the plan as its outline crossed, when it says so, the floor of the room it lies in left out of it', () => {
    const doc = house(stair, opening(undefined, { inside: 'cross' }))
    const scene = buildScene(doc, 'l1', registry)
    const prims = paths(scene.find((one) => one.id === 'hole')!.prims)
    expect(prims.filter((p) => p.closed)).toEqual([expect.objectContaining({ fill: 'none' })])
    // Its two diagonals, cut to it; nothing filled, so that the level under shows through it.
    expect(prims.filter((p) => !p.closed)).toHaveLength(2)
    expect(prims.filter((p) => !p.closed).every((p) => p.clip?.length === 1)).toBe(true)
    expect(prims.some((p) => p.backdrop)).toBe(false)
    // The room's floor goes round it: one outline, its area the room's less the opening.
    const floors = paths(scene.find((one) => one.id === 'r1')!.prims).filter((p) => p.backdrop === 'floor')
    expect(floors).toHaveLength(1)
    expect(ringArea(floors[0].points) / 1e6).toBeCloseTo(16.24, 2)
    expect(floors[0].points.some((p) => p.x === 1500 && p.y === 2000)).toBe(false)
  })

  it('shows what stands on the level below through it by default, cut to it, faded, printed with it; with the cross when it says both', () => {
    const doc = house(stair, opening())
    const prims = paths(buildScene(doc, 'l1', registry).find((one) => one.id === 'hole')!.prims)
    // No cross, but the stair and the walls under it, each cut to the opening.
    expect(prims.filter((p) => p.strokeWidth === 0.75 && !p.closed && p.clip?.length === 1)).toHaveLength(0)
    const seen = prims.filter((p) => p.clip?.some((clip) => clip === (doc.nodes.hole as NodeOf<'slab'>).points))
    expect(seen.length).toBeGreaterThan(5)
    // Faded, and kept apart from the walls of the plan: no union, no floor.
    expect(seen.every((p) => p.union === undefined && !p.backdrop)).toBe(true)
    expect(seen.some((p) => typeof p.stroke === 'string' && /^#[0-9a-f]{8}$/i.test(p.stroke))).toBe(true)
    // Nothing of the stair without one under it.
    const without = paths(buildScene(house(opening()), 'l1', registry).find((one) => one.id === 'hole')!.prims)
    expect(without.length).toBeLessThan(prims.length)
    // Both: the cross over it too.
    const both = paths(buildScene(house(stair, opening(undefined, { inside: 'both' })), 'l1', registry).find((one) => one.id === 'hole')!.prims)
    expect(both.length).toBe(prims.length + 2)
  })

  it('is drawn again when what stands under it changes', () => {
    const before = house(opening())
    const first = buildScene(before, 'l1', registry)
    const after = applyOps(before, [stair])
    const again = buildScene(after, 'l1', registry, { doc: before, scene: first })
    expect(again.find((one) => one.id === 'hole')!.prims.length).toBeGreaterThan(first.find((one) => one.id === 'hole')!.prims.length)
  })

  it("leaves out of a slab's floor of a material where it lies", () => {
    const doc = {
      ...house(opening(), { op: 'add_node', node: { type: 'slab', id: 'terrace', parent: 'l1', points: rect(-100, -100, 5100, 4100), thickness: 200, material: 'conc' } as never }),
      materials: { conc: { id: 'conc', name: 'Concrete', fill: '#d0d0d0' } },
    } as Document
    const floors = paths(buildScene(doc, 'l1', registry).find((one) => one.id === 'terrace')!.prims).filter((p) => p.fill === '#d0d0d0')
    expect(floors).toHaveLength(1)
    expect(ringArea(floors[0].points) / 1e6).toBeCloseTo(5.2 * 4.2 - 2, 2)
  })

  it('takes no material: one set on it is not drawn', () => {
    const doc = { ...house(opening()), materials: { conc: { id: 'conc', name: 'Concrete', fill: '#d0d0d0' } } } as Document
    const made = applyOps(doc, [{ op: 'update_node', id: 'hole', patch: { material: 'conc' } }])
    const prims = paths(buildScene(made, 'l1', registry).find((one) => one.id === 'hole')!.prims)
    expect(prims.some((p) => p.fill === '#d0d0d0')).toBe(false)
  })

  it('is left out of the floor area of the room it lies in, in its label and in tables of quantities', () => {
    const doc = house(opening())
    const region = roomAt(doc, 'l1', { x: 4000, y: 2000 })!
    expect(region.area / 1e6).toBeCloseTo(18.24, 2)
    expect(floorArea(doc, 'l1', region) / 1e6).toBeCloseTo(16.24, 2)
    const label = buildScene(doc, 'l1', registry)
      .find((one) => one.id === 'r1')!
      .prims.filter((p) => p.kind === 'text')
      .map((p) => (p as { text: string }).text)
    expect(label).toContain('16.24 m²')
    expect(quantities(doc, 'l1', registry).rooms.find((room) => room.id === 'r1')?.area).toBeCloseTo(16.24, 2)
    // The room under it keeps its floor.
    expect(quantities(doc, 'l0', registry).rooms.find((room) => room.id === 'r0')?.area).toBeCloseTo(18.24, 2)
  })

  it('takes out of a room only what of it lies over its floor, not over its walls', () => {
    // From x = -500 (out past the west wall) to 1000: over the floor from its face at 100.
    const doc = house(opening(rect(-500, 1000, 1000, 3000)))
    const region = roomAt(doc, 'l1', { x: 4000, y: 2000 })!
    expect(floorArea(doc, 'l1', region) / 1e6).toBeCloseTo(18.24 - 0.9 * 2, 2)
  })

  it('redraws the room it is drawn in, which says its new area', () => {
    const before = house()
    const first = buildScene(before, 'l1', registry)
    const after = applyOps(before, [opening()])
    const scene = buildScene(after, 'l1', registry, { doc: before, scene: first })
    const texts = scene.find((one) => one.id === 'r1')!.prims.flatMap((p) => (p.kind === 'text' ? [p.text] : []))
    expect(texts).toContain('16.24 m²')
  })

  it("is cut out of its level's own floor, of a slab drawn on its plan, and of the ceilings of the level under it", () => {
    const doc = house(opening(), { op: 'add_node', node: { type: 'slab', id: 'terrace', parent: 'l1', points: rect(-100, -100, 5100, 4100), thickness: 200 } as never })
    // The level's own floor gives way to the slab drawn there; the slab has the hole.
    const slabs = massing(doc, 'l1', registry).filter((solid) => solid.role === 'slab')
    expect(slabs).toHaveLength(1)
    expect(slabs[0].holes).toHaveLength(1)
    expect(Math.round(primitiveBounds({ kind: 'path', points: slabs[0].holes![0], closed: true })!.minX)).toBe(1000)
    // The ceiling of the hall under it is open there.
    const ceilings = massing(doc, 'l0', registry).filter((solid) => solid.role === 'ceiling')
    expect(ceilings.some((solid) => solid.holes?.length === 1)).toBe(true)
    // Without the drawn slab, the level's own floor has the hole.
    const own = levelFloor(house(opening()), 'l1')
    expect(own.flatMap((piece) => piece.holes)).toHaveLength(1)
  })

  it('cuts a ceiling under it in two when it crosses it, and a slab across which it runs', () => {
    const across = rect(2000, -500, 3000, 4500)
    const doc = house(opening(across), { op: 'add_node', node: { type: 'slab', id: 'terrace', parent: 'l1', points: rect(-100, -100, 5100, 4100), thickness: 200 } as never })
    expect(massing(doc, 'l1', registry).filter((solid) => solid.role === 'slab')).toHaveLength(2)
    expect(massing(doc, 'l0', registry).filter((solid) => solid.role === 'ceiling')).toHaveLength(2)
  })

  it('is cut out of the slab a section crosses', () => {
    // Across the opening, at x = 1500, looking west, from the floor upstairs.
    const section = { op: 'add_node', node: { type: 'elevation', id: 'cut', parent: 'l1', a: { x: 1500, y: 5000 }, b: { x: 1500, y: -1000 }, depth: 6000, x: 0, y: 10000 } } as Op
    const slab = { op: 'add_node', node: { type: 'slab', id: 'terrace', parent: 'l1', points: rect(-100, -100, 5100, 4100), thickness: 200, material: 'conc' } } as Op
    const withMaterial = (doc: Document) => ({ ...doc, materials: { conc: { id: 'conc', name: 'Concrete', fill: '#d0d0d0' } } }) as Document
    const cutBands = (doc: Document) =>
      paths(elevationPrimitives(doc.nodes.cut as NodeOf<'elevation'>, doc, registry))
        .filter((p) => p.fill === '#d0d0d0')
        .map((p) => primitiveBounds(p)!)
    const whole = withMaterial(house(slab, section))
    const holed = withMaterial(house(slab, opening(), section))
    expect(cutBands(whole)).toHaveLength(1)
    expect(cutBands(holed)).toHaveLength(2)
  })

  it('is written as format 19, which 2.25 refuses rather than draw a slab; a drawing without one, as before', () => {
    expect(JSON.parse(serializeDocument(house(opening()))).version).toBe(19)
    expect(JSON.parse(serializeDocument(house())).version).toBe(18)
    expect(parseDocument(JSON.parse(serializeDocument(house(opening())))).nodes.hole).toMatchObject({ type: 'slab', hole: true })
  })
})

describe('cutting out', () => {
  it('leaves pieces no cut reaches as they are', () => {
    const piece = { outline: rect(0, 0, 1000, 1000), holes: [] }
    expect(cutOut([piece], [rect(2000, 2000, 3000, 3000)])[0]).toBe(piece)
  })

  it('keeps the holes a piece had, and makes one of a cut inside it', () => {
    const [left] = cutOut([{ outline: rect(0, 0, 1000, 1000), holes: [rect(100, 100, 200, 200)] }], [rect(500, 500, 600, 600)])
    expect(left.holes).toHaveLength(2)
  })

  it('draws a piece with holes as one outline that goes round them, of its area less theirs', () => {
    const holes = [rect(100, 100, 200, 200), rect(500, 500, 700, 600), rect(520, 800, 900, 900)]
    const ring = oneRing({ outline: rect(0, 0, 1000, 1000), holes })
    expect(ringArea(ring)).toBeCloseTo(1000 * 1000 - 100 * 100 - 200 * 100 - 380 * 100, 6)
    // Whichever way round the holes run.
    expect(ringArea(oneRing({ outline: rect(0, 0, 1000, 1000), holes: holes.map((hole) => [...hole].reverse()) }))).toBeCloseTo(ringArea(ring), 6)
  })
})
