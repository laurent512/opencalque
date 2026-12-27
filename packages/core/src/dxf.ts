import { parseColor, resolveColor } from './colors'
import { DIMENSION_MARKER_SIZE, DIMENSION_TEXT_SIZE, styledDimension } from './dimensions'
import { childrenOf, isVisible } from './document'
import { add, arcPoints, dist, norm, perp, pointInPolygon, rotate, scale, sub, type Vec2 } from './geometry'
import { angleArcMiddle, nodePrimitives, radialGeometry, type KindContext } from './kinds'
import { outsideMass, unionMass } from './merge'
import { segmentsInside } from './modifiers'
import { PATTERNS, patternAsLines, type HatchLaid, type PatternDefinition, type PatternLines } from './patterns'
import { PRINT_MM_PER_PIXEL, type PathPrim, type Primitive, type TextPrim } from './primitives'
import type { Registry } from './registry'
import { span } from './perf'
import { buildScene, printedScene } from './scene'
import type { Document, Node, NodeOf } from './schema'
import { listedAsModel, variantKey, variantLabel, variantsOf } from './variants'

const n = (value: number) => String(Math.round(value * 1000) / 1000)
/** The height a DXF gives a text is that of a capital letter, as a part of the size of the font, which is what a text has here. */
export const DXF_CAP = 0.72
/**
 * A name in a table of the DXF (a layer, a dimension style): accents taken off, anything a CAD
 * program refuses or would read in another code page an underscore, spaces kept.
 */
const tableName = (name: string | undefined, otherwise = '0') =>
  (name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 _\-.()&+#]/g, '_')
    .trim()
    .slice(0, 255) || otherwise
const layerName = (name: string | undefined) => tableName(name)
/** Numbers of a hatch's pattern, finer: a rounding of each step adds up over the hundreds of lines of a floor. */
const fine = (value: number) => String(Math.round(value * 1e6) / 1e6)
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


/** What a DXF writes: an entity of model space, or of the block its `owner` numbers (the picture of a dimension, or an object's). */
interface Entity {
  type: string
  layer: string
  look: Look | null
  subclass: string
  codes: (string | number)[]
  after?: (string | number)[]
  owner: number
}

const DIMENSIONS = new Set(['dimension', 'radialDimension', 'angleDimension'])
type AnyDimension = NodeOf<'dimension'> | NodeOf<'radialDimension'> | NodeOf<'angleDimension'>
/** The patterns that ship, by their definition: a hatch is named after its pattern. */
const SHIPPED = new Map<PatternDefinition, string>(Object.entries(PATTERNS).map(([kind, definition]) => [definition, kind]))
const degrees = (value: number) => ((value % 360) + 360) % 360

/**
 * Runs joined where one ends where another starts or ends, into as few as there can be: the
 * outline of walls, cut where walls meet, is one line round them again. A run that comes back to
 * where it started is closed.
 */
function joinedRuns(runs: { points: Vec2[]; closed: boolean }[]): { points: Vec2[]; closed: boolean }[] {
  const key = (p: Vec2) => `${Math.round(p.x * 1000)} ${Math.round(p.y * 1000)}`
  const open = runs.filter((each) => !each.closed && each.points.length > 1)
  const ends = new Map<string, number[]>()
  open.forEach((each, i) => {
    for (const p of [each.points[0], each.points[each.points.length - 1]]) ends.set(key(p), [...(ends.get(key(p)) ?? []), i])
  })
  const used = new Set<number>()
  // The run not yet used that has an end at p, turned to start there.
  const from = (p: Vec2): Vec2[] | null => {
    for (const i of ends.get(key(p)) ?? []) {
      if (used.has(i)) continue
      used.add(i)
      const points = open[i].points
      return key(points[0]) === key(p) ? [...points] : [...points].reverse()
    }
    return null
  }
  const out = runs.filter((each) => each.closed && each.points.length > 1)
  open.forEach((each, i) => {
    if (used.has(i)) return
    used.add(i)
    let points = [...each.points]
    for (let more = from(points[points.length - 1]); more; more = from(points[points.length - 1])) points.push(...more.slice(1))
    for (let more = from(points[0]); more; more = from(points[0])) points = [...more.reverse(), ...points.slice(1)]
    const closed = points.length > 3 && key(points[0]) === key(points[points.length - 1])
    out.push({ points: closed ? points.slice(0, -1) : points, closed })
  })
  return out
}

/**
 * What an item of the scene draws, a piece for each thing it holds: a group is taken apart, so
 * that each thing goes on its own layer and a dimension in it is written as one; unless it is
 * changed as a whole (a modifier, see-through), when what it draws is no longer any one thing's.
 */
function piecesOf(node: Node, prims: Primitive[], ctx: KindContext, keep: (p: Primitive) => boolean): { node: Node; prims: Primitive[] }[] {
  if (node.type !== 'group' || (node.modifiers?.length ?? 0) > 0 || (node.opacity ?? 1) < 1 || ctx.depth > 32) return [{ node, prims }]
  return childrenOf(ctx.doc, node.id)
    .filter((child) => isVisible(ctx.doc, child))
    .flatMap((child) => piecesOf(child, nodePrimitives(child, ctx).filter(keep), { ...ctx, depth: ctx.depth + 1 }, keep))
}

/**
 * Exports a page or component as an ASCII DXF of AutoCAD 2004 (AC1018), the exchange format every
 * CAD program reads, in entities a CAD program edits as it does its own: lines and polylines,
 * circles and ellipses, text, hatches carrying their pattern, and dimensions, on layers named after
 * the drawing's layers, in millimetres, with Y turned to point up as CAD expects. Each layer has
 * the colour of the drawing's layer and the weight most of what it holds has; an entity of another
 * colour or weight says so (as AutoCAD's nearest colour index and as the colour itself), the
 * others are ByLayer. Plain fills and pictures are not carried over.
 */
export function toDXF(doc: Document, containerId: string, registry: Registry, options: DxfExport = {}): string {
  return span('export: dxf', () => writeDXF(options.layers ? withLayersShown(doc, options.layers) : doc, containerId, registry, options))
}

/** What a DXF is written with. */
export interface DxfExport {
  /** The eye of each viewpoint and the lines views are taken from, drawn on the plan to work with. */
  marks?: boolean
  /** Only these objects. */
  only?: string[]
  /** The ids of the drawing's layers written, hidden or not; the others are left out. Left out, the layers shown. */
  layers?: string[]
  /** The words of the names given to blocks (the kind of an object, what tells its models apart), in a language. English when left out. */
  translate?: (text: string) => string
}

/** The drawing with only the layers given shown, the others hidden: what is written of it when layers are chosen. */
export function withLayersShown(doc: Document, layers: readonly string[]): Document {
  const shown = new Set(layers)
  return { ...doc, layers: Object.fromEntries(Object.entries(doc.layers).map(([id, layer]) => [id, { ...layer, visible: shown.has(id) }])) }
}

/**
 * Whether an object is written once as a block, then inserted wherever it is placed, as CAD
 * programs place furniture: a component's placement, or a parametric object listed as a model (a
 * bed, a sink), not a door, a window, a stair or an annotation, which are drawn from what is round
 * them. A tag, an object of a kind not known here (drawn as a placeholder), or one changed as a whole by a modifier, is written as lines.
 */
const insertedAsBlock = (node: Node, registry: Registry): node is NodeOf<'instance'> | NodeOf<'parametric'> =>
  ((node.type === 'instance' && node.of === undefined) || (node.type === 'parametric' && registry.parametric.has(node.kind) && listedAsModel(node.kind, registry))) && !(node.modifiers?.length ?? 0)

function writeDXF(doc: Document, containerId: string, registry: Registry, options: DxfExport): string {
  const entities: Entity[] = []
  // The blocks: the pictures of the dimensions, each anonymous, and the objects inserted, each named; while one is written, its number.
  const blocks: string[] = []
  const anonymous: boolean[] = []
  let owner = -1
  const entity = (type: string, layer: string, look: Look | null, subclass: string, codes: (string | number)[], after?: (string | number)[]) => entities.push({ type, layer, look, codes, subclass, after, owner })
  const point = (code: number, p: Vec2) => [code, n(p.x), code + 10, n(-p.y), code + 20, 0]

  /** A run of points: a line between two, a polyline through more. */
  const run = (layer: string, look: Look, points: Vec2[], closed: boolean) => {
    if (points.length < 2) return
    if (points.length === 2 && !closed) entity('LINE', layer, look, 'AcDbLine', [...point(10, points[0]), ...point(11, points[1])])
    else entity('LWPOLYLINE', layer, look, 'AcDbPolyline', [90, points.length, 70, closed ? 1 : 0, ...points.flatMap((p) => [10, n(p.x), 20, n(-p.y)])])
  }

  /**
   * A path as the runs of it that show, each edge cut by `cut` (DXF has nothing like a clip outline,
   * nor knows walls are one mass): one polyline when nothing is cut, else one for each part left.
   */
  const runsOf = (points: Vec2[], closed: boolean, cut: (a: Vec2, b: Vec2) => [Vec2, Vec2][]): { points: Vec2[]; closed: boolean }[] => {
    const near = (a: Vec2, b: Vec2) => dist(a, b) < 1e-6
    const count = closed ? points.length : points.length - 1
    const runs: Vec2[][] = []
    let whole = true
    for (let i = 0; i < count; i++) {
      const a = points[i]
      const b = points[(i + 1) % points.length]
      const parts = cut(a, b).filter(([from, to]) => !near(from, to))
      if (parts.length !== 1 || !near(parts[0][0], a) || !near(parts[0][1], b)) whole = false
      for (const [from, to] of parts) {
        const last = runs[runs.length - 1]
        if (last && near(last[last.length - 1], from)) last.push(to)
        else runs.push([from, to])
      }
    }
    if (whole) return [{ points, closed }]
    // A closed shape that shows from part way round to part way round again is one run through its first corner.
    if (closed && runs.length > 1 && near(runs[runs.length - 1][runs[runs.length - 1].length - 1], runs[0][0])) runs[0] = [...runs.pop()!, ...runs[0].slice(1)]
    return runs.map((each) => ({ points: each, closed: false }))
  }
  const clipped = (clip: Vec2[][] | undefined) => (a: Vec2, b: Vec2) => {
    let parts: [Vec2, Vec2][] = [[a, b]]
    for (const outline of clip ?? []) parts = parts.flatMap(([from, to]) => segmentsInside(from, to, outline))
    return parts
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
  const ctx: KindContext = { doc, registry, depth: 0 }
  const keep = (p: Primitive) => !p.endless && (!p.screen || !!options.marks)
  const pieces = scene.flatMap((item) => piecesOf(item.node, item.prims, ctx, keep))
  const { mass, of } = unionMass(pieces.flatMap((piece) => piece.prims))
  // The layers written, by their name in the DXF: the colour of the drawing's layer.
  const layers = new Map<string, Pick<Look, 'index' | 'rgb'>>([['0', { index: 7, rgb: null }]])
  const layerOf = (node: Node) => {
    const own = node.layer ? doc.layers[node.layer] : undefined
    const layer = layerName(own?.name)
    if (!layers.has(layer)) layers.set(layer, own ? dxfColour(resolveColor(doc, own.color)) : { index: 7, rgb: null })
    return layer
  }

  // The hatches: the strokes of a pattern over one shape, written as one entity carrying the pattern.
  const patternNames = new Map<PatternDefinition, string>()
  const patternName = (definition: PatternDefinition) => {
    if (!patternNames.has(definition)) {
      const kind = SHIPPED.get(definition)
      patternNames.set(definition, kind ? `OPENCALQUE_${kind.toUpperCase()}` : `OPENCALQUE_${patternNames.size + 1}`)
    }
    return patternNames.get(definition)!
  }
  const hatch = (layer: string, look: Look, laid: HatchLaid, outline: Vec2[], lines: PatternLines[]) => {
    const turn = (laid.turn * Math.PI) / 180
    const [c, s] = [Math.cos(turn), Math.sin(turn)]
    const world = (u: number, v: number): Vec2 => ({ x: laid.origin.x + (u * c - v * s) * laid.step, y: laid.origin.y + (u * s + v * c) * laid.step })
    const definitions = lines.flatMap((family) => {
      const way = ((laid.turn + family.angle) * Math.PI) / 180
      const [dc, ds] = [Math.cos(way), Math.sin(way)]
      const base = world(family.origin?.[0] ?? 0, family.origin?.[1] ?? 0)
      // From one line to the next, as the drawing has it: across, and along where dashes start.
      const shift = family.shift ?? 0
      const next = { x: (-ds * family.gap + dc * shift) * laid.step, y: (dc * family.gap + ds * shift) * laid.step }
      const dashes = (family.dashes ?? []).map((length) => length * laid.step)
      return [53, fine(degrees(-(laid.turn + family.angle))), 43, fine(base.x), 44, fine(-base.y), 45, fine(next.x), 46, fine(-next.y), 79, dashes.length, ...dashes.flatMap((length) => [49, fine(length)])]
    })
    entity('HATCH', layer, look, 'AcDbHatch', [
      ...[10, 0, 20, 0, 30, 0, 210, 0, 220, 0, 230, 1],
      ...[2, patternName(laid.definition), 70, 0, 71, 0, 91, 1],
      ...[92, 3, 72, 0, 73, 1, 93, outline.length, ...outline.flatMap((p) => [10, n(p.x), 20, n(-p.y)]), 97, 0],
      ...[75, 0, 76, 2, 52, fine(degrees(-laid.turn)), 41, fine(laid.step / laid.definition.spacing), 77, 0, 78, lines.length, ...definitions, 98, 0],
    ])
  }
  /** What makes the strokes of one hatch one: what they were laid from, and the shape they are cut to. */
  const hatchKey = (prim: PathPrim): string | null => {
    const laid = prim.hatch
    const outline = prim.clip?.[prim.clip.length - 1]
    if (!laid || !outline) return null
    return [patternName(laid.definition), fine(laid.step), fine(laid.turn), n(laid.origin.x), n(laid.origin.y), prim.clip!.length, ...outline.flatMap((p) => [n(p.x), n(p.y)])].join(' ')
  }

  // The outline of the walls, by layer and look: where its first run would go, and its runs.
  const outlines = new Map<string, { layer: string; look: Look; at: number; runs: { points: Vec2[]; closed: boolean }[] }>()

  /** Everything a piece draws, on its layer. */
  const write = (layer: string, prims: Primitive[], byBlock?: string) => {
    // The strokes of each hatch, by what makes them one: written as a hatch where the first of them comes.
    const written = new Set<string>()
    for (const prim of prims) {
      // In an object's block, what is of the colour of its layer is of the colour of the layer it is inserted on.
      const look = { ...(byBlock !== undefined && prim.stroke === byBlock ? { index: 0, rgb: null } : dxfColour(prim.stroke)), weight: dxfWeight(prim.strokeWidth ?? 1) }
      if (prim.kind === 'path') {
        const key = prim.hatch && prim.texture ? hatchKey(prim) : null
        if (key !== null && written.has(key)) continue
        // Cut to its shape alone, a pattern is a hatch of that shape; cut by more (a crop), it stays strokes.
        const lines = key !== null && prim.clip!.length === 1 ? patternAsLines(prim.hatch!.definition) : null
        if (key !== null && lines && lines.length > 0) {
          written.add(key)
          hatch(layer, look, prim.hatch!, prim.clip![0], lines)
          continue
        }
        // A filled arrow of a dimension, filled as CAD programs fill their own.
        if (owner >= 0 && anonymous[owner] && prim.closed && prim.fill && prim.fill !== 'none' && (prim.points.length === 3 || prim.points.length === 4) && !prim.clip?.length) {
          const [a, b, c, d] = prim.points
          entity('SOLID', layer, look, 'AcDbTrace', [...point(10, a), ...point(11, b), ...point(12, d ?? c), ...point(13, c)])
          continue
        }
        if (prim.stroke === 'none') continue
        if (prim.union) {
          // The outline of walls is joined up across them at the end, as one shape.
          const cut = (a: Vec2, b: Vec2) => outsideMass(mass, a, b, of.get(prim)).flatMap(([from, to]) => clipped(prim.clip)(from, to))
          const key = `${layer}\n${look.index} ${look.rgb} ${look.weight}`
          const outline = outlines.get(key) ?? { layer, look, at: entities.length, runs: [] }
          outlines.set(key, outline)
          for (const each of runsOf(prim.points, !!prim.closed, cut)) outline.runs.push(each)
          continue
        }
        for (const each of runsOf(prim.points, !!prim.closed, clipped(prim.clip))) run(layer, look, each.points, each.closed)
      } else if (prim.kind === 'ellipse') {
        if (prim.stroke === 'none') continue
        if (!prim.clip?.length && Math.abs(prim.rx - prim.ry) < 1e-6) entity('CIRCLE', layer, look, 'AcDbCircle', [...point(10, { x: prim.cx, y: prim.cy }), 40, n(prim.rx)])
        else if (!prim.clip?.length) {
          // Its major axis, from its centre; the minor one is a part of it.
          const turned = prim.rotation ?? 0
          const major = prim.rx >= prim.ry ? rotate({ x: prim.rx, y: 0 }, turned) : rotate({ x: 0, y: prim.ry }, turned)
          entity('ELLIPSE', layer, look, 'AcDbEllipse', [...point(10, { x: prim.cx, y: prim.cy }), ...point(11, major), 210, 0, 220, 0, 230, 1, 40, fine(Math.min(prim.rx, prim.ry) / Math.max(prim.rx, prim.ry)), 41, 0, 42, fine(2 * Math.PI)])
        } else {
          // Cut by a clip outline, it is the polylines left of the line round it.
          const ring = arcPoints({ x: 0, y: 0 }, 1, 0, 360, 72).map((p) => {
            const r = ((prim.rotation ?? 0) * Math.PI) / 180
            const x = p.x * prim.rx
            const y = p.y * prim.ry
            return { x: prim.cx + x * Math.cos(r) - y * Math.sin(r), y: prim.cy + x * Math.sin(r) + y * Math.cos(r) }
          })
          for (const each of runsOf(ring.slice(0, -1), true, clipped(prim.clip))) run(layer, look, each.points, each.closed)
        }
      } else if (prim.kind === 'text') {
        // A text is kept whole or left out, by where it starts. Its weight means nothing.
        if (prim.clip?.some((outline) => !pointInPolygon(prim, outline))) continue
        const codes: (string | number)[] = [...point(10, prim), 40, n(prim.size * DXF_CAP), 1, dxfText(prim.text), 50, n(-(prim.rotation ?? 0))]
        // Centred text needs its alignment point repeated in the second point.
        if (prim.align === 'center' || prim.align === 'right') codes.push(72, prim.align === 'center' ? 1 : 2, ...point(11, prim))
        entity('TEXT', layer, { ...(byBlock !== undefined && prim.stroke === byBlock ? { index: 0, rgb: null } : dxfColour(prim.stroke)), weight: -1 }, 'AcDbText', codes, [100, 'AcDbText'])
      }
    }
  }

  // The dimension styles written, by name: what each sets, and the key that tells two apart.
  const dimensionStyles = new Map<string, { key: string; values: (string | number)[] }>()
  const dimensionStyle = (node: AnyDimension): string => {
    const styled = styledDimension(doc, node as NodeOf<'dimension'>) as AnyDimension
    const size = styled.size ?? DIMENSION_TEXT_SIZE
    const markerSize = styled.markerSize ?? DIMENSION_MARKER_SIZE
    const marker = styled.startMarker ?? (node.type === 'dimension' ? 'tick' : 'arrow')
    const unit = styled.unit ?? 'mm'
    const factor = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8, 'ft-in': 25.4, din: 1 }[unit]
    const decimals = unit === 'ft-in' ? Math.round(Math.log2(styled.fraction ?? 16)) : unit === 'din' ? 0 : (styled.decimals ?? { mm: 0, cm: 1, m: 2, in: 1, ft: 2 }[unit])
    const decimal = styled.decimal ?? doc.settings?.decimal ?? '.'
    const horizontal = styled.textRotation === 'horizontal' ? 1 : 0
    const values: (string | number)[] = [
      ...[3, styled.showUnit && unit !== 'ft-in' && unit !== 'din' ? `<> ${unit}` : '', 40, 1],
      ...[41, n(marker === 'none' ? 0 : markerSize), 42, n(styled.extensionGap ?? 0), 44, n(size * 0.4)],
      ...[73, horizontal, 74, horizontal, 77, { above: 1, center: 0, below: 4 }[styled.textPosition ?? 'above'], 78, unit === 'ft-in' ? 3 : 0],
      ...[140, n(size * DXF_CAP), 142, n(marker === 'tick' ? markerSize / 2 : 0), 144, fine(1 / factor), 147, n(size * 0.3)],
      ...[179, node.type === 'angleDimension' ? (styled.decimals ?? 0) : 0, 271, decimals, 277, unit === 'ft-in' ? 4 : 2, 278, decimal === ',' ? 44 : 46],
    ]
    const key = values.join(' ')
    const named = styled.dimensionStyle === undefined ? undefined : doc.dimensionStyles?.[styled.dimensionStyle]?.name
    const base = tableName(named, 'OpenCalque')
    for (let i = 1; ; i++) {
      const name = i === 1 ? base : `${base} ${i}`
      const known = dimensionStyles.get(name)
      if (known?.key === key) return name
      if (!known && name !== 'Standard') {
        dimensionStyles.set(name, { key, values })
        return name
      }
    }
  }

  /**
   * A dimension as CAD programs have one: what it measures, where its line and its text are, its
   * style, and its picture as drawn here (a block), which they show until it is edited and then
   * draw again from what it measures. A text given in place of the length, or a length written as
   * the DXF cannot (DIN 1356), is written as it is; else the value is the program's own, and
   * follows the dimension as it changes.
   */
  const dimension = (node: AnyDimension, layer: string, prims: Primitive[]) => {
    const styled = styledDimension(doc, node as NodeOf<'dimension'>) as AnyDimension
    const texts = prims.filter((p): p is TextPrim => p.kind === 'text')
    const drawn = prims.find((p) => p.kind !== 'text') ?? texts[0]
    if (!drawn) return
    const block = `*D${blocks.filter((_, i) => anonymous[i]).length + 1}`
    blocks.push(block)
    anonymous.push(true)
    owner = blocks.length - 1
    write(layer, prims)
    owner = -1
    const label = texts[0]
    const middle = label ? add(label, scale(rotate({ x: 0, y: -1 }, label.rotation ?? 0), (label.size * DXF_CAP) / 2)) : { x: 0, y: 0 }
    const fixed = !!styled.text || (node.type !== 'angleDimension' && styled.unit === 'din')
    const said = (fixed && label ? dxfText(label.text) : '<>') + (texts[1] ? `\\X${dxfText(texts[1].text)}` : '')
    const look = { ...dxfColour(drawn.stroke), weight: dxfWeight(drawn.strokeWidth ?? 1) }
    const head = (type: number, at: Vec2, measured: number | null) => [2, block, ...point(10, at), ...point(11, middle), 70, type | 32, 71, 5, ...(measured === null ? [] : [42, fine(measured)]), 1, said === '<>' ? '' : said, 3, dimensionStyle(node)]
    if (node.type === 'dimension') {
      const across = scale(perp(norm(sub(node.b, node.a))), node.offset)
      entity('DIMENSION', layer, look, 'AcDbDimension', head(1, add(node.b, across), dist(node.a, node.b)), [100, 'AcDbAlignedDimension', ...point(13, node.a), ...point(14, node.b)])
    } else if (node.type === 'radialDimension') {
      const { radius, end } = radialGeometry(styled as NodeOf<'radialDimension'>)
      entity('DIMENSION', layer, look, 'AcDbDimension', head(4, node.centre, radius), [100, 'AcDbRadialDimension', ...point(15, node.at), 40, n(dist(end, node.at))])
    } else {
      // Clockwise on the screen from a to b is anticlockwise from b to a once Y points up, as CAD measures.
      entity('DIMENSION', layer, look, 'AcDbDimension', head(5, angleArcMiddle(node), null), [100, 'AcDb3PointAngularDimension', ...point(13, node.b), ...point(14, node.a), ...point(15, node.centre)])
    }
  }

  // The objects written as blocks: each block by what it draws, and the names given, each once.
  // A model of a parametric object is named as the drawing lists it (its kind, and what tells it
  // from the others of its kind), a component's placement after the component.
  const models = variantsOf(pieces.flatMap((piece) => (piece.node.type === 'parametric' && insertedAsBlock(piece.node, registry) ? [piece.node] : [])), registry)
  const modelNames = new Map(models.map((model) => [model.key, variantLabel(model.label, model.detail, options.translate)]))
  const drawnBlocks = new Map<string, string>()
  const blockNames = new Set<string>()
  const shape = (prims: Primitive[]) => prims.map((p) => `${p.kind}${p.kind === 'path' ? p.points.length : ''}`).join(' ')
  /** The block an object is inserted as, written the first time: what it draws placed at the origin, upright and the right way round; null when it cannot be one. */
  const blockOf = (node: NodeOf<'instance'> | NodeOf<'parametric'>, placed: Primitive[]): string | null => {
    const { x: _, y: __, rotation: ___, flipX: ____, ...rest } = node
    const upright = (node.type === 'instance' ? { ...rest, x: 0, y: 0, scale: undefined, scaleX: undefined, scaleY: undefined } : { ...rest, x: 0, y: 0 }) as Node
    const own = nodePrimitives(upright, ctx).filter(keep)
    // What would not draw the same once placed again (walls' outlines, a shape drawn from where it stands) stays lines.
    if (own.length === 0 || own.some((p) => p.kind === 'path' && p.union !== undefined) || shape(own) !== shape(placed)) return null
    const ink = resolveColor(doc, node.layer === undefined ? undefined : doc.layers[node.layer]?.color)
    const key = JSON.stringify(own.map((p) => ({ ...p, stroke: p.stroke === ink ? null : p.stroke, fill: p.fill === ink ? null : p.fill })))
    const known = drawnBlocks.get(key)
    if (known) return known
    const base = tableName(node.type === 'instance' ? labelOfComponent(doc, node.component) : (modelNames.get(variantKey(node, registry)) ?? node.kind), 'Object')
    let name = base
    for (let i = 2; blockNames.has(name.toLowerCase()); i++) name = `${base} ${i}`
    blockNames.add(name.toLowerCase())
    drawnBlocks.set(key, name)
    blocks.push(name)
    anonymous.push(false)
    owner = blocks.length - 1
    write('0', own, ink)
    owner = -1
    return name
  }

  for (const piece of pieces) {
    const layer = layerOf(piece.node)
    const node = piece.node
    const block = piece.prims.length > 0 && insertedAsBlock(node, registry) ? blockOf(node, piece.prims) : null
    if (block !== null && (node.type === 'instance' || node.type === 'parametric')) {
      const size = node.type === 'instance' ? (node.scale ?? 1) : 1
      const across = node.type === 'instance' ? size * (node.scaleX ?? 1) : 1
      const down = node.type === 'instance' ? size * (node.scaleY ?? 1) : 1
      // Mirrored left to right as its own X turns over, then turned: anticlockwise once Y points up.
      entity('INSERT', layer, null, 'AcDbBlockReference', [2, block, ...point(10, node), 41, fine(node.flipX ? -across : across), 42, fine(down), 43, 1, 50, fine(degrees(-(node.rotation ?? 0)))])
    } else if (DIMENSIONS.has(node.type) && piece.prims.length > 0) dimension(node as AnyDimension, layer, piece.prims)
    else write(layer, piece.prims)
  }

  // The outline of the walls, each run joined to those it meets end to end, put where the first was.
  for (const { layer, look, at, runs } of [...outlines.values()].reverse()) {
    const before = entities.length
    for (const each of joinedRuns(runs)) run(layer, look, each.points, each.closed)
    entities.splice(at, 0, ...entities.splice(before))
  }

  // Each layer's weight is the one most of its lines have; theirs is then ByLayer, as is the colour of those of the layer's colour.
  const weights = new Map<string, Map<number, number>>()
  for (const { layer, look, owner: of } of entities) {
    if (!look || look.weight < 0 || (of >= 0 && !anonymous[of])) continue
    const counts = weights.get(layer) ?? new Map<number, number>()
    counts.set(look.weight, (counts.get(look.weight) ?? 0) + 1)
    weights.set(layer, counts)
  }
  const weightOf = (layer: string) => [...(weights.get(layer) ?? [])].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? -3

  // Every object has a handle, and says whose it is (`330`): the handles are numbered as they are written.
  let next = 0x10
  const handle = () => (next++).toString(16).toUpperCase()
  const body: (string | number)[] = []
  const table = (name: string, records: (owner: string) => (string | number)[][], extra: (handles: string[]) => (string | number)[] = () => []) => {
    const own = handle()
    const written = records(own)
    body.push(0, 'TABLE', 2, name, 5, own, 330, 0, 100, 'AcDbSymbolTable', 70, written.length, ...extra(written.map((record) => String(record[3]))))
    for (const record of written) body.push(...record)
    body.push(0, 'ENDTAB')
  }
  const record = (type: string, owner: string, subclass: string, codes: (string | number)[], key = 5) => [0, type, key, handle(), 330, owner, 100, 'AcDbSymbolTableRecord', 100, subclass, ...codes]
  const model = handle()
  const paper = handle()
  const owners = blocks.map(() => handle())
  const ownerOf = (index: number) => (index < 0 ? model : owners[index])
  let standard = ''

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
  table('STYLE', (owner) => {
    const one = record('STYLE', owner, 'AcDbTextStyleTableRecord', [2, 'Standard', 70, 0, 40, 0, 41, 1, 50, 0, 71, 0, 42, 1, 3, 'txt', 4, ''])
    standard = String(one[3])
    return [one]
  })
  table('VIEW', () => [])
  table('UCS', () => [])
  table('APPID', (owner) => [record('APPID', owner, 'AcDbRegAppTableRecord', [2, 'ACAD', 70, 0])])
  table(
    'DIMSTYLE',
    (owner) => [
      record('DIMSTYLE', owner, 'AcDbDimStyleTableRecord', [2, 'Standard', 70, 0, 340, standard], 105),
      ...[...dimensionStyles].map(([name, { values }]) => record('DIMSTYLE', owner, 'AcDbDimStyleTableRecord', [2, name, 70, 0, ...values, 340, standard], 105)),
    ],
    (handles) => [100, 'AcDbDimStyleTable', 71, handles.length, ...handles.flatMap((one) => [340, one])],
  )
  // The block records' own handles were taken first, for the entities to name their owner.
  const blockRecords = handle()
  const named: [string, string][] = [[model, '*Model_Space'], [paper, '*Paper_Space'], ...blocks.map((name, i): [string, string] => [owners[i], name])]
  body.push(0, 'TABLE', 2, 'BLOCK_RECORD', 5, blockRecords, 330, 0, 100, 'AcDbSymbolTable', 70, named.length)
  for (const [own, name] of named) body.push(0, 'BLOCK_RECORD', 5, own, 330, blockRecords, 100, 'AcDbSymbolTableRecord', 100, 'AcDbBlockTableRecord', 2, name, 70, 0, 280, 1, 281, 0)
  body.push(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS')

  const writeEntity = ({ type, layer, look, subclass, codes, after, owner }: Entity) => {
    const shown = layers.get(layer)!
    // In an object's block, on layer 0, what is ByLayer takes after the layer it is inserted on: its colour when it is of that colour, else its own, and its weight always.
    const inObject = owner >= 0 && !anonymous[owner]
    const ownColour = look && (inObject ? look.index !== 0 : look.index !== shown.index || look.rgb !== shown.rgb)
    const ownWeight = look && look.weight >= 0 && (inObject || look.weight !== weightOf(layer))
    body.push(0, type, 5, handle(), 330, ownerOf(owner), 100, 'AcDbEntity', 8, layer)
    if (ownColour) body.push(62, look.index)
    if (ownWeight) body.push(370, look.weight)
    if (ownColour && look.rgb !== null) body.push(420, look.rgb)
    body.push(100, subclass, ...codes, ...(after ?? []))
  }
  named.forEach(([own, name], i) => {
    // An anonymous block (a dimension's picture) says so.
    const flags = i >= 2 && anonymous[i - 2] ? 1 : 0
    body.push(0, 'BLOCK', 5, handle(), 330, own, 100, 'AcDbEntity', 8, 0, 100, 'AcDbBlockBegin', 2, name, 70, flags, 10, 0, 20, 0, 30, 0, 3, name, 1, '')
    if (i >= 2) for (const one of entities) if (one.owner === i - 2) writeEntity(one)
    body.push(0, 'ENDBLK', 5, handle(), 330, own, 100, 'AcDbEntity', 8, 0, 100, 'AcDbBlockEnd')
  })
  body.push(0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES')
  for (const one of entities) if (one.owner < 0) writeEntity(one)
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

/** What a component is called in a block's name: its name, else what it is. */
function labelOfComponent(doc: Document, id: string): string {
  const component = doc.nodes[id]
  return component?.name ?? 'Component'
}
