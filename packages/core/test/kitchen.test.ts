import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import { Registry, type NodeOf, type Primitive } from '../src'

const registry = new Registry().use(architecture)
const place = (kind: string, props: Record<string, unknown> = {}) => ({ id: 'k', type: 'parametric', parent: 'page_1', order: 'a0', kind, props, x: 0, y: 0, rotation: 0 }) as NodeOf<'parametric'>
const drawn = (node: NodeOf<'parametric'>) => {
  const kind = registry.parametric.get(node.kind)!
  return kind.build(registry.resolveProps(kind, node.props), {})
}
const resized = (kind: string, size: { width?: number; height?: number }, props: Record<string, unknown> = {}) => {
  const found = registry.parametric.get(kind)!
  return found.box!.resize(registry.resolveProps(found, props), size)
}
type Path = Extract<Primitive, { kind: 'path' }>
const outlines = (prims: Primitive[]) => prims.filter((p): p is Path => p.kind === 'path' && !!p.closed && p.strokeWidth === undefined)
const span = (path: Path) => {
  const xs = path.points.map((p) => p.x)
  const ys = path.points.map((p) => p.y)
  return { minX: Math.round(Math.min(...xs)), maxX: Math.round(Math.max(...xs)), minY: Math.round(Math.min(...ys)), maxY: Math.round(Math.max(...ys)) }
}

/** A base unit with a hob as wide as its unit less 25 mm each side, as the hob of format 13 was drawn (`former-kinds.ts`). */
const hob = (props: Record<string, unknown> = {}) => place('arch.baseunit', { top: 'Hob', hobWidth: Number(props.width ?? 600) - 50, ...props })
/** A base unit with a sink as wide as it, 80 cm unless said, as the sink of format 13 was. */
const sink = (props: Record<string, unknown> = {}) => place('arch.baseunit', { top: 'Sink', width: 800, sinkWidth: Number(props.width ?? 800), ...props })

describe('a hob on a base unit', () => {
  /** Its zones, by their outer ring: the inner one is thin. */
  const zones = (props: Record<string, unknown> = {}) => drawn(hob(props)).filter((p) => p.kind === 'ellipse' && p.strokeWidth === undefined) as { cx: number; cy: number; rx: number }[]

  it('keeps the size of its zones as it is made wider, and has a fifth in the middle from 75 cm', () => {
    expect(zones().map((z) => z.rx).sort((a, b) => a - b)).toEqual([75, 75, 100, 100])
    expect(zones({ width: 700 })).toHaveLength(4)
    for (const width of [800, 900]) {
      const wide = zones({ width })
      expect(wide.map((z) => z.rx).filter((r) => r === 100 || r === 75)).toHaveLength(4)
      expect(wide.find((z) => z.cx === width / 2)).toBeDefined()
    }
  })

  it('has two zones, one behind the other, when it is narrow', () => {
    expect(zones({ width: 300 }).map((z) => z.cx)).toEqual([150, 150])
  })

  it('keeps its zones on its glass and clear of each other, whatever its size', () => {
    for (const [width, depth] of [[300, 600], [450, 600], [600, 500], [750, 600], [900, 520], [1200, 600], [300, 300]]) {
      const all = zones({ width, depth })
      for (const z of all) {
        expect(z.cx - z.rx, `${width} × ${depth}`).toBeGreaterThanOrEqual(25)
        expect(z.cx + z.rx, `${width} × ${depth}`).toBeLessThanOrEqual(width - 25)
        expect(z.cy - z.rx, `${width} × ${depth}`).toBeGreaterThanOrEqual(25)
        expect(z.cy + z.rx, `${width} × ${depth}`).toBeLessThanOrEqual(depth - 25)
      }
      for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) expect(Math.hypot(a.cx - b.cx, a.cy - b.cy), `${width} × ${depth}`).toBeGreaterThan(a.rx + b.rx)
    }
  })

  it('is as wide as it says, in the middle of its unit or against a side, kept on the unit', () => {
    /** Its glass, the thin closed outline. */
    const glass = (props: Record<string, unknown>) => span(drawn(place('arch.baseunit', { top: 'Hob', width: 1200, hobWidth: 600, ...props })).find((p): p is Path => p.kind === 'path' && !!p.closed && p.strokeWidth === 0.5)!)
    expect(glass({})).toMatchObject({ minX: 300, maxX: 900 })
    expect(glass({ align: 'Left', inset: 100 })).toMatchObject({ minX: 100, maxX: 700 })
    expect(glass({ align: 'Right', inset: 0 })).toMatchObject({ minX: 600, maxX: 1200 })
    // Wider than its unit, or further from its side than it leaves: no wider, and on it.
    expect(glass({ hobWidth: 2000 })).toMatchObject({ minX: 0, maxX: 1200 })
    expect(glass({ align: 'Right', inset: 900 })).toMatchObject({ minX: 0, maxX: 600 })
  })

  it('is made wider or deeper by the sides of its unit, no smaller than 150 mm', () => {
    expect(resized('arch.baseunit', { width: 900 }, { top: 'Hob' })).toEqual({ width: 900 })
    expect(resized('arch.baseunit', { width: 100, height: 120 }, { top: 'Hob' })).toEqual({ width: 150, depth: 150 })
  })
})

describe('a sink on a base unit', () => {
  /** The counter, then its bowls (its rim first, when it is narrower than its unit). */
  const parts = (node: NodeOf<'parametric'>) => {
    const prims = drawn(node)
    const [counter, ...bowls] = outlines(prims)
    // The ribs of a draining board, and the spout of the tap: thin lines that are not closed.
    const strokes = prims.filter((p) => p.kind === 'path' && !p.closed).length
    return { counter: span(counter), bowls: bowls.map(span), strokes }
  }

  it('is a bowl alone by default, 80 cm wide, with no draining board', () => {
    const { counter, bowls, strokes } = parts(sink())
    expect(counter).toMatchObject({ maxX: 800, maxY: 600 })
    expect(bowls).toEqual([{ minX: 175, maxX: 625, minY: 120, maxY: 520 }])
    expect(strokes).toBe(1)
  })

  it('keeps the size of its bowl when made wider, and shares the width between its bowls', () => {
    expect(parts(sink({ width: 900 })).bowls).toEqual([{ minX: 225, maxX: 675, minY: 120, maxY: 520 }])
    expect(parts(sink({ width: 900, bowls: 2 })).bowls.map((b) => (b.minX + b.maxX) / 2)).toEqual([225, 675])
  })

  it('has its draining board on the side it is asked for, its bowl in what is left', () => {
    const right = parts(sink({ width: 1200, drainer: 'Right' }))
    expect(right.bowls.map((b) => (b.minX + b.maxX) / 2)).toEqual([375])
    expect(right.strokes).toBeGreaterThan(1)
    const left = parts(sink({ width: 1200, drainer: 'Left' }))
    expect(left.bowls.map((b) => (b.minX + b.maxX) / 2)).toEqual([825])
  })

  it('narrower than its unit, is drawn with its rim, where it is placed along it', () => {
    const at = (props: Record<string, unknown>) => parts(place('arch.baseunit', { top: 'Sink', width: 1200, sinkWidth: 800, ...props })).bowls
    const [rim, bowl] = at({})
    expect(rim).toMatchObject({ minX: 200, maxX: 1000, minY: 20, maxY: 550 })
    expect((bowl.minX + bowl.maxX) / 2).toBe(600)
    const [left] = at({ align: 'Left', inset: 50 })
    expect(left).toMatchObject({ minX: 50, maxX: 850 })
    const [right, its] = at({ align: 'Right', inset: 50 })
    expect(right).toMatchObject({ minX: 350, maxX: 1150 })
    expect((its.minX + its.maxX) / 2).toBe(750)
  })
})

describe('what a base unit has on its worktop', () => {
  const kind = registry.parametric.get('arch.baseunit')!
  const param = (key: string) => kind.params.find((p) => p.key === key)!
  const offered = (key: string, props: Record<string, unknown>) => param(key).offered!(registry.resolveProps(kind, props))
  const sections = (props: Record<string, unknown>) => param('sections').items!.find((item) => item.key === 'type')!.offered!(registry.resolveProps(kind, props))

  it('says what may go under it: under a sink no appliance, under a hob no dishwasher', () => {
    expect(offered('fronts', {})).toEqual(['Doors', 'Drawers', 'Door and drawer', 'Oven', 'Dishwasher', 'None'])
    expect(offered('fronts', { top: 'Sink' })).toEqual(['Doors', 'Drawers', 'None'])
    expect(offered('fronts', { top: 'Hob' })).toEqual(['Doors', 'Drawers', 'Door and drawer', 'Oven', 'None'])
    // No worktop alone where there is no worktop; nothing on one either.
    expect(offered('fronts', { worktop: false, top: 'Sink' })).toEqual(['Doors', 'Drawers', 'Door and drawer', 'Oven', 'Dishwasher'])
    expect(sections({ top: 'Sink' })).toEqual(['Door', 'Drawer', 'Filler'])
    expect(sections({ top: 'Hob' })).not.toContain('Dishwasher')
    expect(sections({})).toContain('Dishwasher')
  })

  it('shows what belongs to its sink or its hob only when it has one', () => {
    const shown = (props: Record<string, unknown>) => kind.params.filter((p) => p.shown?.(registry.resolveProps(kind, props)) ?? true).map((p) => p.key)
    expect(shown({})).not.toEqual(expect.arrayContaining(['sinkWidth']))
    expect(shown({})).not.toContain('align')
    expect(shown({ top: 'Sink' })).toEqual(expect.arrayContaining(['sinkWidth', 'bowls', 'drainer', 'align']))
    expect(shown({ top: 'Sink' })).not.toContain('hobWidth')
    expect(shown({ top: 'Hob', align: 'Left' })).toEqual(expect.arrayContaining(['hobWidth', 'align', 'inset']))
    expect(shown({ top: 'Hob', worktop: false })).not.toContain('hobWidth')
  })

  it('is a sink, a hob or a dishwasher ready made, which are only other parameters of it', () => {
    expect(kind.models!.map((model) => [model.id, model.label])).toEqual([
      ['arch.sink', 'Sink'],
      ['arch.hob', 'Hob'],
      ['arch.dishwasher', 'Dishwasher'],
    ])
    // A dishwasher shows its racks on the plan, inside its worktop.
    const racks = (props: Record<string, unknown>) => drawn(place('arch.baseunit', props)).filter((p) => p.kind === 'path' && p.closed && p.strokeWidth === 0.5)
    expect(racks({ fronts: 'Dishwasher' })).toHaveLength(1)
    expect(racks({})).toHaveLength(0)
  })
})

describe('a fridge', () => {
  it('has its door at the front, one or two of them', () => {
    const doors = (kind: string) => outlines(drawn(place(kind))).slice(1).map(span)
    expect(doors('arch.fridge')).toEqual([{ minX: 0, maxX: 600, minY: 590, maxY: 650 }])
    expect(doors('arch.fridge.american')).toEqual([
      { minX: 0, maxX: 455, minY: 670, maxY: 730 },
      { minX: 455, maxX: 910, minY: 670, maxY: 730 },
    ])
  })
})

describe('a corner sofa', () => {
  const sofa = (props: Record<string, unknown> = {}) => outlines(drawn(place('arch.sofa.corner', props)))

  it('takes more seats along a side as that side is made longer', () => {
    expect(sofa()).toHaveLength(10)
    // 1300 mm more along the top: two seats more, each with its back.
    expect(sofa({ length: 3900 })).toHaveLength(14)
  })

  it('has its return down the side it is asked for', () => {
    // Beyond the top side, 900 deep, is only its return: at the left, or at the right of its 2600.
    const beyond = (props: Record<string, unknown>) => sofa(props).flatMap((path) => path.points.filter((p) => p.y > 901))
    expect(beyond({}).every((p) => p.x < 901)).toBe(true)
    expect(beyond({ corner: 'Right' }).every((p) => p.x > 1699)).toBe(true)
  })

  it('stays long enough for a seat beyond its corner', () => {
    const { bounds } = registry.parametric.get('arch.sofa.corner')!.box!
    expect(bounds(registry.resolveProps(registry.parametric.get('arch.sofa.corner')!, { length: 100, returnLength: 100 }))).toEqual({ left: 0, top: 0, right: 1370, bottom: 1370 })
    expect(resized('arch.sofa.corner', { width: 500, height: 3000 })).toEqual({ length: 1370, returnLength: 3000 })
  })
})
