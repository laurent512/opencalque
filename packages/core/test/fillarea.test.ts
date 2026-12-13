import { describe, expect, it } from 'vitest'
import { areaFinder, bridged, QUICK_FILL_POINTS, type FoundArea, type Primitive, type Vec2 } from '../src'

/*
 * The area a click is in among what is drawn (the Fill area tool): closed by lines that cross or
 * nearly meet, its islands left out.
 */
const line = (a: [number, number], b: [number, number], more: Partial<Primitive> = {}): Primitive => ({ kind: 'path', points: [{ x: a[0], y: a[1] }, { x: b[0], y: b[1] }], ...more }) as Primitive
const box = (x: number, y: number, w: number, h: number): Primitive => ({ kind: 'path', points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], closed: true })
const signed = (ring: Vec2[]) => ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0) / 2
const at = (x: number, y: number) => ({ x, y })
/** What a finder of `prims` finds at `p`, looking as far as it must. */
const finder = (prims: Primitive[], gap: number, reach?: number) => {
  const find = areaFinder(prims, gap, reach)
  return (p: Vec2): FoundArea | null => {
    const found = find(p)
    if (found === 'further') throw new Error('not looked for further')
    return found
  }
}

describe('the area round a point', () => {
  it('is the square four lines close, crossing at its corners', () => {
    // A # of four lines, longer than the square they close.
    const lines = [line([-500, 0], [1500, 0]), line([-500, 1000], [1500, 1000]), line([0, -500], [0, 1500]), line([1000, -500], [1000, 1500])]
    const found = finder(lines, 2)(at(500, 500))!
    expect(found.area).toBeCloseTo(1e6, -1)
    const xs = found.points.map((p) => p.x)
    const ys = found.points.map((p) => p.y)
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map(Math.round)).toEqual([0, 1000, 0, 1000])
  })

  it('takes lines nearly meeting as meeting, as near as twice the gap', () => {
    // A square whose bottom line stops 4 mm short of the right one.
    const lines = [line([0, 0], [1000, 0]), line([1000, 0], [1000, 1000]), line([996, 1000], [0, 1000]), line([0, 1000], [0, 0])]
    expect(finder(lines, 1)(at(500, 500))).toBeNull()
    expect(finder(lines, 3)(at(500, 500))!.area).toBeCloseTo(1e6, -2)
  })

  it('is nothing on a line, nor outside everything', () => {
    const find = finder([box(0, 0, 1000, 1000)], 2)
    expect(find(at(0, 500))).toBeNull()
    expect(find(at(-200, 500))).toBeNull()
    expect(find(at(500, 500))).not.toBeNull()
  })

  it('leaves out what stands inside it, which is an area of its own', () => {
    const find = finder([box(0, 0, 2000, 2000), box(500, 500, 500, 500), { kind: 'ellipse', cx: 1500, cy: 1500, rx: 200, ry: 200 }], 2)
    const found = find(at(200, 200))!
    const circle = Math.PI * 200 * 200
    expect(found.area).toBeGreaterThan(4e6 - 250_000 - circle - 2000)
    expect(found.area).toBeLessThan(4e6 - 250_000 - circle * 0.99 + 1)
    // The one ring fills what the outline less its holes does: the cuts into them add nothing.
    expect(Math.abs(signed(found.points))).toBeCloseTo(found.area, -2)
    // Inside an island, the island.
    expect(find(at(750, 750))!.area).toBeCloseTo(250_000, -2)
  })

  it('goes by lines only: not by words, hatches, papers, floors or what only the screen shows', () => {
    const ignored: Primitive[] = [
      { ...box(100, 100, 200, 200), texture: true },
      { ...box(100, 100, 200, 200), screen: true },
      { ...box(100, 100, 200, 200), backdrop: 'floor' },
      { kind: 'text', x: 150, y: 150, text: 'A', size: 100 } as Primitive,
    ]
    expect(finder([box(0, 0, 1000, 1000), ...ignored], 2)(at(200, 200))!.area).toBeCloseTo(1e6, -1)
  })
})

describe('the area round a point, among many lines', () => {
  // A square of 100 m made of four lines, with lines all over outside it.
  const square = [line([0, 0], [100_000, 0]), line([100_000, 0], [100_000, 100_000]), line([100_000, 100_000], [0, 100_000]), line([0, 100_000], [0, 0])]

  it('is looked for further than round the point when it is larger', () => {
    // Looked for first within 300 mm round the point, which the square is far beyond.
    expect(finder(square, 2, 100)(at(50_000, 50_000))!.area).toBeCloseTo(1e10, -4)
  })

  it('is not cut by lines that do not reach it, near or far', () => {
    const outside = Array.from({ length: 200 }, (_, i) => line([-5000 - i * 10, 0], [-5000 - i * 10, 1000]))
    // Lines inside the first window that do not close it, and the square beyond it.
    expect(finder([...square, line([49_000, 49_000], [51_000, 49_000]), ...outside], 2, 1000)(at(50_000, 50_000))!.area).toBeCloseTo(1e10, -4)
  })

  it('says to look further when the pointer only moves and that would be slow', () => {
    // More points round the square than are made one while the pointer moves.
    const many = Array.from({ length: QUICK_FILL_POINTS / 2 + 10 }, (_, i) => line([-1000 - (i % 100) * 20, Math.floor(i / 100) * 20], [-1010 - (i % 100) * 20, Math.floor(i / 100) * 20]))
    const find = areaFinder([...square, box(10, 10, 100, 100), ...many], 2, 100)
    expect(find(at(50_000, 50_000), true)).toBe('further')
    // Looked for all the way, the small box in it left out.
    expect(find(at(50_000, 50_000))).toMatchObject({ area: expect.closeTo(1e10 - 10_000, -3) })
    // A small one, found quick.
    expect(find(at(50, 50), true)).toMatchObject({ area: expect.closeTo(10_000, -1) })
  })

  it('says to look further from the first window too, which zoomed out can hold the whole plan', () => {
    // Issue #104: the first window round the pointer was made one whatever it held, and the editor stopped.
    const many = Array.from({ length: QUICK_FILL_POINTS / 2 + 10 }, (_, i) => line([1000 + (i % 100) * 20, 1000 + Math.floor(i / 100) * 20], [1010 + (i % 100) * 20, 1000 + Math.floor(i / 100) * 20]))
    const find = areaFinder([...square, ...many], 2, 1_000_000)
    expect(find(at(50_000, 50_000), true)).toBe('further')
    expect(find(at(50_000, 50_000))).toMatchObject({ area: expect.closeTo(1e10, -5) })
  })

  it('finds an area among curves of many points in a moment, when the gap is large beside their turns', () => {
    // Issue #104: 300 wavy lines of 200 points each, which thickened all at once took seconds, and
    // minutes on a plan imported from DXF.
    const wavy = Array.from({ length: 300 }, (_, k): Primitive => ({ kind: 'path', points: Array.from({ length: 200 }, (_, i) => at((k % 20) * 600 + i * 2, Math.floor(k / 20) * 600 + (i % 2) * 5 + 200)) }))
    const room: Primitive = { kind: 'path', closed: true, points: [at(-1000, -1000), at(13_000, -1000), at(13_000, 13_000), at(-1000, 13_000)] }
    const started = performance.now()
    const found = finder([room, ...wavy], 150, 3000)(at(-500, -500))!
    expect(performance.now() - started).toBeLessThan(3000)
    // The room less the wavy lines, each a band about 700 by 300 once grown by the gap and shrunk back.
    expect(found.area).toBeGreaterThan(1.9e8)
    expect(found.area).toBeLessThan(1.96e8)
  })

  it('closes an area with a curve of many points as with one of few', () => {
    // A half circle of 2000 points closed by its diameter, and a whole circle inside a box.
    const half: Primitive = { kind: 'path', points: Array.from({ length: 2000 }, (_, i) => at(1000 * Math.cos((Math.PI * i) / 1999), -1000 * Math.sin((Math.PI * i) / 1999))) }
    expect(finder([half, line([-1000, 0], [1000, 0])], 2)(at(0, -500))!.area).toBeCloseTo((Math.PI * 1e6) / 2, -3)
    const circle: Primitive = { kind: 'path', closed: true, points: Array.from({ length: 2000 }, (_, i) => at(3000 + 1000 * Math.cos((2 * Math.PI * i) / 2000), 3000 + 1000 * Math.sin((2 * Math.PI * i) / 2000))) }
    const find = finder([circle, box(0, 0, 6000, 6000)], 2)
    expect(find(at(3000, 3000))!.area).toBeCloseTo(Math.PI * 1e6, -3)
    expect(find(at(500, 500))!.area).toBeCloseTo(36e6 - Math.PI * 1e6, -3)
  })

  it('takes a line of more points than a call takes arguments', () => {
    // A line imported from DXF can hold 150 000 points: its box was found by spreading them into Math.min.
    const long: Primitive = { kind: 'path', points: Array.from({ length: 150_000 }, (_, i) => at(i / 15, 0)) }
    // The area looked for far from it, so that it is not thickened.
    expect(areaFinder([long, box(0, 50_000, 1000, 1000)], 2)(at(500, 50_500))).toMatchObject({ area: expect.closeTo(1e6, -1) })
  })
})

describe('an outline with holes as one ring', () => {
  it('goes into each hole and back, its area the outline less the holes, whichever way they turn', () => {
    const outer = [at(0, 0), at(100, 0), at(100, 100), at(0, 100)]
    const holes = [
      [at(10, 10), at(30, 10), at(30, 30), at(10, 30)],
      // Turning the other way.
      [at(60, 60), at(60, 80), at(80, 80), at(80, 60)],
    ]
    const ring = bridged(outer, holes)
    expect(Math.abs(signed(ring))).toBeCloseTo(10000 - 400 - 400, 6)
    expect(bridged(outer, [])).toEqual(outer)
  })
})
