import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import { applyOps, applyTransform, createDocument, elevationPrimitives, heightAboveFloor, massing, primitiveBounds, Registry, roofOverWalls, sunlight, type Document, type NodeOf, type Op, type Vec2 } from '../src'
import { viewNodes } from './view-nodes'

/*
 * Roofs (ARCHITECTURE, "Roofs"): the roof of the built-in extension, fitted over walls, raised over
 * them in 3D, casting its shade, and seen in elevations from outside only.
 */
const registry = new Registry().use(architecture)
const roofKind = registry.parametric.get('arch.roof')!

const add = (doc: Document, ...nodes: Record<string, unknown>[]): Document => applyOps(doc, nodes.map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never })))
const wall = (id: string, a: Vec2, b: Vec2) => ({ type: 'wall', id, a, b, thickness: 200, height: 2600 })
const turn = (p: Vec2, degrees: number): Vec2 => applyTransform(p, { x: 0, y: 0, rotation: degrees })

/** Four walls round a rectangle `w` by `d` from the origin, turned `degrees` about it; a window 1200 wide in the north wall from X = 2500. */
const house = (w = 5000, d = 4000, degrees = 0): Document => {
  const [p0, p1, p2, p3] = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d }, { x: 0, y: d }].map((p) => turn(p, degrees))
  return add(createDocument('House'), wall('n', p0, p1), wall('e', p1, p2), wall('s', p2, p3), wall('w', p3, p0), { type: 'parametric', id: 'win', kind: 'arch.window', props: { width: 1200 }, x: 2500, y: 0, ...(degrees ? { rotation: degrees } : {}) }, { type: 'room', id: 'r', name: 'Living', x: w / 2, y: d / 2 })
}

const withRoof = (doc: Document, props: Record<string, unknown> = {}): Document => {
  const fitted = roofOverWalls(doc, ['n', 'e', 's', 'w'], { parent: 'page_1' })!
  const added = applyOps(doc, fitted.ops)
  return applyOps(added, [{ op: 'update_node', id: fitted.id, patch: { props: { ...(added.nodes[fitted.id] as NodeOf<'parametric'>).props, ...props } } }])
}
const roofOf = (doc: Document) => Object.values(doc.nodes).find((node): node is NodeOf<'parametric'> => node.type === 'parametric' && node.kind === 'arch.roof')!

/** Where the eaves of a roof are on the plan: its box placed. */
const eaves = (roof: NodeOf<'parametric'>): Vec2[] => {
  const b = roofKind.box!.bounds(registry.resolveProps(roofKind, roof.props))
  return [{ x: b.left, y: b.top }, { x: b.right, y: b.top }, { x: b.right, y: b.bottom }, { x: b.left, y: b.bottom }].map((p) => applyTransform(p, roof))
}
const near = (points: Vec2[], expected: Vec2[]) => {
  for (const p of expected) expect(points.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.5), `${JSON.stringify(p)} in ${JSON.stringify(points)}`).toBe(true)
}

describe('a roof over walls', () => {
  it('boxes their outer faces, its width along the longer side and its eaves at their top', () => {
    const roof = roofOf(withRoof(house()))
    expect(roof).toMatchObject({ x: -100, y: -100, z: 2600, props: { width: 5200, depth: 4200, overhang: 500 } })
    expect(roof.rotation ?? 0).toBe(0)
    near(eaves(roof), [{ x: -600, y: -600 }, { x: 5600, y: -600 }, { x: 5600, y: 4600 }, { x: -600, y: 4600 }])
  })

  it('turns to walls that run at an angle, and to a plan deeper than it is wide', () => {
    const slanted = roofOf(withRoof(house(5000, 4000, 30)))
    expect(slanted.props).toMatchObject({ width: 5200, depth: 4200 })
    expect(slanted.rotation).toBeCloseTo(30, 6)
    near(eaves(slanted), [{ x: -600, y: -600 }, { x: 5600, y: -600 }, { x: 5600, y: 4600 }, { x: -600, y: 4600 }].map((p) => turn(p, 30)))
    const deep = roofOf(withRoof(house(4000, 6000)))
    expect(deep.props).toMatchObject({ width: 6200, depth: 4200 })
    near(eaves(deep), [{ x: -600, y: -600 }, { x: 4600, y: -600 }, { x: 4600, y: 6600 }, { x: -600, y: 6600 }])
  })

  it('is nothing without walls', () => {
    expect(roofOverWalls(house(), ['r', 'win'], { parent: 'page_1' })).toBeNull()
  })

  it('stands at the top of walls of the usual height when it says no height of its own', () => {
    const doc = add(createDocument('Roof'), { type: 'parametric', id: 'roof', kind: 'arch.roof', props: {}, x: 0, y: 0 })
    expect(heightAboveFloor(doc.nodes.roof, registry)).toBe(2500)
  })
})

describe('the shapes of a roof', () => {
  const props = (shape: string) => registry.resolveProps(roofKind, { shape, width: 6000, depth: 4000, overhang: 500, pitch: 45, thickness: 200 })
  it('rises to a ridge along its width for a gable, by its pitch over half its depth', () => {
    const [edge, slopes] = roofKind.solids!(props('Gable'), {})
    expect(edge).toMatchObject({ bottom: 0, top: 200 })
    expect(slopes.top - slopes.bottom).toBeCloseTo(2500, 6)
    near(slopes.upper!, [{ x: -500, y: 2000 }, { x: 6500, y: 2000 }])
    expect(roofKind.height!(props('Gable'))).toBeCloseTo(2700, 6)
  })

  it('takes its ridge in from each end by as much for a hip, and along the longer side', () => {
    const [, slopes] = roofKind.solids!(props('Hip'), {})
    near(slopes.upper!, [{ x: 2000, y: 2000 }, { x: 4000, y: 2000 }])
    const deep = roofKind.solids!(registry.resolveProps(roofKind, { shape: 'Hip', width: 3000, depth: 7000, overhang: 0, pitch: 45 }), {})[1]
    near(deep.upper!, [{ x: 1500, y: 1500 }, { x: 1500, y: 5500 }])
  })

  it('slopes one way for a shed, up to its own -Y, and is a slab when flat', () => {
    const [, slopes] = roofKind.solids!(props('Shed'), {})
    expect(slopes.top - slopes.bottom).toBeCloseTo(5000, 6)
    expect(slopes.upper!.every((p) => p.y === -500)).toBe(true)
    expect(roofKind.solids!(props('Flat'), {})).toHaveLength(1)
  })

  it('is drawn on the plan by its lines only, so that the rooms under it are seen and picked', () => {
    for (const shape of ['Gable', 'Hip', 'Shed', 'Flat']) {
      const prims = roofKind.build(props(shape), {})
      expect(prims.every((p) => p.kind === 'path' && !p.closed && !p.fill)).toBe(true)
    }
    expect(roofKind.build(props('Hip'), {})).toHaveLength(6)
  })
})

describe('a roof raised and in the sun', () => {
  it('stands on the walls in 3D, its eaves at their top', () => {
    const solids = massing(withRoof(house()), 'page_1', registry).filter((solid) => solid.node.startsWith('roof'))
    expect(solids).toHaveLength(2)
    expect(Math.min(...solids.map((solid) => solid.bottom))).toBe(2600)
  })

  it('keeps the sun off the floor behind a window under its overhang, the further the deeper it reaches', () => {
    const FROM_NORTH = { x: 0, y: -1 }
    const deepest = (doc: Document) => Math.max(...sunlight(doc, 'page_1', registry, FROM_NORTH, 45)!.lit.flat().map((p) => p.y))
    const open = deepest(house())
    const short = deepest(withRoof(house(), { overhang: 600 }))
    const long = deepest(withRoof(house(), { overhang: 1000 }))
    // At 45°, a ray from the floor rises as far as it goes out: under eaves 2600 high reaching to
    // y = -1100, it meets them from y = 1500; reaching to -700, from 1900. Without, the top of the window
    // (2150 high, its outer face at y = -100) lets the sun in as far as 2050.
    expect(open).toBeCloseTo(2050, -1)
    expect(long).toBeLessThan(1500 + 50)
    expect(long).toBeLessThan(short)
    expect(short).toBeLessThan(open)
  })

  it('casts its shade on the ground outside, as an object under the ceiling does not', () => {
    const FROM_SOUTH = { x: 0, y: 1 }
    const shadeNorth = (doc: Document) => Math.min(...sunlight(doc, 'page_1', registry, FROM_SOUTH, 45)!.shade.flat().map((p) => p.y))
    // Without it, the walls' shade reaches as far north as they are high, from their outer face; with
    // it, the top of its eaves (2850 high, 250 thick) as far from where they reach (y = -600).
    expect(shadeNorth(house())).toBeCloseTo(-100 - 2600, -1)
    expect(shadeNorth(withRoof(house()))).toBeCloseTo(-600 - 2850, -1)
  })
})

describe('a roof in elevations', () => {
  const highest = (doc: Document, view: Record<string, unknown>) => {
    const viewed = add(doc, ...viewNodes(view as never))
    const prims = elevationPrimitives(viewed.nodes[`${view.id}v`] as NodeOf<'elevation'>, viewed, registry)
    // How high above its floor (drawn at y = 10 000) the view draws anything.
    return 10000 - Math.min(...prims.map((p) => primitiveBounds(p)?.minY ?? Infinity))
  }

  it("is seen from outside, over the walls, and not in a view of a room's wall", () => {
    const doc = withRoof(house())
    // The south face from outside (its first end on the left of who looks), and a section across the whole house.
    expect(highest(doc, { id: 'out', a: { x: -600, y: 5500 }, b: { x: 5600, y: 5500 }, depth: 2000, x: 0, y: 10000 })).toBeGreaterThan(2600 + 500)
    expect(highest(doc, { id: 'cut', a: { x: 2500, y: 5500 }, b: { x: 2500, y: -1500 }, depth: 6000, x: 0, y: 10000 })).toBeGreaterThan(2600 + 500)
    // The north wall, from inside the room.
    expect(highest(doc, { id: 'in', a: { x: 100, y: 1000 }, b: { x: 4900, y: 1000 }, depth: 1000, x: 0, y: 10000 })).toBeLessThanOrEqual(2600 + 1)
  })
})
