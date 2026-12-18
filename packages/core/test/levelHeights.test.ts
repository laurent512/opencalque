import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import {
  applyOps,
  boundsOfPoints,
  ceilingKind,
  checkDrawing,
  createDocument,
  derivedFor,
  elevationPrimitives,
  floorToFloor,
  heightInPlace,
  heightOf,
  levelFloors,
  massing,
  newLevelOps,
  primitiveBounds,
  Registry,
  serializeDocument,
  slabThickness,
  type Document,
  type NodeOf,
  type Op,
  type Primitive,
  type Solid,
} from '../src'

/*
 * The heights a level is stacked by (asked for after #107): its `height` up to the slab above, the
 * `slab` it stands on, which raises it and every level over it, and the `ceiling` of its rooms, which
 * a room may lower. Walls of no height of their own go up to the slab above; slabs of no thickness
 * of their own are as thick as their level's.
 */
const registry = new Registry().use(architecture)

const wall = (id: string, parent: string, a: [number, number], b: [number, number], extra: Record<string, unknown> = {}): Op => ({
  op: 'add_node',
  node: { type: 'wall', id, parent, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, ...extra } as never,
})
const square = (prefix: string, parent: string): Op[] => [
  wall(`${prefix}n`, parent, [0, 0], [5000, 0]),
  wall(`${prefix}e`, parent, [5000, 0], [5000, 4000]),
  wall(`${prefix}s`, parent, [5000, 4000], [0, 4000]),
  wall(`${prefix}w`, parent, [0, 4000], [0, 0]),
]

/** Two levels, 2.50 m under the slab above, a room in each; Level 1 on a slab of 20 cm, Level 0's (under the ground) of 30. */
const house = (l0: Record<string, unknown> = {}, l1: Record<string, unknown> = {}): Document =>
  applyOps(createDocument('House'), [
    { op: 'add_node', node: { type: 'level', id: 'l0', parent: 'page_1', name: 'Level 0', height: 2500, slab: 300, ...l0 } as never },
    { op: 'add_node', node: { type: 'level', id: 'l1', parent: 'page_1', name: 'Level 1', height: 2500, slab: 200, ...l1 } as never },
    ...square('g', 'l0'),
    { op: 'add_node', node: { type: 'room', id: 'r0', parent: 'l0', x: 2500, y: 2000, name: 'Living' } as never },
    ...square('u', 'l1'),
    { op: 'add_node', node: { type: 'room', id: 'r1', parent: 'l1', x: 2500, y: 2000, name: 'Bedroom' } as never },
  ])

const level = (doc: Document, id: string) => doc.nodes[id] as NodeOf<'level'>
const ceilingOf = (doc: Document, plan: string, room: string) => massing(doc, plan, registry).find((solid) => solid.role === 'ceiling' && solid.node === room)

describe('the heights of a level', () => {
  it('stack from the height under the slab and the slab of the level above, the lowest slab under the ground', () => {
    const doc = house()
    expect([...levelFloors(doc, 'page_1')]).toEqual([
      ['l0', 0],
      ['l1', 2700],
    ])
    expect(floorToFloor(doc, level(doc, 'l0'))).toBe(2700)
    // The top level has no slab over it: floor to floor is its height.
    expect(floorToFloor(doc, level(doc, 'l1'))).toBe(2500)
    // With no slab at all, as before: each floor at the top of the one under it.
    expect([...levelFloors(house({ slab: undefined }, { slab: undefined }), 'page_1')]).toEqual([
      ['l0', 0],
      ['l1', 2500],
    ])
  })

  it('give walls of no height of their own the height up to the underside of the slab above, not through it; a wall of its own keeps it', () => {
    const doc = applyOps(house(), [wall('low', 'l0', [1000, 1000], [2000, 1000], { height: 1100 })])
    expect(heightOf(doc, doc.nodes.gn as NodeOf<'wall'>)).toBe(2500)
    expect(heightOf(doc, doc.nodes.un as NodeOf<'wall'>)).toBe(2500)
    expect(heightOf(doc, doc.nodes.low as NodeOf<'wall'>)).toBe(1100)
  })

  it('put the ceilings of rooms at the ceiling of their level, or their own, never over the slab', () => {
    expect(ceilingOf(house(), 'l0', 'r0')?.bottom).toBe(2500)
    // A lower ceiling leaves a void up to the slab.
    expect(ceilingOf(house({ ceiling: 2400 }), 'l0', 'r0')?.bottom).toBe(2400)
    const lowered = applyOps(house({ ceiling: 2400 }), [{ op: 'update_node', id: 'r0', patch: { ceiling: 2200 } }])
    expect(ceilingOf(lowered, 'l0', 'r0')?.bottom).toBe(2200)
    // Typed over the slab: at the slab.
    const over = applyOps(house(), [{ op: 'update_node', id: 'r0', patch: { ceiling: 3000 } }])
    expect(ceilingOf(over, 'l0', 'r0')?.bottom).toBe(2500)
    // A level of no ceiling of its own: on the walls round the room, lower than the level when they are.
    const low = applyOps(house(), ['gn', 'ge', 'gs', 'gw'].map((id) => ({ op: 'update_node' as const, id, patch: { height: 2200 } })))
    expect(ceilingOf(low, 'l0', 'r0')?.bottom).toBe(2200)
  })

  it('make slabs of no thickness of their own as thick as their level, and others as they say', () => {
    const outline = [
      { x: -100, y: -100 },
      { x: 5100, y: -100 },
      { x: 5100, y: 4100 },
      { x: -100, y: 4100 },
    ]
    const doc = applyOps(house(), [
      { op: 'add_node', node: { type: 'slab', id: 'tied', parent: 'l1', points: outline } as never },
      { op: 'add_node', node: { type: 'slab', id: 'own', parent: 'l1', points: outline, thickness: 120, height: 600 } as never },
    ])
    expect(slabThickness(doc, doc.nodes.tied as NodeOf<'slab'>)).toBe(200)
    expect(slabThickness(doc, doc.nodes.own as NodeOf<'slab'>)).toBe(120)
    const solids = massing(doc, 'l1', registry).filter((solid) => solid.role === 'slab')
    expect(solids.map((solid) => [solid.node, solid.bottom, solid.top])).toEqual([
      ['tied', -200, 0],
      ['own', 480, 600],
    ])
    // On a page with no levels, or a level of no slab: 20 cm.
    expect(slabThickness(house({}, { slab: undefined }), { parent: 'l1' })).toBe(200)
  })

  it('raise the walls of a level made taller in 3D, though their solids are kept from before, and leave them under a slab above made thicker', () => {
    const before = house()
    const top = (doc: Document) => Math.max(...massing(doc, 'l0', registry).filter((solid) => solid.role === 'wall' && solid.node === 'gn').map((solid) => solid.top))
    derivedFor(before, registry)
    expect(top(before)).toBe(2500)
    const taller = applyOps(before, [{ op: 'update_node', id: 'l0', patch: { height: 2800 } }])
    expect(top(taller)).toBe(2800)
    expect(top(applyOps(taller, [{ op: 'update_node', id: 'l1', patch: { slab: 350 } }]))).toBe(2800)
  })

  it('stop what goes up to the ceiling (a wall cabinet) at the ceiling, not at the top of the walls', () => {
    const doc = applyOps(house({ ceiling: 2400 }), [{ op: 'add_node', node: { type: 'parametric', id: 'cab', parent: 'l0', kind: 'arch.wallcabinet', x: 1000, y: 2000, props: { ceiling: true } } as never }])
    // From 1.45 m up to the ceiling at 2.40 m.
    expect(heightInPlace(doc, doc.nodes.cab, registry)).toBe(950)
  })

  it('are saved as format 18, which an older version refuses, and a level of none of them as before', () => {
    expect(JSON.parse(serializeDocument(house())).version).toBe(18)
    expect(JSON.parse(serializeDocument(house({ slab: undefined }, { slab: undefined }))).version).toBe(17)
    expect(JSON.parse(serializeDocument(house({ slab: undefined, ceiling: 2400 }, { slab: undefined }))).version).toBe(18)
    const room = applyOps(house({ slab: undefined }, { slab: undefined }), [{ op: 'update_node', id: 'r0', patch: { ceiling: 2200 } }])
    expect(JSON.parse(serializeDocument(room)).version).toBe(18)
  })

  it('pass to a level added over one: the same slab and ceiling', () => {
    const doc = house({}, { slab: 250, ceiling: 2400 })
    const { ops, id } = newLevelOps(doc, 'l1', (n) => `Level ${n}`)
    const added = applyOps(doc, ops).nodes[id] as NodeOf<'level'>
    expect(added).toMatchObject({ height: 2500, slab: 250, ceiling: 2400 })
  })

  it('tell of a room whose own ceiling is over the slab above it', () => {
    const over = applyOps(house(), [{ op: 'update_node', id: 'r0', patch: { ceiling: 2800 } }])
    const problems = checkDrawing(over, registry).filter((problem) => problem.kind === 'ceiling-above-slab')
    expect(problems).toEqual([expect.objectContaining({ nodes: ['r0'], lengths: { ceiling: 2800, slab: 2500 } })])
    expect(checkDrawing(house(), registry).filter((problem) => problem.kind === 'ceiling-above-slab')).toEqual([])
  })
})

/** The floor a level makes by itself (`levelFloor`), raised: its slab solids of no node. */
const ownFloor = (doc: Document, plan: string): Solid[] => massing(doc, plan, registry).filter((solid) => solid.role === 'slab' && solid.node === '')
const boxOf = (solid: Solid) => {
  const box = boundsOfPoints(solid.outline)!
  return [box.minX, box.minY, box.maxX, box.maxY].map(Math.round)
}

describe('the floor of a level', () => {
  it('is made by the level itself, as thick as its slab, under its walls and the room they close, out to their outer faces', () => {
    const doc = house()
    const [l0] = ownFloor(doc, 'l0')
    const [l1] = ownFloor(doc, 'l1')
    expect(boxOf(l0)).toEqual([-100, -100, 5100, 4100])
    expect([l0.bottom, l0.top]).toEqual([-300, 0])
    expect([l1.bottom, l1.top]).toEqual([-200, 0])
    expect(l1.holes).toBeUndefined()
    // A level of no slab has none.
    expect(ownFloor(house({}, { slab: undefined }), 'l1')).toEqual([])
  })

  it('gives way to a slab drawn on the level, which is the floor where it lies', () => {
    const half = [
      { x: -100, y: -100 },
      { x: 2500, y: -100 },
      { x: 2500, y: 4100 },
      { x: -100, y: 4100 },
    ]
    const doc = applyOps(house(), [{ op: 'add_node', node: { type: 'slab', id: 'terrace', parent: 'l1', points: half, thickness: 120 } as never }])
    const floor = ownFloor(doc, 'l1')
    expect(floor).toHaveLength(1)
    expect(boxOf(floor[0])).toEqual([2500, -100, 5100, 4100])
    expect(massing(doc, 'l1', registry).filter((solid) => solid.node === 'terrace')).toHaveLength(1)
  })

  it('is open over a room of the level under it open to the sky, and so is a slab drawn there, the room having no ceiling', () => {
    const outline = [
      { x: -100, y: -100 },
      { x: 5100, y: -100 },
      { x: 5100, y: 4100 },
      { x: -100, y: 4100 },
    ]
    const doc = applyOps(house(), [{ op: 'update_node', id: 'r0', patch: { open: true } }])
    const [floor] = ownFloor(doc, 'l1')
    expect(floor.holes).toHaveLength(1)
    const hole = boundsOfPoints(floor.holes![0])!
    expect([hole.minX, hole.minY, hole.maxX, hole.maxY].map(Math.round)).toEqual([100, 100, 4900, 3900])
    // Its own floor stays whole: only the floors over the courtyard are opened.
    expect(ownFloor(doc, 'l0')[0].holes).toBeUndefined()
    const drawn = applyOps(doc, [{ op: 'add_node', node: { type: 'slab', id: 'over', parent: 'l1', points: outline } as never }])
    expect(massing(drawn, 'l1', registry).find((solid) => solid.node === 'over')!.holes).toHaveLength(1)
    expect(ceilingOf(doc, 'l0', 'r0')).toBeUndefined()
  })

  it('is cut in a section as the slabs drawn are, and not over a room open to the sky', () => {
    const section = (doc: Document) => applyOps(doc, [{ op: 'add_node', node: { type: 'elevation', id: 'cut', parent: 'l0', a: { x: 2500, y: 5000 }, b: { x: 2500, y: -1000 }, depth: 6000, x: 0, y: 10000, modifiers: [{ type: 'levels', params: { levels: { l1: true } } }] } as never }])
    const bands = (doc: Document) => {
      const view = doc.nodes.cut as NodeOf<'elevation'>
      return elevationPrimitives(view, doc, registry)
        .filter((p): p is Extract<Primitive, { kind: 'path' }> => p.kind === 'path' && !!p.closed && p.fill === '#e8ecf1')
        .map((p) => primitiveBounds(p)!)
        .filter((box) => box.maxX - box.minX > 3000)
        .map((box) => [Math.round(view.y - box.maxY), Math.round(view.y - box.minY)])
    }
    const closed = bands(section(house()))
    expect(closed).toContainEqual([-300, 0])
    expect(closed).toContainEqual([2500, 2700])
    const open = bands(section(applyOps(house(), [{ op: 'update_node', id: 'r0', patch: { open: true } }])))
    expect(open).toContainEqual([-300, 0])
    expect(open).not.toContainEqual([2500, 2700])
  })
})

describe('what is over a room', () => {
  it('is the slab, a false ceiling or the sky, as the room or its level says', () => {
    const room = (doc: Document) => doc.nodes.r0 as NodeOf<'room'>
    // A level whose ceilings are under its slab gives its rooms a false ceiling; else the slab.
    expect(ceilingKind(house(), room(house()))).toBe('slab')
    const lowered = house({ ceiling: 2400 })
    expect(ceilingKind(lowered, room(lowered))).toBe('lowered')
    expect(ceilingOf(lowered, 'l0', 'r0')!.bottom).toBe(2400)
    // Under the slab, chosen: up to the slab whatever the level's ceilings.
    const slab = applyOps(lowered, [{ op: 'update_node', id: 'r0', patch: { ceiling: 'slab' } }])
    expect(ceilingKind(slab, room(slab))).toBe('slab')
    expect(ceilingOf(slab, 'l0', 'r0')!.bottom).toBe(2500)
    const own = applyOps(house(), [{ op: 'update_node', id: 'r0', patch: { ceiling: 2200 } }])
    expect(ceilingKind(own, room(own))).toBe('lowered')
    const open = applyOps(own, [{ op: 'update_node', id: 'r0', patch: { open: true } }])
    expect(ceilingKind(open, room(open))).toBe('open')
    // Under the slab is no problem of a ceiling over the slab.
    expect(checkDrawing(slab, registry).filter((problem) => problem.kind === 'ceiling-above-slab')).toEqual([])
  })
})
