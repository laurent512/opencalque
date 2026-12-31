import { parseColor } from './colors'
import { deflate } from './deflate'
import { span } from './perf'
import { boundsTouch, rotate, type Vec2 } from './geometry'
import { decodePng } from './png'
import { isVisible, leavesOf, rootOf } from './document'
import { nodePrimitives } from './kinds'
import { HELVETICA_WIDTHS, PRINT_MM_PER_PIXEL, pictureTiles, primitiveBounds, printedPrims, runLook, textRuns, type Primitive } from './primitives'
import type { Registry } from './registry'
import { buildScene, paintOrder, printedScene, type PaintStep } from './scene'
import type { Document, NodeOf } from './schema'
import { hasRtl, visualRuns } from './rtl'
import { hasThaiMarks, placeThai } from './thai'
import { readTrueType, type TrueTypeFont } from './truetype'

/**
 * Exports papers as PDF pages at their true size: an A3 at 1:50 comes out as an A3 on which one
 * metre of the plan measures 20 mm. The drawing stays vector, so it prints sharp at any size.
 *
 * The file is written here from scratch, with no library: a PDF is a list of numbered objects
 * followed by a table of where each one starts. Text uses the fonts every PDF reader has, so
 * nothing needs embedding: Helvetica, Times or Courier, each plain or bold, chosen from the
 * text's own font. Those know only Western European letters; a text with any other (Chinese,
 * Greek, Polish…) is printed in TrueType fonts given to `toPDF`, of which only the glyphs used are
 * embedded. JPEG pictures are taken as they are; PNG ones are read into plain pixels. Everything
 * else is compressed (`deflate`), unless asked not to be. A picture can be given in place of one
 * of the drawing's, smaller, for a smaller file (`pictures`): the vector drawing never changes.
 */

/**
 * The fonts a text can print in, in the order they are numbered: each family upright (F1 to F6),
 * plain then bold, then slanted (F7 to F12), as parts of a text set in italics need.
 */
const FONTS = [
  'Helvetica',
  'Helvetica-Bold',
  'Times-Roman',
  'Times-Bold',
  'Courier',
  'Courier-Bold',
  'Helvetica-Oblique',
  'Helvetica-BoldOblique',
  'Times-Italic',
  'Times-BoldItalic',
  'Courier-Oblique',
  'Courier-BoldOblique',
]

/** Which of the fonts stands for a CSS font family, and how wide its letters run compared with Helvetica's. */
function fontFor(family: string | undefined, bold: boolean | undefined, italic?: boolean): { index: number; fixed: boolean; widen: number } {
  const name = (family ?? '').toLowerCase()
  const mono = /mono|courier|consol/.test(name)
  const serif = !mono && /(^|[^-])\bserif|times|georgia|garamond/.test(name.replace(/sans-serif/g, ''))
  const narrow = /narrow|condensed/.test(name)
  // Only Helvetica's widths are known here; the others are told apart well enough to centre a text.
  return { index: (italic ? 6 : 0) + (mono ? 4 : serif ? 2 : 0) + (bold ? 1 : 0), fixed: mono, widen: (serif ? 0.92 : 1) * (bold && !mono ? 1.06 : 1) * (narrow ? 0.82 : 1) }
}

/** Points per millimetre: a PDF measures in 1/72 of an inch. */
const POINT = 72 / 25.4
/** What one screen pixel of line weight becomes on paper, in points. */
const WEIGHT = PRINT_MM_PER_PIXEL * POINT

/** Characters outside Latin-1 that the standard encoding has all the same, and where. */
const SPECIAL: Record<string, number> = { '€': 0x80, '…': 0x85, 'Œ': 0x8c, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '–': 0x96, '—': 0x97, 'œ': 0x9c }

/** Whether the standard fonts have a sign for every character of a text. */
const printable = (text: string) => [...text].every((char) => SPECIAL[char] || (char >= ' ' && char <= '~') || (char >= ' ' && char <= 'ÿ'))

/** A text as the bytes Helvetica's standard encoding uses, with "?" for what it has no sign for. */
function encode(text: string): number[] {
  return [...text].map((char) => {
    const code = char.charCodeAt(0)
    if (SPECIAL[char]) return SPECIAL[char]
    return (code >= 32 && code < 127) || (code >= 160 && code < 256) ? code : 63
  })
}
/** How wide a text is in Helvetica at a given size. Accented letters are taken as about a lower-case letter wide. */
const textWidth = (bytes: number[], size: number) => bytes.reduce((sum, b) => sum + (b >= 32 && b < 127 ? HELVETICA_WIDTHS[b - 32] : 556), 0) * (size / 1000)

const n = (value: number) => String(Math.round(value * 1000) / 1000)

function fromBase64(text: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '')
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4))
  let bits = 0
  let held = 0
  let at = 0
  for (const char of clean) {
    held = (held << 6) | alphabet.indexOf(char)
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[at++] = (held >> bits) & 0xff
    }
  }
  return out.subarray(0, at)
}

/** The pixel size and number of colour channels of a JPEG, read from its header. */
function jpegInfo(bytes: Uint8Array): { width: number; height: number; channels: number } | null {
  for (let i = 2; i + 9 < bytes.length; ) {
    if (bytes[i] !== 0xff) return null
    const marker = bytes[i + 1]
    const length = (bytes[i + 2] << 8) | bytes[i + 3]
    // The "start of frame" markers hold the size; C4, C8 and CC are other things.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8], channels: bytes[i + 9] }
    }
    i += 2 + length
  }
  return null
}

type Paper = NodeOf<'paper'>

/** A font embedded for texts the standard fonts cannot print, and the glyphs used from it so far. */
interface Embedded {
  font: TrueTypeFont
  /** Each glyph used, by its number in the font; it is numbered in the PDF by its place here. Glyph 0, the "missing" one, is first. */
  glyphs: number[]
  numbers: Map<number, number>
  /** The character each glyph stands for, so the text can be searched and copied. */
  characters: string[]
}

/**
 * A text cut into runs, each drawn by the first of the fonts that has its characters: the font's
 * place in the list and the numbers its glyphs have in the PDF, which are added to those embedded
 * the first time. A character none of them has is the first font's "missing" glyph. A Thai vowel or
 * tone mark that has to move (`placeThai`) is a run of its own, `dx` and `dy` saying how far, in
 * shares of the size.
 */
function runsOf(fonts: Embedded[], text: string): { font: number; numbers: number[]; dx: number; dy: number }[] {
  const runs: { font: number; numbers: number[]; dx: number; dy: number }[] = []
  const owner = (char: string) => Math.max(0, fonts.findIndex((embedded) => embedded.font.glyph(char.codePointAt(0)!) !== 0))
  const box = (char: string) => {
    const { font } = fonts[owner(char)]
    return (font.box(font.glyph(char.codePointAt(0)!))?.map((value) => value / font.unitsPerEm) ?? null) as [number, number, number, number] | null
  }
  for (const { char, dx, dy } of hasThaiMarks(text) ? placeThai(text, box) : [...text].map((char) => ({ char, dx: 0, dy: 0 }))) {
    const code = char.codePointAt(0)!
    const font = owner(char)
    const embedded = fonts[font]
    const glyph = embedded.font.glyph(code)
    let number = embedded.numbers.get(glyph)
    if (number === undefined) {
      number = embedded.glyphs.push(glyph) - 1
      embedded.numbers.set(glyph, number)
      embedded.characters.push(char)
    }
    const last = runs[runs.length - 1]
    if (last?.font === font && ![dx, dy, last.dx, last.dy].some(Boolean)) last.numbers.push(number)
    else runs.push({ font, numbers: [number], dx, dy })
  }
  return runs
}

/** A picture read to be embedded: a JPEG as it is; anything else as plain pixels, three bytes each. */
interface Picture {
  bytes: Uint8Array
  width: number
  height: number
  channels: number
  jpeg: boolean
}

/** A picture's data URL read, or null when it is of a kind not embedded or cannot be read (damaged, an interlaced PNG). */
function readPicture(href: string): Picture | null {
  const [, format, data] = /^data:image\/(jpeg|png);base64,(.*)$/s.exec(href) ?? []
  if (!data) return null
  const bytes = fromBase64(data)
  if (format === 'jpeg') {
    const info = jpegInfo(bytes)
    return info && { bytes, ...info, jpeg: true }
  }
  try {
    const pixels = decodePng(bytes)
    return pixels && { bytes: pixels.rgb, width: pixels.width, height: pixels.height, channels: 3, jpeg: false }
  } catch {
    return null
  }
}

/** Everything a page's drawing commands refer to by name. Shared by all the pages of a file. */
interface Resources {
  /** Opacities in use, as "fill stroke" keys, in the order they were first needed. */
  alphas: string[]
  /** Each picture by its data URL, read: a picture used on several pages is stored once. */
  images: { href: string; picture: Picture }[]
  /** The place of each picture already added, by its data URL. */
  imageByHref: Map<string, number>
  /** The fonts given for what the standard ones cannot print, in the order they are tried. */
  fonts: Embedded[]
  /** The layers of the drawing that pages draw on, each once, as the PDF's layers (`/OC /L<n>`): their id and name. */
  layers: { id: string; name: string }[]
  /** How colours print (`PdfColours`). */
  colours: PdfColours
}

/**
 * How the colours of the sheets print: as they are; in shades of grey; or with black lines, as
 * architects print plans: every line and text black (but white ones, which mask), fills and
 * pictures in shades of grey.
 */
export type PdfColours = 'colour' | 'grey' | 'black'

/** How light a colour is, from 0 to 1, as the eye sees it. */
const lightness = (c: { r: number; g: number; b: number }) => 0.299 * c.r + 0.587 * c.g + 0.114 * c.b

/** A colour as it prints in these colours: for a line (a stroke, a text) or for a fill. */
function tone<C extends { r: number; g: number; b: number; a: number }>(colour: C, colours: PdfColours, line: boolean): C {
  if (colours === 'colour') return colour
  const grey = lightness(colour)
  if (colours === 'black' && line && grey < 0.98) return { ...colour, r: 0, g: 0, b: 0 }
  return { ...colour, r: grey, g: grey, b: grey }
}

/** The drawing commands for one paper: what lies on it, brought to the page's own measure. */
function pageContent(doc: Document, paper: Paper, registry: Registry, resources: Resources, marks = false): { width: number; height: number; commands: string; pictures: DraftPage['pictures']; layers: number[] } {
  const perMm = POINT / (paper.scale ?? 100)
  const pictures: DraftPage['pictures'] = []
  const height = paper.height * perMm
  const at = (p: Vec2) => `${n((p.x - paper.x) * perMm)} ${n(height - (p.y - paper.y) * perMm)}`
  const out: string[] = []
  const alpha = (fill: number, stroke: number, always = false) => {
    if (fill >= 1 && stroke >= 1 && !always) return
    const key = `${n(fill)} ${n(stroke)}`
    if (!resources.alphas.includes(key)) resources.alphas.push(key)
    out.push(`/GS${resources.alphas.indexOf(key) + 1} gs`)
  }
  const outline = (points: Vec2[], closed: boolean) => out.push(points.map((p, i) => `${at(p)} ${i === 0 ? 'm' : 'l'}`).join(' ') + (closed ? ' h' : ''))

  const paint = ({ prim, stroke, fill, widthScale, widthExtra, seam }: PaintStep) => {
    out.push('q')
    for (const clip of prim.clip ?? []) {
      outline(clip, true)
      out.push('W n')
    }
    if (prim.kind === 'text') {
      const black = { r: 0, g: 0, b: 0, a: 1 }
      const base = tone(parseColor(prim.stroke) ?? black, resources.colours, true)
      // A condensed face has no standard font: Helvetica is squeezed sideways instead.
      const narrow = /narrow|condensed/i.test(prim.font ?? '')
      const squeeze = narrow ? ' 82 Tz' : ''
      const embed = !printable(prim.text) && resources.fonts.length > 0
      // Each run (all the text, when it has none set apart): how it is set, then shown, and how
      // wide it comes out. Runs follow one another in one text object, as words do.
      // A line in Arabic or Hebrew, shaped and put in the order it shows: the fonts draw letters one by one, left to right.
      const ordered = embed && hasRtl(prim.text) ? visualRuns(textRuns(prim)) : textRuns(prim)
      const pieces = ordered.map((run) => {
        const look = runLook(prim, run)
        const size = look.size * perMm
        const ink = run.color === undefined ? base : tone(parseColor(run.color) ?? base, resources.colours, true)
        let setting: string
        let shown: string
        let wide: number
        if (embed) {
          // The given fonts stand for every family, upright. Bold is made by outlining the letters in their own colour.
          const runs = runsOf(resources.fonts, run.text)
          const advance = runs.reduce((sum, { font, numbers }) => {
            const embedded = resources.fonts[font]
            return sum + numbers.reduce((width, number) => width + embedded.font.advance(embedded.glyphs[number]), 0) / embedded.font.unitsPerEm
          }, 0)
          wide = advance * size * (narrow ? 0.82 : 1)
          setting = look.bold ? ` 2 Tr ${n(size * 0.035)} w ${n(ink.r)} ${n(ink.g)} ${n(ink.b)} RG` : prim.runs ? ' 0 Tr' : ''
          shown = runs
            .map(({ font, numbers, dx, dy }) => {
              const letters = `<${numbers.map((number) => number.toString(16).padStart(4, '0')).join('')}>`
              // Raised by `Ts`, and moved along by numbers of a `TJ` that take back what they gave: the pen is then where it would have been.
              return `/F${FONTS.length + font + 1} ${n(size)} Tf${dy ? ` ${n(dy * size)} Ts` : ''} ${dx ? `[${n(-dx * 1000)} ${letters} ${n(dx * 1000)}] TJ` : `${letters} Tj`}${dy ? ' 0 Ts' : ''}`
            })
            .join(' ')
        } else {
          const bytes = encode(run.text)
          const font = fontFor(prim.font, look.bold, look.italic)
          wide = font.fixed ? bytes.length * 0.6 * size : textWidth(bytes, size) * font.widen
          setting = ` /F${font.index + 1} ${n(size)} Tf`
          shown = `(${bytes.map((b) => (b === 40 || b === 41 || b === 92 ? `\\${String.fromCharCode(b)}` : b < 127 ? String.fromCharCode(b) : `\\${b.toString(8)}`)).join('')}) Tj`
        }
        return { run, size, ink, setting, shown, wide }
      })
      const wide = pieces.reduce((sum, piece) => sum + piece.wide, 0)
      const turn = ((prim.rotation ?? 0) * Math.PI) / 180
      // The page's Y runs up where the drawing's runs down, so a clockwise turn there is the opposite one here.
      const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
      const back = prim.align === 'center' ? wide / 2 : prim.align === 'right' ? wide : 0
      const x = (prim.x - paper.x) * perMm - back * cos
      const y = height - (prim.y - paper.y) * perMm + back * sin
      const matrix = `${n(cos)} ${n(-sin)} ${n(sin)} ${n(cos)} ${n(x)} ${n(y)}`
      // Letters drawn bold are outlined in their own colour, and see-through as they are.
      alpha(base.a, base.a)
      if (!prim.runs) {
        const [{ setting, shown }] = pieces
        out.push(`BT${squeeze}${setting} ${n(base.r)} ${n(base.g)} ${n(base.b)} rg ${matrix} Tm ${shown} ET`)
      } else {
        out.push(`BT${squeeze} ${matrix} Tm`)
        for (const { ink, setting, shown } of pieces) {
          if (ink.a !== base.a) alpha(ink.a, ink.a, true)
          out.push(`${n(ink.r)} ${n(ink.g)} ${n(ink.b)} rg${setting} ${shown}`)
          if (ink.a !== base.a) alpha(base.a, base.a, true)
        }
        out.push('ET')
        // Lines under and through runs, in the text's own frame, where each run was set.
        const lines: string[] = []
        let along = 0
        for (const { run, size, ink, wide: width } of pieces) {
          const thick = size * 0.06
          const bars = [run.underline ? -size * 0.12 - thick : null, run.strike ? size * 0.3 - thick / 2 : null].filter((at): at is number => at !== null)
          for (const at of bars) lines.push(`${n(ink.r)} ${n(ink.g)} ${n(ink.b)} rg ${n(along)} ${n(at)} ${n(width)} ${n(thick)} re f`)
          along += width
        }
        if (lines.length > 0) out.push(`q ${matrix} cm`, ...lines, 'Q')
      }
    } else if (prim.kind === 'image') {
      let index = resources.imageByHref.get(prim.href)
      // A picture that cannot be read is left out, like any other kind of picture.
      const picture = index === undefined ? readPicture(prim.href) : null
      if (picture) {
        index = resources.images.push({ href: prim.href, picture }) - 1
        resources.imageByHref.set(prim.href, index)
      }
      if (index !== undefined) {
        const scale = paper.scale ?? 100
        const printed = pictures.find((each) => each.index === index) ?? pictures[pictures.push({ index, width: 0, height: 0 }) - 1]
        printed.width = Math.max(printed.width, Math.abs(prim.width) / scale)
        printed.height = Math.max(printed.height, Math.abs(prim.height) / scale)
        // A picture is drawn in a unit square whose corner is its bottom left: place that square on the picture.
        const across = rotate({ x: prim.width, y: 0 }, prim.rotation ?? 0)
        const down = rotate({ x: 0, y: prim.height }, prim.rotation ?? 0)
        const x = (prim.x + down.x - paper.x) * perMm
        const y = height - (prim.y + down.y - paper.y) * perMm
        alpha(prim.opacity ?? 1, 1)
        out.push(`${n(across.x * perMm)} ${n(-across.y * perMm)} ${n(-down.x * perMm)} ${n(down.y * perMm)} ${n(x)} ${n(y)} cm /Im${index + 1} Do`)
      }
    } else {
      const fillColour = fill ? parseColor(prim.fill) : null
      const strokeColour = stroke ? parseColor(prim.stroke ?? '#000000') : null
      const filled = fillColour && tone(fillColour, resources.colours, false)
      const inked = strokeColour && tone(strokeColour, resources.colours, true)
      // Touching fills are grown by a hairline in their own colour, as on screen, so no gap shows between them.
      const edge = inked ?? (filled && seam > 0 ? filled : null)
      const weight = inked ? ((prim.strokeWidth ?? 1) * widthScale + widthExtra) * WEIGHT : seam * WEIGHT
      if (filled || edge) {
        alpha(filled?.a ?? 1, edge?.a ?? 1)
        if (filled) out.push(`${n(filled.r)} ${n(filled.g)} ${n(filled.b)} rg`)
        if (edge) out.push(`${n(edge.r)} ${n(edge.g)} ${n(edge.b)} RG ${n(weight)} w${widthExtra > 0 ? ' 1 j' : ''}${inked && prim.dash ? ` [${prim.dash.map((d) => n(d * WEIGHT * 1.5)).join(' ')}] 0 d` : ''}`)
        if (prim.kind === 'ellipse') {
          // Four curves; 0.5523 is how far their handles reach for a quarter of a circle.
          const k = 0.5523
          const point = (x: number, y: number) => at({ x: prim.cx + rotate({ x: x * prim.rx, y: y * prim.ry }, prim.rotation ?? 0).x, y: prim.cy + rotate({ x: x * prim.rx, y: y * prim.ry }, prim.rotation ?? 0).y })
          out.push(
            `${point(1, 0)} m ${point(1, k)} ${point(k, 1)} ${point(0, 1)} c ${point(-k, 1)} ${point(-1, k)} ${point(-1, 0)} c ${point(-1, -k)} ${point(-k, -1)} ${point(0, -1)} c ${point(k, -1)} ${point(1, -k)} ${point(1, 0)} c h`,
          )
        } else outline(prim.points, prim.closed ?? false)
        out.push(filled && edge ? 'B' : filled ? 'f' : 'S')
      }
    }
    out.push('Q')
  }

  // Each run of steps on one layer of the drawing is marked as on that PDF layer, which a reader
  // can switch off. The outline of merged shapes (walls) is on their layer when they share one.
  const layerOf = new Map<Primitive, string | undefined>()
  const prims = drawnOnSheet(doc, paper, registry, marks, layerOf)
  const mergedLayers = new Set(prims.filter((p) => p.kind === 'path' && p.union && !p.backdrop).map((p) => layerOf.get(p)))
  const mergedLayer = mergedLayers.size === 1 ? [...mergedLayers][0] : undefined
  const used = new Set<number>()
  let open: number | null = null
  for (const step of paintOrder(prims)) {
    const id = layerOf.has(step.prim) ? layerOf.get(step.prim) : mergedLayer
    let index: number | null = null
    if (id !== undefined && doc.layers[id]) {
      index = resources.layers.findIndex((layer) => layer.id === id)
      if (index < 0) index = resources.layers.push({ id, name: doc.layers[id].name }) - 1
    }
    if (index !== open) {
      if (open !== null) out.push('EMC')
      if (index !== null) {
        out.push(`/OC /L${index + 1} BDC`)
        used.add(index)
      }
      open = index
    }
    paint(step)
  }
  if (open !== null) out.push('EMC')
  return { width: paper.width * perMm, height, commands: out.join('\n'), pictures, layers: [...used] }
}

/**
 * What is on a sheet, without the other sheets: the page is the paper. All that is on its page is
 * taken, the paper being in a group or not; a group that holds papers draws them, so what it holds
 * is taken one by one, without the papers but this one.
 */
export function sheetPrimitives(doc: Document, paper: Paper, registry: Registry, marks = false, layerOf?: Map<Primitive, string | undefined>): Primitive[] {
  const page = rootOf(doc, paper.parent)?.id ?? paper.parent!
  const ctx = { doc, registry, depth: 0 }
  // Each primitive is on the layer of what draws it, as the DXF has it: the node on the page, or each node a group of papers holds.
  const shown = (prims: Primitive[], layer: string | undefined) => {
    const kept = (marks ? prims : printedPrims(prims)).filter((p) => p.backdrop !== true)
    if (layerOf) for (const prim of kept) layerOf.set(prim, layer)
    return kept
  }
  return printedScene(buildScene(doc, page, registry), marks).flatMap((item) => {
    if (item.node.type === 'paper') return item.id === paper.id ? shown(item.prims, item.node.layer) : []
    if (item.node.type !== 'group') return shown(item.prims, item.node.layer)
    const held = leavesOf(doc, item.id).filter((leaf) => isVisible(doc, leaf))
    if (!held.some((leaf) => leaf.type === 'paper')) return shown(item.prims, item.node.layer)
    return held.flatMap((leaf) => (leaf.type === 'paper' && leaf.id !== paper.id ? [] : shown(nodePrimitives(leaf, ctx), leaf.layer)))
  })
}

/**
 * What a sheet draws, one by one: a shape filled with a picture as its tiles, and without the
 * pictures that lie off the sheet, which nobody would see and would only make the file heavier.
 */
export function drawnOnSheet(doc: Document, paper: Paper, registry: Registry, marks = false, layerOf?: Map<Primitive, string | undefined>): Primitive[] {
  const sheet = { minX: paper.x, minY: paper.y, maxX: paper.x + paper.width, maxY: paper.y + paper.height }
  return sheetPrimitives(doc, paper, registry, marks, layerOf)
    .flatMap((prim) => {
      if (!prim.picture) return [prim]
      const tiles = pictureTiles(prim)
      if (layerOf) for (const tile of tiles) layerOf.set(tile, layerOf.get(prim))
      return tiles
    })
    .filter((prim) => {
      if (prim.kind !== 'image') return true
      const bounds = primitiveBounds(prim)
      return bounds !== null && boundsTouch(bounds, sheet)
    })
}

/** The papers to export: those given, in that order, or every paper of the document, page by page. */
function papersOf(doc: Document, paperIds?: string[]): Paper[] {
  const all = Object.values(doc.nodes).filter((node): node is Paper => node.type === 'paper')
  return paperIds ? paperIds.flatMap((id) => all.filter((paper) => paper.id === id)) : all.sort((a, b) => (a.parent === b.parent ? (a.order < b.order ? -1 : 1) : 0))
}

/**
 * The characters, each once, of the texts on these papers that the standard fonts cannot print:
 * what the fonts given to `toPDF` should have. None means no font is needed. Fonts can be large:
 * this tells which to load, if any.
 */
export function pdfFontCharacters(doc: Document, registry: Registry, paperIds?: string[]): string[] {
  const texts = papersOf(doc, paperIds).flatMap((paper) => sheetPrimitives(doc, paper, registry).flatMap((prim) => (prim.kind === 'text' && !printable(prim.text) ? [prim.text] : [])))
  return [...new Set(texts.flatMap((text) => [...text]))].filter((char) => !printable(char))
}

/**
 * The fonts the app ships (`fonts/<name>-Regular.ttf`) that a PDF of these characters tries, in
 * order: Thai, Arabic and Hebrew each in a font of its own, loaded only for a text that has them. Chinese, Japanese and Korean share many characters but draw them differently, so the
 * text's language decides which comes first: Japanese when it has kana or the interface is in
 * Japanese, Korean when it has Hangul or the interface is in Korean, Chinese otherwise.
 */
export function pdfFontNames(characters: string[], language?: string): string[] {
  const japanese = language === 'ja' || characters.some((char) => /[぀-ヿ]/.test(char))
  const korean = language === 'ko' || characters.some((char) => /[ᄀ-ᇿ㄰-㆏ꥠ-꥿가-퟿]/.test(char))
  const arabic = characters.some((char) => /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻾]/.test(char))
  const hebrew = characters.some((char) => /[֐-׿יִ-ﭏ]/.test(char))
  const thai = characters.some((char) => /[\u0e00-\u0e7f]/.test(char))
  return ['NotoSans', ...(thai ? ['NotoSansThai'] : []), ...(arabic ? ['NotoSansArabic'] : []), ...(hebrew ? ['NotoSansHebrew'] : []), ...(japanese ? ['NotoSansJP'] : []), ...(korean ? ['NotoSansKR'] : []), 'NotoSansSC']
}

export interface PdfOptions {
  /**
   * TrueType fonts (the bytes of `.ttf` files) for texts the standard fonts cannot print: Chinese,
   * Greek, Polish… Each character is taken from the first that has it, and only the glyphs used are
   * embedded. Without them, those characters print as "?".
   */
  fonts?: Uint8Array[]
  /** The marks drawn to work with (the eyes of viewpoints, the lines of views), printed too, as on screen. */
  marks?: boolean
  /**
   * Pictures to embed in place of the drawing's, by the data URL of the one each stands for: the
   * same picture with fewer pixels, or as a JPEG, for a smaller file (`pdfPictures` says which
   * there are and how large each prints). Where it is drawn and how large does not change.
   */
  pictures?: ReadonlyMap<string, string>
  /** Whether what can be is compressed, as it is unless this is false: a file several times smaller, read the same. */
  compress?: boolean
  /** Filled in with the bytes each picture takes in the file, by the data URL of the drawing's: what a smaller one would save. */
  measured?: Map<string, number>
  /** How the colours print: as they are (the default), in greys, or with black lines (`PdfColours`). A JPEG picture is left as it is: give a grey one in its place (`pictures`). */
  colours?: PdfColours
  /** The names of the pages in the reader's bookmarks, one for each page written: by default, the name of its paper, else its number. */
  outline?: string[]
}

/** A picture on the sheets of a PDF: its pixels, and the most room it takes on one, in millimetres of paper. */
export interface PdfPicture {
  href: string
  width: number
  height: number
  printed: { width: number; height: number }
}

/** The pixel size of a picture, read from the header of its data URL: only JPEG and PNG ones are printed. */
function pictureSize(href: string): { width: number; height: number } | null {
  const [, format, data] = /^data:image\/(jpeg|png);base64,(.*)$/s.exec(href) ?? []
  if (!data) return null
  if (format === 'jpeg') return jpegInfo(fromBase64(data))
  // A PNG's size is in its header, past its signature and the header's length and name: 24 bytes are 32 in base64.
  const head = fromBase64(data.slice(0, 32))
  if (head.length < 24) return null
  const u32 = (i: number) => ((head[i] << 24) | (head[i + 1] << 16) | (head[i + 2] << 8) | head[i + 3]) >>> 0
  return { width: u32(16), height: u32(20) }
}

/**
 * The pictures on these papers (every paper, without any given), each once: how many pixels it has
 * and how large it prints where it prints largest. What a smaller copy of each needs, for a lighter
 * PDF: a picture 100 mm wide on paper is sharp at 300 dpi with 1181 pixels across.
 */
export function pdfPictures(doc: Document, registry: Registry, paperIds?: string[], options: { marks?: boolean } = {}): PdfPicture[] {
  const found = new Map<string, PdfPicture>()
  for (const paper of papersOf(doc, paperIds)) {
    const scale = paper.scale ?? 100
    for (const prim of drawnOnSheet(doc, paper, registry, options.marks)) {
      if (prim.kind !== 'image') continue
      let picture = found.get(prim.href)
      if (!picture) {
        const size = pictureSize(prim.href)
        if (!size) continue
        picture = { href: prim.href, ...size, printed: { width: 0, height: 0 } }
        found.set(prim.href, picture)
      }
      picture.printed.width = Math.max(picture.printed.width, Math.abs(prim.width) / scale)
      picture.printed.height = Math.max(picture.printed.height, Math.abs(prim.height) / scale)
    }
  }
  return [...found.values()]
}

/**
 * Pixels laid out for a PDF's "PNG predictor": each line behind a byte saying how it was filtered,
 * the filter that leaves the smallest numbers chosen line by line, as PNG encoders do. Compressed,
 * a view's flat colours and smooth shades come out far smaller than the pixels themselves.
 */
function predicted(pixels: Uint8Array, width: number, channels: number): Uint8Array {
  const stride = width * channels
  const height = Math.floor(pixels.length / stride)
  const out = new Uint8Array((stride + 1) * height)
  const trial = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const row = y * stride
    let best = Infinity
    for (let filter = 0; filter <= 4; filter++) {
      let cost = 0
      for (let x = 0; x < stride; x++) {
        const value = pixels[row + x]
        const left = x >= channels ? pixels[row + x - channels] : 0
        const up = y > 0 ? pixels[row + x - stride] : 0
        const corner = x >= channels && y > 0 ? pixels[row + x - stride - channels] : 0
        let guess = 0
        if (filter === 1) guess = left
        else if (filter === 2) guess = up
        else if (filter === 3) guess = (left + up) >> 1
        else if (filter === 4) {
          const p = left + up - corner
          const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)]
          guess = a <= b && a <= c ? left : b <= c ? up : corner
        }
        const residue = (value - guess) & 0xff
        trial[x] = residue
        cost += residue < 128 ? residue : 256 - residue
        if (cost >= best) break
      }
      if (cost < best) {
        best = cost
        out[y * (stride + 1)] = filter
        out.set(trial, y * (stride + 1) + 1)
      }
    }
  }
  return out
}

/**
 * A PDF with one page per paper, each at the paper's real size and scale. Papers are taken in the
 * order given; with none given, every paper of the document, page by page.
 */
export function toPDF(doc: Document, registry: Registry, paperIds?: string[], options: PdfOptions = {}): Uint8Array {
  return span('pdf', () => pdfFromDraft(pdfDraft(doc, registry, paperIds, options), options))
}

/**
 * A PDF drawn and not yet written: its pages' drawing commands, the pictures and fonts they use.
 * Drawing is what takes long; writing it (`pdfFromDraft`) with other pictures, or compressed or not,
 * is quick, and what it compresses or reads it keeps, for the next time it is written.
 */
export interface PdfDraft {
  pages: DraftPage[]
  alphas: string[]
  images: { href: string; picture: Picture }[]
  fonts: Embedded[]
  /** The layers of the drawing the pages draw on, as the PDF's layers, in the order they came. */
  layers: { id: string; name: string }[]
  colours: PdfColours
  /** What the file says it is: the project (or the drawing's name) and its author. */
  info: { title: string; author?: string }
  /** What was written once, kept: compressed (`true`) or not, the streams of each page, of each picture by the data URL embedded, and the fonts' objects. */
  kept: Map<boolean, { pages: Map<number, [string, Uint8Array]>; pictures: Map<string, [string, Uint8Array]>; fonts?: (string | [string, Uint8Array])[] }>
}

/** A page of a drawn PDF: the paper it is, its size in points, its drawing commands, and the pictures it draws (by their place in `images`) with the most room each takes on it, in millimetres of paper. */
export interface DraftPage {
  paper: string
  /** The paper's name, if it has one: the page's bookmark. */
  name?: string
  width: number
  height: number
  commands: Uint8Array
  pictures: { index: number; width: number; height: number }[]
  /** The layers it draws on, by their place in `layers`. */
  layers: number[]
}

/** These papers drawn for a PDF (every paper of the document, page by page, without any given), to write it once or several times. */
export function pdfDraft(doc: Document, registry: Registry, paperIds?: string[], options: Pick<PdfOptions, 'fonts' | 'marks' | 'colours'> = {}): PdfDraft {
  const drawing = pdfDrawing(doc, registry, paperIds, options)
  span('pdf: pages', () => {
    while (drawing.next());
  })
  return drawing.draft
}

/**
 * These papers drawn for a PDF a page at a time, each `next()` drawing one more, so that a window
 * can show the first pages while the others are drawn, and stay alive meanwhile. The draft is
 * written (`pdfFromDraft`) whole once every page is drawn, or a few of its pages at any time.
 */
export function pdfDrawing(doc: Document, registry: Registry, paperIds?: string[], options: Pick<PdfOptions, 'fonts' | 'marks' | 'colours'> = {}): { draft: PdfDraft; papers: string[]; next: () => boolean } {
  const papers = papersOf(doc, paperIds)
  if (papers.length === 0) throw new Error('There is no paper to export. A paper sets the size and the scale of a printed sheet.')
  const given = (options.fonts ?? []).map((bytes): Embedded => ({ font: readTrueType(bytes), glyphs: [0], numbers: new Map([[0, 0]]), characters: [''] }))
  const colours = options.colours ?? 'colour'
  const resources: Resources = { alphas: [], images: [], imageByHref: new Map(), fonts: given, layers: [], colours }
  const info = { title: doc.info?.project?.trim() || doc.name, author: doc.info?.author?.trim() || undefined }
  const draft: PdfDraft = { pages: [], alphas: resources.alphas, images: resources.images, fonts: given, layers: resources.layers, colours, info, kept: new Map() }
  const next = () => {
    const paper = papers[draft.pages.length]
    if (!paper) return false
    const page = span('pdf: page', () => pageContent(doc, paper, registry, resources, options.marks))
    draft.pages.push({ paper: paper.id, name: paper.name?.trim() || undefined, width: page.width, height: page.height, commands: Uint8Array.from([...page.commands].map((char) => char.charCodeAt(0) & 0xff)), pictures: page.pictures, layers: page.layers })
    return draft.pages.length < papers.length
  }
  return { draft, papers: papers.map((paper) => paper.id), next }
}

/** The pictures these pages of a draft draw (all of them, without any given), and the most room each takes on them: as `pdfPictures` says, without drawing the sheets again. */
export function draftPictures(draft: PdfDraft, pages?: number[]): PdfPicture[] {
  const found = new Map<number, PdfPicture>()
  for (const i of pages ?? draft.pages.map((_, i) => i)) {
    for (const { index, width, height } of draft.pages[i]?.pictures ?? []) {
      const { href, picture } = draft.images[index]
      let each = found.get(index)
      if (!each) found.set(index, (each = { href, width: picture.width, height: picture.height, printed: { width: 0, height: 0 } }))
      each.printed.width = Math.max(each.printed.width, width)
      each.printed.height = Math.max(each.printed.height, height)
    }
  }
  return [...found.values()]
}

/**
 * A drawn PDF written as a file, with the pictures given in place of its own (`pictures`),
 * compressed unless asked not to be. Given `pages` (places in `draft.pages`), only those, in that
 * order, and only the pictures they draw.
 */
export function pdfFromDraft(draft: PdfDraft, options: Pick<PdfOptions, 'pictures' | 'compress' | 'measured' | 'outline'> & { pages?: number[] } = {}): Uint8Array {
  const compress = options.compress !== false
  let kept = draft.kept.get(compress)
  if (!kept) draft.kept.set(compress, (kept = { pages: new Map(), pictures: new Map() }))
  /** A stream's dictionary and bytes: compressed, unless asked not to be, and the dictionary told how. */
  const stream = (entries: string[], bytes: Uint8Array, parameters?: string): [string, Uint8Array] => {
    const packed = compress ? span('pdf: compress', () => deflate(bytes)) : bytes
    const filter = compress ? ['/Filter /FlateDecode', ...(parameters ? [`/DecodeParms ${parameters}`] : [])] : []
    return [`<< ${[...entries, ...filter, `/Length ${packed.length}`].join(' ')} >>`, packed]
  }
  // A given font none of whose glyphs was used is left out; the others take five objects each.
  const used = draft.fonts.flatMap((embedded, i) => (embedded.glyphs.length > 1 ? [{ embedded, name: `F${FONTS.length + i + 1}` }] : []))
  const fonts = (kept.fonts ??= used.flatMap(({ embedded }, i) => embeddedFont(embedded, 3 + FONTS.length + 5 * i, stream)))
  const image = (href: string, given: Picture): [string, Uint8Array] => {
    // Pixels in greys when the colours print so; a JPEG is left as it is, a grey one being given in its place.
    const picture = draft.colours !== 'colour' && !given.jpeg && given.channels === 3 && !kept.pictures.has(href) ? greyPicture(given) : given
    const entries = ['/Type /XObject /Subtype /Image', `/Width ${picture.width} /Height ${picture.height}`, `/ColorSpace ${picture.channels === 1 ? '/DeviceGray' : '/DeviceRGB'} /BitsPerComponent 8`]
    // A JPEG is compressed already, in its own way, which readers undo.
    if (picture.jpeg) return [`<< ${entries.join(' ')} /Filter /DCTDecode /Length ${picture.bytes.length} >>`, picture.bytes]
    let object = kept.pictures.get(href)
    if (!object) {
      object = compress ? stream(entries, predicted(picture.bytes, picture.width, picture.channels), `<< /Predictor 15 /Colors ${picture.channels} /BitsPerComponent 8 /Columns ${picture.width} >>`) : stream(entries, picture.bytes)
      kept.pictures.set(href, object)
    }
    return object
  }

  // Objects, in the order they are numbered: the catalog, the list of pages, the fonts, the
  // opacities, the pictures, then a page and its drawing commands for each paper.
  const { alphas } = draft
  const chosen = options.pages ?? draft.pages.map((_, i) => i)
  const pages = chosen.map((i) => draft.pages[i])
  // A picture keeps its name (`/Im<n>`) on the pages that draw it, whichever others are left out.
  const drawn = options.pages ? new Set(pages.flatMap((page) => page.pictures.map(({ index }) => index))) : null
  const images = draft.images.map((image, index) => ({ ...image, index })).filter(({ index }) => !drawn || drawn.has(index))
  // The layers the pages written draw on, in the drawing's order, each keeping its name (`/L<n>`) as images do.
  const onPages = new Set(pages.flatMap((page) => page.layers))
  const layers = draft.layers.map((layer, index) => ({ ...layer, index })).filter(({ index }) => onPages.has(index))
  const firstAlpha = 3 + FONTS.length + fonts.length
  const firstImage = firstAlpha + alphas.length
  const firstPage = firstImage + images.length
  const firstLayer = firstPage + pages.length * 2
  // The bookmarks: one for each page, after the root of the list; then what the file says it is.
  const outlineRoot = firstLayer + layers.length
  const info = outlineRoot + 1 + pages.length
  const names = (prefix: string, first: number, count: number) => Array.from({ length: count }, (_, i) => `/${prefix}${i + 1} ${first + i} 0 R`).join(' ')
  const shared = `<< /Font << ${[names('F', 3, FONTS.length), ...used.map(({ name }, i) => `/${name} ${3 + FONTS.length + 5 * i} 0 R`)].join(' ')} >> /ExtGState << ${names('GS', firstAlpha, alphas.length)} >> /XObject << ${images.map(({ index }, i) => `/Im${index + 1} ${firstImage + i} 0 R`).join(' ')} >> /Properties << ${layers.map(({ index }, i) => `/L${index + 1} ${firstLayer + i} 0 R`).join(' ')} >> >>`
  const layerRefs = layers.map((_, i) => `${firstLayer + i} 0 R`).join(' ')
  const titles = pages.map((page, i) => options.outline?.[i] ?? page.name ?? String(i + 1))
  const objects: (string | [string, Uint8Array])[] = [
    `<< /Type /Catalog /Pages 2 0 R${layers.length > 0 ? ` /OCProperties << /OCGs [${layerRefs}] /D << /Order [${layerRefs}] /ON [${layerRefs}] >> >>` : ''} /Outlines ${outlineRoot} 0 R${pages.length > 1 ? ' /PageMode /UseOutlines' : ''} >>`,
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${firstPage + i * 2} 0 R`).join(' ')}] >>`,
    ...FONTS.map((name) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`),
    ...fonts,
    ...alphas.map((key) => `<< /Type /ExtGState /ca ${key.split(' ')[0]} /CA ${key.split(' ')[1]} >>`),
    ...images.map(({ href, picture }): [string, Uint8Array] => {
      // The one given in its place, when it can be read; else the drawing's own.
      const given = options.pictures?.get(href)
      const instead = given ? readPicture(given) : null
      const object = instead && given ? image(given, instead) : image(href, picture)
      options.measured?.set(href, object[1].length)
      return object
    }),
    ...pages.flatMap((page, i): (string | [string, Uint8Array])[] => {
      let content = kept.pages.get(chosen[i])
      if (!content) kept.pages.set(chosen[i], (content = stream([], page.commands)))
      return [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(page.width)} ${n(page.height)}] /Resources ${shared} /Contents ${firstPage + i * 2 + 1} 0 R >>`, content]
    }),
    ...layers.map(({ name }) => `<< /Type /OCG /Name ${pdfText(name)} >>`),
    `<< /Type /Outlines /First ${outlineRoot + 1} 0 R /Last ${outlineRoot + pages.length} 0 R /Count ${pages.length} >>`,
    ...titles.map((title, i) => {
      const item = outlineRoot + 1 + i
      return `<< /Title ${pdfText(title)} /Parent ${outlineRoot} 0 R${i > 0 ? ` /Prev ${item - 1} 0 R` : ''}${i < pages.length - 1 ? ` /Next ${item + 1} 0 R` : ''} /Dest [${firstPage + i * 2} 0 R /Fit] >>`
    }),
    `<< /Title ${pdfText(draft.info.title)}${draft.info.author ? ` /Author ${pdfText(draft.info.author)}` : ''} /Creator (OpenCalque) /Producer (OpenCalque) >>`,
  ]

  const chunks: (string | Uint8Array)[] = []
  let length = 0
  const offsets: number[] = []
  const write = (part: string | Uint8Array) => {
    chunks.push(part)
    length += part.length
  }
  write('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')
  objects.forEach((object, i) => {
    offsets.push(length)
    write(`${i + 1} 0 obj\n`)
    if (typeof object === 'string') write(`${object}\n`)
    else {
      write(`${object[0]}\nstream\n`)
      write(object[1])
      write('\nendstream\n')
    }
    write('endobj\n')
  })
  const table = length
  write(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`)
  write(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${table}\n%%EOF\n`)

  const file = new Uint8Array(length)
  let at = 0
  for (const chunk of chunks) {
    if (typeof chunk === 'string') for (let i = 0; i < chunk.length; i++) file[at++] = chunk.charCodeAt(i) & 0xff
    else {
      file.set(chunk, at)
      at += chunk.length
    }
  }
  return file
}

/** A text as a PDF string, whatever its letters: UTF-16, as readers take a name or a title. */
function pdfText(text: string): string {
  let hex = 'FEFF'
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')
  return `<${hex}>`
}

/** A picture of plain pixels in shades of grey, one byte each. */
function greyPicture(picture: Picture): Picture {
  const count = picture.width * picture.height
  const bytes = new Uint8Array(count)
  for (let i = 0; i < count; i++) bytes[i] = Math.round(0.299 * picture.bytes[i * 3] + 0.587 * picture.bytes[i * 3 + 1] + 0.114 * picture.bytes[i * 3 + 2])
  return { ...picture, bytes, channels: 1 }
}

/** The bytes of a text that is only ASCII, as a PDF stream holds them. */
const ascii = (text: string) => Uint8Array.from([...text].map((char) => char.charCodeAt(0)))

/**
 * The objects of the embedded font, numbered from `first`: the font a page refers to, the glyphs
 * it is made of, their description, the font file cut down to them, and what each one stands for.
 */
function embeddedFont({ font, glyphs, characters }: Embedded, first: number, stream: (entries: string[], bytes: Uint8Array) => [string, Uint8Array]): (string | [string, Uint8Array])[] {
  const file = font.subset(glyphs.slice(1))
  // A subset is named after its glyphs, behind six capitals, so two different ones are not taken for each other.
  let hash = 0
  for (const glyph of glyphs) hash = (Math.imul(hash, 31) + glyph) >>> 0
  const tag = Array.from({ length: 6 }, (_, i) => String.fromCharCode(65 + (Math.floor(hash / 26 ** i) % 26))).join('')
  const name = `${tag}+${font.name}`
  const scale = (value: number) => Math.round((value * 1000) / font.unitsPerEm)
  const widths = glyphs.map((glyph) => scale(font.advance(glyph))).join(' ')
  const utf16 = (text: string) => [...text].flatMap((char) => (char.length === 2 ? [char.charCodeAt(0), char.charCodeAt(1)] : [char.charCodeAt(0)])).map((unit) => unit.toString(16).padStart(4, '0')).join('')
  const pairs = characters.flatMap((char, number) => (number === 0 ? [] : [`<${number.toString(16).padStart(4, '0')}> <${utf16(char)}>`]))
  const blocks = Array.from({ length: Math.ceil(pairs.length / 100) }, (_, i) => pairs.slice(i * 100, i * 100 + 100))
  const unicode = ascii(
    [
      '/CIDInit /ProcSet findresource begin 12 dict begin begincmap',
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Adobe-Identity-UCS def /CMapType 2 def',
      '1 begincodespacerange <0000> <FFFF> endcodespacerange',
      ...blocks.map((block) => `${block.length} beginbfchar\n${block.join('\n')}\nendbfchar`),
      'endcmap CMapName currentdict /CMap defineresource pop end end',
    ].join('\n'),
  )
  return [
    `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${first + 1} 0 R] /ToUnicode ${first + 4} 0 R >>`,
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${first + 2} 0 R /CIDToGIDMap /Identity /W [0 [${widths}]] >>`,
    `<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [${font.bbox.map(scale).join(' ')}] /ItalicAngle 0 /Ascent ${scale(font.ascent)} /Descent ${scale(font.descent)} /CapHeight ${scale(font.capHeight)} /StemV 80 /FontFile2 ${first + 3} 0 R >>`,
    stream([`/Length1 ${file.length}`], file),
    stream([], unicode),
  ]
}
