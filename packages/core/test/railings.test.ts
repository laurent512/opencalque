import { describe, expect, it } from 'vitest'
import { buildScene, connectedWalls, paintOrder, wallEndsOf, wallPolygons, type Document, type Vec2 } from '../src'
import { houseDoc, registry, wall } from './support/house'

/*
 * A railing is a wall marked `railing`, drawn and joined as walls are among railings, but not part
 * of the walls it meets: the wall is drawn as if it were not there, and the railing stops flat
 * against it (#119, #120).
 */

const railing = (id: string, a: [number, number], b: [number, number], material?: string) => ({ ...wall(id, a, b, 50, material), railing: true })

/** A wall up the middle turning right at its bottom, the corner at (0, 6000). */
const walls = () => [wall('w', [0, -2000], [0, 6000], 200), wall('h', [0, 6000], [4000, 6000], 200)]

/** How much of the vertical line x = `x`, from y0 to y1, the outline painted covers. */
function covered(doc: Document, x: number, y0: number, y1: number): number {
  const lines = paintOrder(buildScene(doc, 'page_1', registry).flatMap((item) => item.prims))
    .map((step) => step.prim)
    .filter((p) => p.kind === 'path' && !p.union && p.fill === 'none')
  const spans: [number, number][] = []
  for (const line of lines) {
    if (line.kind !== 'path') continue
    const points: Vec2[] = line.closed ? [...line.points, line.points[0]] : line.points
    for (let i = 0; i + 1 < points.length; i++) {
      const [p, q] = [points[i], points[i + 1]]
      if (Math.abs(p.x - x) < 0.01 && Math.abs(q.x - x) < 0.01) spans.push([Math.max(y0, Math.min(p.y, q.y)), Math.min(y1, Math.max(p.y, q.y))])
    }
  }
  spans.sort((u, v) => u[0] - v[0])
  let total = 0
  let reached = y0
  for (const [from, to] of spans) {
    if (to <= reached) continue
    total += to - Math.max(from, reached)
    reached = to
  }
  return total
}

describe('railings', () => {
  it('leave the face of the wall they come up to drawn whole, their end cut flat against it', () => {
    for (const material of [undefined, 'brick']) {
      const doc = houseDoc([...walls(), railing('r', [-3000, 0], [-100, 0], material), railing('s', [-3000, 0], [-3000, 4000], material)])
      // The face of the wall the railing meets is one line, from end to end.
      expect(covered(doc, -100, -2000, 6100)).toBeCloseTo(8100, 3)
      // The wall is drawn as it is without the railing.
      expect(wallPolygons(doc.nodes.w as never, doc, registry)).toEqual(wallPolygons(houseDoc(walls()).nodes.w as never, houseDoc(walls()), registry))
      // The railing stops at the face: nothing of it inside the wall.
      const [piece] = wallPolygons(doc.nodes.r as never, doc, registry)
      expect(Math.max(...piece.map((p) => p.x))).toBeCloseTo(-100, 6)
    }
  })

  it('are not joined to the walls at a corner, and stop against its outer face', () => {
    const doc = houseDoc([...walls(), railing('r', [0, 6000], [0, 8000])])
    expect(wallEndsOf(doc, doc.nodes.w as never, 'b').map((end) => end.wall.id).sort()).toEqual(['h', 'w'])
    expect(wallEndsOf(doc, doc.nodes.r as never, 'a').map((end) => end.wall.id)).toEqual(['r'])
    expect(wallPolygons(doc.nodes.w as never, doc, registry)).toEqual(wallPolygons(houseDoc(walls()).nodes.w as never, houseDoc(walls()), registry))
    const [piece] = wallPolygons(doc.nodes.r as never, doc, registry)
    expect(Math.min(...piece.map((p) => p.y))).toBeCloseTo(6100, 6)
    // A run of walls does not go on into the railing, nor the railing into the walls.
    expect(connectedWalls(doc, doc.nodes.h as never).sort()).toEqual(['h', 'w'])
    expect(connectedWalls(doc, doc.nodes.r as never)).toEqual(['r'])
  })

  it('are joined to one another at their corners, as walls are', () => {
    const doc = houseDoc([railing('r', [0, 0], [3000, 0]), railing('s', [3000, 0], [3000, 2000])])
    expect(wallEndsOf(doc, doc.nodes.r as never, 'b').map((end) => end.wall.id).sort()).toEqual(['r', 's'])
    // Mitred: the outer corner of the two is reached by both.
    const corner = (id: string) => wallPolygons(doc.nodes[id] as never, doc, registry)[0].some((p) => Math.abs(p.x - 3025) < 1e-6 && Math.abs(p.y + 25) < 1e-6)
    expect(corner('r') && corner('s')).toBe(true)
  })
})
