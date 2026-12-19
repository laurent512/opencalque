import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import { applyOps, createDocument, CUT_FILL, elevationPrimitives, massing, primitiveBounds, Registry, type Document, type NodeOf, type Op, type Primitive } from '../src'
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
        const drawn = elevationPrimitives(doc.nodes.sv as NodeOf<'elevation'>, doc, registry).filter((p) => p.kind === 'path' && p.strokeWidth === 0.6)
        expect(drawn.length, stair).toBeGreaterThan(1)
        // Over the floor at y = 20 000, up towards the floor above; or under it, its top tread a
        // rise (200 for the straight stair) under this floor, down to the one below.
        const box = bounds(drawn)
        if (goes === 'Up') expect([box.maxY, box.minY < 20000 - 2000], `${stair} up`).toEqual([20000, true])
        // A spiral's column stands up to this floor, where its stair arrives.
        else expect([box.minY >= 20000, box.maxY], `${stair} down`).toEqual([true, 22600])
      }
    }
  })
})

describe('a stair in a section through it', () => {
  // The straight stair at (2000, 6000): 900 wide, 12 treads of 270 up the sheet, a rise of 200 each.
  const section = (y: number) => {
    const doc = add(room('arch.stair'), ...viewOps({ id: 's', a: { x: 0, y }, b: { x: 8000, y }, depth: 7000, x: 0, y: 20000, dimensions: false }).map((op) => (op as { node: Record<string, unknown> }).node))
    return elevationPrimitives(doc.nodes.sv as NodeOf<'elevation'>, doc, registry)
  }
  const overStair = (p: Primitive) => {
    const b = primitiveBounds(p)
    return b !== null && b.minX >= 2000 - 1 && b.maxX <= 2900 + 1
  }

  it('hides what is behind it, as it does in 3D', () => {
    const seen = kind('arch.stair').front!(props('arch.stair')).filter((p) => p.kind === 'path' && p.closed)
    expect(seen.length).toBe(1)
    expect(seen[0].kind === 'path' && seen[0].fill).toBe('#ffffff')
  })

  it('is cut where its line crosses it, what is in front of the line left out', () => {
    // Across its 8th tread (1890 to 2160 up the flight), whose top is 1600 above the floor.
    const cut = section(4000).filter((p) => p.kind === 'path' && p.fill === CUT_FILL && overStair(p))
    expect(cut.length).toBe(1)
    expect(bounds(cut)).toEqual({ minX: 2000, maxX: 2900, minY: 20000 - 1600, maxY: 20000 })
    // The treads behind the line seen up to the 12th, 2400 up; those in front of it not drawn.
    const treads = section(4000).filter((p) => p.kind === 'path' && !p.closed && overStair(p)).map((p) => 20000 - primitiveBounds(p)!.minY)
    expect(Math.max(...treads)).toBe(2400)
    expect(treads.filter((h) => h < 1600)).toEqual([])
  })

  it('looks different as its line is moved along it', () => {
    // Across its 4th tread instead, 800 up.
    const cut = section(5000).filter((p) => p.kind === 'path' && p.fill === CUT_FILL && overStair(p))
    expect(bounds(cut).minY).toBe(20000 - 800)
    // In front of it, nothing cut.
    expect(section(7000).some((p) => p.kind === 'path' && p.fill === CUT_FILL && overStair(p))).toBe(false)
  })

  it('shows the steps of a flight seen from the side before its line reaches it, as it does once cut (#70)', () => {
    // A U-shaped stair at (2000, 6000), its flights up and back down the sheet, seen from the west by
    // a section along x = 1000, which does not touch it: its first flight is nearest, under the second.
    const doc = add(room('arch.stair.u'), ...viewOps({ id: 's', a: { x: 1000, y: 100 }, b: { x: 1000, y: 7900 }, depth: 7000, x: 0, y: 20000, dimensions: false }).map((op) => (op as { node: Record<string, unknown> }).node))
    const prims = elevationPrimitives(doc.nodes.sv as NodeOf<'elevation'>, doc, registry)
    expect(prims.some((p) => p.kind === 'path' && p.fill === CUT_FILL)).toBe(false)
    const flights = props('arch.stair.u', { height: 2600 })
    const n1 = Math.round(flights.steps / 2)
    const rise = 2600 / (flights.steps + 2)
    // A riser up from each tread of the first flight to the next, and from its last to the landing:
    // upright lines a rise high, all under the landing.
    const risers = prims.filter((p) => {
      if (p.kind !== 'path' || p.closed || p.points.length !== 2) return false
      const [a, b] = p.points
      return Math.abs(a.x - b.x) < 1e-6 && Math.abs(Math.abs(a.y - b.y) - rise) < 1 && 20000 - Math.min(a.y, b.y) <= (n1 + 1) * rise + 1
    })
    expect(risers).toHaveLength(n1)
  })

  it('shows from in front where each flight of a U-shaped stair ends at the gap between them', () => {
    // Seen from the south: its first flight (x 2000 to 2900) climbing away, its second (3000 to 3900,
    // past a gap of 100) coming down towards the viewer, the landing behind both.
    const doc = add(room('arch.stair.u'), ...viewOps({ id: 's', a: { x: 0, y: 7000 }, b: { x: 8000, y: 7000 }, depth: 7000, x: 0, y: 20000, dimensions: false }).map((op) => (op as { node: Record<string, unknown> }).node))
    const prims = elevationPrimitives(doc.nodes.sv as NodeOf<'elevation'>, doc, registry)
    const upright = (x: number) =>
      prims.filter((p) => p.kind === 'path' && !p.closed && p.points.length === 2 && p.points.every((q) => Math.abs(q.x - x) < 1)).map((p) => primitiveBounds(p)!)
    const flights = props('arch.stair.u', { height: 2600 })
    const rise = 2600 / (flights.steps + 2)
    const n1 = Math.round(flights.steps / 2)
    // The side of the first flight, from the floor to its top tread; of the second, up to the landing
    // seen over the gap (above it, the outline).
    expect(upright(2900).map((b) => [Math.round(20000 - b.maxY), Math.round(20000 - b.minY)])).toEqual([[0, Math.round(n1 * rise)]])
    expect(upright(3000).map((b) => [Math.round(20000 - b.maxY), Math.round(20000 - b.minY)])).toEqual([[0, Math.round((n1 + 1) * rise)]])
  })

  it('cuts every shape of stair the line goes through, and a spiral round its column', () => {
    for (const stair of STAIRS) {
      // Through the middle of the stair, wherever it starts: its plan's box.
      const doc0 = room(stair)
      const st = doc0.nodes.st as NodeOf<'parametric'>
      const b = bounds(kind(stair).build(props(stair, { height: 2600 }), {}))
      const y = st.y + (b.minY + b.maxY) / 2
      const doc = add(doc0, ...viewOps({ id: 's', a: { x: 0, y }, b: { x: 8000, y }, depth: 7000, x: 0, y: 20000, dimensions: false }).map((op) => (op as { node: Record<string, unknown> }).node))
      const prims = elevationPrimitives(doc.nodes.sv as NodeOf<'elevation'>, doc, registry)
      const left = st.x + b.minX
      const right = st.x + b.maxX
      expect(prims.some((p) => p.kind === 'path' && p.fill === CUT_FILL && primitiveBounds(p)!.minX >= left - 1 && primitiveBounds(p)!.maxX <= right + 1), stair).toBe(true)
    }
  })
})

describe('a stair on the plan', () => {
  const build = (id: string, own: Record<string, unknown> = {}) => kind(id).build(props(id, own), {})
  const texts = (prims: Primitive[]) => prims.flatMap((p) => (p.kind === 'text' ? [p.text] : []))

  it('numbers its steps from the foot up when asked, a landing counted, the last the floor it comes up to', () => {
    expect(texts(build('arch.stair'))).toEqual([])
    expect(texts(build('arch.stair', { numbered: true }))).toEqual(Array.from({ length: 13 }, (_, i) => String(i + 1)))
    expect(texts(build('arch.stair.l', { numbered: true }))).toEqual(Array.from({ length: 16 }, (_, i) => String(i + 1)))
    expect(texts(build('arch.stair.u', { numbered: true }))).toHaveLength(18)
    expect(texts(build('arch.stair.spiral', { numbered: true, clockwise: false }))).toHaveLength(15)
    // The last past the top of the flight; going down, past its foot.
    const last = (goes: string) => build('arch.stair', { numbered: true, goes }).filter((p) => p.kind === 'text').at(-1) as { text: string; y: number }
    expect(last('Up').text).toBe('13')
    expect(last('Up').y).toBeLessThan(-12 * 270)
    expect(last('Down').text).toBe('13')
    expect(last('Down').y).toBeGreaterThan(0)
  })

  it('starts its walking line and its numbers on this floor: at its foot going up, at its top going down', () => {
    /** Where the walking line starts (its dot, the smallest circle) and where it ends (its arrow's tip, the last point of the line from the dot). */
    const walk = (prims: Primitive[]) => {
      const dot = prims.filter((p) => p.kind === 'ellipse').sort((a, b) => (a as { rx: number }).rx - (b as { rx: number }).rx)[0] as { cx: number; cy: number }
      const near = (p: { x: number; y: number }) => Math.hypot(p.x - dot.cx, p.y - dot.cy) < 1e-6
      const line = prims.find((p) => p.kind === 'path' && near(p.points[0]) && p.points.length > 1) as { points: { x: number; y: number }[] }
      return { start: { x: dot.cx, y: dot.cy }, end: line.points[line.points.length - 1] }
    }
    for (const stair of STAIRS) {
      for (const own of [{}, { turn: 'Left' }, { clockwise: false }]) {
        const up = walk(build(stair, own))
        const down = walk(build(stair, { ...own, goes: 'Down' }))
        expect(down.start.x, stair).toBeCloseTo(up.end.x)
        expect(down.start.y, stair).toBeCloseTo(up.end.y)
        expect(down.end.x, stair).toBeCloseTo(up.start.x)
        expect(down.end.y, stair).toBeCloseTo(up.start.y)
      }
      // The same numbers in the same places, counted from the top, but for the last, on the floor it arrives on.
      const numbers = (goes: string) => build(stair, { numbered: true, goes }).flatMap((p) => (p.kind === 'text' ? [{ text: p.text, x: p.x, y: p.y }] : []))
      const up = numbers('Up').slice(0, -1)
      const down = numbers('Down').slice(0, -1).reverse()
      expect(down.map(({ x, y }) => ({ x, y })), stair).toEqual(up.map(({ x, y }) => ({ x, y })))
      expect(down.map(({ text }) => text), stair).toEqual(up.map(({ text }) => text).reverse())
    }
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
