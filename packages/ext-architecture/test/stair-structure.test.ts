import { describe, expect, it } from 'vitest'
import { CUT_FILL, type KindSolid, type ParametricKind, type Primitive } from '@opencalque/core'
import { lStair, spiralStair, straightStair, uStair } from '../src/stairs'

/** What a stair is built of under its treads, and its nosing, in 3D and in views (#81). */

const propsOf = (kind: ParametricKind, more: Record<string, unknown> = {}) => ({ ...Object.fromEntries(kind.params.map((p) => [p.key, p.default])), ...more })
const solidsOf = (kind: ParametricKind, more: Record<string, unknown>) => kind.solids!(propsOf(kind, more), {})
const ys = (s: KindSolid) => [...s.outline, ...(s.upper ?? [])].map((p) => p.y)
const xs = (s: KindSolid) => [...s.outline, ...(s.upper ?? [])].map((p) => p.x)
const lines = (prims: Primitive[]) => prims.filter((p): p is Extract<Primitive, { kind: 'path' }> => p.kind === 'path' && !p.closed)
// The default straight stair: 12 treads of 270, 900 wide, climbing 2700 in 13 rises.
const [T, W, N, RISE] = [270, 900, 12, 2700 / 13]

describe('a stair built of something else than one solid', () => {
  it('stays as it was when solid with no nosing: one layer a tread, from its tread to the top of the flight', () => {
    const solids = solidsOf(straightStair, {})
    expect(solids).toHaveLength(N)
    expect(solids.every((s) => !s.upper)).toBe(true)
    expect(straightStair.side!(propsOf(straightStair)).some((p) => p.stroke === 'none')).toBe(false)
  })

  it('on a slab, leaves the space under its flight empty, the slab as thick as asked square to its slope', () => {
    const solids = solidsOf(straightStair, { structure: 'Slab', slab: 150 })
    // Under the far half of the flight, nothing reaches down to the floor.
    const far = solids.filter((s) => Math.max(...ys(s)) < (-N * T) / 2)
    expect(far.length).toBeGreaterThan(0)
    expect(far.every((s) => s.bottom > RISE)).toBe(true)
    // At the top, the slab under the last tread: from 150 / cos below the line of the risers' feet.
    const vertical = 150 / (T / Math.hypot(T, RISE))
    const lowest = Math.min(...solids.filter((s) => Math.min(...s.outline.map((p) => p.y)) <= -N * T + 1).map((s) => s.bottom))
    expect(lowest).toBeCloseTo(N * RISE - vertical, 6)
  })

  it('reaches each tread past the riser under it by its nosing, the first riser standing back from the edge drawn on the plan', () => {
    const solids = solidsOf(straightStair, { nosing: 30 })
    const onFloor = solids.filter((s) => s.bottom === 0)
    expect(Math.max(...onFloor.flatMap(ys))).toBeCloseTo(-30, 6)
    // The nosing of the first tread goes out to the edge of the stair, and no further.
    expect(Math.max(...solids.flatMap(ys))).toBeCloseTo(0, 6)
    expect(solids.some((s) => Math.max(...ys(s)) > -1 && s.bottom > 0)).toBe(true)
  })

  it('fixed into the wall, is its treads alone, each over the one below by its nosing', () => {
    const solids = solidsOf(straightStair, { structure: 'Cantilevered', treadThickness: 40, nosing: 30 })
    expect(solids).toHaveLength(N)
    expect(solids.every((s) => Math.abs(s.top - s.bottom - 40) < 1e-6)).toBe(true)
    const [first, second] = [...solids].sort((a, b) => a.bottom - b.bottom)
    expect(Math.min(...ys(first)) - Math.max(...ys(second))).toBeCloseTo(-30, 6)
  })

  it('on stringers, houses its treads between two beams along its sides, and on a centre stringer lays them on one under their middle', () => {
    const sides = solidsOf(straightStair, { structure: 'Stringers' })
    const treads = sides.filter((s) => Math.min(...xs(s)) > 1 && Math.max(...xs(s)) < W - 1)
    expect(treads).toHaveLength(N)
    expect(treads.every((s) => Math.min(...xs(s)) >= 50 - 1e-6 && Math.max(...xs(s)) <= W - 50 + 1e-6)).toBe(true)
    const beams = sides.filter((s) => !treads.includes(s))
    expect(beams.every((s) => Math.max(...xs(s)) <= 50 + 1e-6 || Math.min(...xs(s)) >= W - 50 - 1e-6)).toBe(true)
    // A beam slopes: its top is not where its bottom is.
    expect(beams.some((s) => s.upper && s.upper.some((p, i) => Math.abs(p.y - s.outline[i].y) > 1))).toBe(true)
    const centre = solidsOf(straightStair, { structure: 'Centre stringer' })
    const beam = centre.filter((s) => Math.max(...xs(s)) - Math.min(...xs(s)) < W / 2)
    expect(beam.length).toBeGreaterThan(0)
    expect(beam.every((s) => Math.abs((Math.min(...xs(s)) + Math.max(...xs(s))) / 2 - W / 2) < 1e-6)).toBe(true)
    // It stands on the floor and under the top tread, never above it.
    expect(Math.min(...beam.map((s) => s.bottom))).toBe(0)
    expect(Math.max(...beam.map((s) => s.top))).toBeLessThanOrEqual(N * RISE - 40 + 1e-6)
  })

  it('from in front shows the edge of every tread, from behind hides them under its slab', () => {
    const props = propsOf(straightStair, { structure: 'Slab', nosing: 30 })
    const level = (prims: Primitive[]) => lines(prims).filter((p) => Math.abs(p.points[0].y - p.points[p.points.length - 1].y) < 1e-6 && p.points[0].y < -1)
    expect(level(straightStair.front!(props)).length).toBeGreaterThanOrEqual(2 * N)
    expect(level(straightStair.back!(props)).length).toBeLessThanOrEqual(2)
  })

  it('is cut in grey where the line of a section goes through it, and left out in front of the line', () => {
    const props = propsOf(straightStair, { structure: 'Stringers' })
    const through = straightStair.side!(props, { toward: { x: 1, y: 0 }, at: W / 2 })
    expect(through.some((p) => p.fill === CUT_FILL)).toBe(true)
    // The stringer nearer the viewer is in front of the line: what is drawn is the treads cut and the far stringer.
    const past = straightStair.side!(props, { toward: { x: 1, y: 0 }, at: W + 10 })
    expect(past.some((p) => p.fill === CUT_FILL)).toBe(false)
    expect(straightStair.side!(props, { toward: { x: 1, y: 0 }, at: -10 })).toEqual([])
  })

  it('going down, is built a height below the floor', () => {
    for (const structure of ['Slab', 'Stringers', 'Centre stringer', 'Cantilevered']) {
      const solids = solidsOf(straightStair, { structure, goes: 'Down' })
      expect(Math.max(...solids.map((s) => s.top))).toBeLessThanOrEqual(0)
      expect(Math.min(...solids.map((s) => s.bottom))).toBeGreaterThanOrEqual(-2700)
    }
  })

  it('turning, keeps its landing level and whole, over both flights of a U', () => {
    for (const structure of ['Solid', 'Slab', 'Stringers', 'Centre stringer', 'Cantilevered']) {
      const solids = solidsOf(uStair, { structure, nosing: 20 })
      // The landing's top: 8 treads then the landing, the landing a tread of the 17, in 18 rises of 2700.
      const landing = solids.filter((s) => Math.abs(s.top - (9 * 2700) / 18) < 1e-6)
      const reach = landing.flatMap(xs)
      expect([Math.min(...reach), Math.max(...reach)], structure).toEqual([0, 2 * W + 100])
    }
    // An L's second flight starts where its landing ends, at its side.
    const l = solidsOf(lStair, { structure: 'Slab' })
    expect(Math.max(...l.flatMap(xs))).toBeCloseTo(W + 7 * T, 6)
  })

  it('round a spiral, keeps its column the whole height, whatever it is built of', () => {
    for (const structure of ['Solid', 'Slab', 'Stringers', 'Centre stringer', 'Cantilevered']) {
      const solids = solidsOf(spiralStair, { structure, nosing: 20 })
      expect(solids.some((s) => s.outline.length === 24 && s.bottom === 0 && s.top === 2700), structure).toBe(true)
      // Its slabs turn little enough from bottom to top for the line view not to crease them.
      for (const s of solids.filter((s) => s.upper)) {
        const turn = (i: number) => Math.abs(Math.atan2(s.upper![i].y, s.upper![i].x) - Math.atan2(s.outline[i].y, s.outline[i].x)) % (2 * Math.PI)
        expect(Math.min(...s.outline.map((_, i) => Math.min(turn(i), 2 * Math.PI - turn(i)))), structure).toBeLessThan((22.5 * Math.PI) / 180)
      }
    }
  })
})
