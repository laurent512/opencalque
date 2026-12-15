import { parseColor, resolveColor } from './colors'
import { arcPoints, pointInPolygon, type Vec2 } from './geometry'
import { outsideMass, unionMass } from './merge'
import { segmentsInside } from './modifiers'
import { PRINT_MM_PER_PIXEL } from './primitives'
import type { Registry } from './registry'
import { buildScene, printedScene } from './scene'
import type { Document } from './schema'

const n = (value: number) => String(Math.round(value * 1000) / 1000)
/** The height a DXF gives a text is that of a capital letter, as a part of the size of the font, which is what a text has here. */
export const DXF_CAP = 0.72
/** DXF layer names allow few characters; anything else becomes an underscore. */
const layerName = (name: string | undefined) => (name ?? '0').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 31) || '0'
/**
 * A text on one line, with anything beyond ASCII written \U+XXXX, which CAD programs read whatever
 * their code page. Written as it is, a Chinese or even an accented letter would be read in the
 * code page of the computer that opens the file.
 */
const dxfText = (text: string) =>
  text.replace(/\r?\n/g, ' ').replace(/[^\x20-\x7e]/g, (char) => `\\U+${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)

/** AutoCAD's colour index, 1 to 255, as red, green and blue from 0 to 255: 7 is black on paper (white on a dark screen). */
const ACI: [number, number, number][] = (() => {
  const colours: [number, number, number][] = [[0, 0, 0], [255, 0, 0], [255, 255, 0], [0, 255, 0], [0, 255, 255], [0, 0, 255], [255, 0, 255], [255, 255, 255], [128, 128, 128], [192, 192, 192]]
  // 10 to 249: 24 hues, each at five values, full and half saturated.
  for (let i = 10; i < 250; i++) {
    const hue = (Math.floor((i - 10) / 10) * 15) / 60
    const value = [255, 204, 153, 127, 76][Math.floor(((i - 10) % 10) / 2)]
    const low = (i - 10) % 2 === 1 ? value / 2 : 0
    const channel = (offset: number) => {
      const k = (offset + hue) % 6
      return Math.round(value - (value - low) * Math.max(0, Math.min(k, 4 - k, 1)))
    }
    colours.push([channel(5), channel(3), channel(1)])
  }
  for (const grey of [51, 91, 132, 173, 214, 255]) colours.push([grey, grey, grey])
  return colours
})()

/** The weights a CAD program offers, in hundredths of a millimetre: a weight is given as the nearest. */
const LINEWEIGHTS = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211]

/** How an entity or a layer looks in a DXF: AutoCAD's colour index, the colour itself (as 0xRRGGBB) when it is not black, and its weight. */
interface Look {
  index: number
  rgb: number | null
  weight: number
}

/** A colour as a DXF gives it: black as index 7, which CAD programs show black on paper; anything else as the nearest index and the colour itself. */
function dxfColour(value: string | undefined): Pick<Look, 'index' | 'rgb'> {
  const colour = parseColor(value ?? '') ?? { r: 0, g: 0, b: 0 }
  const [r, g, b] = [colour.r, colour.g, colour.b].map((c) => Math.round(c * 255))
  if (r + g + b < 24) return { index: 7, rgb: null }
  let index = 1
  let best = Infinity
  ACI.forEach(([ar, ag, ab], i) => {
    const distance = (ar - r) ** 2 + (ag - g) ** 2 + (ab - b) ** 2
    if (i > 0 && i !== 7 && distance < best) [index, best] = [i, distance]
  })
  return { index, rgb: (r << 16) | (g << 8) | b }
}

/** A line's weight on paper, from its width in pixels of print, as the nearest weight a CAD program offers. */
const dxfWeight = (pixels: number) => {
  const hundredths = pixels * PRINT_MM_PER_PIXEL * 100
  return LINEWEIGHTS.reduce((best, weight) => (Math.abs(weight - hundredths) < Math.abs(best - hundredths) ? weight : best))
}

/**
 * Exports a page or component as an ASCII DXF of AutoCAD 2004 (AC1018), the exchange format every
 * CAD program reads. Geometry is written as lines, circles and text on layers named after the
 * drawing's layers, in millimetres, with Y turned to point up as CAD expects. Each layer has the
 * colour of the drawing's layer and the weight most of what it holds has; an entity of another
 * colour or weight says so (as AutoCAD's nearest colour index and as the colour itself), the
 * others are ByLayer. Fills and pictures are not carried over.
 */
export function toDXF(doc: Document, containerId: string, registry: Registry, options: { marks?: boolean; only?: string[] } = {}): string {
  const entities: { type: string; layer: string; look: Look | null; codes: (string | number)[]; subclass: string; after?: (string | number)[] }[] = []
  const entity = (type: string, layer: string, look: Look | null, subclass: string, codes: (string | number)[], after?: (string | number)[]) => entities.push({ type, layer, look, codes, subclass, after })
  // DXF has nothing like a clip outline, so a line is cut down to the part inside every one of them.
  const line = (layer: string, look: Look, a: Vec2, b: Vec2, clip: Vec2[][] = []) => {
    let parts: [Vec2, Vec2][] = [[a, b]]
    for (const outline of clip) parts = parts.flatMap(([from, to]) => segmentsInside(from, to, outline))
    for (const [from, to] of parts) entity('LINE', layer, look, 'AcDbLine', [10, n(from.x), 20, n(-from.y), 30, 0, 11, n(to.x), 21, n(-to.y), 31, 0])
  }

  // Walls are drawn as polygons that touch or overlap, and read as one shape: the parts of an
  // outline that lie inside another wall, or along its edge, are inside the wall and must not
  // appear. That covers a corner, where two walls share an edge, and a wall ending against the
  // middle of another, whose end is hidden and which opens the side it meets. Where one material
  // meets another, the line is a line of its own, drawn over the walls; a wall stacked over one of
  // another material shows its outline across it (`outsideMass`).
  // Only what is given, when it is (what is selected).
  const all = buildScene(doc, containerId, registry)
  const scene = printedScene(options.only ? all.filter((item) => options.only!.includes(item.id)) : all, options.marks)
  const { mass, of } = unionMass(scene.flatMap((item) => item.prims))
  // The layers written, by their name in the DXF: the colour of the drawing's layer.
  const layers = new Map<string, Pick<Look, 'index' | 'rgb'>>([['0', { index: 7, rgb: null }]])

  for (const item of scene) {
    const own = item.node.layer ? doc.layers[item.node.layer] : undefined
    const layer = layerName(own?.name)
    if (!layers.has(layer)) layers.set(layer, own ? dxfColour(resolveColor(doc, own.color)) : { index: 7, rgb: null })
    for (const prim of item.prims) {
      const look = { ...dxfColour(prim.stroke), weight: dxfWeight(prim.strokeWidth ?? 1) }
      if (prim.kind === 'path') {
        if (prim.stroke === 'none') continue
        const count = prim.closed ? prim.points.length : prim.points.length - 1
        for (let i = 0; i < count; i++) {
          const a = prim.points[i]
          const b = prim.points[(i + 1) % prim.points.length]
          if (prim.union) for (const [from, to] of outsideMass(mass, a, b, of.get(prim))) line(layer, look, from, to, prim.clip)
          else line(layer, look, a, b, prim.clip)
        }
      } else if (prim.kind === 'ellipse') {
        if (Math.abs(prim.rx - prim.ry) < 1e-6 && !prim.clip?.length) entity('CIRCLE', layer, look, 'AcDbCircle', [10, n(prim.cx), 20, n(-prim.cy), 30, 0, 40, n(prim.rx)])
        else {
          // Written as segments, as it may be cut by a clip outline.
          const ring = arcPoints({ x: 0, y: 0 }, 1, 0, 360, 72).map((p) => {
            const r = ((prim.rotation ?? 0) * Math.PI) / 180
            const x = p.x * prim.rx
            const y = p.y * prim.ry
            return { x: prim.cx + x * Math.cos(r) - y * Math.sin(r), y: prim.cy + x * Math.sin(r) + y * Math.cos(r) }
          })
          for (let i = 0; i < ring.length - 1; i++) line(layer, look, ring[i], ring[i + 1], prim.clip)
        }
      } else if (prim.kind === 'text') {
        // A text is kept whole or left out, by where it starts. Its weight means nothing.
        if (prim.clip?.some((outline) => !pointInPolygon(prim, outline))) continue
        const codes: (string | number)[] = [10, n(prim.x), 20, n(-prim.y), 30, 0, 40, n(prim.size * DXF_CAP), 1, dxfText(prim.text), 50, n(-(prim.rotation ?? 0))]
        // Centred text needs its alignment point repeated in the second point.
        if (prim.align === 'center' || prim.align === 'right') codes.push(72, prim.align === 'center' ? 1 : 2, 11, n(prim.x), 21, n(-prim.y), 31, 0)
        entity('TEXT', layer, { ...dxfColour(prim.stroke), weight: -1 }, 'AcDbText', codes, [100, 'AcDbText'])
      }
    }
  }

  // Each layer's weight is the one most of its lines have; theirs is then ByLayer, as is the colour of those of the layer's colour.
  const weights = new Map<string, Map<number, number>>()
  for (const { layer, look } of entities) {
    if (!look || look.weight < 0) continue
    const counts = weights.get(layer) ?? new Map<number, number>()
    counts.set(look.weight, (counts.get(look.weight) ?? 0) + 1)
    weights.set(layer, counts)
  }
  const weightOf = (layer: string) => [...(weights.get(layer) ?? [])].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? -3

  // Every object has a handle, and says whose it is (`330`): the handles are numbered as they are written.
  let next = 0x10
  const handle = () => (next++).toString(16).toUpperCase()
  const body: (string | number)[] = []
  const table = (name: string, records: (owner: string) => (string | number)[][], extra: (string | number)[] = []) => {
    const own = handle()
    const written = records(own)
    body.push(0, 'TABLE', 2, name, 5, own, 330, 0, 100, 'AcDbSymbolTable', 70, written.length, ...extra)
    for (const record of written) body.push(...record)
    body.push(0, 'ENDTAB')
  }
  const record = (type: string, owner: string, subclass: string, codes: (string | number)[], key = 5) => [0, type, key, handle(), 330, owner, 100, 'AcDbSymbolTableRecord', 100, subclass, ...codes]
  const model = handle()
  const paper = handle()

  body.push(0, 'SECTION', 2, 'CLASSES', 0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES')
  table('VPORT', () => [])
  table('LTYPE', (owner) => [
    record('LTYPE', owner, 'AcDbLinetypeTableRecord', [2, 'ByBlock', 70, 0, 3, '', 72, 65, 73, 0, 40, 0]),
    record('LTYPE', owner, 'AcDbLinetypeTableRecord', [2, 'ByLayer', 70, 0, 3, '', 72, 65, 73, 0, 40, 0]),
    record('LTYPE', owner, 'AcDbLinetypeTableRecord', [2, 'Continuous', 70, 0, 3, 'Solid line', 72, 65, 73, 0, 40, 0]),
  ])
  table('LAYER', (owner) =>
    [...layers].map(([name, { index, rgb }]) => record('LAYER', owner, 'AcDbLayerTableRecord', [2, name, 70, 0, 62, index, ...(rgb === null ? [] : [420, rgb]), 6, 'Continuous', 370, weightOf(name)])),
  )
  table('STYLE', (owner) => [record('STYLE', owner, 'AcDbTextStyleTableRecord', [2, 'Standard', 70, 0, 40, 0, 41, 1, 50, 0, 71, 0, 42, 1, 3, 'txt', 4, ''])])
  table('VIEW', () => [])
  table('UCS', () => [])
  table('APPID', (owner) => [record('APPID', owner, 'AcDbRegAppTableRecord', [2, 'ACAD', 70, 0])])
  table('DIMSTYLE', (owner) => [record('DIMSTYLE', owner, 'AcDbDimStyleTableRecord', [2, 'Standard', 70, 0], 105)], [100, 'AcDbDimStyleTable', 71, 1])
  // The block records' own handles were taken first, for the entities to name their owner.
  const blockRecords = handle()
  body.push(0, 'TABLE', 2, 'BLOCK_RECORD', 5, blockRecords, 330, 0, 100, 'AcDbSymbolTable', 70, 2)
  for (const [own, name] of [[model, '*Model_Space'], [paper, '*Paper_Space']]) body.push(0, 'BLOCK_RECORD', 5, own, 330, blockRecords, 100, 'AcDbSymbolTableRecord', 100, 'AcDbBlockTableRecord', 2, name, 70, 0, 280, 1, 281, 0)
  body.push(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS')
  for (const [own, name] of [[model, '*Model_Space'], [paper, '*Paper_Space']]) {
    body.push(0, 'BLOCK', 5, handle(), 330, own, 100, 'AcDbEntity', 8, 0, 100, 'AcDbBlockBegin', 2, name, 70, 0, 10, 0, 20, 0, 30, 0, 3, name, 1, '')
    body.push(0, 'ENDBLK', 5, handle(), 330, own, 100, 'AcDbEntity', 8, 0, 100, 'AcDbBlockEnd')
  }
  body.push(0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES')
  for (const { type, layer, look, subclass, codes, after } of entities) {
    const shown = layers.get(layer)!
    const ownColour = look && (look.index !== shown.index || look.rgb !== shown.rgb)
    const ownWeight = look && look.weight >= 0 && look.weight !== weightOf(layer)
    body.push(0, type, 5, handle(), 330, model, 100, 'AcDbEntity', 8, layer)
    if (ownColour) body.push(62, look.index)
    if (ownWeight) body.push(370, look.weight)
    if (ownColour && look.rgb !== null) body.push(420, look.rgb)
    body.push(100, subclass, ...codes, ...(after ?? []))
  }
  const root = handle()
  const groups = handle()
  body.push(0, 'ENDSEC', 0, 'SECTION', 2, 'OBJECTS')
  body.push(0, 'DICTIONARY', 5, root, 330, 0, 100, 'AcDbDictionary', 281, 1, 3, 'ACAD_GROUP', 350, groups)
  body.push(0, 'DICTIONARY', 5, groups, 330, root, 100, 'AcDbDictionary', 281, 1)
  body.push(0, 'ENDSEC', 0, 'EOF')

  // The header says the file is in millimetres ($INSUNITS 4) and metric: without it, a program
  // takes its own default, which for some is metres, and reads the plan a thousand times too large.
  // Line weights are shown ($LWDISPLAY); the next handle free is $HANDSEED.
  const header = [0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1018', 9, '$DWGCODEPAGE', 3, 'ANSI_1252', 9, '$INSUNITS', 70, 4, 9, '$MEASUREMENT', 70, 1, 9, '$LWDISPLAY', 290, 1, 9, '$HANDSEED', 5, handle(), 0, 'ENDSEC']
  return [...header, ...body].join('\n') + '\n'
}
