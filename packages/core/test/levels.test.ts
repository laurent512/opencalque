import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import {
  applyEdit,
  applyOps,
  createDocument,
  moveOps,
  transformPrimitive,
  elevationPrimitives,
  FORMAT_VERSION,
  heightOf,
  leavesAcross,
  floorOf,
  levelBelow,
  levelFloors,
  levelsOn,
  pageOf,
  parseDocument,
  primitiveBounds,
  quantities,
  raisedBuilding,
  raisedStoreys,
  onlyHowSeen,
  buildScene,
  readDocument,
  Registry,
  rootOf,
  roomAt,
  serializeDocument,
  storeysOf,
  wallEndState,
  checkDrawing,
  buildingsOf,
  childrenOf,
  duplicatePageOps,
  duplicateLevelOps,
  groundLevel,
  groundOf,
  intoLevelsOps,
  levelToPageOps,
  newLevelOps,
  pagesOf,
  type Document,
  type NodeOf,
  type Op,
} from '../src'

/*
 * Levels: the storeys of a building on one page (`level`). Each is a plan of its own, whose walls
 * join and close rooms among themselves, raised to its floor in views and in 3D. Each has a height,
 * floor to floor, and stands on the one under it.
 */
const registry = new Registry().use(architecture)

const wall = (id: string, parent: string, a: [number, number], b: [number, number], extra: Record<string, unknown> = {}): Op => ({
  op: 'add_node',
  node: { type: 'wall', id, parent, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, ...extra } as never,
})
const square = (prefix: string, parent: string, extra: Record<string, unknown> = {}): Op[] => [
  wall(`${prefix}n`, parent, [0, 0], [5000, 0], extra),
  wall(`${prefix}e`, parent, [5000, 0], [5000, 4000], extra),
  wall(`${prefix}s`, parent, [5000, 4000], [0, 4000], extra),
  wall(`${prefix}w`, parent, [0, 4000], [0, 0], extra),
]
/** A wall added by `op`, moved `dx` mm across. */
const shifted = (op: Op, dx: number): Op => {
  const node = (op as { node: { a: { x: number; y: number }; b: { x: number; y: number } } }).node
  return { ...op, node: { ...node, a: { ...node.a, x: node.a.x + dx }, b: { ...node.b, x: node.b.x + dx } } } as Op
}
/** A house of two levels on page_1: the same square of walls on each, a room on the ground floor only. */
const house = (): Document =>
  applyOps(createDocument('House'), [
    { op: 'add_node', node: { type: 'level', id: 'l0', parent: 'page_1', name: 'Level 0', height: 2500 } as never },
    { op: 'add_node', node: { type: 'level', id: 'l1', parent: 'page_1', name: 'Level 1', height: 2500 } as never },
    ...square('g', 'l0'),
    ...square('u', 'l1'),
    { op: 'add_node', node: { type: 'room', id: 'r', parent: 'l0', name: 'Living', x: 2500, y: 2000 } as never },
  ])

describe('a level', () => {
  it('goes on a page, and nowhere else', () => {
    const doc = house()
    expect(() => applyOps(doc, [{ op: 'add_node', node: { type: 'level', id: 'x', parent: 'l0', height: 2500 } as never }])).toThrow(/directly on a page/)
    const grouped = applyOps(doc, [{ op: 'add_node', node: { type: 'group', id: 'g', parent: 'page_1' } as never }])
    expect(() => applyOps(grouped, [{ op: 'add_node', node: { type: 'level', id: 'x', parent: 'g', height: 2500 } as never }])).toThrow(/directly on a page/)
  })

  it('is the plan of what it holds, under its page', () => {
    const doc = house()
    expect(rootOf(doc, 'gn')?.id).toBe('l0')
    expect(pageOf(doc, 'gn')?.id).toBe('page_1')
    expect(levelsOn(doc, 'page_1').map((level) => level.id)).toEqual(['l0', 'l1'])
    expect(levelBelow(doc, 'l1')?.id).toBe('l0')
    expect(levelBelow(doc, 'l0')).toBeUndefined()
  })

  it('stands each level on the one under it, in their order, the lowest at 0', () => {
    const doc = house()
    expect([...levelFloors(doc, 'page_1')]).toEqual([['l0', 0], ['l1', 2500]])
    // A crawl space put under them: there is no ground apart from the levels, so it is at 0 and the others stand on it.
    const raised = applyOps(doc, [{ op: 'add_node', node: { type: 'level', id: 'b', parent: 'page_1', height: 600, order: 'Zz' } as never }])
    expect(levelsOn(raised, 'page_1').map((level) => level.id)).toEqual(['b', 'l0', 'l1'])
    expect([...levelFloors(raised, 'page_1')]).toEqual([['b', 0], ['l0', 600], ['l1', 3100]])
    expect(groundLevel(raised, 'page_1')?.id).toBe('b')
  })

  it('raises every level over one made taller', () => {
    const doc = applyOps(house(), [{ op: 'update_node', id: 'l0', patch: { height: 3000 } }])
    expect(floorOf(doc, 'un')).toBe(3000)
    expect(raisedBuilding(doc, 'l0', registry).find((s) => s.node === 'un' && s.role === 'wall')?.bottom).toBe(3000)
  })

  it('joins its walls only with walls of the same level', () => {
    const doc = house()
    const ground = doc.nodes.gn as NodeOf<'wall'>
    const state = wallEndState(doc, ground, 'b')
    expect(state.joined.map((one) => one.id)).toEqual(['ge'])
  })

  it('closes its own rooms only: walls below do not make a room on the level above', () => {
    const doc = applyOps(house(), [{ op: 'remove_node', id: 'un' }])
    expect(roomAt(doc, 'l0', { x: 2500, y: 2000 })).not.toBeNull()
    expect(roomAt(doc, 'l1', { x: 2500, y: 2000 })).toBeNull()
  })

  it('gives its walls its own height, unless they give one', () => {
    const doc = applyOps(house(), [
      { op: 'update_node', id: 'page_1', patch: { wallHeight: 2400 } },
      { op: 'update_node', id: 'l1', patch: { height: 2700 } },
      { op: 'update_node', id: 'ue', patch: { height: 1000 } },
    ])
    expect(heightOf(doc, doc.nodes.un as NodeOf<'wall'>)).toBe(2700)
    expect(heightOf(doc, doc.nodes.ue as NodeOf<'wall'>)).toBe(1000)
    expect(quantities(doc, 'l1', registry).walls.find((w) => w.id === 'un')?.height).toBe(2.7)
  })
})

describe('levels raised', () => {
  it('stacks each level at its floor, over the floor of the plan looked from', () => {
    const doc = house()
    const tops = (from: string) => {
      const solids = raisedBuilding(doc, from, registry)
      return Object.fromEntries(['gn', 'un'].map((id) => [id, solids.filter((s) => s.node === id && s.role === 'wall').map((s) => [s.bottom, s.top])[0]]))
    }
    expect(tops('l0')).toEqual({ gn: [0, 2500], un: [2500, 5000] })
    expect(tops('l1')).toEqual({ gn: [-2500, 0], un: [0, 2500] })
  })

  it('leaves out a level a view hides, or one hidden', () => {
    const doc = house()
    expect(storeysOf(doc, 'l0', { l1: false }).map((s) => s.id)).toEqual(['page_1', 'l0'])
    expect(raisedBuilding(doc, 'l0', registry, [], undefined, undefined, { l1: false }).some((s) => s.node === 'un')).toBe(false)
    const hidden = applyOps(doc, [{ op: 'update_node', id: 'l1', patch: { visible: false } }])
    expect(raisedBuilding(hidden, 'l0', registry).some((s) => s.node === 'un')).toBe(false)
  })

  it('raises each level apart, to be shown or left out without raising it again', () => {
    const doc = house()
    const storeys = raisedStoreys(doc, 'l0', registry)
    expect(storeys.map((s) => s.id)).toEqual(['page_1', 'l0', 'l1'])
    expect(storeys.find((s) => s.id === 'l1')!.solids.some((s) => s.node === 'un' && s.bottom === 2500)).toBe(true)
    expect(storeys.flatMap((s) => s.solids)).toEqual(raisedBuilding(doc, 'l0', registry))
  })

  it('lays the ground under the lowest level drawn, not under the one looked from', () => {
    const doc = house()
    // Looked from the floor above: the level under it raised 2.5 m down, the ground under it.
    const storeys = raisedStoreys(doc, 'l1', registry)
    expect(groundOf(doc, 'l1', storeys)).toBe(-2500)
    // That level left out as it is drawn: the ground under the floor looked from.
    expect(groundOf(doc, 'l1', storeys, 0, (solid) => !storeys.find((s) => s.id === 'l0')!.solids.includes(solid))).toBe(0)
    // Spread apart, as far down as the level under it went.
    expect(groundOf(doc, 'l1', raisedStoreys(doc, 'l1', registry, [], undefined, undefined, undefined, 1000), 1000)).toBe(-3500)
    // From the ground floor, where it always was.
    expect(groundOf(doc, 'l0', raisedStoreys(doc, 'l0', registry))).toBe(0)
  })

  it('changes nothing drawn when only how the editor shows a page changes', () => {
    const doc = house()
    const seen = applyOps(doc, [{ op: 'update_node', id: 'page_1', patch: { view3d: { a: { x: 0, y: 0 }, b: { x: 0, y: -1000 }, eyeHeight: 1600, closed: true, above: [0.5, 1] }, faint: { below: [], above: [0.5] } } }])
    expect(onlyHowSeen(doc.nodes.page_1, seen.nodes.page_1)).toBe(true)
    const taller = applyOps(seen, [{ op: 'update_node', id: 'l1', patch: { height: 3000 } }])
    expect(onlyHowSeen(seen.nodes.l1, taller.nodes.l1)).toBe(false)
    expect(onlyHowSeen(doc.nodes.gn, applyOps(doc, [{ op: 'update_node', id: 'gn', patch: { thickness: 300 } }]).nodes.gn)).toBe(false)
    // The plan's scene keeps every item, a text naming the page among them.
    const named = applyOps(doc, [{ op: 'add_node', node: { type: 'text', id: 't', parent: 'l1', x: 0, y: 0, text: '{page}', size: 250 } as never }])
    const before = buildScene(named, 'l1', registry)
    const after = buildScene(applyOps(named, [{ op: 'update_node', id: 'page_1', patch: { view3d: { spread: 2000 } } }]), 'l1', registry, { doc: named, scene: before })
    expect(after.every((item, i) => item === before[i])).toBe(true)
    const faint = buildScene(applyOps(named, [{ op: 'update_node', id: 'page_1', patch: { faint: { above: [0.3] } } }]), 'l1', registry, { doc: named, scene: before })
    expect(faint.every((item, i) => item === before[i])).toBe(true)
  })

  it('raises a page without levels alone, as before', () => {
    const doc = applyOps(createDocument('Flat'), square('w', 'page_1'))
    expect(storeysOf(doc, 'page_1')).toEqual([{ id: 'page_1', base: 0 }])
  })

  it('draws in an elevation the level it is on alone, and the level above, higher up, once its Visibility of other levels names it', () => {
    const doc = applyOps(house(), [
      // Looking north at the north wall, from inside the ground floor.
      { op: 'add_node', node: { type: 'elevation', id: 'v', parent: 'l0', a: { x: 0, y: 1000 }, b: { x: 5000, y: 1000 }, depth: 1500, x: 0, y: 10000 } as never },
    ])
    const view = doc.nodes.v as NodeOf<'elevation'>
    const highest = (d: Document) => Math.min(...elevationPrimitives(d.nodes.v as NodeOf<'elevation'>, d, registry).map((p) => primitiveBounds(p)?.minY ?? Infinity))
    expect(highest(doc)).toBeCloseTo(view.y - 2500, 0)
    const levels = (set: Record<string, unknown>, enabled = true) => applyOps(doc, [{ op: 'update_node', id: 'v', patch: { modifiers: [{ type: 'levels', enabled, params: { levels: set } }] } }])
    expect(highest(levels({ l1: true }))).toBeCloseTo(view.y - 5000, 0)
    // Seen through in a 3D view, shown in an elevation; not named, false or the modifier off, not.
    expect(highest(levels({ l1: 0.5 }))).toBeCloseTo(view.y - 5000, 0)
    expect(highest(levels({ l1: false }))).toBeCloseTo(view.y - 2500, 0)
    expect(highest(levels({ l1: true }, false))).toBeCloseTo(view.y - 2500, 0)
  })

  it('draws the line of the floor under the lowest level an elevation shows, not under the ground', () => {
    // Looking north from inside the floor above, alone: nothing drawn under its own floor.
    const doc = applyOps(house(), [{ op: 'add_node', node: { type: 'elevation', id: 'v', parent: 'l1', a: { x: 0, y: 1000 }, b: { x: 5000, y: 1000 }, depth: 1500, x: 0, y: 10000 } as never }])
    const lowest = (d: Document) => Math.max(...elevationPrimitives(d.nodes.v as NodeOf<'elevation'>, d, registry).map((p) => primitiveBounds(p)?.maxY ?? -Infinity))
    expect(lowest(doc)).toBeLessThanOrEqual(10000 + 50)
    // The level under it shown: down to the ground, 2.5 m lower.
    const both = applyOps(doc, [{ op: 'update_node', id: 'v', patch: { modifiers: [{ type: 'levels', params: { levels: { l0: true } } }] } }])
    expect(lowest(both)).toBeGreaterThan(12500 - 50)
  })

  it('leaves an elevation as it was when its level is moved with it, the other levels staying where they are', () => {
    // The owner's report: the plan of the lower floor and its elevation moved together, on a sheet, and the elevation changed as they went.
    const doc = applyOps(house(), [{ op: 'add_node', node: { type: 'elevation', id: 'v', parent: 'l0', a: { x: 0, y: 1000 }, b: { x: 5000, y: 1000 }, depth: 1500, x: 0, y: 10000 } as never }])
    const d = { x: 1000, y: 500 }
    const ops = childrenOf(doc, 'l0').flatMap((node) => moveOps(doc, node, d))
    const moved = applyEdit(doc, ops, registry).doc
    const drawn = (x: Document) => JSON.stringify(elevationPrimitives(x.nodes.v as NodeOf<'elevation'>, x, registry).map((p) => transformPrimitive(p, { x: -(x.nodes.v as NodeOf<'elevation'>).x, y: -(x.nodes.v as NodeOf<'elevation'>).y })), (_, v) => (typeof v === 'number' ? Math.round(v) : v))
    expect(drawn(moved)).toBe(drawn(doc))
  })
})

describe('levels counted', () => {
  it('counts the whole building in a table of the page, and one floor in a table of a level', () => {
    const doc = house()
    expect(leavesAcross(doc, 'page_1').filter((n) => n.type === 'wall')).toHaveLength(8)
    expect(quantities(doc, 'page_1', registry).walls).toHaveLength(8)
    expect(quantities(doc, 'l1', registry).walls).toHaveLength(4)
  })
})

describe('levels in a file', () => {
  it('come in format 17: a drawing of 16 opens unchanged', () => {
    expect(FORMAT_VERSION).toBeGreaterThanOrEqual(17)
    const flat = applyOps(createDocument('Flat'), square('w', 'page_1'))
    const older = parseDocument(JSON.parse(JSON.stringify({ ...flat, version: 16 })))
    expect(older.version).toBe(FORMAT_VERSION)
    expect(Object.keys(older.nodes).sort()).toEqual(Object.keys(flat.nodes).sort())
  })

  it('are saved as format 17, which an older version refuses; without one, a drawing is saved as before', () => {
    expect(JSON.parse(serializeDocument(house())).version).toBe(17)
    expect(JSON.parse(serializeDocument(applyOps(createDocument('Flat'), square('w', 'page_1')))).version).toBeLessThan(17)
    expect(parseDocument(JSON.parse(serializeDocument(house()))).nodes.l1).toEqual(house().nodes.l1)
  })

  it('a level found inside a group is put back on its page, saying so', () => {
    const json = JSON.parse(serializeDocument(house()))
    json.nodes.g = { id: 'g', type: 'group', parent: 'page_1', order: 'a9' }
    json.nodes.l1.parent = 'g'
    const { doc, repairs } = readDocument(json)
    expect(doc.nodes.l1.parent).toBe('page_1')
    expect(repairs.some((r) => r.includes('"l1"'))).toBe(true)
  })

  it('is told of what lies on a page beside its levels, which no level shows', () => {
    const beside = applyOps(house(), [wall('loose', 'page_1', [0, 9000], [3000, 9000])])
    expect(checkDrawing(beside, registry).some((problem) => problem.nodes?.includes('loose'))).toBe(true)
    const text = applyOps(house(), [{ op: 'add_node', node: { type: 'text', id: 't', parent: 'page_1', x: 0, y: -2000, text: 'North', size: 150 } as never }])
    expect(checkDrawing(text, registry).some((problem) => problem.nodes?.includes('t'))).toBe(true)
    expect(checkDrawing(house(), registry).some((problem) => /level/i.test(problem.message))).toBe(false)
  })
})

describe('the building of a page', () => {
  it('stacks its levels as built in a 3D view, or spreads them apart by its spread, the level it is on staying put', () => {
    const doc = house()
    const bottoms = (from: string, gap: number) => {
      const solids = raisedBuilding(doc, from, registry, [], undefined, undefined, undefined, gap)
      return ['gn', 'un'].map((id) => solids.find((s) => s.node === id && s.role === 'wall')?.bottom)
    }
    expect(bottoms('l0', 0)).toEqual([0, 2500])
    expect(bottoms('l0', 1000)).toEqual([0, 3500])
    // Seen from the upper level, the one under goes down.
    expect(bottoms('l1', 1000)).toEqual([-3500, 0])
    // Its ceilings go up with the rest: the upper one under the floor of a level over it, 1000 higher.
    expect(Math.max(...raisedBuilding(doc, 'l0', registry, [], undefined, undefined, undefined, 1000).filter((s) => s.role === 'ceiling').map((s) => s.bottom))).toBe(6000)
    expect(storeysOf(doc, 'l0', undefined, 1000)).toEqual([
      { id: 'page_1', base: 0 },
      { id: 'l0', base: 0 },
      { id: 'l1', base: 3500 },
    ])
  })

  it('has a building for each plan drawn apart, whichever level its walls are on, from left to right', () => {
    const doc = house()
    expect(buildingsOf(doc, 'page_1')).toEqual([{ minX: 0, minY: 0, maxX: 5000, maxY: 4000 }])
    // Another plan 20 m to the left, its upper floor only; a wall 1 m off the house, its own building too.
    const apart = applyOps(doc, [...square('v', 'l1').map((op) => shifted(op, -20000)), wall('shed', 'l0', [6000, 0], [6000, 2000])])
    expect(buildingsOf(apart, 'page_1')).toEqual([
      { minX: -20000, minY: 0, maxX: -15000, maxY: 4000 },
      { minX: 0, minY: 0, maxX: 5000, maxY: 4000 },
      { minX: 6000, minY: 0, maxX: 6000, maxY: 2000 },
    ])
    // Within 300 mm of the house, it is of the house.
    const near = applyOps(doc, [wall('porch', 'l0', [5300, 0], [5300, 2000])])
    expect(buildingsOf(near, 'page_1')).toEqual([{ minX: 0, minY: 0, maxX: 5300, maxY: 4000 }])
    // A garden wall round the house, and a shed inside it: one plot, not three buildings (#76).
    const garden = applyOps(doc, [
      wall('g1', 'l0', [-5000, -5000], [12000, -5000]),
      wall('g2', 'l0', [12000, -5000], [12000, 10000]),
      wall('g3', 'l0', [12000, 10000], [-5000, 10000]),
      wall('g4', 'l0', [-5000, 10000], [-5000, -5000]),
      wall('shed', 'l0', [8000, 6000], [8000, 8000]),
    ])
    expect(buildingsOf(garden, 'page_1')).toEqual([{ minX: -5000, minY: -5000, maxX: 12000, maxY: 10000 }])
  })
})

describe('levels made', () => {
  const label = (n: number) => `Level ${n}`

  it('the first on a page takes what the page holds into a level at the ground, and stands on it', () => {
    const flat = applyOps(createDocument('Flat'), [...square('w', 'page_1', { height: 2700 }), { op: 'add_node', node: { type: 'room', id: 'r', parent: 'page_1', x: 2500, y: 2000 } as never }])
    const { ops, id } = newLevelOps(flat, 'page_1', label)
    const doc = applyOps(flat, ops)
    const [ground, upper] = levelsOn(doc, 'page_1')
    // Each on a slab of 20 cm, so that neither is seen through in 3D.
    expect(ground).toMatchObject({ name: 'Level 0', height: 2700, slab: 200 })
    expect(upper).toMatchObject({ id, name: 'Level 1', height: 2700, slab: 200 })
    expect(floorOf(doc, id)).toBe(2900)
    expect(childrenOf(doc, 'page_1').map((n) => n.type)).toEqual(['level', 'level'])
    expect(childrenOf(doc, ground.id).map((n) => n.id).sort()).toEqual(['r', 'we', 'wn', 'ws', 'ww'])
    expect(roomAt(doc, ground.id, { x: 2500, y: 2000 })).not.toBeNull()
    expect(groundLevel(doc, 'page_1')?.id).toBe(ground.id)
  })

  it('stands the next on the level it is made over, copying its walls when asked', () => {
    const doc = house()
    const { ops, id } = newLevelOps(doc, 'l1', label, true)
    const after = applyOps(doc, ops)
    // On a slab of its own though the levels of the drawing have none, which stay as they were.
    expect(after.nodes[id]).toMatchObject({ type: 'level', height: 2500, slab: 200 })
    expect(after.nodes.l1).toBe(doc.nodes.l1)
    expect(floorOf(after, id)).toBe(5200)
    const walls = childrenOf(after, id).filter((n): n is NodeOf<'wall'> => n.type === 'wall')
    expect(walls.map((w) => [w.a, w.b])).toEqual(childrenOf(doc, 'l1').map((w) => [(w as NodeOf<'wall'>).a, (w as NodeOf<'wall'>).b]))
    expect(childrenOf(applyOps(doc, newLevelOps(doc, 'page_1', label).ops), 'page_1').filter((n) => n.type === 'level')).toHaveLength(3)
    // Made over a level with others above it, it goes between them, and they move up.
    const between = newLevelOps(doc, 'l0', label)
    const raised = applyOps(doc, between.ops)
    expect(levelsOn(raised, 'page_1').map((level) => level.id)).toEqual(['l0', between.id, 'l1'])
    expect(floorOf(raised, 'l1')).toBe(5200)
    // Made under the lowest, a basement: as high as it, with its walls, and every level over it goes up.
    const dug = newLevelOps(doc, 'page_1', label, true, true)
    const under = applyOps(doc, dug.ops)
    expect(levelsOn(under, 'page_1').map((level) => level.id)).toEqual([dug.id, 'l0', 'l1'])
    expect([...levelFloors(under, 'page_1')]).toEqual([[dug.id, 0], ['l0', 2500], ['l1', 5000]])
    expect(childrenOf(under, dug.id).filter((n) => n.type === 'wall')).toHaveLength(childrenOf(doc, 'l0').filter((n) => n.type === 'wall').length)
  })

  it('is numbered from the levels around it, those over it going up one when it is put in between', () => {
    const named = (doc: Document) => levelsOn(doc, 'page_1').map((level) => level.name)
    const doc = house()
    const made = (d: Document, on: string, under = false) => applyOps(d, newLevelOps(d, on, label, false, under).ops)
    const three = made(doc, 'page_1')
    expect(named(three)).toEqual(['Level 0', 'Level 1', 'Level 2'])
    // Over Level 0, with Levels 1 and 2 above it: Level 1, and they become 2 and 3.
    expect(named(made(three, 'l0'))).toEqual(['Level 0', 'Level 1', 'Level 2', 'Level 3'])
    expect(named(made(made(three, 'page_1', true), 'page_1', true))).toEqual(['Level -2', 'Level -1', 'Level 0', 'Level 1', 'Level 2'])
    // A name of the user's own is kept and skipped: the next numbered level is what goes up.
    const roofed = applyOps(three, [{ op: 'update_node', id: 'l1', patch: { name: 'Attic' } }])
    expect(named(made(roofed, 'l0'))).toEqual(['Level 0', 'Level 1', 'Attic', 'Level 3'])
    expect(named(made(roofed, 'page_1'))).toEqual(['Level 0', 'Attic', 'Level 2', 'Level 3'])
    // A gap in the numbers is not closed: only what the new number reaches moves.
    const gap = applyOps(doc, [{ op: 'update_node', id: 'l1', patch: { name: 'Level 5' } }])
    expect(named(made(gap, 'l0'))).toEqual(['Level 0', 'Level 1', 'Level 5'])
    // None numbered: by its place, the lowest 0.
    const own = applyOps(doc, [{ op: 'update_node', id: 'l0', patch: { name: 'Ground' } }, { op: 'update_node', id: 'l1', patch: { name: 'First' } }])
    expect(named(made(own, 'page_1'))).toEqual(['Ground', 'First', 'Level 2'])
  })

  it('a level copied goes just over it, with its plan, and the levels above go up', () => {
    const doc = house()
    const copy = duplicateLevelOps(doc, 'l0', 'Level 0 (copy)')
    const after = applyOps(doc, copy.ops)
    expect(levelsOn(after, 'page_1').map((level) => level.id)).toEqual(['l0', copy.id, 'l1'])
    expect(after.nodes[copy.id]).toMatchObject({ name: 'Level 0 (copy)', height: 2500 })
    expect(childrenOf(after, copy.id)).toHaveLength(childrenOf(doc, 'l0').length)
    expect([...levelFloors(after, 'page_1').values()]).toEqual([0, 2500, 5000])
  })

  it('a level copied with links, grouped or not, joins the copies of their ends, not the objects of the level copied', () => {
    const doc = applyOps(house(), [
      { op: 'add_node', node: { type: 'group', id: 'box', parent: 'l0' } as never },
      { op: 'add_node', node: { type: 'rect', id: 'switch', parent: 'l0', x: 0, y: 0, width: 100, height: 100 } as never },
      { op: 'add_node', node: { type: 'rect', id: 'light', parent: 'box', x: 500, y: 0, width: 100, height: 100 } as never },
      { op: 'add_node', node: { type: 'link', id: 'wire', parent: 'l0', from: 'switch', to: 'light' } as never },
    ])
    const copy = duplicateLevelOps(doc, 'l0', 'Level 0 (copy)')
    const after = applyOps(doc, copy.ops)
    const wire = childrenOf(after, copy.id).find((node) => node.type === 'link') as NodeOf<'link'>
    expect(after.nodes[wire.from].parent).toBe(copy.id)
    expect(after.nodes[after.nodes[wire.to].parent!]).toMatchObject({ type: 'group', parent: copy.id })
    expect(after.nodes.wire).toMatchObject({ from: 'switch', to: 'light' })
  })

  it('a page dropped among the levels of a building becomes one of them, at that place, with what it held', () => {
    const doc = applyOps(house(), [{ op: 'add_node', node: { type: 'page', id: 'mezz', name: 'Mezzanine', icon: 'office' } as never }, ...square('m', 'mezz', { height: 2200 })])
    const { ops, ids } = intoLevelsOps(doc, 'mezz', 'page_1', 1)
    const after = applyOps(doc, ops)
    expect(after.nodes.mezz).toBeUndefined()
    expect(levelsOn(after, 'page_1').map((level) => level.id)).toEqual(['l0', ids[0], 'l1'])
    expect(after.nodes[ids[0]]).toMatchObject({ type: 'level', name: 'Mezzanine', icon: 'office', height: 2200, slab: 200 })
    expect(childrenOf(after, ids[0]).map((n) => n.id)).toEqual(['mn', 'me', 'ms', 'mw'])
    expect((after.nodes.mn as NodeOf<'wall'>).a).toEqual({ x: 0, y: 0 })
    expect([...levelFloors(after, 'page_1').values()]).toEqual([0, 2700, 4900])
  })

  it('a building dropped among the levels of another brings all its levels, in their order', () => {
    const doc = applyOps(house(), [
      { op: 'add_node', node: { type: 'page', id: 'annex', name: 'Annex' } as never },
      { op: 'add_node', node: { type: 'level', id: 'a0', parent: 'annex', height: 3000 } as never },
      { op: 'add_node', node: { type: 'level', id: 'a1', parent: 'annex', height: 3000 } as never },
    ])
    const after = applyOps(doc, intoLevelsOps(doc, 'annex', 'page_1', 2).ops)
    expect(after.nodes.annex).toBeUndefined()
    expect(levelsOn(after, 'page_1').map((level) => level.id)).toEqual(['l0', 'l1', 'a0', 'a1'])
    // A level of the building itself only takes another place among them.
    const moved = applyOps(after, intoLevelsOps(after, 'l0', 'page_1', 4).ops)
    expect(levelsOn(moved, 'page_1').map((level) => level.id)).toEqual(['l1', 'a0', 'a1', 'l0'])
  })

  it('a level taken out of its building is a page of its own, with its plan', () => {
    const doc = applyOps(house(), [{ op: 'add_node', node: { type: 'page', id: 'site', name: 'Site' } as never }])
    const { ops, id } = levelToPageOps(doc, 'l1', 1, 'Page')
    const after = applyOps(doc, ops)
    expect(after.nodes.l1).toBeUndefined()
    expect(pagesOf(after).map((page) => page.id)).toEqual(['page_1', id, 'site'])
    expect(after.nodes[id]).toMatchObject({ type: 'page', name: 'Level 1', wallHeight: 2500 })
    expect(childrenOf(after, id).map((n) => n.id)).toEqual(['un', 'ue', 'us', 'uw'])
    expect(levelsOn(after, 'page_1').map((level) => level.id)).toEqual(['l0'])
  })

  it('a page copied keeps its levels with what they hold', () => {
    const doc = house()
    const copy = duplicatePageOps(doc, 'page_1', 'Copy')
    const after = applyOps(doc, copy.ops)
    const levels = levelsOn(after, copy.id)
    expect([...levelFloors(after, copy.id).values()]).toEqual([0, 2500])
    expect(levels.map((level) => childrenOf(after, level.id).length)).toEqual([5, 4])
  })
})
