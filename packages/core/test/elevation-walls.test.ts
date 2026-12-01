import { describe, expect, it } from 'vitest'
import { applyOps, createDocument, elevationWallAt, elevationWallEdgeAt, elevationWallHeight, elevationWallSideOps, Registry, shownInElevations, type Document, type Op } from '../src'
import { viewNodes, type ViewSpec } from './view-nodes'

/** A wall's height and its ends, changed from an elevation by the edges of its face. */

const registry = new Registry()
const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } }) as Op

// A room's north wall from (0, 0) to (6000, 0), joined at its east end to a wall going down; a
// view of it from inside, its line 1 m in front of the wall, drawn at (0, 10000) at the plan's size.
function room(): Document {
  const view = { type: 'elevation', id: 'e', a: { x: 0, y: 1000 }, b: { x: 6000, y: 1000 }, depth: 1500, x: 0, y: 10000 } as never as ViewSpec
  return applyOps(createDocument(), [
    add({ type: 'wall', id: 'n', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 }),
    add({ type: 'wall', id: 'east', a: { x: 6000, y: 0 }, b: { x: 6000, y: 4000 }, thickness: 200 }),
    ...viewNodes(view).map((node) => add(node as never)),
  ])
}
const viewOf = (doc: Document) => doc.nodes.ev as never

describe('a wall edited in an elevation', () => {
  it('is found by the top of its face, and by its sides', () => {
    const doc = room()
    // The face is drawn from the floor at y = 10000 up to the wall's height, 2500 by default.
    expect(elevationWallEdgeAt(viewOf(doc), doc, registry, { x: 3000, y: 10000 - 2500 }, 20)).toMatchObject({ edge: 'top', seen: { wall: { id: 'n' } } })
    const side = elevationWallEdgeAt(viewOf(doc), doc, registry, { x: 0, y: 9000 }, 120)
    expect(side?.edge).toBe('left')
    expect(elevationWallEdgeAt(viewOf(doc), doc, registry, { x: 3000, y: 9000 }, 20)).toBeNull()
  })

  it('finds a wall across the view, in front of the face, by its top only: its sides are its thickness', () => {
    // A wall from the north wall down to the view's line and past it, across the view at x = 3000: the view cuts it.
    const doc = applyOps(room(), [add({ type: 'wall', id: 'cross', a: { x: 3000, y: 0 }, b: { x: 3000, y: 2000 }, thickness: 100, height: 2600 })])
    expect(elevationWallEdgeAt(viewOf(doc), doc, registry, { x: 3000, y: 10000 - 2600 }, 20)).toMatchObject({ edge: 'top', seen: { wall: { id: 'cross' }, across: true } })
    // Its side, 50 from its middle, is not an edge to drag: what is there is the face behind it, which has none there.
    expect(elevationWallEdgeAt(viewOf(doc), doc, registry, { x: 3050, y: 9000 }, 10)).toBeNull()
  })

  it('is the wall a click inside its face picks, and the view outlines it once selected', () => {
    const doc = room()
    expect(elevationWallAt(viewOf(doc), doc, registry, { x: 3000, y: 9000 })?.wall.id).toBe('n')
    expect(elevationWallAt(viewOf(doc), doc, registry, { x: 3000, y: 12000 })).toBeNull()
    expect(shownInElevations(doc, registry, ['n'])).toHaveLength(1)
  })

  it('takes the height its top is dragged to, by tens of millimetres', () => {
    const doc = room()
    const { seen } = elevationWallEdgeAt(viewOf(doc), doc, registry, { x: 3000, y: 7500 }, 20)!
    expect(elevationWallHeight(viewOf(doc), seen, 304)).toBe(2800)
    expect(elevationWallHeight(viewOf(doc), seen, -5000)).toBe(100)
  })

  it('moves the end of the wall along it by a side dragged, the walls joined there with it', () => {
    const doc = room()
    const { seen } = elevationWallEdgeAt(viewOf(doc), doc, registry, { x: 3000, y: 7500 }, 20)!
    // Its right side, the east end, 500 to the left: the corner and the wall joined there come along.
    const ops = elevationWallSideOps(viewOf(doc), doc, seen, 'right', -500)!
    const after = applyOps(doc, ops)
    expect((after.nodes.n as any).b).toEqual({ x: 5500, y: 0 })
    expect((after.nodes.east as any).a).toEqual({ x: 5500, y: 0 })
    expect((after.nodes.east as any).b).toEqual({ x: 6000, y: 4000 })
  })
})
