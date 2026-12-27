import { describe, expect, it } from 'vitest'
import { applyOps, createDocument, dist, extendOps, extendPlace, splitOps, splitPlace, trimOps, trimPlace, smoothPoints, splinePoints, wallEndsAt, type Document, type Op, type Vec2 } from '../src'

const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } }) as Op
const wall = (id: string, ax: number, ay: number, bx: number, by: number) => add({ type: 'wall', id, a: { x: ax, y: ay }, b: { x: bx, y: by }, thickness: 200 })
const trimmed = (doc: Document, id: string, x: number, y: number) => {
  const place = trimPlace(doc, doc.nodes[id], { x, y })
  return place && applyOps(doc, trimOps(doc.nodes[id], place, 'new')!)
}

// A wall running across two others, sticking out past both.
const crossed = applyOps(createDocument(), [wall('long', -1000, 0, 7000, 0), wall('one', 0, -2000, 0, 2000), wall('two', 5000, -2000, 5000, 2000)])

describe('trimming', () => {
  it('takes away the stretch under the pointer, from an end to the first wall crossing it', () => {
    const place = trimPlace(crossed, crossed.nodes.long, { x: -500, y: 30 })!
    expect(place).toMatchObject({ from: 0, to: 1000, length: 8000 })
    expect(place.piece[0]).toEqual({ x: -1000, y: 0 })
    const doc = trimmed(crossed, 'long', -500, 30)!
    // What is left ends on the other wall's line: a T, cut along its face as drawn.
    expect(doc.nodes.long).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 7000, y: 0 } })
    expect(wallEndsAt(doc, 'page_1', { x: 0, y: 0 })).toHaveLength(1)
  })

  it('takes a stretch between two crossings out of the middle, leaving two walls', () => {
    const doc = trimmed(crossed, 'long', 2500, 0)!
    expect(doc.nodes.long).toMatchObject({ a: { x: -1000, y: 0 }, b: { x: 0, y: 0 } })
    expect(doc.nodes.new).toMatchObject({ type: 'wall', a: { x: 5000, y: 0 }, b: { x: 7000, y: 0 }, thickness: 200 })
  })

  it('trims a line against the faces of a wall, and a polyline against a line', () => {
    const doc = applyOps(createDocument(), [
      wall('w', 0, -2000, 0, 2000),
      add({ type: 'line', id: 'l', a: { x: -1000, y: 0 }, b: { x: 1000, y: 0 } }),
      add({ type: 'polyline', id: 'p', points: [{ x: -1000, y: 500 }, { x: 1000, y: 500 }, { x: 1000, y: 1500 }] }),
      add({ type: 'line', id: 'cut', a: { x: 500, y: 0 }, b: { x: 500, y: 2000 } }),
    ])
    // The line is cut by the wall's faces, at -100 and 100, and by the other line at 500.
    expect(trimPlace(doc, doc.nodes.l, { x: 300, y: 0 })).toMatchObject({ from: 1100, to: 1500 })
    const line = trimmed(doc, 'l', -500, 0)!
    expect(line.nodes.l).toMatchObject({ a: { x: -100, y: 0 }, b: { x: 1000, y: 0 } })
    // Between the wall's far face and the line, the polyline loses that stretch and is left in two.
    const poly = trimmed(doc, 'p', 300, 500)!
    expect((poly.nodes.p as any).points).toEqual([{ x: -1000, y: 500 }, { x: 100, y: 500 }])
    expect((poly.nodes.new as any).points).toEqual([{ x: 500, y: 500 }, { x: 1000, y: 500 }, { x: 1000, y: 1500 }])
    // Past the last crossing, it loses all the rest, round its corner.
    expect((trimmed(doc, 'p', 1000, 1000)!.nodes.p as any).points).toEqual([{ x: -1000, y: 500 }, { x: 500, y: 500 }])
  })

  it('takes the side of a rectangle that nothing crosses away, leaving it open', () => {
    const doc = applyOps(createDocument(), [add({ type: 'rect', id: 'r', x: 0, y: 0, width: 4000, height: 2000, style: { stroke: '#ff0000' } })])
    const place = trimPlace(doc, doc.nodes.r, { x: 0, y: 1000 })!
    expect(place.piece).toEqual([{ x: 0, y: 2000 }, { x: 0, y: 0 }])
    const open = applyOps(doc, trimOps(doc.nodes.r, place, 'new')!)
    expect(open.nodes.r).toBeUndefined()
    // A U, of the rectangle's look, from the top left corner round to the bottom left one.
    expect(open.nodes.new).toMatchObject({ type: 'polyline', style: { stroke: '#ff0000' }, points: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 2000 }, { x: 0, y: 2000 }] })
    expect((open.nodes.new as any).closed).toBeUndefined()
    // The U loses another side the same way: one at an end, or the middle one, which leaves two.
    const less = trimmed(open, 'new', 2000, 2000)!
    expect((less.nodes.new as any).points).toEqual([{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 2000 }])
    const apart = applyOps(open, trimOps(open.nodes.new, trimPlace(open, open.nodes.new, { x: 4000, y: 1000 })!, 'other')!)
    expect((apart.nodes.new as any).points).toEqual([{ x: 0, y: 0 }, { x: 4000, y: 0 }])
    expect((apart.nodes.other as any).points).toEqual([{ x: 4000, y: 2000 }, { x: 0, y: 2000 }])
  })

  it('trims a rectangle and a polygon between the things that cross them, round their corners', () => {
    const doc = applyOps(createDocument(), [
      add({ type: 'rect', id: 'r', x: 0, y: 0, width: 4000, height: 2000 }),
      add({ type: 'polyline', id: 'p', closed: true, points: [{ x: 0, y: 3000 }, { x: 4000, y: 3000 }, { x: 4000, y: 5000 }, { x: 0, y: 5000 }] }),
      add({ type: 'line', id: 'cut', a: { x: 1000, y: -500 }, b: { x: 1000, y: 5500 } }),
    ])
    // The line crosses the top and the bottom of each: the left of them goes, round two corners.
    const rect = trimmed(doc, 'r', 0, 1000)!
    expect(rect.nodes.new).toMatchObject({ type: 'polyline', points: [{ x: 1000, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 2000 }, { x: 1000, y: 2000 }] })
    const polygon = trimmed(doc, 'p', 0, 4000)!
    expect(polygon.nodes.p).toMatchObject({ closed: false, points: [{ x: 1000, y: 3000 }, { x: 4000, y: 3000 }, { x: 4000, y: 5000 }, { x: 1000, y: 5000 }] })
    // Crossed once, a side goes from the crossing to the corner, the corners stopping it.
    const once = applyOps(createDocument(), [add({ type: 'rect', id: 'r', x: 0, y: 0, width: 4000, height: 2000 }), add({ type: 'line', id: 'cut', a: { x: 1000, y: -500 }, b: { x: 1000, y: 500 } })])
    expect(trimPlace(once, once.nodes.r, { x: 500, y: 0 })!.piece).toEqual([{ x: 0, y: 0 }, { x: 1000, y: 0 }])
  })

  it('opens a closed curve crossed twice, and leaves one nothing crosses', () => {
    const blob = add({ type: 'polyline', id: 'c', closed: true, smooth: true, points: [{ x: 0, y: 0 }, { x: 2000, y: -500 }, { x: 4000, y: 0 }, { x: 2000, y: 2000 }] })
    expect(trimPlace(applyOps(createDocument(), [blob]), applyOps(createDocument(), [blob]).nodes.c, { x: 2000, y: -500 })).toBeNull()
    const doc = applyOps(createDocument(), [blob, add({ type: 'line', id: 'cut', a: { x: 1000, y: -2000 }, b: { x: 1000, y: 3000 } })])
    const open = trimmed(doc, 'c', 0, 0)!
    const curve = open.nodes.c as any
    expect(curve).toMatchObject({ closed: false, smooth: true })
    // It runs from the crossing at the top, through the points on the right, to the crossing at the bottom.
    expect(curve.points.slice(1, -1)).toEqual([{ x: 2000, y: -500 }, { x: 4000, y: 0 }, { x: 2000, y: 2000 }])
    expect(curve.points[0].x).toBeCloseTo(1000, 0)
    expect(curve.points.at(-1).x).toBeCloseTo(1000, 0)
  })

  it('leaves alone what nothing crosses', () => {
    const doc = applyOps(createDocument(), [wall('alone', 0, 0, 4000, 0)])
    expect(trimPlace(doc, doc.nodes.alone, { x: 2000, y: 0 })).toBeNull()
  })

  // Half a circle of 1000 round the origin, below it on screen (from 0° clockwise to 180°).
  const arc = add({ type: 'ellipse', id: 'arc', cx: 0, cy: 0, rx: 1000, ry: 1000, from: 0, to: 180 })
  const across = add({ type: 'line', id: 'l', a: { x: 0, y: 0 }, b: { x: 0, y: 2000 } })

  it('trims a line where an arc crosses it, exactly on the arc', () => {
    const doc = applyOps(createDocument(), [arc, across])
    expect(trimmed(doc, 'l', 0, 1500)!.nodes.l).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 0, y: 1000 } })
  })

  it('trims an arc where a line crosses it, and takes the middle out of one crossed twice', () => {
    const doc = applyOps(createDocument(), [arc, across])
    expect(trimmed(doc, 'arc', 707, 707)!.nodes.arc).toMatchObject({ from: 90, to: 180 })
    expect(trimmed(doc, 'arc', -707, 707)!.nodes.arc).toMatchObject({ from: 0, to: 90 })
    const twice = applyOps(doc, [add({ type: 'line', id: 'm', a: { x: 500, y: 0 }, b: { x: 500, y: 2000 } })])
    // Between 60° (where x = 500) and 90°.
    const middle = trimmed(twice, 'arc', 300, 950)!
    expect(middle.nodes.arc).toMatchObject({ from: 0, to: 60 })
    expect(middle.nodes.new).toMatchObject({ type: 'ellipse', rx: 1000, from: 90, to: 180 })
  })

  it('leaves the rest of a circle crossed twice as an arc, and a circle crossed once whole', () => {
    const circle = add({ type: 'ellipse', id: 'c', cx: 0, cy: 0, rx: 1000, ry: 1000 })
    const once = applyOps(createDocument(), [circle, add({ type: 'line', id: 'a', a: { x: 500, y: 0 }, b: { x: 500, y: 2000 } })])
    expect(trimPlace(once, once.nodes.c, { x: 1000, y: 0 })).toBeNull()
    const doc = applyOps(once, [add({ type: 'line', id: 'b', a: { x: 500, y: 0 }, b: { x: 500, y: -2000 } })])
    // Crossed at 60° and 300°: the pointer at 0° takes away what lies between them round 0°.
    expect(trimPlace(doc, doc.nodes.c, { x: 1000, y: 0 })).toMatchObject({ from: -60, to: 60, length: 360 })
    expect(trimmed(doc, 'c', 1000, 0)!.nodes.c).toMatchObject({ from: 60, to: 300 })
  })

  /** A curve, finely. */
  const curveOf = (points: Vec2[], _closed: false, smooth: true | 'spline') => (smooth === 'spline' ? splinePoints(points, false, 400) : smoothPoints(points, false, 400))
  /** How far the points of one curve lie from another, at most. */
  const apart = (curve: Vec2[], from: Vec2[]) =>
    Math.max(
      ...curve.map((p) =>
        Math.min(
          ...from.slice(1).map((q, i) => {
            const d = { x: q.x - from[i].x, y: q.y - from[i].y }
            const t = Math.max(0, Math.min(1, ((p.x - from[i].x) * d.x + (p.y - from[i].y) * d.y) / (d.x * d.x + d.y * d.y || 1)))
            return dist(p, { x: from[i].x + t * d.x, y: from[i].y + t * d.y })
          }),
        ),
      ),
    )

  const wave = [{ x: 0, y: 0 }, { x: 1000, y: 1500 }, { x: 2000, y: 0 }, { x: 3000, y: 1500 }, { x: 4000, y: 0 }]
  const waveCut = (smooth: true | 'spline') => applyOps(createDocument(), [add({ type: 'polyline', id: 'p', points: wave, smooth }), add({ type: 'line', id: 'cut', a: { x: 2300, y: -1000 }, b: { x: 2300, y: 3000 } })])

  it('trims a curve through its points where it crosses a line, keeping the points it flows through', () => {
    const doc = waveCut(true)
    const left = (trimmed(doc, 'p', 3900, 100)!.nodes.p as any).points
    expect(left.slice(0, 3)).toEqual(wave.slice(0, 3))
    expect(left).toHaveLength(4)
    expect(left[3].x).toBeCloseTo(2300, 6)
    // Where the curve crossed the line, on the curve as drawn.
    expect(apart([left[3]], curveOf(wave, false, true))).toBeLessThan(0.5)
    const right = (trimmed(doc, 'p', 100, 100)!.nodes.p as any).points
    expect(right.slice(1)).toEqual(wave.slice(3))
    expect(right[0]).toEqual(left[3])
  })

  it('trims a spline where it crosses a line, keeping its shape', () => {
    const doc = waveCut('spline')
    const before = curveOf(wave, false, 'spline')
    for (const [x, y] of [[3900, 100], [100, 100]]) {
      const points = (trimmed(doc, 'p', x, y)!.nodes.p as any).points
      const drawn = curveOf(points, false, 'spline')
      // It ends on the line, where the curve crossed it, and runs where it ran.
      expect(drawn[x > 2300 ? drawn.length - 1 : 0].x).toBeCloseTo(2300, 1)
      expect(apart(drawn, before)).toBeLessThan(1)
    }
  })

  it('splits a curve on the curve it draws, not on the points that make it', () => {
    const doc = applyOps(createDocument(), [add({ type: 'polyline', id: 'p', points: [{ x: 0, y: 0 }, { x: 1000, y: 1500 }, { x: 2000, y: 0 }], smooth: 'spline' })])
    const before = curveOf((doc.nodes.p as any).points, false, 'spline')
    const place = splitPlace(doc.nodes.p, { x: 500, y: 500 })!
    expect(apart([place.at], before)).toBeLessThan(0.5)
    const split = applyOps(doc, splitOps(doc.nodes.p, place, 'new')!)
    expect(apart(curveOf((split.nodes.p as any).points, false, 'spline'), before)).toBeLessThan(0.1)
    expect(apart(curveOf((split.nodes.new as any).points, false, 'spline'), before)).toBeLessThan(0.1)
  })

  it('extends a line up to an arc', () => {
    const doc = applyOps(createDocument(), [arc, add({ type: 'line', id: 'short', a: { x: 0, y: 2000 }, b: { x: 0, y: 1500 } })])
    const place = extendPlace(doc, doc.nodes.short, { x: 0, y: 1550 })!
    expect(applyOps(doc, extendOps(doc.nodes.short, place)!).nodes.short).toMatchObject({ b: { x: 0, y: 1000 } })
  })
})
