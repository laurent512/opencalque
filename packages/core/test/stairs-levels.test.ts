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

describe('the last rise of a stair, onto the floor it comes up to', () => {
  /** The top of a stair over the floor of l0. */
  const topOf = (doc: Document, id: string) => Math.max(...raisedStoreys(doc, 'l0', registry).flatMap(({ solids }) => solids).filter((s) => s.node === id && !wellWall(doc, s)).map((s) => s.top))
  // Few steps: each rise higher than the slab. No column, which stands up to the floor.
  const steep = { steps: 8, before: 3, inner: 0 }

  it('is closed up to the underside of the slab where it is higher than the slab, whatever the stair, up or down', () => {
    for (const kind of STAIRS)
      for (const nosing of [0, 30]) {
        expect(topOf(house(stair('s', 'l0', { ...steep, nosing }, { kind })), 's'), `${kind} up, nosing ${nosing}`).toBeCloseTo(HEIGHT)
        expect(topOf(house(stair('s', 'l1', { ...steep, nosing, goes: 'Down' }, { kind })), 's'), `${kind} down, nosing ${nosing}`).toBeCloseTo(HEIGHT)
      }
  })

  it('is left to the slab where that is as thick, open on a stair of open treads, and where no floor is reached', () => {
    const tread = (steps: number, height = HEIGHT + SLAB) => (height * steps) / (steps + 1)
    // Of 16 steps, a rise of 171 behind a slab of 200.
    expect(topOf(house(stair('s', 'l0', { steps: 16 })), 's')).toBeCloseTo(tread(16))
    expect(topOf(house(stair('s', 'l0', { steps: 8, structure: 'Cantilevered' })), 's')).toBeCloseTo(tread(8))
    expect(topOf(house(stair('s', 'l0', { steps: 8, height: 1500 })), 's')).toBeCloseTo(tread(8, 1500))
    // On the top level, no floor is above.
    expect(topOf(house(stair('s', 'l1', { steps: 8 })), 's')).toBeCloseTo(HEIGHT + SLAB + tread(8))
  })

  it('follows the slab, for a stair whose height stays the same', () => {
    const doc = house(stair('s', 'l0', { steps: 8 }))
    expect(topOf(doc, 's')).toBeCloseTo(HEIGHT)
    const thinner = applyOps(doc, [
      { op: 'update_node', id: 'l0', patch: { height: HEIGHT + 100 } },
      { op: 'update_node', id: 'l1', patch: { slab: SLAB - 100 } },
    ])
    expect(heightOf(thinner, 's')).toBe(heightOf(doc, 's'))
    expect(topOf(thinner, 's')).toBeCloseTo(HEIGHT + 100)
  })

  it('is closed in a section too', () => {
    for (const nosing of [0, 30]) {
      const doc = applyOps(house(stair('s', 'l0', { steps: 8, nosing })), [{ op: 'add_node', node: { type: 'elevation', id: 'sv', parent: 'l0', a: { x: 200, y: 5000 }, b: { x: 7800, y: 5000 }, depth: 4500, x: 0, y: 20000, dimensions: false } } as unknown as Op])
      const boxes = elevationPrimitives(doc.nodes.sv as NodeOf<'elevation'>, doc, registry)
        .map((p) => primitiveBounds(p)!)
        .filter((b) => b.minX >= 3800 - 1 && b.maxX <= 4700 + 1)
      expect(Math.min(...boxes.map((b) => b.minY)), `nosing ${nosing}`).toBeCloseTo(20000 - HEIGHT)
    }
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

describe('the step height of a stair, worked out', () => {
  const worked = (kind: string, props: Record<string, unknown> = {}) => {
    const def = registry.parametric.get(kind)!
    const all = { ...registry.resolveProps(def, props), height: 2900 }
    const step = def.worked!.find((one) => one.key === 'rise')!
    const count = def.worked!.find((one) => one.key === 'count')!
    return { step, count, all, again: (patch: Record<string, unknown>) => step.get({ ...all, ...patch }) }
  }

  it('is its height over its rises, the last onto the floor and one for each landing', () => {
    expect(worked('arch.stair', { steps: 15 }).again({})).toBeCloseTo(2900 / 16)
    expect(worked('arch.stair.l', { steps: 14, before: 7 }).again({})).toBeCloseTo(2900 / 16)
    expect(worked('arch.stair.u', { steps: 14 }).again({})).toBeCloseTo(2900 / 16)
    expect(worked('arch.stair.spiral', { steps: 15 }).again({})).toBeCloseTo(2900 / 16)
  })

  it('is shown and never typed: the number of steps and the height set it', () => {
    for (const kind of ['arch.stair', 'arch.stair.l', 'arch.stair.u', 'arch.stair.spiral']) expect(worked(kind).step.set, kind).toBeUndefined()
  })

  it('is as many times in its height as it has steps, the landing and the upper floor counted', () => {
    for (const [kind, steps] of [['arch.stair', 13], ['arch.stair.l', 16], ['arch.stair.u', 18], ['arch.stair.spiral', 15]] as const) {
      const { step, count, all } = worked(kind)
      expect(count.get(all), kind).toBe(steps)
      expect(count.get(all) * step.get(all), kind).toBeCloseTo(2900)
      // Typed, it is what it then has; the one it has changes nothing.
      expect(count.get({ ...all, ...count.set!(all, 11) }), kind).toBe(11)
      expect(count.set!(all, steps), kind).toEqual({ steps: (all as { steps?: number }).steps })
    }
  })

  it('keeps a step after the landing of a stair that turns, however few are left', () => {
    const { count, all } = worked('arch.stair.l', { steps: 14, before: 7 })
    expect(count.set!(all, 5)).toMatchObject({ steps: 3, before: 2 })
    expect(count.set!(all, 1)).toMatchObject({ steps: 2, before: 1 })
  })

  it('has its nosing as a share of its steps, the same when they are deeper or shallower', () => {
    for (const kind of ['arch.stair', 'arch.stair.l', 'arch.stair.u', 'arch.stair.spiral']) {
      const def = registry.parametric.get(kind)!
      const { count, all } = worked(kind)
      const one = (key: string) => def.worked!.find((each) => each.key === key)
      const share = one('nosing')!
      let now: Record<string, any> = { ...all, ...share.set!(all, 10) }
      if (kind !== 'arch.stair.spiral') expect(now.nosing, kind).toBe(27)
      now = { ...now, ...count.set!(now, 20) }
      expect(share.get(now), kind).toBe(10)
      for (const [key, value] of [['tread', 330], ['length', 5000]] as const) {
        now = { ...now, ...one(key)?.set!(now, value) }
        expect(share.get(now), `${kind} ${key}`).toBe(10)
      }
      if (kind !== 'arch.stair.spiral') now = { ...now, ...def.box!.resize(now, { height: 4000 }) }
      expect(share.get(now), `${kind} pulled`).toBe(10)
      // No more than is drawn; and one of a drawing made before, in mm, over that.
      expect(share.get({ ...now, ...share.set!(now, 80) }), kind).toBe(50)
      expect(share.get({ ...now, nosing: 5000 }), kind).toBe(50)
      expect(share.set!(now, 0), kind).toEqual({ nosing: 0 })
    }
  })

  it('is said to be uncomfortable when it is, with how many steps would be right, and that they would be shallow', () => {
    const said = (kind: string, props: Record<string, unknown>) => {
      const { count, all } = worked(kind)
      return count.warn!({ ...all, ...props }).map(({ lengths, counts }) => ({ ...counts, ...Object.fromEntries(Object.entries(lengths ?? {}).map(([name, mm]) => [name, Math.round(mm)])) }))
    }
    // 13 steps of 223: 17 of 171, which its 3240 mm leave 203 each.
    expect(said('arch.stair', {})).toEqual([{ height: 223, count: 17, to: 171 }, { depth: 203 }])
    // Long enough for them: nothing more to say.
    expect(said('arch.stair', { tread: 360 })).toEqual([{ height: 223, count: 17, to: 171 }])
    expect(said('arch.stair', { steps: 24 })).toEqual([{ height: 116, count: 17, to: 171 }])
    for (const steps of [15, 16, 18]) expect(said('arch.stair', { steps })).toEqual([])
    expect(said('arch.stair.l', {})).toEqual([])
    expect(said('arch.stair.l', { steps: 10, before: 5 })[0]).toMatchObject({ height: 242, count: 17 })
    expect(said('arch.stair.spiral', { steps: 11 })).toEqual([{ height: 242, count: 17, to: 171 }])
    // A few steps up: the number that makes them right, and nothing where none does.
    expect(said('arch.stair', { steps: 1, height: 600 })[0]).toMatchObject({ height: 300, count: 4, to: 150 })
    expect(said('arch.stair', { steps: 1, height: 200 })).toEqual([])
  })

  it('has as many steps as its room holds of the depth typed, which comes as near to it as whole steps do', () => {
    for (const [kind, props, typed, steps, tread] of [
      ['arch.stair', {}, 300, 12, 294.545],
      ['arch.stair', {}, 275, 13, 270],
      ['arch.stair.l', {}, 240, 18, 236.25],
      ['arch.stair.u', {}, 240, 20, 240],
      ['arch.stair.u', { steps: 15 }, 240, 19, 240],
    ] as [string, Record<string, unknown>, number, number, number][]) {
      const { count, all } = worked(kind, props)
      const depth = registry.parametric.get(kind)!.worked!.find((one) => one.key === 'tread')!
      const now = { ...all, ...depth.set!(all, typed) }
      expect([count.get(now), depth.get(now)], `${kind} ${typed}`).toEqual([steps, tread])
      expect(now.height).toBe(2900)
    }
  })

  it('takes the room it took on the plan, however many steps it is given', () => {
    const size = (kind: string, props: Record<string, any>) => {
      const b = registry.parametric.get(kind)!.box!.bounds(props)
      return [b.right - b.left, b.bottom - b.top]
    }
    for (const [kind, props] of [['arch.stair'], ['arch.stair.u'], ['arch.stair.spiral'], ...[2, 3, 5, 7, 9, 12].map((before) => ['arch.stair.l', { before }] as const)] as [string, Record<string, unknown>?][]) {
      const { count, ...rest } = worked(kind, props)
      const all: Record<string, any> = rest.all
      const [wide, deep] = size(kind, all)
      for (let n = 8; n <= 30; n++) {
        const now: Record<string, any> = { ...all, ...count.set!(all, n) }
        expect(count.get(now), kind).toBe(n)
        const [w, d] = size(kind, now)
        // An L-shaped one has whole steps in each flight: as long in all, each to within a step.
        expect(Math.abs(w + d - wide - deep), `${kind} ${n}`).toBeLessThan(0.1)
        expect(Math.abs(d - deep), `${kind} ${all.before} ${n}`).toBeLessThan(kind === 'arch.stair.l' ? Math.max(now.tread, all.tread) + 0.1 : 0.1)
      }
    }
  })
})
