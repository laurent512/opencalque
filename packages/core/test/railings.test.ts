import { describe, expect, it } from 'vitest'
import { applyOps, buildScene, connectedWalls, elevationPrimitives, massing, nodePrimitives, paintOrder, wallEndsOf, wallPolygons, type Document, type NodeOf, type Vec2 } from '../src'
import { houseDoc, registry, wall } from './support/house'
import { RAILING_BAR, RAILING_BAR_GAP, railingBarSpots, railingPostSpots } from '../src/walls/railing'

/*
 * A railing is a wall marked `railing`, drawn and joined as walls are among railings, but not part
 * of the walls it meets: the wall is drawn as if it were not there, and the railing stops flat
 * against it (#119, #120).
 */

const railing = (id: string, a: [number, number], b: [number, number], material?: string, style?: 'glass') => ({ ...wall(id, a, b, 50, material), railing: true, ...(style ? { railingStyle: style } : {}) })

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

describe('railings of glass', () => {
  const glass = (id: string, a: [number, number], b: [number, number]) => railing(id, a, b, undefined, 'glass') as NodeOf<'wall'>

  it('are drawn on the plan as a glass panel, tinted and outlined, with the handrail along its middle and a post at each end', () => {
    const r = glass('r', [0, 0], [3000, 0])
    const doc = houseDoc([r])
    const prims = nodePrimitives(r, { doc, registry, depth: 0 })
    // The panel: a closed shape filled with a glass tint, and its outline.
    const panel = prims.find((p) => p.kind === 'path' && p.closed && p.fill && p.fill.startsWith('#b9cfe0'))!
    expect(panel).toBeDefined()
    expect(panel.kind === 'path' && panel.points.length).toBe(4)
    // The handrail: a line along the middle of its thickness, of a metal darker than the ink.
    const rail = prims.find((p) => p.kind === 'path' && !p.closed && p.stroke === '#5a636e' && Math.abs(p.points[0].y - p.points[1].y) < 1e-6 && Math.abs(p.points[0].x - 0) < 1e-6 && Math.abs(p.points[1].x - 3000) < 1e-6)
    expect(rail).toBeDefined()
    // A post at each end and one between: lines across the thickness, the two ends on the panel's ends.
    const posts = prims.filter((p) => p.kind === 'path' && !p.closed && p.stroke === '#5a636e' && Math.abs(p.points[1].x - p.points[0].x) < 1e-6)
    expect(posts).toHaveLength(4)
    expect(posts.map((p) => (p.kind === 'path' ? Math.round(p.points[0].x) : 0))).toEqual([0, 1000, 2000, 3000])
  })

  it('keep away from walls as solid railings do, and are painted apart from them', () => {
    const doc = houseDoc([...walls(), glass('r', [-3000, 0], [-100, 0])])
    expect(wallPolygons(doc.nodes.w as never, doc, registry)).toEqual(wallPolygons(houseDoc(walls()).nodes.w as never, houseDoc(walls()), registry))
    const [piece] = wallPolygons(doc.nodes.r as never, doc, registry)
    expect(Math.max(...piece.map((p) => p.x))).toBeCloseTo(-100, 6)
    const prims = nodePrimitives(doc.nodes.r as NodeOf<'wall'>, { doc, registry, depth: 0 })
    const panel = prims.find((p) => p.kind === 'path' && p.closed && p.union)!
    expect(panel.kind === 'path' && panel.union?.startsWith('railing:glass')).toBe(true)
  })

  it('stand in 3D as a glass panel seen through, between its handrail and posts, all metal', () => {
    const doc = houseDoc([{ ...glass('r', [0, 0], [3000, 0]), height: 1100 }])
    const solids = massing(doc, 'page_1', registry).filter((s) => s.node === 'r')
    const panels = solids.filter((s) => s.role === 'glass')
    expect(panels).toHaveLength(1)
    expect(panels[0].bottom).toBeGreaterThan(0)
    expect(panels[0].top).toBeLessThan(1100)
    const metal = solids.filter((s) => s.finish === 'metal')
    // The handrail at the top, and a post at each end and those between, up to under it.
    expect(metal.filter((s) => s.top === 1100)).toHaveLength(1)
    expect(metal.filter((s) => s.top < 1100)).toHaveLength(4)
  })

  it('are drawn in elevation as a glass panel between posts, with the handrail across their tops', () => {
    // An elevation in front of the railing at Y = 0, looking north at its face: its line at Y = 1000.
    const view = { type: 'elevation', id: 'v', parent: 'page_1', a: { x: 0, y: 1000 }, b: { x: 3000, y: 1000 }, depth: 2000, x: 0, y: 4000 }
    const doc = houseDoc([{ ...glass('r', [0, 0], [3000, 0]), height: 1100 }, view])
    const prims = elevationPrimitives(doc.nodes.v as never, doc, registry)
    const tinted = prims.filter((p) => p.kind === 'path' && p.fill === '#b9cfe099')
    expect(tinted.length).toBe(1)
    const metal = prims.filter((p) => p.kind === 'path' && p.fill === '#5a636e')
    // The handrail across the top and a post at each end and those between: four posts.
    expect(metal).toHaveLength(5)
  })

  it('meet at their corners in 3D as they do on the plan: glass and handrail mitred, one post at the corner', () => {
    // An L of two glass railings: r along X from (0, 0) to (3000, 0), s from there up to (3000, 2000).
    const doc = houseDoc([
      { ...glass('r', [0, 0], [3000, 0]), height: 1100 },
      { ...glass('s', [3000, 0], [3000, 2000]), height: 1100 },
    ])
    const solids = massing(doc, 'page_1', registry)
    const glassOf = (id: string) => solids.filter((s) => s.node === id && s.role === 'glass')
    const railOf = (id: string) => solids.filter((s) => s.node === id && s.finish === 'metal' && s.top === 1100)
    // The glass panel of each railing is mitred: it reaches past the joint to its outer corner.
    for (const id of ['r', 's']) expect(glassOf(id)[0].outline.some((p) => Math.abs(p.x - 3006) < 1e-6 && Math.abs(p.y + 6) < 1e-6)).toBe(true)
    // The handrail runs on round the corner too: the band it is made of is mitred as the glass is.
    for (const id of ['r', 's']) expect(railOf(id)[0].outline.some((p) => Math.abs(p.x - 3025) < 1e-6 && Math.abs(p.y + 25) < 1e-6)).toBe(true)
    // One post at the corner, turned along the angle, not a square post at each wall's end: r owns it.
    const posts = solids.filter((s) => s.finish === 'metal' && s.top < 1100)
    const corner = posts.filter((s) => s.outline.every((p) => Math.abs(p.x - 3000) < 40 && Math.abs(p.y) < 40))
    expect(corner).toHaveLength(1)
    expect(corner[0].node).toBe('r')
    // One post in the middle of each run and one at each free end besides.
    expect(posts).toHaveLength(6)
  })

  it('are mitred sharp at an acute corner and closed at a free end, with no notch at the joint', () => {
    // A sharp V: a run along X, then one leaving back at a sharp angle.
    const turn = (20 * Math.PI) / 180
    const a: [number, number] = [3000, 0]
    const b: [number, number] = [Math.round(3000 * Math.cos(turn)), Math.round(3000 * Math.sin(turn))]
    const doc = houseDoc([
      { ...glass('a', [0, 0], a), height: 1100 },
      { ...glass('b', a, b), height: 1100 },
    ])
    const solids = massing(doc, 'page_1', registry)
    // The glass of each run: a band of its line, brought to the point of the mitre, with no stray
    // joint point in between its faces (which left a notch through the glass before).
    for (const id of ['a', 'b']) {
      const panel = solids.find((s) => s.node === id && s.role === 'glass')!
      expect(panel.outline).toHaveLength(4)
      // The mitre's outer point lies on the bisector beyond the corner; the inner point at the corner.
      const far = Math.max(...panel.outline.map((p) => Math.hypot(p.x - a[0], p.y - a[1])))
      expect(far).toBeGreaterThan(0)
    }
    // A post at a free end stands flush with it: its outer face is the end of the glass and handrail.
    const post = solids.find((s) => s.node === 'a' && s.finish === 'metal' && s.top < 1100 && Math.min(...s.outline.map((p) => p.x)) < 1)!
    expect(Math.min(...post.outline.map((p) => p.x))).toBeCloseTo(0, 6)
    expect(Math.max(...post.outline.map((p) => p.x))).toBeLessThanOrEqual(51)
  })

  it('drawn by a face stand on the middle of their thickness: posts within the panel, glass and handrail on its middle, the corner post where the middles meet', () => {
    // Drawn by their left face, an L turning right: r along X, s from its end up to (3000, 2000).
    const byFace = (id: string, a: [number, number], b: [number, number]) => ({ ...glass(id, a, b), justify: 'left' as const, height: 1100 })
    const doc = houseDoc([byFace('r', [0, 0], [3000, 0]), byFace('s', [3000, 0], [3000, 2000])])
    // On the plan, r's panel is from y = 0 to 50: each post is a line across it, and no further.
    const plan = nodePrimitives(doc.nodes.r as NodeOf<'wall'>, { doc, registry, depth: 0 })
    const posts = plan.filter((p) => p.kind === 'path' && !p.closed && p.stroke === '#5a636e' && Math.abs(p.points[1].x - p.points[0].x) < 1e-6)
    expect(posts.length).toBeGreaterThan(0)
    for (const p of posts) if (p.kind === 'path') expect(p.points.map((q) => Math.round(q.y)).sort((a, b) => a - b)).toEqual([0, 50])
    // In 3D, r's glass and handrail run along its middle, y = 25, as its posts do.
    const solids = massing(doc, 'page_1', registry)
    const middleOf = (outline: Vec2[]) => (Math.min(...outline.map((q) => q.y)) + Math.max(...outline.map((q) => q.y))) / 2
    const glassOfR = solids.find((s) => s.node === 'r' && s.role === 'glass')!
    const railOfR = solids.find((s) => s.node === 'r' && s.finish === 'metal' && s.top === 1100)!
    expect(Math.min(...glassOfR.outline.filter((q) => q.x < 1).map((q) => q.y))).toBeCloseTo(19, 6)
    expect(Math.max(...glassOfR.outline.filter((q) => q.x < 1).map((q) => q.y))).toBeCloseTo(31, 6)
    expect(Math.min(...railOfR.outline.filter((q) => q.x < 1).map((q) => q.y))).toBeCloseTo(0, 6)
    // The post at the corner stands where the middles meet: (2975, 25), s's middle being x = 2975.
    const corner = solids.filter((s) => s.finish === 'metal' && s.top < 1100 && s.outline.every((q) => Math.hypot(q.x - 2975, q.y - 25) < 40))
    expect(corner).toHaveLength(1)
    expect(middleOf(corner[0].outline)).toBeCloseTo(25, 6)
  })

  it('show their posts in an elevation where they stand, however much of the railing the view takes in', () => {
    // A view whose line starts half a metre along the railing: its posts at 1, 2 and 3 m are 0.5, 1.5 and 2.5 m along it.
    const view = { type: 'elevation', id: 'v', parent: 'page_1', a: { x: 500, y: 1000 }, b: { x: 3000, y: 1000 }, depth: 2000, x: 0, y: 4000 }
    const doc = houseDoc([{ ...glass('r', [0, 0], [3000, 0]), height: 1100 }, view])
    const metal = elevationPrimitives(doc.nodes.v as never, doc, registry).filter((p) => p.kind === 'path' && p.fill === '#5a636e')
    const middles = metal
      .map((p) => (p.kind === 'path' ? [Math.min(...p.points.map((q) => q.x)), Math.max(...p.points.map((q) => q.x))] : [0, 0]))
      .filter(([lo, hi]) => hi - lo < 100)
      .map(([lo, hi]) => Math.round((lo + hi) / 2))
    expect(middles.sort((a, b) => a - b)).toEqual([500, 1500, 2475])
  })

  it('of posts: handrail, lower rail, posts and upright bars, on the plan, in elevations and in 3D', () => {
    const bars = (id: string, a: [number, number], b: [number, number]) => ({ ...railing(id, a, b, undefined, 'glass'), railingStyle: 'posts' as const, height: 1100 })
    const r = bars('r', [0, 0], [3000, 0])
    const doc = houseDoc([r])
    // The plan: an unfilled outline, the handrail along its middle, a line across at each post, and short bars.
    const prims = nodePrimitives(r as NodeOf<'wall'>, { doc, registry, depth: 0 })
    const filled = prims.filter((p) => p.kind === 'path' && p.closed && p.fill && p.fill !== 'none' && p.fill !== '#ffffff')
    expect(filled).toHaveLength(0)
    const metalLines = prims.filter((p) => p.kind === 'path' && !p.closed && p.stroke === '#5a636e')
    // The handrail (one run along X) and the posts (lines across the thickness), of the heavier line; the bars are short lines across, thinner.
    const heavy = metalLines.filter((p) => p.strokeWidth === 1.5)
    const along = heavy.filter((p) => p.kind === 'path' && Math.abs(p.points[1].y - p.points[0].y) < 1e-6)
    const across = heavy.filter((p) => p.kind === 'path' && Math.abs(p.points[1].x - p.points[0].x) < 1e-6)
    const thin = metalLines.filter((p) => p.strokeWidth === 1)
    expect(along).toHaveLength(1)
    expect(across).toHaveLength(4)
    expect(thin.length).toBeGreaterThan(10)
    // In 3D: a metal handrail over a lower rail, four posts, and upright bars between the rails.
    const solids = massing(doc, 'page_1', registry).filter((s) => s.node === 'r')
    expect(solids.every((s) => s.finish === 'metal')).toBe(true)
    expect(solids.filter((s) => s.top === 1100)).toHaveLength(1)
    const lower = solids.find((s) => s.bottom > 0 && s.top < 1100 && s.bottom < 100)!
    expect(lower).toBeDefined()
    const barTop = Math.max(...solids.filter((s) => s.bottom > 0 && s.top < 1100).map((s) => s.top))
    const upright = solids.filter((s) => s.bottom > 0 && s.top === barTop && s.outline.length === 4 && Math.max(...s.outline.map((q) => q.x)) - Math.min(...s.outline.map((q) => q.x)) < 20)
    expect(upright.length).toBeGreaterThan(10)
    // In an elevation: the handrail, the lower rail, the posts and the bars, all metal.
    const view = { type: 'elevation', id: 'v', parent: 'page_1', a: { x: 0, y: 1000 }, b: { x: 3000, y: 1000 }, depth: 2000, x: 0, y: 4000 }
    const edoc = houseDoc([{ ...r, height: 1100 }, view])
    const metal = elevationPrimitives(edoc.nodes.v as never, edoc, registry).filter((p) => p.kind === 'path' && p.fill === '#5a636e')
    expect(metal.length).toBeGreaterThan(10)
  })

  it('of posts: posts share a corner post with the railings of posts they meet, not with a glass railing, and stand flush at a free end', () => {
    const posts = (id: string, a: [number, number], b: [number, number]) => ({ ...railing(id, a, b, undefined, 'glass'), railingStyle: 'posts' as const, height: 1100 })
    const doc = houseDoc([posts('r', [0, 0], [3000, 0]), posts('s', [3000, 0], [3000, 2000])])
    const solids = massing(doc, 'page_1', registry)
    // One corner post, owned by the first railing; the other ends are free.
    const corner = solids.filter((s) => s.finish === 'metal' && s.top < 1100 && s.bottom === 0 && s.outline.every((p) => Math.abs(p.x - 3000) < 40 && Math.abs(p.y) < 40))
    expect(corner).toHaveLength(1)
    expect(corner[0].node).toBe('r')
    // A railing of posts and one of glass at the same corner keep a post each: neither owns the other's corner.
    const mixed = houseDoc([posts('p', [0, 0], [3000, 0]), { ...glass('g', [3000, 0], [3000, 2000]), height: 1100 }])
    const msolids = massing(mixed, 'page_1', registry)
    const atCorner = (s: { outline: { x: number; y: number }[] }) => s.outline.every((p) => Math.abs(p.x - 3000) < 60 && Math.abs(p.y) < 60)
    const cornerP = msolids.filter((s) => s.node === 'p' && s.finish === 'metal' && s.top < 1100 && s.bottom === 0 && s.outline.length === 4 && atCorner(s))
    const cornerG = msolids.filter((s) => s.node === 'g' && s.finish === 'metal' && s.top < 1100 && s.bottom === 0 && s.outline.length === 4 && atCorner(s))
    expect(cornerP).toHaveLength(1)
    expect(cornerG).toHaveLength(1)
  })

  it('of posts: the upright bars are spaced bay by bay, none against a post', () => {
    for (const length of [1500, 3000, 4700, 12345]) {
      const half = 25
      const posts = railingPostSpots(length).map((s) => Math.min(Math.max(s, half), length - half))
      const bars = railingBarSpots(length, half)
      for (const s of bars) for (const p of posts) expect(Math.abs(s - p)).toBeGreaterThan(half + RAILING_BAR)
      for (let i = 0; i + 1 < posts.length; i++) {
        const inBay = bars.filter((s) => s > posts[i] && s < posts[i + 1])
        const gaps = [posts[i] + half, ...inBay, posts[i + 1] - half].slice(1).map((s, k, all) => s - (k === 0 ? posts[i] + half : all[k - 1]))
        expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1e-6)
        expect(Math.max(...gaps)).toBeLessThan(RAILING_BAR_GAP * 1.1)
      }
    }
  })
})
