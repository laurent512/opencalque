import { describe, expect, it } from 'vitest'
import { lineMeetsRound, nearestOnRound, normalFeet, quadrantsOf, roundsCross, tangentPoints, type Round } from '../src'

const close = (p: { x: number; y: number }, x: number, y: number) => expect(Math.hypot(p.x - x, p.y - y)).toBeLessThan(1e-6)
/** How far a point is off an unturned ellipse at the origin, as its equation says: nought on it. */
const off = (r: Round, p: { x: number; y: number }) => ((p.x - r.cx) / r.rx) ** 2 + ((p.y - r.cy) / r.ry) ** 2 - 1

describe('the geometry of rounds', () => {
  const ellipse: Round = { cx: 0, cy: 0, rx: 2000, ry: 1000 }

  it('finds where a line meets an ellipse exactly', () => {
    const meetings = lineMeetsRound(ellipse, { x: -5000, y: 600 }, { x: 1, y: 0 })
    expect(meetings).toHaveLength(2)
    // x² / 2000² = 1 - 0.36, so x = ±1600.
    close(meetings[0].p, -1600, 600)
    close(meetings[1].p, 1600, 600)
    expect(meetings[0].t).toBeCloseTo(3400, 9)
  })

  it('finds the feet of the perpendiculars from a point onto an ellipse, the nearest among them', () => {
    const q = { x: 2500, y: 1500 }
    const feet = normalFeet(ellipse, q)
    for (const foot of feet) {
      expect(Math.abs(off(ellipse, foot.p))).toBeLessThan(1e-12)
      // Square to the ellipse: the line from q goes the way of the normal there, (x / rx², y / ry²).
      const n = { x: foot.p.x / 2000 ** 2, y: foot.p.y / 1000 ** 2 }
      const d = { x: q.x - foot.p.x, y: q.y - foot.p.y }
      expect(Math.abs(n.x * d.y - n.y * d.x) / (Math.hypot(n.x, n.y) * Math.hypot(d.x, d.y))).toBeLessThan(1e-9)
    }
    const nearest = nearestOnRound(ellipse, q)
    for (const foot of feet) expect(Math.hypot(nearest.p.x - q.x, nearest.p.y - q.y)).toBeLessThanOrEqual(Math.hypot(foot.p.x - q.x, foot.p.y - q.y) + 1e-9)
  })

  it('finds where lines from a point touch an ellipse, and none from inside it', () => {
    const q = { x: 0, y: 2000 }
    const touches = tangentPoints(ellipse, q)
    expect(touches).toHaveLength(2)
    // The line of contact of a point (0, y0) with x²/a² + y²/b² = 1 is y = b² / y0 = 500.
    for (const t of touches) expect(t.p.y).toBeCloseTo(500, 9)
    expect(tangentPoints(ellipse, { x: 100, y: 100 })).toEqual([])
  })

  it('finds where an ellipse crosses another ellipse, and a circle another circle', () => {
    const upright: Round = { cx: 0, cy: 0, rx: 2000, ry: 1000, rotation: 90 }
    const crossings = roundsCross(ellipse, upright)
    expect(crossings).toHaveLength(4)
    // By symmetry, on the diagonals: x² (1/4 + 1) = 1000², each corner of the square |x| = |y| = 894.43.
    for (const p of crossings) {
      expect(Math.abs(p.x)).toBeCloseTo(2000 / Math.sqrt(5), 6)
      expect(Math.abs(p.y)).toBeCloseTo(2000 / Math.sqrt(5), 6)
    }
    expect(roundsCross({ cx: 0, cy: 0, rx: 500, ry: 500 }, { cx: 2000, cy: 0, rx: 500, ry: 500 })).toEqual([])
  })

  it('keeps to an arc: its quadrant points, and what crosses it', () => {
    // A half of a circle, from 0° to 180°: the lower half, Y pointing down.
    const arc: Round = { cx: 0, cy: 0, rx: 1000, ry: 1000, from: 0, to: 180 }
    expect(quadrantsOf(arc)).toEqual([{ x: 1000, y: 0 }, { x: 0, y: 1000 }, { x: -1000, y: 0 }])
    expect(lineMeetsRound(arc, { x: 0, y: -2000 }, { x: 0, y: 1 }).map((m) => m.p)).toEqual([{ x: 0, y: 1000 }])
  })
})
