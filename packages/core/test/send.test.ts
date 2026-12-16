import { describe, expect, it } from 'vitest'
import electrical from '../../warehouse/extensions/electrical.json'
import { applyOps, createDocument, declarativeExtension, isOrderKey, Registry, sendToPlanOps, tagOps, type Document, type Extension, type NodeOf, type Op } from '../src'

/*
 * Send to page, moving (`sendToPlanOps`): what is selected goes to another page as itself, its ids
 * kept, taking along what is of it, and a view keeps looking at the plan it looked at.
 */
const doors: Extension = {
  id: 'test.doors',
  name: 'Doors',
  version: '1.0.0',
  activate(api) {
    api.registerParametric({ kind: 'test.door', label: 'Door', params: [{ key: 'width', label: 'Width', type: 'number', default: 1010 }], opening: ({ width }) => ({ from: 0, to: width }), build: ({ width }) => [{ kind: 'path', points: [{ x: 0, y: 0 }, { x: width, y: 0 }] }] })
  },
}
const registry = new Registry().use(declarativeExtension(electrical)).use(doors)

const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', layer: 'layer_1', ...node } as never })
const wall = (id: string, a: [number, number], b: [number, number]) => add({ type: 'wall', id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200 })

/** A room on Page 1, a switch and two lights linked to it, an elevation and a viewpoint of the room; and an empty Sheet. */
function plan(): Document {
  return applyOps(createDocument('Send'), [
    { op: 'add_node', node: { type: 'page', id: 'sheet', name: 'Sheet' } as never },
    wall('n', [0, 0], [4000, 0]),
    wall('e', [4000, 0], [4000, 3000]),
    wall('s', [4000, 3000], [0, 3000]),
    wall('w', [0, 3000], [0, 0]),
    add({ type: 'parametric', id: 'switch', kind: 'elec.switch', props: {}, x: 100, y: 100 }),
    add({ type: 'parametric', id: 'light', kind: 'elec.light', props: {}, x: 2000, y: 1500 }),
    add({ type: 'parametric', id: 'lamp', kind: 'elec.light', props: {}, x: 3000, y: 1500 }),
    add({ type: 'link', id: 'l1', from: 'switch', to: 'light' }),
    add({ type: 'link', id: 'l2', from: 'switch', to: 'lamp' }),
    add({ type: 'elevation', id: 'ev', a: { x: 0, y: 1000 }, b: { x: 4000, y: 1000 }, depth: 1500, x: 0, y: 6000 }),
    add({ type: 'camera', id: 'cam', a: { x: 2000, y: 2500 }, b: { x: 2000, y: 1000 }, frame: { x: 6000, y: 0, width: 4000, height: 2250 } }),
  ])
}

const node = <T extends NodeOf<'camera'> | NodeOf<'elevation'> | NodeOf<'parametric'>>(doc: Document, id: string) => doc.nodes[id] as T

describe('sending to another page, moving', () => {
  it('moves the same objects there, on top, with the links between them; a link left with one end is removed', () => {
    const before = applyOps(plan(), [add({ type: 'rect', id: 'r', parent: 'sheet', x: 0, y: 0, width: 100, height: 100 })])
    const sent = sendToPlanOps(before, ['switch', 'light'], 'sheet')
    expect(sent.ids.sort()).toEqual(['l1', 'light', 'switch'])
    for (const id of ['switch', 'light', 'l1']) expect(sent.doc.nodes[id].parent).toBe('sheet')
    expect(sent.doc.nodes.l2).toBeUndefined()
    expect(sent.doc.nodes.lamp.parent).toBe('page_1')
    // At the same place, above what the sheet had.
    expect(node<NodeOf<'parametric'>>(sent.doc, 'switch')).toMatchObject({ x: 100, y: 100 })
    for (const id of ['switch', 'light', 'l1']) {
      expect(isOrderKey(sent.doc.nodes[id].order)).toBe(true)
      expect(sent.doc.nodes[id].order > sent.doc.nodes.r.order).toBe(true)
    }
  })

  it('keeps a link picked without one of its ends where it is', () => {
    const sent = sendToPlanOps(plan(), ['switch', 'l2'], 'sheet')
    expect(sent.doc.nodes.l2).toBeUndefined()
    expect(sent.doc.nodes.switch.parent).toBe('sheet')
    expect(sendToPlanOps(plan(), ['l1'], 'sheet').ops).toEqual([])
  })

  it('takes a door with its tag; a tag alone stays beside its door', () => {
    const doc = applyOps(plan(), [add({ type: 'parametric', id: 'door', kind: 'test.door', props: {}, x: 1000, y: 0, name: 'T01' })])
    const made = tagOps(doc, ['door'], registry, { name: 'Tag', layer: 'layer_1' })
    const tagged = applyOps(doc, made.ops)
    const sent = sendToPlanOps(tagged, ['door'], 'sheet')
    expect(sent.doc.nodes[made.tags[0]].parent).toBe('sheet')
    expect(sendToPlanOps(tagged, [made.tags[0]], 'sheet').ops).toEqual([])
  })

  it('leaves a view alone looking at the plan it looked at, and one moved with its walls looking at them', () => {
    const alone = sendToPlanOps(plan(), ['cam'], 'sheet')
    expect(node<NodeOf<'camera'>>(alone.doc, 'cam')).toMatchObject({ parent: 'sheet', page: 'page_1', a: { x: 2000, y: 2500 } })
    // Sent back to the plan it looks at: it says no other.
    expect(node<NodeOf<'camera'>>(sendToPlanOps(alone.doc, ['cam'], 'page_1').doc, 'cam').page).toBeUndefined()
    const withWalls = sendToPlanOps(plan(), ['n', 'e', 's', 'w', 'ev'], 'sheet')
    expect(node<NodeOf<'elevation'>>(withWalls.doc, 'ev')).toMatchObject({ parent: 'sheet' })
    expect(node<NodeOf<'elevation'>>(withWalls.doc, 'ev').page).toBeUndefined()
  })

  it('goes onto a level, and refuses what is neither a page nor a level', () => {
    const doc = applyOps(plan(), [{ op: 'add_node', node: { type: 'level', id: 'ground', parent: 'sheet', name: 'Ground floor', height: 2800 } as never }])
    expect(sendToPlanOps(doc, ['lamp'], 'ground').doc.nodes.lamp.parent).toBe('ground')
    expect(() => sendToPlanOps(doc, ['lamp'], 'light')).toThrow(/not a page or a level/)
  })
})
