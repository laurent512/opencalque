import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import electrical from '../../warehouse/extensions/electrical.json'
import { applyOps, createDocument, declarativeExtension, elevationItemIn, massing, nodePrimitives, Registry, viewLayers, type Document, type Modifier, type NodeOf, type Op } from '../src'
import { viewNodes, type ViewSpec } from './view-nodes'

/*
 * Each view shows the layers as the plan does until it is set otherwise there (ARCHITECTURE §10,
 * "Views: one way to work in them", step 2): its Layers modifier names only the layers it shows or
 * hides otherwise, and the view reads it when it chooses what to show.
 */
const registry = new Registry().use(architecture).use(declarativeExtension(electrical))

const add = (doc: Document, ...nodes: Record<string, unknown>[]): Document =>
  applyOps(
    doc,
    nodes.flatMap((node) => (node.type === 'elevation' && 'a' in node ? viewNodes(node as never as ViewSpec) : [node])).map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never })),
  )
const wall = (id: string, a: [number, number], b: [number, number]) => ({ type: 'wall', id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200 })

/** A room, a socket and a base unit on a layer of furniture, an elevation of the north wall and a note in it on the plan's layer. */
function plan(furniture: { visible?: boolean } = {}): Document {
  const layered = applyOps(createDocument('Room'), [{ op: 'add_layer', layer: { id: 'furniture', name: 'Furniture', ...furniture } }])
  const doc = add(
    layered,
    wall('n', [0, 0], [5000, 0]),
    wall('e', [5000, 0], [5000, 4000]),
    wall('w', [0, 4000], [0, 0]),
    { type: 'parametric', id: 's1', kind: 'elec.socket', props: {}, x: 2000, y: 100, z: 300, layer: 'furniture' },
    { type: 'parametric', id: 'u1', kind: 'arch.baseunit', props: {}, x: 3000, y: 100, layer: 'furniture' },
    { type: 'elevation', id: 'v', a: { x: 100, y: 1100 }, b: { x: 4900, y: 1100 }, depth: 1000, x: 7000, y: 12000 },
  )
  return applyOps(doc, [{ op: 'add_node', node: { id: 'note', type: 'line', parent: 'vv', layer: 'layer_1', a: { x: 100, y: -100 }, b: { x: 900, y: -100 } } as never }])
}

const withLayers = (doc: Document, id: string, layers: Record<string, unknown>, enabled?: boolean): Document =>
  applyOps(doc, [{ op: 'update_node', id, patch: { modifiers: [{ type: 'layers', params: { layers }, ...(enabled === undefined ? {} : { enabled }) } satisfies Modifier] } }])

const view = (doc: Document) => doc.nodes.vv as NodeOf<'elevation'>
const raised = (doc: Document, layers?: Record<string, boolean>) => new Set(massing(doc, 'page_1', registry, [], undefined, layers).map((solid) => solid.node))

describe('the layers of a view', () => {
  it('are none set until a Layers modifier, switched on, names some, and only as shown or hidden', () => {
    expect(viewLayers({})).toBeUndefined()
    expect(viewLayers({ modifiers: [{ type: 'layers', params: { layers: {} } }] })).toBeUndefined()
    expect(viewLayers({ modifiers: [{ type: 'layers', params: { layers: { a: true, b: false, c: 'yes' } } }] })).toEqual({ a: true, b: false })
    expect(viewLayers({ modifiers: [{ type: 'layers', enabled: false, params: { layers: { a: true } } }] })).toBeUndefined()
  })

  it('let an elevation show a layer the plan hides, and hide one it shows', () => {
    const hidden = plan({ visible: false })
    expect(elevationItemIn(view(hidden), hidden, registry, 's1')).toBeNull()
    const shown = withLayers(hidden, 'vv', { furniture: true })
    expect(elevationItemIn(view(shown), shown, registry, 's1')).not.toBeNull()
    // Switched off, the view shows the layers as the plan does again.
    const off = withLayers(hidden, 'vv', { furniture: true }, false)
    expect(elevationItemIn(view(off), off, registry, 's1')).toBeNull()

    const plain = plan()
    expect(elevationItemIn(view(plain), plain, registry, 's1')).not.toBeNull()
    const left = withLayers(plain, 'vv', { furniture: false })
    expect(elevationItemIn(view(left), left, registry, 's1')).toBeNull()
  })

  it('hide what the view holds on a layer it hides', () => {
    const doc = plan()
    const drawn = (d: Document) => nodePrimitives(view(d), { doc: d, registry, depth: 0 }).length
    expect(drawn(withLayers(doc, 'vv', { layer_1: false }))).toBeLessThan(drawn(doc))
  })

  it('let a 3D view raise what the plan hides, or leave out what it shows', () => {
    const hidden = plan({ visible: false })
    expect(raised(hidden).has('u1')).toBe(false)
    expect(raised(hidden, { furniture: true }).has('u1')).toBe(true)
    const plain = plan()
    expect(raised(plain).has('u1')).toBe(true)
    expect(raised(plain, { furniture: false }).has('u1')).toBe(false)
    // The walls, on no layer the view sets, are raised as on the plan.
    expect(raised(plain, { furniture: false }).has('n')).toBe(true)
  })
})
