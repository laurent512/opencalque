import { describe, expect, it } from 'vitest'
import { standardRegistry } from '../../warehouse/src'
import { applyEdit, applyOps, checkDrawing, elevationWall, lineOf, createDocument, nodePrimitives, primitiveBounds, runDrawingTool, tableContent, TRADES, tradeNamed, tradeOfKind, tradeSheetOps, unionBounds, type Bounds, type Document, type DrawingHost, type NodeOf, type Op } from '../src'

/* The sheet each trade hands its craftsman (spec of the experts, §9): a page, a sheet, the plan seen through its layers, its tables. */
const registry = standardRegistry()
const PAGE = 'page_1'

const wall = (id: string, a: [number, number], b: [number, number], thickness = 200): Op => ({ op: 'add_node', node: { type: 'wall', id, parent: PAGE, layer: 'layer_1', a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness } }) as Op
const room = (id: string, name: string, x: number, y: number): Op => ({ op: 'add_node', node: { type: 'room', id, parent: PAGE, layer: 'layer_1', name, x, y } }) as Op
const object = (id: string, kind: string, x: number, y: number, rotation = 0): Op => ({ op: 'add_node', node: { type: 'parametric', id, parent: PAGE, layer: 'layer_1', kind, props: {}, x, y, ...(rotation ? { rotation } : {}) } }) as Op

/** Two rooms of 5 × 4 m side by side, everything on one layer: sockets and switches, a light, a bench, kitchen units. */
function flat(): Document {
  return applyEdit(
    createDocument('Flat'),
    [
      wall('top', [0, 0], [10000, 0]),
      wall('right', [10000, 0], [10000, 4000]),
      wall('bottom', [10000, 4000], [0, 4000]),
      wall('left', [0, 4000], [0, 0]),
      wall('mid', [5000, 0], [5000, 4000], 100),
      room('living', 'Living room', 2500, 2000),
      room('kitchen', 'Kitchen', 7500, 2000),
      object('door', 'arch.door', 2000, 4000, 180),
      object('s1', 'elec.socket', 1000, 100),
      object('s2', 'elec.socket', 3000, 100),
      object('s3', 'elec.socket', 7000, 100),
      object('sw', 'elec.switch', 4800, 3800, 180),
      object('light', 'elec.light', 2500, 2000),
      object('bench', 'arch.banquette', 2500, 3200),
      object('unit1', 'arch.baseunit', 6500, 100),
      object('unit2', 'arch.baseunit', 7100, 100),
    ],
    registry,
  ).doc
}

/** A host over a drawing, as the CLI's is. */
function host(start: Document, words?: DrawingHost['sheetWords']): DrawingHost & { now: () => Document } {
  let doc = start
  return { registry, doc: () => doc, now: () => doc, scope: () => PAGE, apply: (ops) => void (doc = applyEdit(doc, ops, registry).doc), sheetWords: words }
}

/** The box each thing on the sheet's page is drawn in. */
function boxes(doc: Document, page: string): { id: string; type: string; box: Bounds }[] {
  return Object.values(doc.nodes)
    .filter((node) => node.parent === page && node.type !== 'paper')
    .map((node) => ({ id: node.id, type: node.type, box: nodePrimitives(node, { doc, registry, depth: 0 }).filter((p) => !p.screen).map(primitiveBounds).reduce<Bounds | null>((all, b) => unionBounds(all, b), null)! }))
}

const overlap = (a: Bounds, b: Bounds) => a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY

describe('the trades', () => {
  it('know whose each kind is, and are asked for by their names in English or French', () => {
    expect(tradeOfKind('elec.socket')).toBe('electrician')
    expect(tradeOfKind('elec.pendant')).toBe('lighting')
    expect(tradeOfKind('furn.bed.single')).toBe('interior')
    expect(tradeOfKind('arch.wall')).toBeNull()
    expect(tradeNamed('electrical')?.id).toBe('electrician')
    expect(tradeNamed('Électricité')?.id).toBe('electrician')
    expect(tradeNamed('chauffage')?.id).toBe('heating')
    expect(tradeNamed('nothing')).toBeUndefined()
    // No kind is two trades'.
    const kinds = TRADES.flatMap((t) => t.kinds)
    expect(new Set(kinds).size).toBe(kinds.length)
  })
})

describe('the sheet of a trade', () => {
  it('makes a page with one sheet, the plan seen with the trade, its legend and its quantities by room, nothing over anything else', () => {
    const doc = flat()
    const sheet = tradeSheetOps(doc, registry, { trade: 'electrical' })
    const after = applyEdit(doc, sheet.ops, registry).doc
    expect(after.nodes[sheet.page]).toMatchObject({ type: 'page', name: 'Electrical' })
    expect(sheet.papers).toHaveLength(1)
    const paper = after.nodes[sheet.papers[0]] as NodeOf<'paper'>
    expect(paper).toMatchObject({ name: 'Electrical — layout', scale: 50, width: 420 * 50, height: 297 * 50 })
    expect(paper.titleBlock).toBeDefined()
    expect(sheet.objects).toBe(4)

    // Everything on the sheet, within its border and over nothing else, the title block's corner kept free.
    const drawn = boxes(after, sheet.page)
    const inner = { minX: paper.x + 10 * 50, minY: paper.y + 10 * 50, maxX: paper.x + paper.width - 10 * 50, maxY: paper.y + paper.height - 10 * 50 }
    const block = { minX: inner.maxX - 100 * 50, minY: inner.maxY - 42 * 50, maxX: inner.maxX, maxY: inner.maxY }
    for (const { id, box } of drawn) {
      expect(box.minX, id).toBeGreaterThanOrEqual(inner.minX)
      expect(box.maxX, id).toBeLessThanOrEqual(inner.maxX)
      expect(box.minY, id).toBeGreaterThanOrEqual(inner.minY)
      expect(box.maxY, id).toBeLessThanOrEqual(inner.maxY)
      expect(overlap(box, block), id).toBe(false)
    }
    for (const [i, a] of drawn.entries()) for (const b of drawn.slice(i + 1)) expect(overlap(a.box, b.box), `${a.id} over ${b.id}`).toBe(false)

    // The legend lists the sockets and the switch, not the bench; the quantities split them by room.
    const tables = sheet.tables.map((id) => tableContent(after.nodes[id] as NodeOf<'table'>, after, registry))
    expect(tables.map((t) => t.title)).toEqual(['Legend', 'Quantities by room', 'What controls what'])
    const legend = tables[0].rows.map((row) => row.join(' '))
    expect(legend.some((row) => /Socket/.test(row))).toBe(true)
    expect(legend.some((row) => /Bench|Banquette/i.test(row))).toBe(false)
    expect(tables[1].headings).toEqual(['Name', 'Kitchen', 'Living room', 'Total'])
    expect(tables[1].rows.find((row) => /Socket/.test(row[0]))).toEqual([expect.stringMatching(/Socket/), '1', '2', '3'])

    // The mounting heights, and the line at the foot.
    const texts = Object.values(after.nodes).filter((n): n is NodeOf<'text'> => n.type === 'text' && n.parent === sheet.page).map((n) => n.text)
    expect(texts.some((t) => t.startsWith('Mounting heights and remarks\n') && /Socket: 0.30 m/.test(t) && /Switch: 1.10 m/.test(t))).toBe(true)
    expect(texts).toContain('Indicative plan made with OpenCalque, to be checked by the installer.')
    // The sheet leaves the plan as right as it was.
    expect(checkDrawing(after, registry)).toEqual(checkDrawing(doc, registry))
  })

  it('puts the objects on their trades\' layers first, so that its plan shows the sockets and the kitchen, not the bench', () => {
    const doc = flat()
    const sheet = tradeSheetOps(doc, registry, { trade: 'electrician' })
    const after = applyEdit(doc, sheet.ops, registry).doc
    const layerNamed = (name: string) => Object.values(after.layers).find((l) => l.name === name)!.id
    expect(after.nodes.s1.layer).toBe(layerNamed('Electrical'))
    expect(after.nodes.bench.layer).toBe(layerNamed('Furniture'))
    // The kitchen units it shows, and the light, stay where they were; so do the walls.
    expect(after.nodes.unit1.layer).toBe('layer_1')
    expect(after.nodes.light.layer).toBe('layer_1')
    expect(after.nodes.top.layer).toBe('layer_1')
    expect(sheet.tidied).toEqual([
      { layer: 'Electrical', count: 4 },
      { layer: 'Furniture', count: 1 },
    ])
    expect(sheet.shared).toEqual([])
    const view = after.nodes[sheet.views[0]] as NodeOf<'planview'>
    expect(view.page).toBe(PAGE)
    expect(view.modifiers?.[0]).toEqual({ type: 'layers', params: { layers: { layer_1: true, [layerNamed('Electrical')]: true, [layerNamed('Furniture')]: false } } })
  })

  it('left as they are, says which layers it shows that hold what it should not', () => {
    const sheet = tradeSheetOps(flat(), registry, { trade: 'electrician', tidy: false })
    expect(sheet.tidied).toEqual([])
    expect(sheet.shared).toEqual(['Layer 1'])
  })

  it('fades the furniture on the plan of the lights, and names its layers in the words given', () => {
    const doc = flat()
    const sheet = tradeSheetOps(doc, registry, { trade: 'lighting', words: { layers: { lighting: 'Éclairage', interior: 'Mobilier' }, page: 'Éclairage', legend: 'Légende' } })
    const after = applyEdit(doc, sheet.ops, registry).doc
    const layerNamed = (name: string) => Object.values(after.layers).find((l) => l.name === name)!.id
    const view = after.nodes[sheet.views[0]] as NodeOf<'planview'>
    expect((view.modifiers?.[0].params as { layers: Record<string, unknown> }).layers[layerNamed('Mobilier')]).toBe('faded')
    expect(after.nodes[sheet.page].name).toBe('Éclairage')
    expect((after.nodes[sheet.tables[0]] as NodeOf<'table'>).title).toBe('Légende')
  })

  it('draws the kitchen larger, framed on its room, with an elevation of the wall its units stand against', () => {
    const doc = flat()
    const sheet = tradeSheetOps(doc, registry, { trade: 'kitchen' })
    const after = applyEdit(doc, sheet.ops, registry).doc
    expect(sheet.views).toHaveLength(2)
    const view = after.nodes[sheet.views[0]] as NodeOf<'planview'>
    // The kitchen, from the middle wall to the right one, with room round it.
    expect(view.area.x).toBeLessThan(5050)
    expect(view.area.x + view.area.width).toBeGreaterThan(9900)
    expect(view.area.width).toBeLessThan(6500)
    const elevation = after.nodes[sheet.views[1]] as NodeOf<'elevation'>
    expect(elevation.type).toBe('elevation')
    expect(elevationWall(after, lineOf(after, elevation))).toMatchObject({ wall: { id: 'top' }, face: 'right' })
    expect(Object.values(after.nodes).some((n) => n.type === 'autodimensions' && n.parent === elevation.id)).toBe(true)
    // Both on the sheet, over nothing else.
    const drawn = boxes(after, sheet.page)
    for (const [i, a] of drawn.entries()) for (const b of drawn.slice(i + 1)) expect(overlap(a.box, b.box), `${a.id} over ${b.id}`).toBe(false)
    expect(sheet.overflows).toBe(false)
  })

  it('gives each level a view, side by side on one sheet when they fit', () => {
    const base = createDocument('House')
    const levelled = applyOps(base, [
      { op: 'add_node', node: { type: 'level', id: 'ground', parent: PAGE, name: 'Ground floor', height: 2700 } as never },
      { op: 'add_node', node: { type: 'level', id: 'upper', parent: PAGE, name: 'Upper floor', height: 2700 } as never },
    ])
    const at = (level: string, op: Op): Op => ({ ...op, node: { ...(op as { node: object }).node, parent: level, id: `${level}_${(op as { node: { id: string } }).node.id}` } }) as Op
    const doc = applyEdit(
      levelled,
      ['ground', 'upper'].flatMap((level) => [wall('a', [0, 0], [6000, 0]), wall('b', [6000, 0], [6000, 5000]), wall('c', [6000, 5000], [0, 5000]), wall('d', [0, 5000], [0, 0]), room('r', 'Room', 3000, 2500), object('s', 'elec.socket', 1000, 100)].map((op) => at(level, op))),
      registry,
    ).doc
    const sheet = tradeSheetOps(doc, registry, { trade: 'electrician' })
    expect(sheet.papers).toHaveLength(1)
    expect(sheet.views).toHaveLength(2)
    const after = applyEdit(doc, sheet.ops, registry).doc
    expect(sheet.views.map((id) => (after.nodes[id] as NodeOf<'planview'>).page)).toEqual(['ground', 'upper'])
    // The quantities count the rooms of both levels.
    const byRoom = tableContent(after.nodes[sheet.tables[1]] as NodeOf<'table'>, after, registry)
    expect(byRoom.rows.find((row) => /Socket/.test(row[0]))?.at(-1)).toBe('2')
  })

  it('refuses a trade it does not know, and a page that is not there, saying which', () => {
    expect(() => tradeSheetOps(flat(), registry, { trade: 'astronaut' })).toThrow(/no trade called "astronaut".*electrician/)
    expect(() => tradeSheetOps(flat(), registry, { trade: 'heating', page: 'nowhere' })).toThrow(/no page/)
  })
})

describe('make_trade_sheet, the tool every agent has', () => {
  it('makes the sheet in one edit, in the words the host gives, and says what it moved', async () => {
    const h = host(flat(), () => ({ legend: 'Légende', mention: 'Plan indicatif établi avec OpenCalque, à valider par l’installateur.' }))
    const out = await runDrawingTool('make_trade_sheet', { trade: 'electrician', title: 'Électricité — implantation' }, h)
    expect(out.isError).toBeUndefined()
    const result = JSON.parse(out.content)
    expect(result.tidied).toEqual([
      { layer: 'Electrical', count: 4 },
      { layer: 'Furniture', count: 1 },
    ])
    const doc = h.now()
    expect((doc.nodes[result.papers[0]] as NodeOf<'paper'>).name).toBe('Électricité — implantation')
    expect((doc.nodes[result.tables[0]] as NodeOf<'table'>).title).toBe('Légende')
    expect(Object.values(doc.nodes).some((n) => n.type === 'text' && n.text.startsWith('Plan indicatif'))).toBe(true)
  })

  it('says what is wrong and changes nothing for a trade it does not know', async () => {
    const h = host(flat())
    const before = h.now()
    const out = await runDrawingTool('make_trade_sheet', { trade: 'astronaut' }, h)
    expect(out.isError).toBe(true)
    expect(h.now()).toBe(before)
  })
})
