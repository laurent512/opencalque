import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import { applyOps, createDocument, elevationPrimitives, massing, primitiveBounds, Registry, type Document, type NodeOf, type Op, type Primitive } from '../src'
import { viewOps } from './view-nodes'

/*
 * Stairs of every shape in 3D and in views: raised step by step to the floor above, through the
 * ceiling, and drawn in sections and elevations by the outline their treads make.
 */
const registry = new Registry().use(architecture)
const kind = (id: string) => registry.parametric.get(id)!
const props = (id: string, own: Record<string, unknown> = {}) => registry.resolveProps(kind(id), own)
const STAIRS = ['arch.stair', 'arch.stair.l', 'arch.stair.u', 'arch.stair.spiral']

const add = (doc: Document, ...nodes: Record<string, unknown>[]): Document => applyOps(doc, nodes.map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never })))
const wall = (id: string, a: [number, number], b: [number, number]) => ({ type: 'wall', id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, height: 2600 })
/** A room 8 m by 8 m, walls 2600 high, a stair of `kind` in it at (2000, 6000). */
const room = (stair: string, own: Record<string, unknown> = {}): Document =>
  add(
    createDocument('Stairs'),
    wall('n', [0, 0], [8000, 0]),
    wall('e', [8000, 0], [8000, 8000]),
    wall('s', [8000, 8000], [0, 8000]),
    wall('w', [0, 8000], [0, 0]),
    { type: 'room', id: 'r', name: 'Hall', x: 6000, y: 6000 },
    { type: 'parametric', id: 'st', kind: stair, props: { height: 2600, ...own }, x: stair === 'arch.stair.spiral' ? 3000 : 2000, y: stair === 'arch.stair.spiral' ? 3000 : 6000 },
  )
const bounds = (prims: Primitive[]) => {
  const all = prims.map(primitiveBounds).filter((b) => b !== null)
  return { minX: Math.min(...all.map((b) => b.minX)), maxX: Math.max(...all.map((b) => b.maxX)), minY: Math.min(...all.map((b) => b.minY)), maxY: Math.max(...all.map((b) => b.maxY)) }
}

describe('a stair in 3D', () => {
  it('stands every shape of stair up to just under the floor above, through an opening in the ceiling', () => {
    for (const stair of STAIRS) {
      const solids = massing(room(stair), 'page_1', registry)
      const own = solids.filter((s) => s.node === 'st')
      expect(own.length, stair).toBeGreaterThan(1)
      expect(Math.min(...own.map((s) => s.bottom)), stair).toBe(0)
      // Its top tread one rise under the floor above, 2600 up; a spiral's column all the way.
      const top = Math.max(...own.map((s) => s.top))
      expect(top, stair).toBeLessThanOrEqual(2600)
      expect(top, stair).toBeGreaterThan(2300)
      expect(solids.find((s) => s.role === 'ceiling')!.holes, stair).toHaveLength(1)
    }
  })

  it('climbs an L-shaped stair over its landing: its treads and the landing share the height, a rise each', () => {
    // 7 treads, the landing, 7 treads: 15 surfaces, 16 rises of 2560 / 16 = 160.
    const own = massing(room('arch.stair.l', { height: 2560 }), 'page_1', registry).filter((s) => s.node === 'st')
    expect(own).toHaveLength(15)
    expect(own.map((s) => Math.round(s.top))).toEqual(Array.from({ length: 15 }, (_, k) => (k + 1) * 160))
    // Turned left, it is the same stair mirrored: as high, as many layers.
    const left = massing(room('arch.stair.l', { height: 2560, turn: 'Left' }), 'page_1', registry).filter((s) => s.node === 'st')
    expect(left.map((s) => Math.round(s.top))).toEqual(own.map((s) => Math.round(s.top)))
    expect(Math.max(...left.flatMap((s) => s.outline.map((p) => p.x)))).toBeCloseTo(2900)
  })

  it('lowers a stair of any shape that goes down, in a stairwell, the ceiling whole', () => {
    for (const stair of STAIRS) {
      const solids = massing(room(stair, { goes: 'Down' }), 'page_1', registry)
      expect(Math.max(...solids.filter((s) => s.node === 'st' && s.role === 'object').map((s) => s.top)), stair).toBeLessThanOrEqual(0)
      expect(solids.some((s) => s.node === 'st' && s.role === 'shaft'), stair).toBe(true)
      expect(solids.find((s) => s.role === 'ceiling')!.holes, stair).toBeUndefined()
    }
  })
})

describe('a stair in views', () => {
  it('is drawn from the side by the steps of its outline, from its foot to its top tread', () => {
    // 12 treads of 270 climbing 2600 in 13 rises of 200.
    const side = kind('arch.stair').side!(props('arch.stair', { height: 2600 }))
    const shape = side.find((p) => p.kind === 'path' && p.closed)!
    expect(bounds([shape])).toEqual({ minX: -12 * 270, maxX: 0, minY: -2400, maxY: 0 })
    // A step for each tread: up a rise, along a tread.
    expect(shape.kind === 'path' && shape.points.length).toBe(2 + 2 * 12)
  })

  it('shows from in front the edge of each tread, and from behind only the highest', () => {
    const lines = (prims: Primitive[]) => prims.filter((p) => p.kind === 'path' && !p.closed)
    expect(lines(kind('arch.stair').front!(props('arch.stair'))).length).toBe(12)
    expect(lines(kind('arch.stair').back!(props('arch.stair'))).length).toBe(1)
  })

  it('draws a stair of every shape in a section across it, and one going down under the floor', () => {
    for (const stair of STAIRS) {
      for (const goes of ['Up', 'Down']) {
        // A section across the room at y = 5000, looking north.
        const doc = add(room(stair, { goes }), ...viewOps({ id: 's', a: { x: 0, y: 7000 }, b: { x: 8000, y: 7000 }, depth: 7000, x: 0, y: 20000, dimensions: false }).map((op) => (op as { node: Record<string, unknown> }).node))
        // What stands in the room, drawn lighter than the walls: the stair alone here.
        const drawn = elevationPrimitives(doc.nodes.sv as NodeOf<'elevation'>, doc, registry).filter((p) => p.kind === 'path' && p.strokeWidth === 0.6 && !p.fill)
        expect(drawn.length, stair).toBeGreaterThan(1)
        // Over the floor at y = 20 000, up towards the floor above; or under it, its top tread a
        // rise (200 for the straight stair) under this floor, down to the one below.
        const box = bounds(drawn)
        if (goes === 'Up') expect([box.maxY, box.minY < 20000 - 2000], `${stair} up`).toEqual([20000, true])
        else expect([box.minY > 20000, box.maxY], `${stair} down`).toEqual([true, 22600])
      }
    }
  })
})

describe('a stair on the plan', () => {
  const build = (id: string, own: Record<string, unknown> = {}) => kind(id).build(props(id, own), {})
  const texts = (prims: Primitive[]) => prims.flatMap((p) => (p.kind === 'text' ? [p.text] : []))

  it('numbers its treads from the foot up when asked, a landing left out', () => {
    expect(texts(build('arch.stair'))).toEqual([])
    expect(texts(build('arch.stair', { numbered: true }))).toEqual(Array.from({ length: 12 }, (_, i) => String(i + 1)))
    expect(texts(build('arch.stair.l', { numbered: true }))).toEqual(Array.from({ length: 14 }, (_, i) => String(i + 1)))
    expect(texts(build('arch.stair.u', { numbered: true }))).toHaveLength(16)
    expect(texts(build('arch.stair.spiral', { numbered: true, clockwise: false }))).toHaveLength(14)
  })

  it('is cut by a break line after the tread asked: whole below it, dashed above, and drawn as before without one', () => {
    for (const stair of STAIRS) {
      const plain = build(stair)
      expect(build(stair, { cut: 0 }), stair).toEqual(plain)
      const cut = build(stair, { cut: 4 })
      const dashed = cut.filter((p) => p.kind !== 'text' && p.dash)
      const whole = cut.filter((p) => p.kind !== 'text' && !p.dash && p.clip)
      // Everything drawn twice, each half kept to its side of the line, and the line itself.
      expect([dashed.length, whole.length], stair).toEqual([plain.length - (stair === 'arch.stair.spiral' ? 1 : 0), plain.length - (stair === 'arch.stair.spiral' ? 1 : 0)])
      expect(cut.filter((p) => p.kind === 'path' && !p.clip && !p.dash && p.points.length === 6), stair).toHaveLength(1)
    }
  })

  it('keeps the break line within the first flight of a stair that turns', () => {
    // Asked after the 12th tread of an L of 7 before its landing: after the 6th, still in the first flight.
    const line = (own: Record<string, unknown>) => build('arch.stair.l', own).find((p) => p.kind === 'path' && !p.clip && !p.dash && p.points.length === 6)!
    expect(line({ cut: 12 })).toEqual(line({ cut: 6 }))
    expect(build('arch.stair.l', { before: 1, cut: 3 }).some((p) => p.dash)).toBe(false)
  })
})
