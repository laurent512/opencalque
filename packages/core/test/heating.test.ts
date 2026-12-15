import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import { applyOps, createDocument, elevationHeightOps, primitiveBounds, Registry, type NodeOf, type Primitive } from '../src'

const registry = new Registry().use(architecture)
const radiator = registry.parametric.get('arch.radiator')!
const drawn = (props: Record<string, unknown> = {}) => radiator.build(registry.resolveProps(radiator, props), {})
type Path = Extract<Primitive, { kind: 'path' }>
/** The lines across its body, between its sections. */
const sections = (prims: Primitive[]) => prims.filter((p): p is Path => p.kind === 'path' && !p.closed && p.strokeWidth !== undefined)
const valve = (prims: Primitive[]) => prims.find((p) => p.kind === 'ellipse') as { cx: number; rx: number }

describe('a radiator', () => {
  it('is in the object library under Heating, against the wall by its back, 80 cm long and 10 cm deep to begin with', () => {
    expect(radiator.category).toBe('heating')
    const body = drawn().find((p): p is Path => p.kind === 'path' && !!p.closed)!
    expect(body.points).toEqual([{ x: 0, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 100 }, { x: 0, y: 100 }])
  })

  it('keeps the width of its sections as it is made longer', () => {
    expect(sections(drawn())).toHaveLength(12)
    expect(sections(drawn({ width: 1600 }))).toHaveLength(26)
    const gaps = sections(drawn({ width: 1600 })).map((p) => p.points[0].x)
    expect(gaps[1] - gaps[0]).toBeCloseTo(1600 / 27, 6)
  })

  it('has its valve beside the end it is fed from', () => {
    expect(valve(drawn()).cx).toBeGreaterThan(800)
    expect(valve(drawn({ valve: 'Left' })).cx).toBeLessThan(0)
  })

  it('is made longer or deeper by its frame, never shorter than 20 cm nor shallower than 4 cm', () => {
    const props = registry.resolveProps(radiator, {})
    expect(radiator.box!.resize(props, { width: 1234.4, height: 120 })).toEqual({ width: 1234, depth: 120 })
    expect(radiator.box!.resize(props, { width: 50, height: 10 })).toEqual({ width: 200, depth: 40 })
  })

  it('is as high as its body, from 15 cm above the floor, which dragging its top in an elevation makes higher', () => {
    const top = (props: Record<string, unknown>) => Math.min(...radiator.front!(registry.resolveProps(radiator, props)).map((p) => primitiveBounds(p)!.minY))
    // As it always was, to begin with: 60 cm high, its top 75 cm above the floor.
    expect(top({})).toBe(-750)
    expect(top({ height: 900 })).toBe(-1050)
    expect(radiator.height!(registry.resolveProps(radiator, { height: 900 }))).toBe(1050)
    // Never so low that its valve and sections have no room.
    expect(top({ height: 10 })).toBe(-250)
    const doc = applyOps(createDocument('Plan'), [{ op: 'add_node', node: { type: 'parametric', id: 'r', parent: 'page_1', kind: 'arch.radiator', props: {}, x: 0, y: 0 } as never }])
    const ops = elevationHeightOps(doc, registry, doc.nodes.r as NodeOf<'parametric'>, 200)!
    expect(applyOps(doc, ops).nodes.r).toMatchObject({ props: { height: 800 } })
  })

  it('cannot be made to draw without end', () => {
    expect(sections(drawn({ width: 1e9 })).length).toBeLessThan(200)
    const node = { id: 'r', type: 'parametric', parent: 'page_1', order: 'a0', kind: 'arch.radiator', props: { width: Number.NaN }, x: 0, y: 0, rotation: 0 } as NodeOf<'parametric'>
    expect(() => radiator.build(registry.resolveProps(radiator, node.props), {})).not.toThrow()
  })
})

describe('a fireplace', () => {
  const fireplace = registry.parametric.get('arch.fireplace')!
  const props = (given: Record<string, unknown> = {}) => registry.resolveProps(fireplace, given)
  const closed = (prims: Primitive[]) => prims.filter((p): p is Path => p.kind === 'path' && !!p.closed)
  const ys = (p: Path) => p.points.map((q) => q.y)

  it('stands against the wall by its back, under Heating, a cassette in a breast of 1 m by 50 cm to begin with', () => {
    expect([fireplace.category, fireplace.mount?.on, props().style]).toEqual(['heating', 'floor', 'Cassette'])
    const [breast, cassette] = closed(fireplace.build(props(), {}))
    expect(breast.points).toEqual([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 500 }, { x: 0, y: 500 }])
    // The cassette is in the breast, flush with its front.
    expect(Math.max(...ys(cassette))).toBe(500)
    expect(Math.min(...cassette.points.map((q) => q.x))).toBeGreaterThan(0)
  })

  it('has, as an open hearth, its firebox open to the room and its slab on the floor in front', () => {
    const [masonry, slab] = closed(fireplace.build(props({ style: 'Open hearth' }), {}))
    // The firebox goes into the breast from its front.
    expect(Math.min(...ys(masonry).filter((y) => y > 0))).toBe(125)
    expect([Math.min(...ys(slab)), Math.max(...ys(slab))]).toEqual([500, 900])
    expect(closed(fireplace.build(props({ style: 'Open hearth', hearth: 0 }), {}))).toHaveLength(1)
  })

  it('asks for its hearth only when it is open', () => {
    const shown = (style: string) => fireplace.params.filter((p) => p.shown?.(props({ style })) ?? true).map((p) => p.key)
    expect(shown('Cassette')).not.toContain('hearth')
    expect(shown('Open hearth')).toContain('hearth')
  })

  it('is drawn in elevations as high as its breast, the cassette above the floor, the open hearth under its mantel', () => {
    const top = (prims: Primitive[]) => Math.min(...prims.flatMap((p) => (p.kind === 'path' ? ys(p) : [])))
    expect(top(fireplace.front!(props()))).toBe(-2500)
    expect(top(fireplace.front!(props({ style: 'Open hearth' })))).toBe(-2500)
    expect(top(fireplace.front!(props({ style: 'Open hearth', height: 1000 })))).toBe(-1000)
    expect(top(fireplace.side!(props({ style: 'Open hearth', height: 1000 })))).toBe(-1000)
  })

  it('shows its cassette behind glass in 3D, or its open firebox under its mantel and hood with its hearth slab in front', () => {
    const cassette = fireplace.solids!(props(), {})
    expect(Math.max(...cassette.map((s) => s.top))).toBe(2500)
    expect(cassette.some((s) => s.finish === 'glass')).toBe(true)
    expect(cassette.some((s) => s.finish === 'dark')).toBe(true)

    const open = fireplace.solids!(props({ style: 'Open hearth' }), {})
    expect(Math.max(...open.map((s) => s.top))).toBe(2500)
    expect(open.some((s) => s.finish === 'dark')).toBe(true)
    // The hearth slab reaches in front of the breast when given.
    expect(Math.max(...open.flatMap((s) => s.outline.map((p) => p.y)))).toBe(900)
    expect(Math.max(...fireplace.solids!(props({ style: 'Open hearth', hearth: 0 }), {}).flatMap((s) => s.outline.map((p) => p.y)))).toBeLessThan(550)
  })
})

describe('a towel radiator', () => {
  const towel = registry.parametric.get('arch.towelradiator')!
  const props = (given: Record<string, unknown> = {}) => registry.resolveProps(towel, given)
  const bounds = (prims: Primitive[]) => {
    const all = prims.map(primitiveBounds).filter((b) => b !== null)
    return { minX: Math.min(...all.map((b) => b.minX)), maxX: Math.max(...all.map((b) => b.maxX)), minY: Math.min(...all.map((b) => b.minY)), maxY: Math.max(...all.map((b) => b.maxY)) }
  }
  /** Its rungs, seen from in front: the thin boxes between its uprights. */
  const rungs = (prims: Primitive[]) => prims.filter((p): p is Path => p.kind === 'path' && !!p.closed && p.strokeWidth !== undefined)

  it('is hung on the wall under Heating by its underside, 50 cm wide, 10 cm deep and 1.20 m high, fed with hot water, to begin with', () => {
    expect([towel.category, towel.mount]).toEqual(['heating', { on: 'wall', height: 200, measured: 'bottom' }])
    expect(props()).toMatchObject({ width: 500, depth: 100, height: 1200, type: 'Hot water' })
    // Its brackets go back to the wall, at its own Y = 0.
    expect(bounds(towel.build(props(), {}))).toEqual({ minX: 0, maxX: 500, minY: 0, maxY: 100 })
    expect(bounds(towel.front!(props()))).toMatchObject({ minX: 0, maxX: 500, minY: -1200 })
    expect(towel.height!(props({ height: 1800 }))).toBe(1800)
  })

  it('has its rungs in groups with a gap between them to hang a towel, filling its height', () => {
    const ys = rungs(towel.front!(props())).map((p) => -bounds([p]).minY - 11)
    expect(ys.length).toBeGreaterThan(10)
    const gaps = ys.slice(1).map((y, i) => y - ys[i])
    expect(Math.max(...gaps)).toBeGreaterThan(100)
    expect(Math.min(...gaps)).toBeLessThan(60)
    expect(Math.max(...ys)).toBeLessThan(1200)
    expect(rungs(towel.front!(props({ height: 1800 }))).length).toBeGreaterThan(ys.length)
  })

  it('has, electric, its control box at the bottom and a control a thermostat may link to; with hot water, its valves under it and none', () => {
    expect(towel.ports!(props())).toEqual([])
    expect(towel.ports!(props({ type: 'Electric' }))).toEqual([{ key: 'in', label: 'Control', carries: 'control', way: 'in' }])
    const valves = (prims: Primitive[]) => prims.filter((p) => p.kind === 'ellipse').length
    expect(valves(towel.front!(props()))).toBe(2)
    expect(valves(towel.front!(props({ type: 'Electric' })))).toBe(0)
    // Its rungs start above its control box.
    const lowest = Math.max(...rungs(towel.front!(props({ type: 'Electric' }))).map((p) => bounds([p]).maxY))
    expect(lowest).toBeLessThan(-230)
  })

  it('is made higher by dragging its top in an elevation, its underside staying where it is', () => {
    const doc = applyOps(createDocument('Plan'), [{ op: 'add_node', node: { type: 'parametric', id: 't', parent: 'page_1', kind: 'arch.towelradiator', props: {}, x: 0, y: 0 } as never }])
    const ops = elevationHeightOps(doc, registry, doc.nodes.t as NodeOf<'parametric'>, 300)!
    const after = applyOps(doc, ops).nodes.t as NodeOf<'parametric'>
    expect(after.props).toMatchObject({ height: 1500 })
    expect(after.z).toBeUndefined()
  })

  it('cannot be made to draw without end, nor fail on sizes that are no numbers', () => {
    expect(rungs(towel.front!(props({ height: 1e9 }))).length).toBeLessThanOrEqual(800)
    expect(towel.solids!(props({ height: 1e9 }), {}).length).toBeLessThan(1000)
    for (const bad of [{ width: Number.NaN }, { height: Number.NaN }, { depth: Number.NaN }, { height: 0 }]) {
      expect(() => [towel.build(props(bad), {}), towel.front!(props(bad)), towel.side!(props(bad)), towel.solids!(props(bad), {})]).not.toThrow()
      expect(bounds(towel.front!(props(bad))).minY).toBeLessThan(0)
    }
  })
})

describe('an air conditioner’s indoor unit', () => {
  const unit = registry.parametric.get('arch.aircon')!
  const props = (given: Record<string, unknown> = {}) => registry.resolveProps(unit, given)
  const bounds = (prims: Primitive[]) => {
    const all = prims.map(primitiveBounds).filter((b) => b !== null)
    return { minX: Math.min(...all.map((b) => b.minX)), maxX: Math.max(...all.map((b) => b.maxX)), minY: Math.min(...all.map((b) => b.minY)), maxY: Math.max(...all.map((b) => b.maxY)) }
  }

  it('is hung high on the wall under Heating by its underside, 80 cm wide, 22 cm deep and 29 cm high to begin with', () => {
    expect([unit.category, unit.mount]).toEqual(['heating', { on: 'wall', height: 2000, measured: 'bottom' }])
    expect(props()).toMatchObject({ width: 800, depth: 220, height: 290 })
    expect(bounds(unit.front!(props()))).toEqual({ minX: 0, maxX: 800, minY: -290, maxY: 0 })
    expect(Object.values(bounds(unit.side!(props()))).map(Math.round)).toEqual([0, 220, -290, 0])
    expect(unit.height!(props())).toBe(290)
  })

  it('is drawn dashed on the plan, as what is above the cut is, with the air it blows into the room in front of it', () => {
    const [casing, ...arrow] = unit.build(props(), {}) as Path[]
    expect(casing).toMatchObject({ closed: true, dash: [6, 4] })
    expect(bounds([casing])).toEqual({ minX: 0, maxX: 800, minY: 0, maxY: 220 })
    expect(Math.min(...arrow.flatMap((p) => p.points.map((q) => q.y)))).toBeGreaterThan(220)
  })

  it('is made wider or deeper by its frame, and higher by dragging its top in an elevation, its underside staying where it is', () => {
    expect(unit.box!.resize(props(), { width: 100, height: 50 })).toEqual({ width: 400, depth: 120 })
    const doc = applyOps(createDocument('Plan'), [{ op: 'add_node', node: { type: 'parametric', id: 'a', parent: 'page_1', kind: 'arch.aircon', props: {}, x: 0, y: 0 } as never }])
    const after = applyOps(doc, elevationHeightOps(doc, registry, doc.nodes.a as NodeOf<'parametric'>, 30)!).nodes.a as NodeOf<'parametric'>
    expect(after.props).toMatchObject({ height: 320 })
    expect(after.z).toBeUndefined()
  })

  it('does not fail on sizes that are no numbers', () => {
    for (const bad of [{ width: Number.NaN }, { height: Number.NaN }, { depth: Number.NaN }]) {
      expect(() => [unit.build(props(bad), {}), unit.front!(props(bad)), unit.side!(props(bad)), unit.solids!(props(bad), {})]).not.toThrow()
    }
  })
})
