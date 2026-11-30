import { describe, expect, it } from 'vitest'
import { applyOps, createDocument, dimensionChainOps, nodePrimitives, quantities, Registry, tableItems, tagLines, type Document, type Extension, type NodeInput, type NodeOf, type Op, type Primitive } from '../src'

// A stand-in for doors and windows: it cuts a wall over its width, draws the wall's two faces
// across it, and opens to its own +Y unless flipped.
const openings: Extension = {
  id: 'test.openings',
  name: 'Openings',
  version: '1.0.0',
  activate(api) {
    for (const [kind, label, height] of [['test.door', 'Door', 2110], ['test.window', 'Window', 1250]] as const) {
      api.registerParametric({
        kind,
        label,
        params: [
          { key: 'width', label: 'Width', type: 'number', default: 1010 },
          { key: 'height', label: 'Height', type: 'number', default: height },
          { key: 'flip', label: 'Other side', type: 'boolean', default: false },
        ],
        opening: ({ width }) => ({ from: 0, to: width }),
        build: ({ width }, env) => {
          const h = (env.wallThickness ?? 200) / 2
          return [
            { kind: 'path', points: [{ x: 0, y: -h }, { x: width, y: -h }] },
            { kind: 'path', points: [{ x: 0, y: h }, { x: width, y: h }] },
          ]
        },
      })
    }
  },
}
const registry = new Registry().use(openings)
const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as NodeInput })

// A wall of 5 m along X, 300 thick, a door in it from x = 1000 to 2010.
const plan = (door: Record<string, unknown> = {}, dimension: Record<string, unknown> = {}): Document =>
  applyOps(createDocument('Tags'), [
    add({ type: 'wall', id: 'w', a: { x: 0, y: 0 }, b: { x: 5000, y: 0 }, thickness: 300 }),
    add({ type: 'parametric', id: 'door', kind: 'test.door', props: {}, x: 1000, y: 0, ...door }),
    add({ type: 'dimension', id: 'd', a: { x: 1000, y: -150 }, b: { x: 2010, y: -150 }, offset: -500, ...dimension }),
  ])

const texts = (doc: Document, id: string) =>
  nodePrimitives(doc.nodes[id], { doc, registry, depth: 0 }).filter((p): p is Extract<Primitive, { kind: 'text' }> => p.kind === 'text')

describe('the height of a door or a window under its width', () => {
  it('is written on the other side of the line from the width when the dimension asks', () => {
    const doc = plan({}, { openingHeight: true, unit: 'm', decimal: ',' })
    const [width, height] = texts(doc, 'd')
    expect([width.text, height.text]).toEqual(['1,01', '2,11'])
    // The line is 500 above the face (y = -650): the width over it, the height under it.
    expect(width.y).toBeLessThan(-650)
    expect(height.y).toBeGreaterThan(-650)
  })

  it('is not written without the setting, nor where the dimension measures no opening', () => {
    expect(texts(plan(), 'd').map((p) => p.text)).toEqual(['1010'])
    const longer = plan({}, { openingHeight: true, b: { x: 2500, y: -150 } })
    expect(texts(longer, 'd').map((p) => p.text)).toEqual(['1500'])
    // Measured on the other face, from the other side, it is still the door's.
    const below = plan({}, { openingHeight: true, a: { x: 2010, y: 150 }, b: { x: 1000, y: 150 } })
    expect(texts(below, 'd').map((p) => p.text)).toEqual(['1010', '2110'])
  })

  it('comes from a dimension style, and follows the door when its height changes', () => {
    const doc = plan()
    const withStyle = applyOps({ ...doc, dimensionStyles: { din: { id: 'din', name: 'DIN', openingHeight: true } } }, [{ op: 'update_node', id: 'd', patch: { dimensionStyle: 'din' } }])
    expect(texts(withStyle, 'd').map((p) => p.text)).toEqual(['1010', '2110'])
    const taller = applyOps(withStyle, [{ op: 'update_node', id: 'door', patch: { props: { height: 2260 } } }])
    expect(texts(taller, 'd').map((p) => p.text)).toEqual(['1010', '2260'])
  })

  it('goes on the chains made along walls when their look asks', () => {
    const doc = plan()
    const chain = applyOps(doc, dimensionChainOps(doc, [doc.nodes.w as NodeOf<'wall'>], registry, { openingHeight: true }))
    const words = Object.values(chain.nodes)
      .filter((node) => node.type === 'dimension' && node.id !== 'd')
      .flatMap((node) => texts(chain, node.id).map((p) => p.text))
    expect(words).toContain('2110')
  })
})

describe('the tag of a door or a window', () => {
  it('says its mark over its width × height, in metres and the decimal mark of the drawing', () => {
    const doc = plan({ mark: 'T01', tag: true })
    expect(tagLines(doc.nodes.door as NodeOf<'parametric'>, registry, doc.settings)).toEqual(['T01', '1.01 × 2.11'])
    const comma: Document = { ...doc, settings: { decimal: ',' } }
    expect(texts(comma, 'door').map((p) => p.text)).toEqual(['T01', '1,01 × 2,11'])
    expect(tagLines({ ...(doc.nodes.door as NodeOf<'parametric'>), mark: undefined }, registry)).toEqual(['1.01 × 2.11'])
  })

  it('is drawn only when asked, on the side the door does not open to, upright', () => {
    expect(texts(plan({ mark: 'T01' }), 'door')).toEqual([])
    const [mark] = texts(plan({ mark: 'T01', tag: true }), 'door')
    // Past the wall's face on -Y, over the middle of the door.
    expect(mark.y).toBeLessThan(-150)
    expect(mark.x).toBeCloseTo(1505)
    const [flipped] = texts(plan({ mark: 'T01', tag: true, props: { flip: true } }), 'door')
    expect(flipped.y).toBeGreaterThan(150)
    // In a wall up the page, turned, it still reads level.
    const turned = applyOps(createDocument('Turned'), [
      add({ type: 'wall', id: 'w', a: { x: 0, y: 0 }, b: { x: 0, y: 5000 }, thickness: 300 }),
      add({ type: 'parametric', id: 'door', kind: 'test.door', props: {}, x: 0, y: 1000, rotation: 90, mark: 'T02', tag: true }),
    ])
    const words = texts(turned, 'door')
    expect(words.map((p) => p.rotation ?? 0)).toEqual([0, 0])
    // Its -Y is +X once turned a quarter clockwise: the tag stands right of the wall.
    expect(words[0].x).toBeGreaterThan(150)
  })
})

describe('marks in the tables of doors and windows', () => {
  it('make a row of each mark, marked ones first in the order of their numbers', () => {
    const doc = applyOps(plan({ mark: 'T10' }), [
      add({ type: 'parametric', id: 'second', kind: 'test.door', props: {}, x: 2500, y: 0, mark: 'T2' }),
      add({ type: 'parametric', id: 'third', kind: 'test.door', props: {}, x: 3600, y: 0, mark: 'T2' }),
      add({ type: 'parametric', id: 'plain', kind: 'test.door', props: { width: 800 }, x: 4100, y: 0 }),
    ])
    const rows = quantities(doc, 'page_1', registry).openings
    expect(rows.map((row) => [row.mark, row.width, row.count])).toEqual([
      ['T2', 1.01, 2],
      ['T10', 1.01, 1],
      [undefined, 0.8, 1],
    ])
    const table = { id: 't', type: 'table', parent: 'page_1', order: 'a0', x: 0, y: 0, schedule: 'openings' } as NodeOf<'table'>
    // A row of no mark keeps its key from before marks.
    expect(tableItems(table, doc, registry).map((item) => item.key)).toEqual(['test.door 1.01 2.11 mark:T2', 'test.door 1.01 2.11 mark:T10', 'test.door 0.8 2.11'])
  })
})
