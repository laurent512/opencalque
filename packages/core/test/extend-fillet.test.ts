import { describe, expect, it } from 'vitest'
import { applyOps, arcOf, canFillet, createDocument, extendOps, extendPlace, filletLimit, filletEnds, filletOps, keptFor, nearerEnd, wallMiddle, type Document, type Filleted, type NodeOf, type Op } from '../src'

const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } }) as Op
const line = (id: string, ax: number, ay: number, bx: number, by: number, more: Record<string, unknown> = {}) => add({ type: 'line', id, a: { x: ax, y: ay }, b: { x: bx, y: by }, ...more })
const extended = (doc: Document, id: string, x: number, y: number) => {
  const place = extendPlace(doc, doc.nodes[id], { x, y })
  return place && applyOps(doc, extendOps(doc.nodes[id], place)!)
}
const filleted = (doc: Document, first: string, at1: [number, number], second: string, at2: [number, number], radius: number) => {
  const ops = filletOps(doc.nodes[first] as Filleted, { x: at1[0], y: at1[1] }, doc.nodes[second] as Filleted, { x: at2[0], y: at2[1] }, radius, 'arc')
  return ops && applyOps(doc, ops)
}

describe('extending', () => {
  // A line stopping short of an upright line, a grid line beyond it, and a wall below.
  const doc = applyOps(createDocument(), [
    line('short', 0, 0, 1000, 0),
    line('upright', 3000, -2000, 3000, 2000),
    add({ type: 'gridline', id: 'axis', a: { x: 5000, y: -3000 }, b: { x: 5000, y: 3000 }, label: 'A' }),
    add({ type: 'wall', id: 'w', a: { x: -2000, y: 4000 }, b: { x: 6000, y: 4000 }, thickness: 200 }),
    line('down', 2000, 1000, 2000, 2000),
    add({ type: 'polyline', id: 'p', points: [{ x: -500, y: -1000 }, { x: 0, y: -1000 }, { x: 0, y: -500 }] }),
  ])

  it('runs the end nearer the pointer on to the first thing in its way, and goes on from there', () => {
    expect(extendPlace(doc, doc.nodes.short, { x: 900, y: 0 })).toEqual({ end: 'b', from: { x: 1000, y: 0 }, to: { x: 3000, y: 0 } })
    const once = extended(doc, 'short', 900, 0)!
    expect(once.nodes.short).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 3000, y: 0 } })
    // Touching the upright line now, it goes on to the grid line.
    expect(extended(once, 'short', 2900, 0)!.nodes.short).toMatchObject({ b: { x: 5000, y: 0 } })
  })

  it('stops at the near face of a wall, and leaves alone an end with nothing ahead', () => {
    expect(extended(doc, 'down', 2000, 1900)!.nodes.down).toMatchObject({ a: { x: 2000, y: 1000 }, b: { x: 2000, y: 3900 } })
    // Upwards, nothing crosses its way.
    expect(extendPlace(doc, doc.nodes.down, { x: 2000, y: 1100 })).toBeNull()
  })

  it('extends the last stretch of a polyline, keeping its corners', () => {
    const out = extended(doc, 'p', 0, -600)!
    expect((out.nodes.p as NodeOf<'polyline'>).points).toEqual([{ x: -500, y: -1000 }, { x: 0, y: -1000 }, { x: 0, y: 0 }])
  })

  it('extends a free wall end to the line of the next wall', () => {
    const walls = applyOps(createDocument(), [
      add({ type: 'wall', id: 'a', a: { x: 0, y: 0 }, b: { x: 2000, y: 0 }, thickness: 200 }),
      add({ type: 'wall', id: 'b', a: { x: 4000, y: -2000 }, b: { x: 4000, y: 2000 }, thickness: 200 }),
    ])
    expect(extended(walls, 'a', 1800, 50)!.nodes.a).toMatchObject({ b: { x: 4000, y: 0 } })
    expect(extendPlace(walls, walls.nodes.a, { x: 200, y: 0 })).toBeNull()
  })
})

describe('filleting', () => {
  // Two lines that do not reach each other, and one that runs past the other.
  const doc = applyOps(createDocument(), [line('across', 0, 0, 3000, 0, { style: { stroke: '#c00' } }), line('up', 4000, 1000, 4000, 3000), line('past', 1000, -1000, 1000, 2000)])

  it('with no radius, carries both lines on to where they cross', () => {
    const out = filleted(doc, 'across', [1500, 0], 'up', [4000, 2000], 0)!
    expect(out.nodes.across).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 4000, y: 0 } })
    expect(out.nodes.up).toMatchObject({ a: { x: 4000, y: 0 }, b: { x: 4000, y: 3000 } })
    expect(out.nodes.arc).toBeUndefined()
  })

  it('keeps the part of each line on the side it was clicked, cutting the rest', () => {
    const out = filleted(doc, 'across', [2000, 0], 'past', [1000, 1500], 0)!
    expect(out.nodes.across).toMatchObject({ a: { x: 1000, y: 0 }, b: { x: 3000, y: 0 } })
    expect(out.nodes.past).toMatchObject({ a: { x: 1000, y: 0 }, b: { x: 1000, y: 2000 } })
  })

  it('with a radius, joins them by an arc touching both, in the first line’s look', () => {
    const out = filleted(doc, 'across', [1500, 0], 'up', [4000, 2000], 500)!
    expect(out.nodes.across).toMatchObject({ b: { x: 3500, y: 0 } })
    expect(out.nodes.up).toMatchObject({ a: { x: 4000, y: 500 } })
    const arc = out.nodes.arc as NodeOf<'ellipse'>
    expect(arc).toMatchObject({ type: 'ellipse', cx: 3500, cy: 500, rx: 500, ry: 500, style: { stroke: '#c00' } })
    expect(arcOf(arc)).toBeTruthy()
    // The arc is the quarter between the two lines, not the rest of the circle.
    const sweep = (((arc.to! - arc.from!) % 360) + 360) % 360
    expect(sweep).toBeCloseTo(90)
  })

  it('joins the ends picked: the one nearer the pointer, cut back to the corner or carried on to it', () => {
    // across (0,0)-(3000,0) and past, from (1000,-1000) to (1000,2000), crossing at (1000,0).
    const [across, past] = [doc.nodes.across as Filleted, doc.nodes.past as Filleted]
    const join = (end1: 'a' | 'b', end2: 'a' | 'b') => applyOps(doc, filletOps(across, keptFor(across, end1, past), past, keptFor(past, end2, across), 0, 'arc')!)
    expect(nearerEnd(across, { x: 200, y: 300 })).toBe('a')
    expect(nearerEnd(past, { x: 1000, y: 1800 })).toBe('b')
    // The end of across at 0 is cut back to the corner, and so is the end of past at 2000.
    let out = join('a', 'b')
    expect(out.nodes.across).toMatchObject({ a: { x: 1000, y: 0 }, b: { x: 3000, y: 0 } })
    expect(out.nodes.past).toMatchObject({ a: { x: 1000, y: -1000 }, b: { x: 1000, y: 0 } })
    // The other ends: the other parts kept.
    out = join('b', 'a')
    expect(out.nodes.across).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 1000, y: 0 } })
    expect(out.nodes.past).toMatchObject({ a: { x: 1000, y: 0 }, b: { x: 1000, y: 2000 } })
    // Lines that do not reach each other: the end picked, nearer the corner, is carried on to it.
    const up = doc.nodes.up as Filleted
    const carried = applyOps(doc, filletOps(across, keptFor(across, 'b', up), up, keptFor(up, 'a', across), 0, 'arc')!)
    expect(carried.nodes.across).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 4000, y: 0 } })
    expect(carried.nodes.up).toMatchObject({ a: { x: 4000, y: 0 }, b: { x: 4000, y: 3000 } })
  })

  it('refuses lines side by side, and a radius the lines are too short for', () => {
    const parallel = applyOps(doc, [line('beside', 0, 500, 3000, 500)])
    expect(filleted(parallel, 'across', [1000, 0], 'beside', [1000, 500], 0)).toBeNull()
    expect(filleted(doc, 'across', [1500, 0], 'up', [4000, 2000], 5000)).toBeNull()
  })
})

describe('filleting walls', () => {
  const wall = (id: string, ax: number, ay: number, bx: number, by: number, more: Record<string, unknown> = {}) => add({ type: 'wall', id, a: { x: ax, y: ay }, b: { x: bx, y: by }, thickness: 200, ...more })
  const doc = applyOps(createDocument(), [
    wall('across', 0, 0, 3000, 0, { height: 2700 }),
    wall('up', 4000, 3000, 4000, 1000),
  ])

  it('brings two walls to where their lines cross, as a corner', () => {
    const out = filleted(doc, 'across', [1500, 0], 'up', [4000, 2000], 0)!
    expect(out.nodes.across).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 4000, y: 0 } })
    expect(out.nodes.up).toMatchObject({ a: { x: 4000, y: 3000 }, b: { x: 4000, y: 0 } })
    expect(out.nodes.arc).toBeUndefined()
  })

  it('with a radius, joins them by a curved wall like the first, touching both', () => {
    const out = filleted(doc, 'across', [1500, 0], 'up', [4000, 2000], 500)!
    expect(out.nodes.across).toMatchObject({ b: { x: 3500, y: 0 } })
    expect(out.nodes.up).toMatchObject({ b: { x: 4000, y: 500 } })
    const curved = out.nodes.arc as NodeOf<'wall'>
    expect(curved).toMatchObject({ type: 'wall', a: { x: 3500, y: 0 }, b: { x: 4000, y: 500 }, thickness: 200, height: 2700 })
    // Its middle is on the circle of 500 round (3500, 500), towards the corner it rounds off.
    const middle = wallMiddle(curved)
    expect(Math.hypot(middle.x - 3500, middle.y - 500)).toBeCloseTo(500, 3)
    expect(middle.x).toBeGreaterThan(3500)
    expect(middle.y).toBeLessThan(500)
  })

  it('keeps the face a wall is drawn by, the way the curved wall runs', () => {
    const faced = applyOps(createDocument(), [wall('across', 3000, 0, 0, 0, { justify: 'left' }), wall('up', 4000, 3000, 4000, 1000)])
    const out = filleted(faced, 'across', [1500, 0], 'up', [4000, 2000], 500)!
    // The first wall runs away from the corner: carried on from its a, its left is the curved wall's right.
    expect(out.nodes.arc).toMatchObject({ a: { x: 3500, y: 0 }, justify: 'right' })
  })

  it('says the largest radius what is kept of them can hold, which then fits', () => {
    const [across, up] = [doc.nodes.across as Filleted, doc.nodes.up as Filleted]
    // Kept: 4000 of the first from the crossing at (4000, 0), 3000 of the second; at a right angle the shorter decides.
    expect(filletLimit(across, { x: 1500, y: 0 }, up, { x: 4000, y: 2000 })).toBe(2999)
    expect(filleted(doc, 'across', [1500, 0], 'up', [4000, 2000], 2999)).not.toBeNull()
    expect(filleted(doc, 'across', [1500, 0], 'up', [4000, 2000], 3000)).toBeNull()
  })

  it('refuses a wall with a line, and a curved wall', () => {
    const mixed = applyOps(doc, [line('line', 4000, 3000, 4000, 1000)])
    expect(filleted(mixed, 'across', [1500, 0], 'line', [4000, 2000], 0)).toBeNull()
    const bowed = applyOps(doc, [{ op: 'update_node', id: 'up', patch: { bulge: 300 } }])
    expect(canFillet(bowed.nodes.up)).toBe(false)
    expect(canFillet(doc.nodes.up)).toBe(true)
  })
})

describe('joining two ends, as the fillet tool does', () => {
  const doc = applyOps(createDocument(), [
    line('low', 0, 0, 3000, 0),
    line('high', 0, 1000, 2000, 1000),
    line('on', 4000, 0, 5000, 0),
    line('almost', 0, 301, 3000, 300),
    add({ type: 'wall', id: 'w1', a: { x: 0, y: 0 }, b: { x: 3000, y: 0 }, thickness: 200 }),
    add({ type: 'wall', id: 'w2', a: { x: 0, y: 1000 }, b: { x: 2000, y: 1000 }, thickness: 200 }),
    add({ type: 'wall', id: 'w3', a: { x: 0, y: 150 }, b: { x: 2000, y: 150 }, thickness: 200 }),
  ])
  const node = (id: string) => doc.nodes[id] as Filleted
  const none = () => 0

  it('joins two lines side by side by a half circle at the ends picked, the shorter carried on level with the longer', () => {
    const join = filletEnds(node('low'), 'b', node('high'), 'b', () => 9999, 'arc')
    expect(join).toMatchObject({ turn: 'half', radius: 500 })
    if (!('ops' in join)) throw new Error('refused')
    const out = applyOps(doc, join.ops)
    expect(out.nodes.high).toMatchObject({ b: { x: 3000, y: 1000 } })
    const arc = out.nodes.arc as NodeOf<'ellipse'>
    expect(arc).toMatchObject({ cx: 3000, cy: 500, rx: 500, ry: 500 })
    expect((((arc.to! - arc.from!) % 360) + 360) % 360).toBeCloseTo(180)
  })

  it('refuses ends facing away from each other, lines in line, and walls too close for a turn between them', () => {
    expect(filletEnds(node('low'), 'b', node('high'), 'a', none, 'arc')).toEqual({ refused: 'away' })
    expect(filletEnds(node('low'), 'b', node('on'), 'a', none, 'arc')).toEqual({ refused: 'inline' })
    expect(filletEnds(node('w1'), 'b', node('w3'), 'b', none, 'arc')).toEqual({ refused: 'tight' })
  })

  it('joins two walls side by side by a curved wall of a half circle', () => {
    const join = filletEnds(node('w1'), 'b', node('w2'), 'b', none, 'arc')
    if (!('ops' in join)) throw new Error('refused')
    const curved = applyOps(doc, join.ops).nodes.arc as NodeOf<'wall'>
    expect(curved).toMatchObject({ type: 'wall', a: { x: 3000, y: 0 }, b: { x: 3000, y: 1000 }, thickness: 200 })
    expect(Math.abs(curved.bulge!)).toBeCloseTo(500)
  })

  it('rounds lines so nearly parallel that their corner would be out of sight at their ends, as a half circle does', () => {
    const join = filletEnds(node('low'), 'b', node('almost'), 'b', () => 9999, 'arc')
    if (!('ops' in join)) throw new Error('refused')
    expect(join.turn).toBe('ends')
    expect(join.distance).toBeGreaterThan(100000)
    // About half the gap of 300 between them there, whatever radius was asked.
    expect(join.radius).toBeCloseTo(150, 0)
    const out = applyOps(doc, join.ops)
    // The arc starts where the end further on is, which stays; the other is carried on to the arc's other end.
    expect(out.nodes.low).toMatchObject({ b: { x: 3000, y: 0 } })
    const arc = out.nodes.arc as NodeOf<'ellipse'>
    expect(arc.cx).toBeCloseTo(3000, 0)
    expect(arc.cy).toBeCloseTo(150, 0)
  })

  it('makes a corner of ends that meet, saying the largest radius that fits and which ends move', () => {
    const up = applyOps(doc, [line('up', 4000, 1000, 4000, 3000)]).nodes.up as Filleted
    const join = filletEnds(node('low'), 'b', up, 'a', (limit) => limit / 2, 'arc')
    expect(join).toMatchObject({ turn: false, limit: 2999, radius: 1499.5, ends: [{ x: 3000, y: 0 }, { x: 4000, y: 1000 }] })
  })
})

describe('ends that point away from the corner', () => {
  // Two lines spreading apart downwards: they meet only above their top ends.
  const doc = applyOps(createDocument(), [line('left', 0, 0, 200, 3000), line('right', 1000, 0, 1400, 3000)])
  const [left, right] = [doc.nodes.left as Filleted, doc.nodes.right as Filleted]

  it('refuses an end picked past which the lines spread apart, saying which', () => {
    expect(filletEnds(left, 'b', right, 'b', () => 0, 'arc')).toEqual({ refused: 'beyond', ends: ['first', 'second'] })
    expect(filletEnds(left, 'a', right, 'b', () => 0, 'arc')).toEqual({ refused: 'beyond', ends: ['second'] })
  })

  it('rounds the top ends, their corner more than FILLET_FAR times the longer away', () => {
    expect(filletEnds(left, 'a', right, 'a', () => 0, 'arc')).toMatchObject({ turn: 'ends' })
  })
})
