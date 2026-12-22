import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import { applyOps, applyTransform, boundsOf, buildingWallsAt, buildScene, createDocument, elevationPrimitives, heightAboveFloor, massing, pointInPolygon, primitiveBounds, Registry, resizeFrame, roofOverWalls, roofTurnAt, sunlight, type Document, type NodeOf, type Op, type Solid, type Vec2 } from '../src'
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

  it('finds the building under the pointer to put itself over, inside it or on its walls, and nothing away from them', () => {
    const doc = add(house(), wall('shed', { x: 9000, y: 0 }, { x: 11000, y: 0 }))
    const ids = (p: Vec2, reach = 0) => buildingWallsAt(doc, 'page_1', p, reach)?.map((w) => w.id).sort() ?? null
    expect(ids({ x: 2500, y: 2000 })).toEqual(['e', 'n', 's', 'w'])
    expect(ids({ x: 5150, y: 2000 })).toEqual(['e', 'n', 's', 'w'])
    expect(ids({ x: 7000, y: 2000 })).toBeNull()
    expect(ids({ x: 5400, y: 2000 }, 200)).toEqual(['e', 'n', 's', 'w'])
    expect(buildingWallsAt(createDocument('Empty'), 'page_1', { x: 0, y: 0 })).toBeNull()
  })

  it('keeps the id and the settings it is given, fitted to the walls all the same', () => {
    const fitted = roofOverWalls(house(), ['n', 'e', 's', 'w'], { parent: 'page_1', id: 'placing', props: { shape: 'hip', width: 10, overhang: 300 } })!
    expect(fitted.id).toBe('placing')
    expect(applyOps(house(), fitted.ops).nodes.placing).toMatchObject({ props: { shape: 'hip', width: 5200, depth: 4200, overhang: 300 } })
  })

  it('stands at the top of walls of the usual height when it says no height of its own', () => {
    const doc = add(createDocument('Roof'), { type: 'parametric', id: 'roof', kind: 'arch.roof', props: {}, x: 0, y: 0 })
    expect(heightAboveFloor(doc.nodes.roof, registry)).toBe(2500)
  })
})

describe('the shapes of a roof', () => {
  const props = (shape: string) => registry.resolveProps(roofKind, { shape, width: 6000, depth: 4000, overhang: 500, pitch: 45, thickness: 200 })
  /** Where a slope's underside is as high as `z`, its corners there. */
  const at = (slope: { outline: Vec2[]; bottoms?: number[] }, z: number) => slope.outline.filter((_, i) => Math.abs(slope.bottoms![i] - z) < 1e-6)

  it('rises to a ridge along its width for a gable, by its pitch over half its depth: two slopes, as thick as it is all the way up', () => {
    const slopes = roofKind.solids!(props('Gable'), {})
    expect(slopes).toHaveLength(2)
    for (const slope of slopes) {
      expect(slope.bottom).toBe(0)
      expect(slope.top).toBeCloseTo(2500 + 200, 6)
      expect(slope.tops).toEqual(slope.bottoms!.map((z) => z + 200))
      near(at(slope, 2500), [{ x: -500, y: 2000 }, { x: 6500, y: 2000 }])
      expect(at(slope, 0)).toHaveLength(2)
    }
    expect(roofKind.height!(props('Gable'))).toBeCloseTo(2700, 6)
  })

  it('takes its ridge in from each end by as much for a hip, and along the longer side', () => {
    const slopes = roofKind.solids!(props('Hip'), {})
    expect(slopes).toHaveLength(4)
    near(slopes.flatMap((slope) => at(slope, 2500)), [{ x: 2000, y: 2000 }, { x: 4000, y: 2000 }])
    const deep = roofKind.solids!(registry.resolveProps(roofKind, { shape: 'Hip', width: 3000, depth: 7000, overhang: 0, pitch: 45 }), {})
    near(deep.flatMap((slope) => at(slope, 1500)), [{ x: 1500, y: 1500 }, { x: 1500, y: 5500 }])
  })

  it('slopes one way for a shed, up to its own -Y, and is a slab when flat', () => {
    const [slope, ...more] = roofKind.solids!(props('Shed'), {})
    expect(more).toHaveLength(0)
    expect(slope.top - slope.bottom).toBeCloseTo(5000 + 200, 6)
    expect(at(slope, 5000).every((p) => p.y === -500)).toBe(true)
    expect(roofKind.solids!(props('Flat'), {})).toEqual([{ outline: expect.any(Array), bottom: 0, top: 200 }])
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

  it('has nothing painted on its slopes: its elevations, laid on their thin faces, drew lines across its eaves', () => {
    for (const shape of ['Gable', 'Hip', 'Shed']) {
      const solids = massing(withRoof(house(), { shape }), 'page_1', registry).filter((solid) => solid.node.startsWith('roof'))
      expect(solids.length).toBeGreaterThan(0)
      for (const solid of solids) expect(solid.drawings, shape).toBeUndefined()
    }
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

describe('under a roof (#91, #93)', () => {
  const TAN = Math.tan((35 * Math.PI) / 180)
  /** How high the underside of the roof over `house()`, of its usual pitch, is over `p`, its eaves `z` high: it rises from y = -600 and from y = 4600 to its ridge at y = 2000. */
  const under = (p: Vec2, z = 2600) => z + TAN * (2600 - Math.abs(p.y - 2000))
  const of = (doc: Document, id: string) => massing(doc, 'page_1', registry).filter((solid) => solid.node === id)
  /** How high the top of `solid` is over each of its corners. */
  const topsOf = (solid: Solid) => solid.tops ?? solid.outline.map(() => solid.top)

  it('raises the walls it stands on to its underside, the gable ends up to the ridge', () => {
    const doc = withRoof(house())
    // The gable end: as high as the underside over the ridge, and following it over each corner.
    const end = of(doc, 'e')
    expect(Math.max(...end.map((solid) => solid.top))).toBeCloseTo(under({ x: 0, y: 2000 }), 0)
    for (const solid of end) solid.outline.forEach((p, i) => expect(topsOf(solid)[i]).toBeCloseTo(under(p), 0))
    // A long wall, under the eaves: up to the underside over its outer face and over its inner face.
    const long = of(doc, 's')
    expect(Math.max(...long.map((solid) => solid.top))).toBeCloseTo(under({ x: 0, y: 3900 }), 0)
    expect(Math.min(...long.flatMap((solid) => topsOf(solid)))).toBeCloseTo(under({ x: 0, y: 4100 }), 0)
    // Without the roof, as high as they are.
    expect(Math.max(...of(house(), 'e').map((solid) => solid.top))).toBe(2600)
  })

  it('closes a gable end over a window set high in it, so that the window shows (#93)', () => {
    const doc = add(withRoof(house()), { type: 'parametric', id: 'high', kind: 'arch.window', props: { width: 800, height: 1000, sillHeight: 2700 }, x: 5000, y: 1600, rotation: 90 })
    const over = of(doc, 'e').filter((solid) => Math.abs(solid.bottom - 3700) < 1)
    expect(over.length).toBeGreaterThan(0)
    for (const solid of over) solid.outline.forEach((p, i) => expect(topsOf(solid)[i]).toBeCloseTo(under(p), 0))
    // Without the roof, nothing is over it: the wall stops under it.
    expect(of(add(house(), { type: 'parametric', id: 'high', kind: 'arch.window', props: { width: 800, height: 1000, sillHeight: 2700 }, x: 5000, y: 1600, rotation: 90 }), 'e').some((solid) => solid.bottom >= 3700 - 1)).toBe(false)
  })

  it('cuts a window set over the eaves at the underside, as the wall round it, so that it does not come out through the slope', () => {
    // In the south wall (y from 3900 to 4100), its sill at 2800: over the eaves (2600), under the underside there only in part.
    const doc = add(withRoof(house()), { type: 'parametric', id: 'over', kind: 'arch.window', props: { width: 1200, height: 1000, sillHeight: 2800 }, x: 2000, y: 4000 })
    const window = of(doc, 'over')
    expect(window.length).toBeGreaterThan(0)
    for (const solid of window) solid.outline.forEach((p, i) => expect(topsOf(solid)[i]).toBeLessThanOrEqual(under(p) + 0.5))
    // Without the roof, whole.
    expect(Math.max(...of(add(house(), { type: 'parametric', id: 'over', kind: 'arch.window', props: { width: 1200, height: 1000, sillHeight: 2800 }, x: 2000, y: 4000 }), 'over').map((solid) => solid.top))).toBeCloseTo(3800, 0)
  })

  /** An attic: knee walls 1.20 m high under a roof on them, a partition 2.40 m high across it, and a half-wall. */
  const attic = (room: Record<string, unknown> = {}) => {
    let doc = add(createDocument('Attic'), ...[wall('n', { x: 0, y: 0 }, { x: 5000, y: 0 }), wall('e', { x: 5000, y: 0 }, { x: 5000, y: 4000 }), wall('s', { x: 5000, y: 4000 }, { x: 0, y: 4000 }), wall('w', { x: 0, y: 4000 }, { x: 0, y: 0 })].map((one) => ({ ...one, height: 1200 })))
    doc = add(doc, { ...wall('across', { x: 2500, y: 0 }, { x: 2500, y: 4000 }), height: 2400 }, { ...wall('half', { x: 1000, y: 1000 }, { x: 1000, y: 3000 }), height: 1000 }, { type: 'room', id: 'r', name: 'Attic', x: 1250, y: 2000, ...room })
    return withRoof(doc)
  }

  it('stops the walls under it at its underside, and raises those as high as its eaves to it (#91)', () => {
    const doc = attic()
    const across = of(doc, 'across')
    for (const solid of across) solid.outline.forEach((p, i) => expect(topsOf(solid)[i]).toBeCloseTo(under(p, 1200), 0))
    // Under the ridge, up to the roof (3020); at its ends, stopped by it (1690), under its own 2400.
    expect(Math.max(...across.map((solid) => solid.top))).toBeCloseTo(under({ x: 0, y: 2000 }, 1200), 0)
    expect(Math.min(...across.flatMap(topsOf))).toBeLessThan(2400)
    // A wall lower than its eaves keeps its height.
    expect(of(doc, 'half').every((solid) => solid.top === 1000 && !solid.tops)).toBe(true)
  })

  it('makes the ceiling of a room under it its slopes, up to the ridge (#91)', () => {
    const ceilings = of(attic(), 'r').filter((solid) => solid.role === 'ceiling')
    expect(ceilings.length).toBeGreaterThan(0)
    for (const ceiling of ceilings) {
      expect(ceiling.tops).toBeDefined()
      ceiling.outline.forEach((p, i) => expect(ceiling.tops![i]).toBeCloseTo(under(p, 1200), 0))
    }
    expect(Math.max(...ceilings.map((solid) => solid.top))).toBeCloseTo(under({ x: 0, y: 2000 }, 1200), 0)
  })

  it('keeps a false ceiling flat where the roof is higher, and on its slopes where it is lower', () => {
    const ceilings = of(attic({ ceiling: 2400 }), 'r').filter((solid) => solid.role === 'ceiling')
    const flat = ceilings.filter((solid) => !solid.tops)
    expect(flat.length).toBeGreaterThan(0)
    expect(flat.every((solid) => solid.bottom === 2400)).toBe(true)
    const sloped = ceilings.filter((solid) => solid.tops)
    expect(sloped.length).toBeGreaterThan(0)
    for (const ceiling of sloped) expect(ceiling.top).toBeLessThanOrEqual(2400 + 20 + 0.5)
  })

  it('raises nothing where no roof is', () => {
    expect(of(house(), 'r').every((solid) => solid.top === 2600 + 20 && !solid.tops)).toBe(true)
  })
})

describe('what goes through a roof (#94, #112)', () => {
  const TAN = Math.tan((35 * Math.PI) / 180)
  /** How high the underside of the roof over `house()` is over `p`, as above. */
  const under = (p: Vec2) => 2600 + TAN * (2600 - Math.abs(p.y - 2000))
  const window = (at: Vec2, more: Record<string, unknown> = {}) => ({ type: 'parametric', id: 'rw', kind: 'arch.roofwindow', props: { width: 780, length: 980 }, ...at, ...more })
  /** Whether `p` is in the solid's outline and in none of its holes. */
  const covers = (solid: Solid, p: Vec2) => pointInPolygon(p, solid.outline) && !(solid.holes ?? []).some((hole) => pointInPolygon(p, hole))
  const of = (doc: Document, id: string) => massing(doc, 'page_1', registry).filter((solid) => solid.node === id)
  const roofSolids = (doc: Document) => massing(doc, 'page_1', registry).filter((solid) => solid.node === roofOf(doc).id)

  it('turns a roof window down the slope it is placed on, its foot to the eaves; on no slope, not at all', () => {
    const doc = withRoof(house())
    expect(roofTurnAt(doc, 'page_1', registry, { x: 2500, y: 3000 })).toBeCloseTo(0, 6)
    expect(roofTurnAt(doc, 'page_1', registry, { x: 2500, y: 1000 })).toBeCloseTo(180, 6)
    const hip = withRoof(house(), { shape: 'Hip' })
    expect(roofTurnAt(hip, 'page_1', registry, { x: 0, y: 2000 })).toBeCloseTo(90, 6)
    expect(roofTurnAt(house(), 'page_1', registry, { x: 2500, y: 3000 })).toBeNull()
    expect(roofTurnAt(withRoof(house(), { shape: 'Flat' }), 'page_1', registry, { x: 2500, y: 3000 })).toBeNull()
  })

  it('draws a roof window on the plan dashed, as long as the slope makes its length, and resizes it so', () => {
    const doc = add(withRoof(house()), window({ x: 2500, y: 3000 }))
    const prims = buildScene(doc, 'page_1', registry).find((item) => item.id === 'rw')!.prims
    const box = boundsOf(prims)!
    expect(box.maxX - box.minX).toBeCloseTo(780, 3)
    expect(box.maxY - box.minY).toBeCloseTo(980 * Math.cos((35 * Math.PI) / 180), 3)
    expect(prims.every((p) => p.kind === 'path' && !p.closed && p.dash)).toBe(true)
    expect(resizeFrame(doc.nodes.rw, registry, doc)!.height).toBeCloseTo(980 * Math.cos((35 * Math.PI) / 180), 3)
    // Where no roof is, as long as it is.
    const alone = add(house(), window({ x: 2500, y: 3000 }))
    const plain = boundsOf(buildScene(alone, 'page_1', registry).find((item) => item.id === 'rw')!.prims)!
    expect(plain.maxY - plain.minY).toBeCloseTo(980, 3)
  })

  it('goes through the roof and the ceiling under it, its frame and its glass laid in the slope', () => {
    const doc = add(withRoof(house()), window({ x: 2500, y: 3000 }))
    const middle = { x: 2500, y: 3000 }
    const roof = roofSolids(doc)
    expect(roof.some((solid) => solid.holes?.length)).toBe(true)
    expect(roof.some((solid) => covers(solid, middle))).toBe(false)
    // Away from it, the roof is whole, as high as before.
    expect(roof.some((solid) => covers(solid, { x: 1000, y: 3000 }))).toBe(true)
    for (const solid of roof) [solid.outline, ...(solid.holes ?? [])].flat().forEach((p, i) => expect(solid.bottoms![i]).toBeCloseTo(under(p), 0))
    const [frame, glass, ...more] = of(doc, 'rw')
    expect(more).toHaveLength(0)
    expect(frame.role).toBe('object')
    expect(glass.role).toBe('glass')
    ;[frame.outline, ...(frame.holes ?? [])].flat().forEach((p, i) => {
      expect(frame.bottoms![i]).toBeCloseTo(under(p), 0)
      expect(frame.tops![i]).toBeCloseTo(under(p) + 250 + 80, 0)
    })
    glass.outline.forEach((p, i) => expect(glass.tops![i]).toBeLessThan(under(p) + 250 + 80))
    // The ceiling of the room under it is open under it.
    const ceilings = of(doc, 'r').filter((solid) => solid.role === 'ceiling')
    expect(ceilings.some((solid) => covers(solid, middle))).toBe(false)
    expect(of(withRoof(house()), 'r').some((solid) => solid.role === 'ceiling' && covers(solid, middle))).toBe(true)
  })

  it('raises nothing of a roof window where no roof is over it', () => {
    expect(of(add(house(), window({ x: 2500, y: 3000 })), 'rw')).toEqual([])
  })

  it('takes the roofs away over a roof opening, the walls and ceilings under it standing as where no roof is', () => {
    // A wall across the house as high as its eaves, which rises to the roof, and a room beside it.
    const walled = add(house(), { ...wall('mid', { x: 2500, y: 0 }, { x: 2500, y: 4000 }) })
    const doc = add(withRoof(applyOps(walled, [{ op: 'update_node', id: 'r', patch: { x: 1250 } }])), { type: 'parametric', id: 'hole', kind: 'arch.roofopening', props: { width: 2000, length: 2000 }, x: 2000, y: 2000 })
    expect(roofSolids(doc).some((solid) => covers(solid, { x: 2000, y: 2000 }))).toBe(false)
    expect(roofSolids(doc).some((solid) => covers(solid, { x: 2000, y: 3500 }))).toBe(true)
    // The wall under it stops at its own top; out of it, it rises to the roof still.
    const mid = of(doc, 'mid')
    const inside = mid.filter((solid) => solid.outline.every((p) => p.y >= 1000 - 0.5 && p.y <= 3000 + 0.5))
    expect(inside.length).toBeGreaterThan(0)
    expect(inside.every((solid) => solid.top === 2600 && !solid.tops)).toBe(true)
    expect(Math.max(...mid.map((solid) => solid.top))).toBeGreaterThan(2600 + 100)
    // The ceiling under it is flat, at the top of the walls; out of it, on the slopes.
    const ceilings = of(doc, 'r').filter((solid) => solid.role === 'ceiling')
    const there = ceilings.filter((solid) => covers(solid, { x: 2000, y: 2000 }))
    expect(there).toHaveLength(1)
    expect(there[0].tops).toBeUndefined()
    expect(there[0].bottom).toBe(2600)
    expect(ceilings.some((solid) => solid.tops && covers(solid, { x: 1000, y: 3500 }))).toBe(true)
    // It raises nothing of its own.
    expect(of(doc, 'hole')).toEqual([])
  })
})
