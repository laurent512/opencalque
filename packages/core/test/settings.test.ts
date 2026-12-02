import { describe, expect, it } from 'vitest'
import { applyOps, buildScene, dimensionLabel, drawingSettingsOps, numbersOps, parseDocument, roomArea, roomSize, settingsOf, tableContent, unitless, type Document, type NodeOf, type Op } from '../src'
import { houseDoc, registry, wall } from './support/house'

/** One room of 4.67 × 3.67 m between faces, a table of its rooms worded in French, and a dimension. */
const house: Document = applyOps(
  houseDoc([
    wall('n', [0, 0], [5000, 0], 330),
    wall('e', [5000, 0], [5000, 4000], 330),
    wall('s', [5000, 4000], [0, 4000], 330),
    wall('w', [0, 4000], [0, 0], 330),
    { type: 'room', id: 'room', name: 'Séjour', x: 2500, y: 2000 },
  ]),
  [
    { op: 'add_node', node: { type: 'table', id: 'table', parent: 'page_1', layer: 'layer_1', x: 7000, y: 0, schedule: 'rooms', labels: { name: 'Nom', area: 'Surface ({unit})' } } as never },
    { op: 'add_node', node: { type: 'dimension', id: 'dim', parent: 'page_1', layer: 'layer_1', a: { x: 0, y: 0 }, b: { x: 1250, y: 0 }, offset: 500, unit: 'm' } as never },
  ],
)

const set = (doc: Document, ops: Op[]) => applyOps(doc, ops)
/** What the room writes under its name. */
const area = (doc: Document) =>
  buildScene(doc, 'page_1', registry)
    .find((item) => item.node.id === 'room')!
    .prims.flatMap((p) => (p.kind === 'text' ? [p.text] : []))[1]
const table = (doc: Document) => tableContent(doc.nodes.table as NodeOf<'table'>, doc, registry)

describe('drawing settings', () => {
  it('are metric with a decimal point unless the drawing says otherwise', () => {
    expect(settingsOf(house)).toEqual({ system: 'metric', decimal: '.' })
    expect(area(house)).toBe('17.14 m²')
    expect(table(house).headings).toEqual(['Nom', 'Surface (m²)'])
  })

  it('give rooms, tables and dimensions their units and decimal mark', () => {
    const doc = set(house, [{ op: 'set_document', settings: { system: 'imperial', decimal: ',' } }])
    expect(area(doc)).toBe('184,48 ft²')
    expect(table(doc).headings).toEqual(['Nom', 'Surface (ft²)'])
    // A table converts the area it measured to the hundredth of a m² (17.14), hence a hundredth more.
    expect(table(doc).rows[0]).toEqual(['Séjour', '184,49'])
    expect(dimensionLabel({ unit: 'm' }, 1250, doc.settings)).toBe('1,25')
  })

  it('give way to what a room or a table says of its own', () => {
    const doc = set(house, [
      { op: 'set_document', settings: { decimal: ',' } },
      { op: 'update_node', id: 'room', patch: { decimal: '.' } },
    ])
    expect(area(doc)).toBe('17.14 m²')
    expect(roomArea({}, 17.14e6, doc.settings)).toBe('17,14 m²')
  })

  it('are stored only where they differ from the usual, and refuse what they cannot be', () => {
    const doc = set(house, [{ op: 'set_document', settings: { decimal: ',' } }])
    expect(set(doc, [{ op: 'set_document', settings: { decimal: null } }]).settings).toBeUndefined()
    expect(() => set(house, [{ op: 'set_document', settings: { decimal: ';' as never } }])).toThrow(/"\." or ","/)
    expect(() => set(house, [{ op: 'set_document', settings: { unit: 'ft' } as never }])).toThrow(/Unknown drawing setting/)
  })

  it('once changed, are followed by everything that wrote its numbers its own way', () => {
    // Rooms, tables and dimensions placed before 1.4 carried their own, and tables wrote their unit in their words.
    const before = set(house, [
      { op: 'update_node', id: 'room', patch: { system: 'metric', decimal: '.' } },
      { op: 'update_node', id: 'table', patch: { system: 'metric', decimal: '.', labels: { name: 'Nom', area: 'Surface (m²)' } } },
      { op: 'update_node', id: 'dim', patch: { decimal: '.' } },
      { op: 'add_dimension_style', dimensionStyle: { id: 'plan', name: 'Plan', decimal: '.' } },
    ])
    const doc = set(before, drawingSettingsOps(before, { system: 'imperial', decimal: ',' }))
    expect(doc.settings).toEqual({ system: 'imperial', decimal: ',' })
    expect(area(doc)).toBe('184,48 ft²')
    expect(doc.nodes.table).toMatchObject({ labels: { name: 'Nom', area: 'Surface ({unit})' } })
    expect(table(doc).headings).toEqual(['Nom', 'Surface (ft²)'])
    expect((doc.nodes.dim as NodeOf<'dimension'>).decimal).toBeUndefined()
    expect(doc.dimensionStyles?.plan.decimal).toBeUndefined()
    // Back to the usual, nothing is stored.
    expect(set(doc, drawingSettingsOps(doc, { system: 'metric', decimal: '.' })).settings).toBeUndefined()
  })

  it('leave alone what does not name a setting changed', () => {
    const doc = set(house, [{ op: 'update_node', id: 'room', patch: { system: 'imperial' } }])
    expect(drawingSettingsOps(doc, { decimal: ',' })).toEqual([{ op: 'set_document', settings: { decimal: ',' } }])
  })

  it('are made what the reader wants, with nothing to do when they are already', () => {
    expect(numbersOps(house, { system: 'metric', decimal: '.' })).toEqual([])
    const feet = set(house, numbersOps(house, { system: 'imperial', decimal: ',' }))
    expect(area(feet)).toBe('184,48 ft²')
    expect(numbersOps(feet, { system: 'imperial', decimal: ',' })).toEqual([])
    // The drawing says metric, but a room of it says feet: it is brought in line.
    const room = set(house, [{ op: 'update_node', id: 'room', patch: { system: 'imperial' } }])
    const metric = set(room, numbersOps(room, { system: 'metric', decimal: '.' }))
    expect(area(metric)).toBe('17.14 m²')
    expect(numbersOps(metric, { system: 'metric', decimal: '.' })).toEqual([])
  })
})

describe('a room', () => {
  it('writes how far it is round its floor under its area when asked, in the units of the drawing', () => {
    const texts = (doc: Document) =>
      buildScene(doc, 'page_1', registry)
        .find((item) => item.node.id === 'room')!
        .prims.flatMap((p) => (p.kind === 'text' ? [p.text] : []))
    const shown = set(house, [{ op: 'update_node', id: 'room', patch: { showPerimeter: true } }])
    // 2 × (4.67 + 3.67) m.
    expect(texts(shown)).toEqual(['Séjour', '17.14 m²', '16.68 m'])
    expect(texts(set(shown, [{ op: 'set_document', settings: { system: 'imperial', decimal: ',' } }]))).toEqual(['Séjour', '184,48 ft²', '54,72 ft'])
    expect(texts(set(shown, [{ op: 'update_node', id: 'room', patch: { showArea: false } }]))).toEqual(['Séjour', '16.68 m'])
  })

  it('writes how long and wide its floor is under the rest when asked, the side across the page first', () => {
    const texts = (doc: Document) =>
      buildScene(doc, 'page_1', registry)
        .find((item) => item.node.id === 'room')!
        .prims.flatMap((p) => (p.kind === 'text' ? [p.text] : []))
    const shown = set(house, [{ op: 'update_node', id: 'room', patch: { showSize: true } }])
    expect(texts(shown)).toEqual(['Séjour', '17.14 m²', '4.67 × 3.67 m'])
    expect(texts(set(shown, [{ op: 'set_document', settings: { system: 'imperial', decimal: ',' } }]))[2]).toBe('15,32 × 12,04 ft')
    // Turned a quarter, the same room is written the other way round: its long side is now down the page.
    const turned = set(shown, [
      { op: 'update_node', id: 'n', patch: { a: { x: 0, y: 0 }, b: { x: 0, y: 5000 } } },
      { op: 'update_node', id: 'e', patch: { a: { x: 0, y: 5000 }, b: { x: 4000, y: 5000 } } },
      { op: 'update_node', id: 's', patch: { a: { x: 4000, y: 5000 }, b: { x: 4000, y: 0 } } },
      { op: 'update_node', id: 'w', patch: { a: { x: 4000, y: 0 }, b: { x: 0, y: 0 } } },
      { op: 'update_node', id: 'room', patch: { x: 2000, y: 2500 } },
    ])
    expect(texts(turned)[2]).toBe('3.67 × 4.67 m')
  })

  it('measures a room drawn at an angle along its walls', () => {
    const r = Math.SQRT1_2
    const rotated = [{ x: 0, y: 0 }, { x: 4000 * r, y: 4000 * r }, { x: 4000 * r - 3000 * r, y: 4000 * r + 3000 * r }, { x: -3000 * r, y: 3000 * r }]
    expect(roomSize({}, rotated)).toBe('4.00 × 3.00 m')
  })
})

describe('the words of a table', () => {
  it('say "{unit}" where they named the unit, alone and the last time', () => {
    expect(unitless('Surface (m²)', 'area', 'metric')).toBe('Surface ({unit})')
    expect(unitless('Somme (m)', 'length', 'metric')).toBe('Somme ({unit})')
    expect(unitless('Longueur m ou m', 'length', 'metric')).toBe('Longueur m ou {unit}')
    // A unit inside a word, or with a power after it, is not the unit of a length.
    expect(unitless('Mètres m²', 'length', 'metric')).toBe('Mètres m²')
    expect(unitless('Nom', 'name', 'metric')).toBe('Nom')
  })
})

describe('the layout of the title blocks', () => {
  it('is kept with the drawing as a strip, its captions with it, and leaves the tables and their words alone', () => {
    const labels = { project: 'Projet', number: 'N° de feuille' }
    const strip = set(house, drawingSettingsOps(house, { titleBlock: { layout: 'strip', labels } }))
    expect(strip.settings).toEqual({ titleBlock: { layout: 'strip', labels } })
    expect(strip.nodes.table).toEqual(house.nodes.table)
    expect(settingsOf(strip)).toEqual({ system: 'metric', decimal: '.' })
    // Back in the corner, the default, the drawing says nothing of its title blocks, as before.
    const corner = set(strip, drawingSettingsOps(strip, { titleBlock: {} }))
    expect(corner.settings).toBeUndefined()
    expect(set(house, drawingSettingsOps(house, { titleBlock: { layout: 'corner' } })).settings).toBeUndefined()
    // The units change without it.
    expect(set(strip, drawingSettingsOps(strip, { system: 'imperial' })).settings).toEqual({ system: 'imperial', titleBlock: { layout: 'strip', labels } })
  })
})

describe('the grid of the drawing', () => {
  it('is kept with the drawing, a whole square left undivided, and taken out with null', () => {
    const module = set(house, [{ op: 'set_document', settings: { grid: { spacing: 910, divisions: 2 } } }])
    expect(module.settings).toEqual({ grid: { spacing: 910, divisions: 2 } })
    expect(set(house, [{ op: 'set_document', settings: { grid: { spacing: 1000, divisions: 1 } } }]).settings).toEqual({ grid: { spacing: 1000 } })
    // The other settings leave it as it is, and it leaves them.
    expect(set(module, drawingSettingsOps(module, { decimal: ',' })).settings).toEqual({ decimal: ',', grid: { spacing: 910, divisions: 2 } })
    expect(set(module, [{ op: 'set_document', settings: { grid: null } }]).settings).toBeUndefined()
    // Saved and read again, it is the same.
    expect(parseDocument(JSON.parse(JSON.stringify(module))).settings).toEqual(module.settings)
  })

  it('refuses a spacing that is no length and divisions that are no count', () => {
    for (const grid of [{ spacing: 0 }, { spacing: -910 }, { spacing: Infinity }, { spacing: '910' }, { spacing: 910, divisions: 0 }, { spacing: 910, divisions: 2.5 }, { spacing: 910, divisions: 101 }, { spacing: 910, origin: 0 }, 910]) {
      expect(() => set(house, [{ op: 'set_document', settings: { grid: grid as never } }])).toThrow(/grid/)
    }
  })
})
