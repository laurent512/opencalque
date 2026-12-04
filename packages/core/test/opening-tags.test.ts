import { describe, expect, it } from 'vitest'
import { applyEdit, applyOps, dimensionLabel, dinLength, pdfFontCharacters, toDXF, FORMAT_VERSION, inverseTransform, primitiveBounds, unionBounds, buildScene, clonesOps, copyNodes, createDocument, dimensionChainOps, nodePrimitives, pasteNodes, quantities, readDocument, Registry, removeOps, serializeDocument, tableItems, tagOps, tagsOf, tagValues, turnedBox, type Document, type Extension, type NodeInput, type NodeOf, type Op, type Primitive } from '../src'

// A stand-in for doors and windows: it cuts a wall over its width, draws the wall's two faces
// across it, and opens to its own +Y unless flipped.
const openings: Extension = {
  id: 'test.openings',
  name: 'Openings',
  version: '1.0.0',
  translations: { fr: { Door: 'Porte' } },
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

describe('dimensions written as DIN 1356-1 has them', () => {
  it('in metres from 1 m and centimetres below, the millimetres raised', () => {
    expect([2015, 1000, 1010, 2110, 365, 240, 115, 5, 0, 12_345].map((mm) => dinLength(mm))).toEqual(['2,01⁵', '1,00', '1,01', '2,11', '36⁵', '24', '11⁵', '0⁵', '0', '12,34⁵'])
    // To the nearest millimetre, with the decimal mark asked.
    expect(dinLength(2014.6, '.')).toBe('2.01⁵')
    expect(dinLength(-365)).toBe('-36⁵')
  })

  it('with the decimal mark of the dimension, else of the drawing, else a comma, and no unit nor decimals of their own', () => {
    expect(dimensionLabel({ unit: 'din' }, 2015)).toBe('2,01⁵')
    expect(dimensionLabel({ unit: 'din' }, 2015, { decimal: '.' })).toBe('2.01⁵')
    expect(dimensionLabel({ unit: 'din', decimal: ',', decimals: 3, showUnit: true }, 2015, { decimal: '.' })).toBe('2,01⁵')
  })

  it('across a door, its width over its height, as German plans have it, from a dimension style', () => {
    const doc = plan({ props: { width: 885, height: 2135 } }, { b: { x: 1885, y: -150 } })
    const styled = applyOps({ ...doc, dimensionStyles: { din: { id: 'din', name: 'DIN 1356', unit: 'din', openingHeight: true } } }, [{ op: 'update_node', id: 'd', patch: { dimensionStyle: 'din' } }])
    expect(texts(styled, 'd').map((p) => p.text)).toEqual(['88⁵', '2,13⁵'])
  })

  it('is saved in version 13 of the format, which older versions refuse, only when a dimension or a style is in DIN', () => {
    const version = (doc: Document) => JSON.parse(serializeDocument(doc)).version
    expect(FORMAT_VERSION).toBeGreaterThanOrEqual(13)
    expect(version(plan({}, { unit: 'din' }))).toBe(13)
    expect(version({ ...plan(), dimensionStyles: { din: { id: 'din', name: 'DIN', unit: 'din' } } })).toBe(13)
    expect(version(plan({}, { unit: 'm' }))).toBeLessThan(13)
    // Read back as it was.
    expect(readDocument(JSON.parse(serializeDocument(plan({}, { unit: 'din' })))).doc.nodes.d).toMatchObject({ unit: 'din' })
  })

  it('prints the raised millimetres in a PDF from the font that has them, and writes them in a DXF', () => {
    const doc = applyOps(plan({}, { unit: 'din', b: { x: 2015, y: -150 } }), [add({ type: 'paper', id: 'sheet', x: -1000, y: -3000, width: 8000, height: 6000, scale: 50 })])
    // The standard fonts of a PDF have no ⁵: Noto Sans, which the app ships, is taken for it.
    expect(pdfFontCharacters(doc, registry)).toEqual(['⁵'])
    expect(toDXF(doc, 'page_1', registry)).toContain('1,01\\U+2075')
  })
})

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
  /** The plan with a tag of the door, put where tags go. */
  const tagged = (door: Record<string, unknown> = {}): { doc: Document; tag: string } => {
    const doc = plan({ name: 'T01', ...door })
    const made = tagOps(doc, ['door'], registry, { name: 'Tag', layer: 'layer_1' })
    return { doc: applyOps(doc, made.ops), tag: made.tags[0] }
  }

  it('writes its mark over its width × height, in metres and the decimal mark of the drawing', () => {
    const { doc, tag } = tagged()
    expect(tagValues(doc, doc.nodes.door, registry)).toMatchObject({ name: 'T01', width: '1.01', height: '2.11' })
    expect(texts(doc, tag).map((p) => p.text)).toEqual(['T01', '1.01 × 2.11'])
    const comma: Document = { ...doc, settings: { decimal: ',' } }
    expect(texts(comma, tag).map((p) => p.text)).toEqual(['T01', '1,01 × 2,11'])
    // Its component placed as a plain placement says what a tag would write.
    expect(texts(applyOps(doc, [{ op: 'update_node', id: tag, patch: { of: null } }]), tag).map((p) => p.text)).toEqual(['{name}', '{width} × {height}'])
  })

  it('names a door of no name by its kind, in the language it was made in, and reads {mark} as its name', () => {
    const doc = plan()
    const made = tagOps(doc, ['door'], registry, { name: 'Tag', language: 'fr' })
    const tagged = applyOps(doc, made.ops)
    expect(texts(tagged, made.tags[0]).map((p) => p.text)).toEqual(['Porte', '1.01 × 2.11'])
    expect(texts(applyOps(tagged, [{ op: 'update_node', id: made.tags[0], patch: { language: null } }]), made.tags[0])[0].text).toBe('Door')
    // A component of before, which wrote {mark}.
    const component = (tagged.nodes[made.tags[0]] as NodeOf<'instance'>).component
    const older = applyOps(tagged, [{ op: 'update_node', id: `${component}_mark`, patch: { text: '{mark}' } }, { op: 'update_node', id: 'door', patch: { name: 'T07' } }])
    expect(texts(older, made.tags[0])[0].text).toBe('T07')
  })

  it('points at its door with an arrow when asked, from the edge of its box to the middle of the opening', () => {
    const { doc, tag } = tagged()
    const plain = nodePrimitives(doc.nodes[tag], { doc, registry, depth: 0 })
    const pointing = applyOps(doc, [{ op: 'update_node', id: tag, patch: { leader: true } }])
    const prims = nodePrimitives(pointing.nodes[tag], { doc: pointing, registry, depth: 0 })
    expect(prims.length).toBe(plain.length + 2)
    const head = prims[prims.length - 1]
    expect(head.kind === 'path' && head.closed && head.points[0]).toMatchObject({ x: 1505, y: 0 })
    // Drawn aside: the tag's box, and the turned box a pointer outlines, are the tag's own.
    expect(prims.slice(-2).every((p) => p.aside)).toBe(true)
    const item = (d: Document) => buildScene(d, 'page_1', registry).find((it) => it.id === tag)!
    expect(item(pointing).bounds).toEqual(item(doc).bounds)
    const turned = applyOps(pointing, [{ op: 'update_node', id: tag, patch: { rotation: 10 } }])
    expect(turnedBox(turned, turned.nodes[tag], registry)!.height).toBeCloseTo(480, 0)
  })

  it('takes the path, the end and the size of a genuine arrow', () => {
    const { doc, tag } = tagged()
    const arrow = (patch: Record<string, unknown>) => {
      const d = applyOps(doc, [{ op: 'update_node', id: tag, patch: { leader: true, x: -1000, y: -2000, ...patch } }])
      return nodePrimitives(d.nodes[tag], { doc: d, registry, depth: 0 }).filter((p) => p.aside)
    }
    const line = (prims: Primitive[]) => prims[0] as Extract<Primitive, { kind: 'path' }>
    expect(line(arrow({})).points).toHaveLength(2)
    expect(line(arrow({ leaderPath: 'curve' })).points.length).toBeGreaterThan(2)
    // Level from the side of the tag facing the door, then square down to it.
    const elbow = line(arrow({ leaderPath: 'elbow', leaderEnd: 'dot' })).points
    expect(elbow).toHaveLength(3)
    expect(elbow[1]).toMatchObject({ x: 1505, y: elbow[0].y })
    expect(arrow({ leaderEnd: 'dot' })[1].kind).toBe('ellipse')
    expect(arrow({ leaderEnd: 'none' })).toHaveLength(1)
    const big = arrow({ leaderSize: 400 })[1] as Extract<Primitive, { kind: 'path' }>
    expect(Math.hypot(big.points[0].x - big.points[1].x, big.points[0].y - big.points[1].y)).toBeGreaterThan(400)
  })

  it('starts its arrow on the edge of its turned box, not of the larger upright one around it', () => {
    const { doc, tag } = tagged()
    const placed = (rotation: number) => applyOps(doc, [{ op: 'update_node', id: tag, patch: { leader: true, x: -1000, y: -2000, rotation } }])
    const start = (d: Document) => (nodePrimitives(d.nodes[tag], { doc: d, registry, depth: 0 }).find((p) => p.aside) as Extract<Primitive, { kind: 'path' }>).points[0]
    // The box of the tag in its own terms, read from it upright.
    const upright = placed(0)
    const box = nodePrimitives(upright.nodes[tag], { doc: upright, registry, depth: 0 })
      .filter((p) => !p.aside)
      .map(primitiveBounds)
      .reduce((all, one) => (one ? unionBounds(all!, one) : all))!
    const [halfX, halfY] = [(box.maxX - box.minX) / 2, (box.maxY - box.minY) / 2]
    const middle = { x: (box.minX + box.maxX) / 2 + 1000, y: (box.minY + box.maxY) / 2 + 2000 }
    for (const rotation of [0, 20, -35]) {
      const d = placed(rotation)
      const local = inverseTransform(start(d), d.nodes[tag] as NodeOf<'instance'>)
      // On a side of the box: as far out as it goes along one axis, within it along the other.
      const out = Math.max(Math.abs(local.x - middle.x) / halfX, Math.abs(local.y - middle.y) / halfY)
      expect(out).toBeCloseTo(1, 3)
    }
  })

  it('writes its sizes in its own unit and decimals', () => {
    const { doc, tag } = tagged()
    const said = (patch: Record<string, unknown>) => texts(applyOps(doc, [{ op: 'update_node', id: tag, patch }]), tag)[1].text
    expect(said({ unit: 'cm' })).toBe('101.0 × 211.0')
    expect(said({ unit: 'cm', decimals: 0 })).toBe('101 × 211')
    expect(said({ unit: 'mm' })).toBe('1010 × 2110')
    expect(said({ unit: 'ft-in' })).toMatch(/'/)
    // Its unit after each size when it asks, as a dimension's.
    expect(said({ showUnit: true })).toBe('1.01 m × 2.11 m')
    expect(said({ unit: 'cm', decimals: 0, showUnit: true })).toBe('101 cm × 211 cm')
  })

  it('goes past the wall on the side the door does not open to, upright, and one component serves every tag', () => {
    const { doc, tag } = tagged()
    const at = doc.nodes[tag] as NodeOf<'instance'>
    expect(at.x).toBeCloseTo(1505)
    expect(at.y).toBeLessThan(-150 - 240)
    expect(at.rotation ?? 0).toBe(0)
    const flipped = tagged({ props: { flip: true } })
    expect((flipped.doc.nodes[flipped.tag] as NodeOf<'instance'>).y).toBeGreaterThan(150 + 240)
    const second = applyOps(doc, [add({ type: 'parametric', id: 'other', kind: 'test.window', props: {}, x: 3000, y: 0 })])
    const more = tagOps(second, ['door', 'other'], registry, { name: 'Tag' })
    // The door has its tag already; the window's is of the same component.
    expect(more.tags).toHaveLength(1)
    const both = applyOps(second, more.ops)
    expect((both.nodes[more.tags[0]] as NodeOf<'instance'>).component).toBe(at.component)
  })

  it('follows its door when it moves, keeps where it was put, and goes when the door is removed', () => {
    const { doc, tag } = tagged()
    const moved = applyEdit(applyOps(doc, [{ op: 'update_node', id: tag, patch: { x: 1700 } }]), [{ op: 'update_node', id: 'door', patch: { x: 2000 } }], registry).doc
    expect(moved.nodes[tag]).toMatchObject({ x: 2700 })
    // Moved with its door in one edit, it goes where the edit puts it.
    const together = applyEdit(doc, [{ op: 'update_node', id: 'door', patch: { x: 2000 } }, { op: 'update_node', id: tag, patch: { x: 0, y: -2000 } }], registry).doc
    expect(together.nodes[tag]).toMatchObject({ x: 0, y: -2000 })
    expect(applyOps(doc, removeOps(doc, ['door'])).nodes[tag]).toBeUndefined()
    expect(removeOps(doc, ['door', tag])).toEqual([{ op: 'remove_node', id: 'door' }])
  })

  it('is copied with its door, the tag of the copy, and not without it', () => {
    const { doc, tag } = tagged()
    const clones = clonesOps(doc, ['door'], { x: 0, y: 3000 })
    const cloned = applyOps(doc, clones.ops)
    const copy = cloned.nodes[clones.copies.get(tag)!] as NodeOf<'instance'>
    expect(copy.of).toBe(clones.copies.get('door'))
    expect(copy.y).toBeCloseTo((doc.nodes[tag] as NodeOf<'instance'>).y + 3000)
    const pasted = pasteNodes(doc, copyNodes(doc, ['door']), 'page_1', { x: 0, y: 3000 })
    const after = applyOps(doc, pasted.ops)
    const tags = Object.values(after.nodes).filter((node): node is NodeOf<'instance'> => node.type === 'instance' && node.of !== undefined)
    expect(tags).toHaveLength(2)
    expect(tags.every((t) => after.nodes[t.of!]?.type === 'parametric')).toBe(true)
    expect(new Set(tags.map((t) => t.of)).size).toBe(2)
    // A tag copied alone pastes nothing: it would be the tag of nothing.
    expect(pasteNodes(doc, copyNodes(doc, [tag]), 'page_1', { x: 0, y: 0 }).ops.filter((op) => op.op === 'add_node' && op.node.type === 'instance')).toEqual([])
  })

  it('is refused of nothing, or of what is on another page, and taken out of a drawing where it is', () => {
    const { doc, tag } = tagged()
    expect(() => applyOps(doc, [{ op: 'update_node', id: tag, patch: { of: 'nothing' } }])).toThrow(/not an object/)
    const page = applyOps(doc, [{ op: 'add_node', node: { type: 'page', id: 'p2', name: 'Two' } }])
    expect(() => applyOps(page, [{ op: 'update_node', id: tag, patch: { parent: 'p2' } }])).toThrow(/another page/)
    const broken = JSON.parse(serializeDocument(doc))
    broken.nodes[tag].of = 'gone'
    const read = readDocument(broken)
    expect(read.doc.nodes[tag]).toBeUndefined()
    expect(read.repairs.join(' ')).toMatch(/Tag/)
  })

  it('is saved as version 11, which 2.8 refuses rather than draw its fields as written', () => {
    expect(JSON.parse(serializeDocument(tagged().doc)).version).toBe(11)
    expect(JSON.parse(serializeDocument(plan({ name: 'T01' }))).version).toBeLessThan(11)
  })

  it('comes, for a drawing of 2.8, from the tag its door or window drew itself, where it was drawn', () => {
    const old = JSON.parse(serializeDocument(plan({ name: 'Front door', layer: 'layer_1' })))
    old.version = 10
    old.nodes.door.tag = true
    // Its mark, of 2.8, is its name from 11, in place of the one it had.
    old.nodes.door.mark = 'T01'
    old.nodes.d.tag = false
    const { doc, repairs } = readDocument(old)
    expect(repairs).toEqual([])
    expect(doc.nodes.door).not.toHaveProperty('tag')
    expect(doc.nodes.door).not.toHaveProperty('mark')
    expect(doc.nodes.door.name).toBe('T01')
    expect(doc.nodes.d).not.toHaveProperty('tag')
    const tags = tagsOf(doc, 'door')
    expect(tags).toHaveLength(1)
    // Over the middle of the door (its width not in the file: the default door's 900), outside.
    expect(tags[0].x).toBeCloseTo(1000 + 450)
    expect(tags[0].y).toBeLessThan(-300)
    expect(tags[0].layer).toBe('layer_1')
    expect(texts(doc, tags[0].id).map((p) => p.text)).toEqual(['T01', '1.01 × 2.11'])
  })
})

describe('marks (names) in the tables of doors and windows', () => {
  it('make a row of each mark, marked ones first in the order of their numbers', () => {
    const doc = applyOps(plan({ name: 'T10' }), [
      add({ type: 'parametric', id: 'second', kind: 'test.door', props: {}, x: 2500, y: 0, name: 'T2' }),
      add({ type: 'parametric', id: 'third', kind: 'test.door', props: {}, x: 3600, y: 0, name: 'T2' }),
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
