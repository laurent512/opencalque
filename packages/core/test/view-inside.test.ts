import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import electrical from '../../warehouse/extensions/electrical.json'
import { applyOps, createDocument, declarativeExtension, elevationItemAt, elevationItemIn, elevationMovePatch, Registry, shownInElevations, viewBackdrop, viewInside, viewPlacement, type Document, type NodeOf, type Op } from '../src'
import { viewNodes, type ViewSpec } from './view-nodes'

/*
 * A view gone into is worked in in its own coordinates (ARCHITECTURE §10, "Views: one way to work
 * in them"): `viewInside` is the view as drawn there, and must pick, place and move what it shows
 * exactly as the view does where it is drawn on its page, wherever that is and however large.
 */
const registry = new Registry().use(architecture).use(declarativeExtension(electrical))

const add = (doc: Document, ...nodes: Record<string, unknown>[]): Document =>
  applyOps(
    doc,
    nodes.flatMap((node) => (node.type === 'elevation' && 'a' in node ? viewNodes(node as never as ViewSpec) : [node])).map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never })),
  )
const wall = (id: string, a: [number, number], b: [number, number]) => ({ type: 'wall', id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200 })
const socket = (id: string, x: number, z: number) => ({ type: 'parametric', id, kind: 'elec.socket', props: {}, x, y: 100, z })

/** The north wall's inside face, a socket on it, and its elevation drawn far from the plan, twice as large. */
function plan(): { doc: Document; view: NodeOf<'elevation'> } {
  const doc = add(
    createDocument('Room'),
    wall('n', [0, 0], [5000, 0]),
    wall('e', [5000, 0], [5000, 4000]),
    wall('w', [0, 4000], [0, 0]),
    socket('s1', 2000, 300),
    { type: 'elevation', id: 'v', a: { x: 100, y: 1100 }, b: { x: 4900, y: 1100 }, depth: 1000, x: 7000, y: 12000 },
  )
  const scaled = applyOps(doc, [{ op: 'update_node', id: 'vv', patch: { scale: 2 } }])
  return { doc: scaled, view: scaled.nodes.vv as NodeOf<'elevation'> }
}

describe('a view as drawn inside it', () => {
  it('is the view at its origin and as large as the plan, the same object for the same node', () => {
    const { view } = plan()
    const inside = viewInside(view)
    expect(viewPlacement(inside)).toEqual({ x: 0, y: 0, scale: 1 })
    expect([inside.a, inside.b, inside.depth]).toEqual([view.a, view.b, view.depth])
    expect(viewInside(view)).toBe(inside)
  })

  it('shows what the view shows where the view draws it, brought into its coordinates', () => {
    const { doc, view } = plan()
    const { x, y, scale } = viewPlacement(view)
    const page = elevationItemIn(view, doc, registry, 's1')!
    const inner = elevationItemIn(viewInside(view), doc, registry, 's1')!
    expect(inner.box.minX).toBeCloseTo((page.box.minX - x) / scale)
    expect(inner.box.maxY).toBeCloseTo((page.box.maxY - y) / scale)
    // Where the canvas draws the plan inside the view: the same place.
    const backdrop = viewBackdrop(view, doc, registry).bounds!
    expect(inner.box.minX).toBeGreaterThanOrEqual(backdrop.minX)
    expect(inner.box.maxX).toBeLessThanOrEqual(backdrop.maxX)
    const middle = { x: (inner.box.minX + inner.box.maxX) / 2, y: (inner.box.minY + inner.box.maxY) / 2 }
    expect(elevationItemAt(viewInside(view), doc, registry, middle, 1)?.node.id).toBe('s1')
    expect(shownInElevations(doc, registry, ['s1'], [viewInside(view)]).map(({ box }) => box)).toEqual([inner.box])
  })

  it('moves what it shows by as much of the plan as the pointer moved inside it, whatever the scale of the view', () => {
    const { doc, view } = plan()
    // 500 mm along inside the view, which is drawn twice as large on its page: 1000 there.
    const inside = elevationMovePatch(viewInside(view), doc, registry, doc.nodes.s1 as NodeOf<'parametric'>, 500, 200)
    const onPage = elevationMovePatch(view, doc, registry, doc.nodes.s1 as NodeOf<'parametric'>, 1000, 400)
    expect(inside).toEqual(onPage)
    expect(inside).toMatchObject({ x: 2500, z: 500 })
  })
})
