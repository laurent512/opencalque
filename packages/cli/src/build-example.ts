// Generates the examples the welcome window offers (examples/*.opencalque): a small furnished flat
// that shows most of what a drawing can hold (walls, openings, rooms with floors of materials,
// components from the libraries, dimensions, annotations and a paper), a house in its garden and an
// office floor. Run with `pnpm example` after changing it.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyOps, componentsOf, createDocument, importComponents, parseDocument, serializeDocument, type Document, type NodeInput, type Op } from '@opencalque/core'

const here = dirname(fileURLToPath(import.meta.url))
const library = (name: string) => parseDocument(JSON.parse(readFileSync(join(here, `../../warehouse/components/${name}.opencalque`), 'utf8')))

let doc: Document = applyOps(createDocument('Apartment'), [
  { op: 'update_node', id: 'page_1', patch: { name: 'Ground floor' } },
  { op: 'update_layer', id: 'layer_1', patch: { name: 'Walls' } },
  { op: 'add_layer', layer: { id: 'rooms', name: 'Rooms' } },
  { op: 'add_layer', layer: { id: 'furniture', name: 'Furniture', color: '#5b6472' } },
  { op: 'add_layer', layer: { id: 'notes', name: 'Dimensions and notes', color: '#1d4ed8' } },
])

const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as NodeInput })
const wall = (ax: number, ay: number, bx: number, by: number, thickness: number) => add({ type: 'wall', layer: 'layer_1', a: { x: ax, y: ay }, b: { x: bx, y: by }, thickness })
/** A door or window on a wall: `turn` is the wall's direction, 0 along the sheet and 90 down it. */
const opening = (kind: string, x: number, y: number, turn: number, props: Record<string, unknown>) => add({ type: 'parametric', layer: 'layer_1', kind, x, y, rotation: turn, props })
/** A room, its floor of a material: one of those the editor ships, under the same id, so that it is found among them. */
const room = (name: string, x: number, y: number, material?: string) => add({ type: 'room', layer: 'rooms', name, x, y, size: 220, ...(material ? { material } : {}) })
const material = (id: string, name: string, fill: string, kind: string): Op => ({ op: 'add_material', material: { id, name, fill, pattern: { kind } } })

doc = applyOps(doc, [
  { op: 'set_document', info: { address: '12 rue des Lilas\n75020 Paris', author: 'OpenCalque' } },
  // The floors, of materials as the editor ships them (apps/web/src/materials.ts).
  material('oak-parquet', 'Oak parquet', '#dcc095', 'Planks'),
  material('herringbone-parquet', 'Herringbone parquet', '#d9b98a', 'Herringbone'),
  material('tiles', 'Tiles', '#e8ebef', 'Tiles'),
  material('hexagonal-tiles', 'Hexagonal tiles', '#e6e9ec', 'Hexagons'),
  // The sheet first: an A3 lying, at 1:50.
  add({ type: 'paper', name: 'Ground floor', x: -5500, y: -4200, width: 21000, height: 14850, scale: 50, titleBlock: { date: '{date}', number: '{page-number} / {pages}' } }),
  // Outside walls, then the partitions: a hall behind the entrance, serving the living room, the bedroom and the bathroom.
  wall(0, 0, 10000, 0, 250),
  wall(10000, 0, 10000, 7000, 250),
  wall(10000, 7000, 0, 7000, 250),
  wall(0, 7000, 0, 0, 250),
  wall(6000, 0, 6000, 7000, 100),
  wall(6000, 3800, 10000, 3800, 100),
  wall(7600, 3800, 7600, 7000, 100),
  // The kitchen is open on the living room: a corner of it, marked off without walls.
  add({ type: 'divider', layer: 'rooms', a: { x: 0, y: 4300 }, b: { x: 3700, y: 4300 } }),
  add({ type: 'divider', layer: 'rooms', a: { x: 3700, y: 4300 }, b: { x: 3700, y: 7000 } }),

  opening('arch.door', 6350, 7000, 0, { width: 950, flip: true }),
  opening('arch.door', 6000, 4350, 90, { width: 850 }),
  opening('arch.door', 6350, 3800, 0, { width: 850, flip: true }),
  opening('arch.door', 7600, 4900, 90, { width: 750, flip: true }),
  opening('arch.window', 1400, 0, 0, { width: 2200, panes: 3 }),
  opening('arch.window', 7200, 0, 0, { width: 1600 }),
  opening('arch.window', 0, 1600, 90, { width: 1500 }),
  opening('arch.window', 1200, 7000, 0, { width: 1400 }),
  opening('arch.window', 10000, 5000, 90, { width: 800, panes: 1 }),

  room('Living room', 3000, 3300, 'oak-parquet'),
  room('Kitchen', 1800, 5300, 'tiles'),
  room('Bedroom', 6950, 2500, 'herringbone-parquet'),
  room('Bathroom', 8750, 5200, 'hexagonal-tiles'),
  room('Hall', 6800, 5450),

  add({ type: 'dimension', layer: 'notes', a: { x: 0, y: 0 }, b: { x: 10000, y: 0 }, offset: -900, unit: 'm', decimals: 2, showUnit: true, size: 200 }),
  add({ type: 'dimension', layer: 'notes', a: { x: 0, y: 7000 }, b: { x: 0, y: 0 }, offset: -900, unit: 'm', decimals: 2, showUnit: true, size: 200 }),
  add({ type: 'annotation', layer: 'notes', a: { x: 1300, y: 3700 }, b: { x: -2300, y: 4100 }, text: 'Oak floor, oiled', bend: 0.12, size: 220 }),
  add({ type: 'annotation', layer: 'notes', a: { x: 2550, y: 6450 }, b: { x: 3300, y: 8300 }, text: 'Induction hob', bend: 0.15, size: 220 }),
  add({ type: 'annotation', layer: 'notes', a: { x: 6825, y: 7200 }, b: { x: 8100, y: 8300 }, text: 'Entrance', bend: -0.2, size: 220 }),
  add({ type: 'text', layer: 'notes', x: -4700, y: -2900, text: 'Apartment, ground floor', size: 520 }),
  add({ type: 'text', layer: 'notes', x: -4700, y: -2250, text: '70 m², two rooms. Scale 1:50', size: 260 }),
])

/** Copies components out of a library and returns a function that places them by name. */
function furnish(name: string) {
  const source = library(name)
  const result = importComponents(doc, source)
  doc = result.doc
  return (component: string, x: number, y: number, rotation = 0): Op => {
    const found = componentsOf(source).find((c) => c.name === component)
    if (!found) throw new Error(`No component called "${component}" in the ${name} library`)
    return add({ type: 'instance', layer: 'furniture', component: result.imported[found.id], x, y, rotation })
  }
}
const furniture = furnish('furniture')

doc = applyOps(doc, [
  add({ type: 'parametric', layer: 'furniture', kind: 'arch.sofa', x: 500, y: 500, props: { width: 1600, depth: 850, seats: 2 } }),
  furniture('Coffee table, round', 850, 1650),
  add({ type: 'parametric', layer: 'furniture', kind: 'arch.armchair', x: 2700, y: 1550, rotation: 90, props: { width: 850, depth: 850 } }),
  // The adjustable table and bed, which ship with the app: the table by its top's corner, its chairs around it.
  add({ type: 'parametric', layer: 'furniture', kind: 'furn.table', x: 3500, y: 1130, props: { length: 1800, width: 900, seats: 6 } }),
  add({ type: 'parametric', layer: 'furniture', kind: 'furn.bed', x: 7800, y: 250, props: { width: 1600, length: 2000 } }),
  // A symbol's back is its top edge: these stand against the wall below them, so they are turned
  // round, placed by the corner that was their top left.
  add({ type: 'parametric', layer: 'furniture', kind: 'arch.wardrobe', x: 9850, y: 3700, rotation: 180, props: { width: 1800, depth: 600, doors: 4 } }),
  add({ type: 'parametric', layer: 'furniture', kind: 'arch.fridge', x: 850, y: 6850, rotation: 180, props: { width: 600, depth: 650, doors: 1 } }),
  add({ type: 'parametric', layer: 'furniture', kind: 'arch.baseunit', x: 2150, y: 6850, rotation: 180, props: { width: 1200, depth: 600, top: 'Sink', sinkWidth: 1200, bowls: 1, drainer: 'Right', doors: 2 } }),
  add({ type: 'parametric', layer: 'furniture', kind: 'arch.baseunit', x: 2850, y: 6850, rotation: 180, props: { width: 600, depth: 600, top: 'Hob', hobWidth: 550, fronts: 'Oven' } }),
  add({ type: 'parametric', layer: 'furniture', kind: 'arch.baseunit', x: 3550, y: 6850, rotation: 180, props: { width: 600, depth: 600 } }),
  add({ type: 'parametric', layer: 'furniture', kind: 'arch.washbasin', x: 7850, y: 3900, rotation: 0, props: { width: 600, depth: 450, bowls: 1 } }),
  // The toilet against the partition above it, the shower tray in the corner against the outside wall below it.
  add({ type: 'parametric', layer: 'furniture', kind: 'arch.toilet', x: 8950, y: 3850, props: { width: 380, depth: 700 } }),
  add({ type: 'parametric', layer: 'furniture', kind: 'arch.showertray', x: 9875, y: 6875, rotation: 180, props: { width: 900, depth: 900 } }),
])

write('apartment', doc)

function write(name: string, drawing: Document) {
  const out = join(here, `../../../examples/${name}.opencalque`)
  writeFileSync(out, serializeDocument(drawing))
  console.log(`Wrote ${Object.keys(drawing.nodes).length} nodes to ${out}`)
}

/**
 * A drawing begun as the flat is, its layers named alike, and what adds to its page: walls, doors
 * and windows on them (`turn` the wall's direction, 0 along the sheet and 90 down it), rooms with
 * their floors, objects of the library on the furniture layer, and notes.
 */
function begin(name: string, page: string, materials: Op[]) {
  let drawing = applyOps(createDocument(name), [
    { op: 'update_node', id: 'page_1', patch: { name: page } },
    { op: 'update_layer', id: 'layer_1', patch: { name: 'Walls' } },
    { op: 'add_layer', layer: { id: 'rooms', name: 'Rooms' } },
    { op: 'add_layer', layer: { id: 'furniture', name: 'Furniture', color: '#5b6472' } },
    { op: 'add_layer', layer: { id: 'notes', name: 'Dimensions and notes', color: '#1d4ed8' } },
    ...materials,
  ])
  return {
    wall: (ax: number, ay: number, bx: number, by: number, thickness: number) => wall(ax, ay, bx, by, thickness),
    door: (x: number, y: number, turn: number, props: Record<string, unknown> = {}) => opening('arch.door', x, y, turn, { width: 850, ...props }),
    window: (x: number, y: number, turn: number, props: Record<string, unknown> = {}) => opening('arch.window', x, y, turn, props),
    room: (name: string, x: number, y: number, material?: string) => room(name, x, y, material),
    divider: (ax: number, ay: number, bx: number, by: number) => add({ type: 'divider', layer: 'rooms', a: { x: ax, y: ay }, b: { x: bx, y: by } }),
    object: (kind: string, x: number, y: number, rotation: number, props: Record<string, unknown> = {}) => add({ type: 'parametric', layer: 'furniture', kind, x, y, rotation, props }),
    note: (kind: string, x: number, y: number, props: Record<string, unknown> = {}) => add({ type: 'parametric', layer: 'notes', kind, x, y, props }),
    dimension: (ax: number, ay: number, bx: number, by: number, offset: number) => add({ type: 'dimension', layer: 'notes', a: { x: ax, y: ay }, b: { x: bx, y: by }, offset, unit: 'm', decimals: 2, showUnit: true, size: 200 }),
    text: (x: number, y: number, text: string, size: number) => add({ type: 'text', layer: 'notes', x, y, text, size }),
    apply: (ops: Op[]) => {
      drawing = applyOps(drawing, ops)
    },
    get doc() {
      return drawing
    },
  }
}

/**
 * A house of one storey in its garden, 12 m by 9 m: three bedrooms and a bathroom along a corridor,
 * the living room open on its kitchen, a study; trees, a car on the drive and the levels inside and
 * out, on an A4 sheet at 1:100.
 */
function house(): Document {
  const h = begin('House', 'Ground floor', [
    material('oak-parquet', 'Oak parquet', '#dcc095', 'Planks'),
    material('tiles', 'Tiles', '#e8ebef', 'Tiles'),
    material('hexagonal-tiles', 'Hexagonal tiles', '#e6e9ec', 'Hexagons'),
  ])
  h.apply([
    { op: 'set_document', info: { author: 'OpenCalque' } },
    add({ type: 'paper', name: 'Ground floor', x: -6500, y: -5500, width: 29700, height: 21000, scale: 100, titleBlock: { date: '{date}', number: '{page-number} / {pages}' } }),
    // The outside walls, then the partitions: the bedrooms along the north, a corridor from the
    // front door, the living room and the study along the garden.
    h.wall(0, 0, 12000, 0, 300),
    h.wall(12000, 0, 12000, 9000, 300),
    h.wall(12000, 9000, 0, 9000, 300),
    h.wall(0, 9000, 0, 0, 300),
    h.wall(0, 4000, 12000, 4000, 100),
    h.wall(3800, 0, 3800, 4000, 100),
    h.wall(6400, 0, 6400, 4000, 100),
    h.wall(9200, 0, 9200, 4000, 100),
    h.wall(3800, 5200, 12000, 5200, 100),
    h.wall(8400, 5200, 8400, 9000, 100),
    // The corridor and the living room meet without a wall.
    h.divider(3800, 4000, 3800, 5200),

    h.door(12000, 4150, 90, { width: 950 }),
    h.door(2850, 4000, 0, { flip: true }),
    h.door(3950, 4000, 0, { width: 750, flip: true }),
    h.door(6550, 4000, 0, { flip: true }),
    h.door(9350, 4000, 0, { flip: true }),
    h.door(9000, 5200, 0),
    h.window(1300, 0, 0, { width: 1400 }),
    h.window(4700, 0, 0, { width: 800, panes: 1 }),
    h.window(7200, 0, 0, { width: 1200 }),
    h.window(10000, 0, 0, { width: 1200 }),
    h.window(800, 9000, 0, { width: 2400, panes: 3 }),
    h.window(4400, 9000, 0, { width: 1600 }),
    h.window(9600, 9000, 0, { width: 1200 }),
    h.window(0, 5600, 90, { width: 1400 }),

    h.room('Bedroom', 1900, 2400, 'oak-parquet'),
    h.room('Bathroom', 5100, 2400, 'hexagonal-tiles'),
    h.room('Bedroom', 7800, 2400, 'oak-parquet'),
    h.room('Bedroom', 10600, 2400, 'oak-parquet'),
    h.room('Corridor', 8000, 4600),
    h.room('Living room', 2200, 7700, 'tiles'),
    h.room('Study', 10200, 7600, 'oak-parquet'),

    // Bedrooms: a bed against the north wall, a wardrobe beside the door.
    h.object('furn.bed', 1100, 150, 0, { width: 1600, length: 2000 }),
    h.object('arch.bedside', 600, 150, 0),
    h.object('arch.bedside', 2750, 150, 0),
    h.object('arch.wardrobe', 150, 3950, 270, { width: 1500, depth: 600 }),
    h.object('furn.bed.single', 7400, 150, 0, { width: 900, length: 1900 }),
    h.object('arch.desk', 6450, 3200, 270, { width: 1200, depth: 600 }),
    h.object('furn.bed', 9900, 150, 0, { width: 1400, length: 2000 }),
    h.object('arch.wardrobe', 11850, 2700, 90, { width: 1200, depth: 600 }),
    // Bathroom: the bath along the partition, a basin and the toilet opposite.
    h.object('arch.bathtub', 3850, 150, 0, { length: 1700, width: 750 }),
    h.object('arch.washbasin', 5600, 150, 0, { width: 600, depth: 450, bowls: 1 }),
    h.object('arch.toilet', 6350, 3100, 90),
    // Living room: a corner sofa round a low table, the dining table by the window, the kitchen along the south wall.
    h.object('arch.sofa.corner', 150, 5300, 0),
    h.object('furn.table', 4400, 6300, 0, { length: 1800, width: 900, seats: 6 }),
    h.object('arch.fridge', 8250, 8850, 180, { width: 600, depth: 650, doors: 1 }),
    h.object('arch.baseunit', 7650, 8850, 180, { width: 600, depth: 600 }),
    h.object('arch.baseunit', 7050, 8850, 180, { width: 600, depth: 600, top: 'Hob', hobWidth: 550, fronts: 'Oven' }),
    h.object('arch.baseunit', 6450, 8850, 180, { width: 1200, depth: 600, top: 'Sink', sinkWidth: 1200, bowls: 1, drainer: 'Left', doors: 2 }),
    // Study: a desk under the window, shelves on the partition.
    h.object('arch.desk', 11850, 8850, 180, { width: 1600, depth: 700 }),
    h.object('arch.officechair', 11050, 7450, 0),
    h.object('furn.shelf', 10150, 5250, 0, { length: 1600, depth: 350 }),

    // The garden: trees along the south, a car on the drive to the front door, the levels.
    add({ type: 'parametric', layer: 'furniture', kind: 'out.tree', x: -2600, y: 11900, props: { diameter: 4000, height: 8000 } }),
    add({ type: 'parametric', layer: 'furniture', kind: 'out.tree', x: 3500, y: 12300, props: { diameter: 3200 } }),
    add({ type: 'parametric', layer: 'furniture', kind: 'out.tree', x: 8800, y: 11800, props: { diameter: 2600, height: 5000 } }),
    add({ type: 'parametric', layer: 'furniture', kind: 'out.car', x: 14500, y: 6500, rotation: 270, props: {} }),
    h.note('note.level.plan', 5000, 4600, { level: '±0.00' }),
    h.note('note.level.plan', 13800, 2500, { level: '-0.15' }),
    h.note('note.north', -4200, 4500, { size: 1500 }),

    h.dimension(0, 0, 12000, 0, -1500),
    h.dimension(0, 9000, 0, 0, -1500),
    h.text(-5500, -3800, 'House, ground floor', 800),
    h.text(-5500, -2900, '108 m², three bedrooms. Scale 1:100', 400),
  ])
  return h.doc
}

/**
 * An office floor of 16 m by 10 m: an open space of eight desks, a meeting room, two offices, a
 * kitchen and the toilets off a reception, on an A4 sheet at 1:100.
 */
function office(): Document {
  const o = begin('Office', 'Second floor', [
    material('carpet', 'Carpet', '#cfd5dc', 'Dots'),
    material('tiles', 'Tiles', '#e8ebef', 'Tiles'),
    material('oak-parquet', 'Oak parquet', '#dcc095', 'Planks'),
  ])
  o.apply([
    { op: 'set_document', info: { author: 'OpenCalque' } },
    add({ type: 'paper', name: 'Second floor', x: -5500, y: -5000, width: 29700, height: 21000, scale: 100, titleBlock: { date: '{date}', number: '{page-number} / {pages}' } }),
    o.wall(0, 0, 16000, 0, 300),
    o.wall(16000, 0, 16000, 10000, 300),
    o.wall(16000, 10000, 0, 10000, 300),
    o.wall(0, 10000, 0, 0, 300),
    // Along the east: two offices and the meeting room; along the south: reception, kitchen, toilets.
    o.wall(11000, 0, 11000, 10000, 100),
    o.wall(11000, 3200, 16000, 3200, 100),
    o.wall(11000, 6400, 16000, 6400, 100),
    o.wall(0, 7000, 11000, 7000, 100),
    o.wall(4000, 7000, 4000, 10000, 100),
    o.wall(7500, 7000, 7500, 10000, 100),
    o.wall(9200, 7000, 9200, 10000, 100),

    o.door(4300, 10000, 0, { width: 1000, flip: true }),
    o.door(11000, 2200, 90, { flip: true }),
    o.door(11000, 4500, 90, { flip: true }),
    o.door(11000, 7600, 90, { width: 950, flip: true }),
    o.door(400, 7000, 0, { width: 900, flip: true }),
    o.door(5500, 7000, 0, { width: 1200, type: 'Double', flip: true }),
    o.door(8000, 7000, 0, { width: 800, flip: true }),
    o.door(9800, 7000, 0, { width: 800, flip: true }),
    ...[1000, 3700, 6400].map((x) => o.window(x, 0, 0, { width: 2000, panes: 2 })),
    o.window(12500, 0, 0, { width: 2000, panes: 2 }),
    o.window(16000, 1000, 90, { width: 1400 }),
    o.window(16000, 4200, 90, { width: 1400 }),
    o.window(16000, 7500, 90, { width: 1800 }),
    o.window(0, 2500, 90, { width: 2000, panes: 2 }),
    o.window(1200, 10000, 0, { width: 1600 }),

    o.room('Open space', 5500, 5800, 'carpet'),
    o.room('Office', 13500, 2500, 'carpet'),
    o.room('Office', 13500, 4800, 'carpet'),
    o.room('Meeting room', 12300, 9400, 'oak-parquet'),
    o.room('Kitchen', 900, 8800, 'tiles'),
    o.room('Reception', 5750, 8500, 'oak-parquet'),
    o.room('Toilet', 8350, 8500, 'tiles'),
    o.room('Toilet', 10100, 8500, 'tiles'),

    // The open space: two rows of four desks back to back in its middle, a chair at the front of each.
    ...[0, 1, 2, 3].flatMap((i) => [
      o.object('arch.desk', 3900 + i * 1500, 3400, 180, { width: 1400, depth: 700 }),
      o.object('arch.officechair', 3200 + i * 1500, 1900, 0),
      o.object('arch.desk', 2500 + i * 1500, 3400, 0, { width: 1400, depth: 700 }),
      o.object('arch.officechair', 3200 + i * 1500, 4900, 180),
    ]),
    // Each office: a desk by the window and a chair.
    o.object('arch.desk', 12300, 150, 0, { width: 1600, depth: 800 }),
    o.object('arch.officechair', 13100, 1650, 180),
    o.object('arch.desk', 15850, 4200, 90, { width: 1600, depth: 800 }),
    o.object('arch.officechair', 14200, 5000, 270),
    // The meeting room: a table for eight.
    o.object('furn.table', 13300, 7600, 0, { length: 2200, width: 1000, seats: 8 }),
    // The kitchen along its outside wall, a table for four.
    o.object('arch.fridge', 3850, 9850, 180, { width: 600, depth: 650, doors: 1 }),
    o.object('arch.baseunit', 3250, 9850, 180, { width: 1200, depth: 600, top: 'Sink', sinkWidth: 1200, bowls: 1, drainer: 'Left', doors: 2 }),
    o.object('arch.baseunit', 2050, 9850, 180, { width: 600, depth: 600 }),
    o.object('furn.table', 2300, 7550, 0, { length: 1200, width: 800, seats: 4 }),
    // Reception: a sofa for visitors; the toilets.
    o.object('arch.sofa', 7400, 9850, 180, { width: 1600, depth: 800, seats: 2 }),
    o.object('arch.toilet', 8150, 9850, 180),
    o.object('arch.washbasin', 9100, 7600, 90, { width: 500, depth: 400, bowls: 1 }),
    o.object('arch.toilet', 9900, 9850, 180),
    o.object('arch.washbasin', 10900, 7600, 90, { width: 500, depth: 400, bowls: 1 }),

    o.dimension(0, 0, 16000, 0, -1500),
    o.dimension(0, 10000, 0, 0, -1500),
    o.text(-4500, -3100, 'Office, second floor', 800),
    o.text(-4500, -2200, '160 m², eight desks. Scale 1:100', 400),
  ])
  return o.doc
}

write('house', house())
write('office', office())
