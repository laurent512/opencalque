import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import { applyOps, buildScene, createDocument, elevationHeightOps, elevationPrimitives, heightInPlace, massing, primitiveBounds, raisedStoreys, Registry, slabCuts, tagOps, wellWall, type Document, type NodeOf, type Op, type Solid, type Vec2 } from '../src'

/*
 * Stairs between the levels of a building: each climbs from floor to floor, the slab between them
 * included, and goes through that slab and the ceiling under it, drawn on one of its floors or both.
 */

const registry = new Registry().use(architecture)
const STAIRS = [...registry.parametric.keys()].filter((kind) => kind.startsWith('arch.stair'))
const HEIGHT = 2700
const SLAB = 200

const walls = (parent: string): Op[] =>
  [[0, 0, 8000, 0], [8000, 0, 8000, 6000], [8000, 6000, 0, 6000], [0, 6000, 0, 0]].map(([ax, ay, bx, by], i) => ({ op: 'add_node', node: { type: 'wall', id: `${parent}w${i}`, parent, a: { x: ax, y: ay }, b: { x: bx, y: by }, thickness: 200 } }) as Op)
const level = (id: string, more: object = {}): Op => ({ op: 'add_node', node: { type: 'level', id, parent: 'page_1', name: id, height: HEIGHT, slab: SLAB, ...more } }) as Op
const stair = (id: string, parent: string, props: object = {}, more: object = {}): Op => ({ op: 'add_node', node: { type: 'parametric', id, parent, kind: 'arch.stair', x: 4000, y: 4500, props, ...more } }) as Op
const house = (...ops: Op[]): Document => applyOps(createDocument('House'), [level('l0'), level('l1'), ...walls('l0'), ...walls('l1'), ...ops])
const solidsOf = (doc: Document, id: string): Solid[] => raisedStoreys(doc, 'l0', registry).find((one) => one.id === id)!.solids
const heightOf = (doc: Document, id: string) => heightInPlace(doc, doc.nodes[id], registry)
const polygonArea = (ring: Vec2[]) => ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0) / 2
/** The area a role covers, its holes out, in m²: what a renderer fills, holes one over another counted as they are listed. */
const covered = (solids: Solid[], role: Solid['role']) =>
  solids.filter((s) => s.role === role).reduce((sum, s) => sum + Math.abs(polygonArea(s.outline)) - (s.holes ?? []).reduce((out, hole) => out + Math.abs(polygonArea(hole)), 0), 0) / 1e6
/** How many holes the solids of a role have. */
const holes = (solids: Solid[], role: Solid['role']) => solids.filter((s) => s.role === role).reduce((sum, s) => sum + (s.holes?.length ?? 0), 0)

describe('how high a stair climbs', () => {
  it('goes from floor to floor, through the slab, up or down, whatever its shape', () => {
    expect(STAIRS).toHaveLength(4)
    for (const kind of STAIRS) {
      const up = house(stair('s', 'l0', {}, { kind }))
      expect(heightOf(up, 's'), `${kind} up`).toBe(HEIGHT + SLAB)
      const down = house(stair('s', 'l1', { goes: 'Down' }, { kind }))
      expect(heightOf(down, 's'), `${kind} down`).toBe(HEIGHT + SLAB)
      // Its foot on the floor under it, as the 3D raises it.
      const steps = solidsOf(down, 'l1').filter((s) => s.node === 's' && !wellWall(down, s))
      expect(Math.min(...steps.map((s) => s.bottom)), kind).toBeCloseTo(0)
    }
  })

  it('follows the heights of the levels as they change', () => {
    const doc = applyOps(house(stair('up', 'l0'), stair('down', 'l1', { goes: 'Down' })), [
      { op: 'update_node', id: 'l0', patch: { height: 3000 } },
      { op: 'update_node', id: 'l1', patch: { slab: 350 } },
    ])
    expect([heightOf(doc, 'up'), heightOf(doc, 'down')]).toEqual([3350, 3350])
  })

  it('is as high as its own level would make it where there is no level to reach', () => {
    const doc = house(stair('up', 'l1'), stair('down', 'l0', { goes: 'Down' }))
    expect([heightOf(doc, 'up'), heightOf(doc, 'down')]).toEqual([HEIGHT + SLAB, HEIGHT + SLAB])
  })

  it('climbs less when raised off the floor it starts from', () => {
    expect(heightOf(house(stair('s', 'l0', {}, { z: 300 })), 's')).toBe(HEIGHT + SLAB - 300)
  })

  it('keeps a height typed, and its usual one on a page without levels', () => {
    const typed = house(stair('s', 'l0', { height: 1500 }))
    expect(heightOf(typed, 's')).toBeNull()
    expect(Math.max(...solidsOf(typed, 'l0').filter((s) => s.node === 's').map((s) => s.top))).toBeLessThanOrEqual(1500)
    const page = applyOps(createDocument('Page'), [stair('s', 'page_1')])
    expect(heightOf(page, 's')).toBeNull()
    expect(Math.max(...massing(page, 'page_1', registry).filter((s) => s.node === 's').map((s) => s.top))).toBeLessThan(2700)
  })

  it('is given a height by its top in an elevation', () => {
    const doc = house(stair('s', 'l0'))
    const ops = elevationHeightOps(doc, registry, doc.nodes.s as NodeOf<'parametric'>, 100)!
    expect((applyOps(doc, ops).nodes.s as NodeOf<'parametric'>).props.height).toBe(HEIGHT + SLAB + 100)
  })
})

describe('what a stair goes through', () => {
  const whole = house()
  // 12 treads of 270, 900 wide.
  const flight = 0.9 * 12 * 0.27
  const open = (doc: Document) => [covered(solidsOf(whole, 'l1'), 'slab') - covered(solidsOf(doc, 'l1'), 'slab'), covered(solidsOf(whole, 'l0'), 'ceiling') - covered(solidsOf(doc, 'l0'), 'ceiling')]
  const both = [stair('up', 'l0'), stair('down', 'l1', { goes: 'Down' })]

  it('opens the slab and the ceiling under it, drawn on either floor', () => {
    for (const one of both) {
      const [slab, ceiling] = open(house(one))
      expect(slab).toBeCloseTo(flight)
      expect(ceiling).toBeCloseTo(flight)
    }
  })

  it('opens them once when it is drawn on both floors', () => {
    const doc = house(...both)
    const [slab, ceiling] = open(doc)
    expect(slab).toBeCloseTo(flight)
    expect(ceiling).toBeCloseTo(flight)
    expect([holes(solidsOf(doc, 'l1'), 'slab'), holes(solidsOf(doc, 'l0'), 'ceiling')]).toEqual([1, 1])
  })

  it('opens a slab drawn on the level as it does the level’s own', () => {
    const slab: Op = { op: 'add_node', node: { type: 'slab', id: 'slab', parent: 'l1', points: [{ x: 0, y: 0 }, { x: 8000, y: 0 }, { x: 8000, y: 6000 }, { x: 0, y: 6000 }] } } as Op
    const doc = house(slab, ...both)
    const drawn = solidsOf(doc, 'l1').filter((s) => s.node === 'slab')
    expect(covered(drawn, 'slab')).toBeCloseTo(48 - flight)
    expect(holes(drawn, 'slab')).toBe(1)
  })

  it('tells the walls built round a stair going down from those of the plan', () => {
    const doc = house(...both)
    const built = solidsOf(doc, 'l1').filter((s) => wellWall(doc, s))
    expect(built.map((s) => [s.node, s.role])).toEqual([['down', 'shaft'], ['down', 'wall']])
    expect(solidsOf(doc, 'l0').some((s) => wellWall(doc, s))).toBe(false)
  })

  it('digs the stairwell of a stair raised off its floor no deeper than the floor below', () => {
    const doc = house(stair('down', 'l1', { goes: 'Down' }, { z: 260 }))
    const floor = solidsOf(doc, 'l1').find((s) => s.node === 'down' && s.role === 'wall')!
    expect(floor.top).toBeCloseTo(0)
  })

  it('opens the floor once where the stair comes up inside a floor opening', () => {
    const opening: Op = { op: 'add_node', node: { type: 'slab', id: 'hole', parent: 'l1', hole: true, points: [{ x: 3500, y: 1000 }, { x: 6000, y: 1000 }, { x: 6000, y: 5000 }, { x: 3500, y: 5000 }] } } as Op
    const doc = house(opening, ...both)
    for (const gone of open(doc)) expect(gone).toBeCloseTo(10)
    expect([holes(solidsOf(doc, 'l1'), 'slab'), holes(solidsOf(doc, 'l0'), 'ceiling')]).toEqual([1, 1])
  })

  it('leaves the floor whole where the stair is hidden', () => {
    const doc = house(...both)
    expect(slabCuts(doc, 'l1', registry, () => true)).toHaveLength(2)
    expect(slabCuts(doc, 'l1', registry, (node) => node.id !== 'up' && node.id !== 'down')).toEqual([])
  })
})

describe('a section through the opening of a stair', () => {
  const view = (doc: Document): Document =>
    applyOps(doc, [{ op: 'add_node', node: { type: 'elevation', id: 'sv', parent: 'l1', a: { x: -500, y: 3000 }, b: { x: 8500, y: 3000 }, depth: 2000, x: 0, y: 20000, dimensions: false } } as unknown as Op])
  /** The widths of the bands of the level's floor its line cuts, left to right, as ends along it. */
  const bands = (doc: Document) =>
    elevationPrimitives(doc.nodes.sv as NodeOf<'elevation'>, doc, registry)
      .filter((p) => p.kind === 'path' && p.closed && p.fill !== '#ffffff')
      .map((p) => primitiveBounds(p)!)
      .filter((b) => Math.abs(b.minY - 20000) < 1 && Math.abs(b.maxY - 20000 - SLAB) < 1)
      .map((b) => [Math.round(b.minX) - 500, Math.round(b.maxX) - 500])
      .sort((p, q) => p[0] - q[0])

  it('shows the slab cut there, by a stair of the level or of the one under it', () => {
    expect(bands(view(house()))).toEqual([[-100, 8100]])
    expect(bands(view(house(stair('up', 'l0'))))).toEqual([[-100, 4000], [4900, 8100]])
    expect(bands(view(house(stair('up', 'l0'), stair('down', 'l1', { goes: 'Down' }))))).toEqual([[-100, 4000], [4900, 8100]])
  })

  it('is drawn again when the stair of the level under it moves', () => {
    const doc = view(house(stair('up', 'l0')))
    expect(bands(doc)).toEqual([[-100, 4000], [4900, 8100]])
    expect(bands(applyOps(doc, [{ op: 'update_node', id: 'up', patch: { x: 5000 } }]))).toEqual([[-100, 5000], [5900, 8100]])
  })
})

describe('the tag of a stair', () => {
  it('writes the height it climbs, again when the stair or its level changes', () => {
    const plain = house(stair('s', 'l0'))
    const { ops, tags } = tagOps(plain, ['s'], registry, { name: 'Tag' })
    const tagged = applyOps(plain, ops)
    const scene = buildScene(tagged, 'l0', registry)
    const said = (doc: Document) =>
      buildScene(doc, 'l0', registry, { doc: tagged, scene })
        .find((one) => one.id === tags[0])!
        .prims.flatMap((p) => (p.kind === 'text' ? [p.text] : []))
        .join(' ')
    expect(said(tagged)).toContain('0.90 × 2.90')
    expect(said(applyOps(tagged, [{ op: 'update_node', id: 's', patch: { props: { width: 1200 } } }]))).toContain('1.20 × 2.90')
    expect(said(applyOps(tagged, [{ op: 'update_node', id: 'l0', patch: { height: 3000 } }]))).toContain('0.90 × 3.20')
  })
})
