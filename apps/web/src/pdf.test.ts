import { readFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyOps, createDocument, draftPictures, paperSize, pdfDraft, pdfDrawing, pdfFromDraft, pdfPictures, Registry, toPDF, type Op, type PdfPicture } from '@opencalque/core'
import { architecture } from '@opencalque/ext-architecture'
// The same reader the app uses to import PDFs, here to check that what is exported is a real one.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

const registry = new Registry().use(architecture)
const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } }) as Op
// A tiny valid JPEG header is enough for a reader to list the picture: 3 × 2 pixels, three channels.
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x02, 0x00, 0x03, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00, 0xff, 0xd9]).toString('base64')

const doc = applyOps(createDocument('House'), [
  { op: 'add_asset', asset: { id: 'scan', mime: 'image/jpeg', data: jpeg, width: 3, height: 2 } },
  add({ type: 'paper', id: 'a3', name: 'Ground floor', x: 0, y: 0, width: 21000, height: 14850, scale: 50, titleBlock: { author: 'Zoé', number: '01' } }),
  add({ type: 'paper', id: 'a4', name: 'Detail', x: 30000, y: 0, width: 2100, height: 2970, scale: 10 }),
  add({ type: 'wall', a: { x: 2000, y: 2000 }, b: { x: 8000, y: 2000 }, thickness: 200 }),
  add({ type: 'wall', a: { x: 8000, y: 2000 }, b: { x: 8000, y: 6000 }, thickness: 200, joins: { a: 'round' } }),
  add({ type: 'ellipse', cx: 4000, cy: 4000, rx: 600, ry: 300, rotation: 30, style: { fill: 'rgba(96, 125, 170, 0.13)' } }),
  add({ type: 'text', x: 3000, y: 5000, text: 'Séjour 24,32 m² (été)', size: 220 }),
  add({ type: 'image', asset: 'scan', x: 10000, y: 2000, width: 3000, height: 2000, opacity: 0.6 }),
  add({ type: 'line', a: { x: 30500, y: 500 }, b: { x: 31500, y: 2500 }, modifiers: [{ type: 'crop', frame: { x: 30400, y: 400 }, params: { width: 600, height: 600 } }] }),
])

// The drawing commands as written, to read them here: a PDF is compressed otherwise.
const plain = { compress: false }

const open = async (bytes: Uint8Array) => getDocument({ data: bytes.slice(), useSystemFonts: false, isEvalSupported: false } as any).promise

describe('PDF export', () => {
  it('makes one page per paper, at the real size of the sheet', async () => {
    const pdf = await open(toPDF(doc, registry))
    expect(pdf.numPages).toBe(2)
    // An A3 lying is 420 × 297 mm, an A4 upright 210 × 297; a point is 1/72 inch.
    const a3 = (await pdf.getPage(1)).getViewport({ scale: 1 })
    expect([Math.round((a3.width * 25.4) / 72), Math.round((a3.height * 25.4) / 72)]).toEqual([420, 297])
    const a4 = (await pdf.getPage(2)).getViewport({ scale: 1 })
    expect([Math.round((a4.width * 25.4) / 72), Math.round((a4.height * 25.4) / 72)]).toEqual([210, 297])
  })

  it('prints the US sheets at their size in inches, and names them in the title block', async () => {
    // An ARCH D lying at 1:48 (1/4" = 1'-0") and an ANSI B upright at 1:96: 36 × 24 and 11 × 17 inches, 72 points to the inch.
    const us = applyOps(createDocument('House'), [
      add({ type: 'paper', id: 'archD', name: 'Floor plan', x: 0, y: 0, ...paperSize('ARCH D', true, 48), scale: 48, titleBlock: {} }),
      add({ type: 'paper', id: 'ansiB', name: 'Site', x: 60000, y: 0, ...paperSize('ANSI B', false, 96), scale: 96, titleBlock: {} }),
    ])
    const pdf = await open(toPDF(us, registry))
    const inches = async (number: number) => {
      const page = (await pdf.getPage(number)).getViewport({ scale: 1 })
      return [page.width / 72, page.height / 72].map((n) => Math.round(n * 1000) / 1000)
    }
    expect(await inches(1)).toEqual([36, 24])
    expect(await inches(2)).toEqual([11, 17])
    const words = (await (await pdf.getPage(1)).getTextContent()).items.map((item: any) => item.str)
    for (const expected of ['Floor plan', '1:48', 'ARCH D']) expect(words).toContain(expected)
  })

  it('prints the title block down the right edge with its captions and revisions', async () => {
    // A 36 × 24 inch sheet at 1:48 in a drawing whose blocks are strips, with the revisions of the sheet.
    const sheet = applyOps(createDocument('House'), [
      { op: 'set_document', info: { project: 'House on Elm St', author: 'KL' }, settings: { titleBlock: { layout: 'strip' } } },
      add({ type: 'paper', id: 'p', name: 'Floor plan', x: 0, y: 0, width: 36 * 25.4 * 48, height: 24 * 25.4 * 48, scale: 48, titleBlock: { number: 'A-101', revisions: '1 | 2026-10-02 | Issued for review\n2 | 2026-11-17 | Issued for permit' } }),
    ])
    const page = await (await open(toPDF(sheet, registry))).getPage(1)
    const words = (await page.getTextContent()).items.map((item: any) => item.str)
    for (const expected of ['Project', 'House on Elm St', 'Revisions', '2026-11-17', 'Issued for permit', 'Drawn by', 'KL', 'Sheet title', 'Floor plan', 'Scale', '1:48', 'Sheet no.', 'A-101']) expect(words).toContain(expected)
  })

  it('prints a paper in a group with all that is on its page, and none of the other papers of its group', async () => {
    const grouped = applyOps(createDocument('House'), [
      add({ type: 'group', id: 'sheets' }),
      add({ type: 'paper', id: 'first', parent: 'sheets', name: 'First sheet', x: 0, y: 0, width: 21000, height: 14850, scale: 50, titleBlock: {} }),
      add({ type: 'paper', id: 'second', parent: 'sheets', name: 'Second sheet', x: 0, y: 0, width: 21000, height: 14850, scale: 50, titleBlock: {} }),
      add({ type: 'text', parent: 'sheets', x: 3000, y: 3000, text: 'In the group', size: 300 }),
      add({ type: 'text', x: 3000, y: 6000, text: 'On the page', size: 300 }),
    ])
    const words = async (id: string) => (await (await (await open(toPDF(grouped, registry, [id]))).getPage(1)).getTextContent()).items.map((item: any) => item.str)
    const first = await words('first')
    expect(first).toContain('On the page')
    expect(first).toContain('In the group')
    expect(first).toContain('First sheet')
    expect(first).not.toContain('Second sheet')
    expect(await words('second')).toContain('Second sheet')
    // Every paper of the drawing, in groups too, when none is given.
    expect((await open(toPDF(grouped, registry))).numPages).toBe(2)
  })

  it('draws to scale: 6 m of wall at 1:50 is 120 mm on the sheet', async () => {
    const text = new TextDecoder('latin1').decode(toPDF(doc, registry, ['a3'], plain))
    // The wall's centerline runs from x = 2000 to 8000 mm of drawing: 40 to 160 mm of paper, 113.386 to 453.543 points.
    // Its outline is 100 mm either side of that in the drawing, 2 mm on paper.
    const xs = [...text.matchAll(/(-?[\d.]+) (-?[\d.]+) [ml]\b/g)].map((m) => Number(m[1]))
    expect(xs).toContain(113.386)
    expect(Math.min(...xs.filter((x) => x > 100 && x < 120))).toBeCloseTo(113.386, 2)
  })

  it('keeps the words, accents included, and the title block', async () => {
    const pdf = await open(toPDF(doc, registry, ['a3']))
    const words = (await (await pdf.getPage(1)).getTextContent()).items.map((item: any) => item.str)
    expect(words).toContain('Séjour 24,32 m² (été)')
    // The title block: the drawing's name, the sheet's, its scale and format, and what was filled in.
    for (const expected of ['House', 'Ground floor', '1:50', 'A3', 'Zoé', '01']) expect(words).toContain(expected)
  })

  it('is read without complaint: curves, clipping, opacity and a picture', async () => {
    const pdf = await open(toPDF(doc, registry))
    for (const number of [1, 2]) {
      const list = await (await pdf.getPage(number)).getOperatorList()
      expect(list.fnArray.length).toBeGreaterThan(5)
    }
    const text = new TextDecoder('latin1').decode(toPDF(doc, registry, undefined, plain))
    expect(text).toContain('/Filter /DCTDecode')
    expect(text).toContain('/ca 0.13')
    expect(text).toContain('W n')
    expect(text).toMatch(/ c /)
  })

  it('lays a picture used as a pattern tile by tile, cut to its shape, embedding it once', async () => {
    // A floor of 3 by 2 m in pictures of 1 m by 50 cm, its rows moved half along: 4 rows of 3 or 4.
    const laid = applyOps(doc, [add({ type: 'rect', id: 'floor', x: 2000, y: 8000, width: 3000, height: 2000, style: { fill: '#ffffff', pattern: { kind: 'Picture', family: { type: 'picture', asset: 'scan', width: 1000, height: 500, offset: 0.5, angle: 0 } } } })])
    const before = new TextDecoder('latin1').decode(toPDF(doc, registry, ['a3'], plain))
    const text = new TextDecoder('latin1').decode(toPDF(laid, registry, ['a3'], plain))
    // The same picture: embedded once, as the picture on the sheet already is.
    expect(text.match(/\/Filter \/DCTDecode/g)).toHaveLength(before.match(/\/Filter \/DCTDecode/g)!.length)
    const drawn = (pdf: string) => pdf.match(/ Do/g)?.length ?? 0
    expect(drawn(text) - drawn(before)).toBe(14)
    expect((await open(toPDF(laid, registry, ['a3']))).numPages).toBe(1)
  })

  it('prints letters the standard fonts lack in the fonts the app ships, and keeps them as text', async () => {
    const font = (name: string) => new Uint8Array(readFileSync(resolve(__dirname, '../../../fonts', name)))
    const sheet = applyOps(createDocument('房子'), [
      add({ type: 'paper', id: 'p', name: '一层平面图', x: 0, y: 0, width: 21000, height: 14850, scale: 50, titleBlock: { author: '李明' } }),
      add({ type: 'text', x: 3000, y: 5000, text: '客厅 Łódź', size: 220, bold: true }),
    ])
    const pdf = await open(toPDF(sheet, registry, undefined, { fonts: [font('NotoSans-Regular.ttf'), font('NotoSansSC-Regular.ttf')] }))
    const page = await pdf.getPage(1)
    const words = (await page.getTextContent()).items.map((item: any) => item.str).join('|')
    for (const expected of ['客厅', 'Łódź', '房子', '一层平面图', '李明']) expect(words).toContain(expected)
    expect((await page.getOperatorList()).fnArray.length).toBeGreaterThan(5)
  })

  it('prints Korean in the Korean font', async () => {
    const font = (name: string) => new Uint8Array(readFileSync(resolve(__dirname, '../../../fonts', name)))
    const sheet = applyOps(createDocument('우리 집'), [
      add({ type: 'paper', id: 'p', name: '1층 평면도', x: 0, y: 0, width: 21000, height: 14850, scale: 50, titleBlock: { author: '김민준' } }),
      add({ type: 'text', x: 3000, y: 5000, text: '거실 22.04 m²', size: 220 }),
      add({ type: 'text', x: 3000, y: 8000, text: '침실 · 安房', size: 220, bold: true, align: 'center' }),
    ])
    const bytes = toPDF(sheet, registry, undefined, { fonts: [font('NotoSans-Regular.ttf'), font('NotoSansKR-Regular.ttf')] })
    expect(new TextDecoder('latin1').decode(bytes)).toMatch(/\/BaseFont \/[A-Z]{6}\+NotoSansKR-Regular /)
    const page = await (await open(bytes)).getPage(1)
    // The spaces, in a standard font, come back as pieces of their own.
    const words = (await page.getTextContent()).items.map((item: any) => item.str).join('')
    for (const expected of ['거실', '22.04', '침실', '安房', '우리 집', '1층 평면도', '김민준']) expect(words).toContain(expected)
  })

  it('exports only the papers asked for, and says so when there is none', () => {
    expect(new TextDecoder('latin1').decode(toPDF(doc, registry, ['a4']))).toContain('/Count 1')
    expect(() => toPDF(createDocument(), registry)).toThrow(/no paper/)
  })
})

/** A PNG of a smooth shade, as a 3D view's picture is: `width` × `height` pixels, red and green growing across and down. */
function shade(width: number, height: number): string {
  const chunk = (type: string, body: Buffer) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(body.length)
    head.write(type, 4, 'latin1')
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])))
    return Buffer.concat([head, body, sum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const rows = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set([Math.round((x * 255) / width), Math.round((y * 255) / height), 128], y * (width * 3 + 1) + 1 + x * 3)
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
  return png.toString('base64')
}

describe('PDF size', () => {
  // A view's picture, 800 × 500 pixels, printed 160 mm wide on an A3 at 1:50.
  const viewed = applyOps(doc, [
    { op: 'add_asset', asset: { id: 'view', mime: 'image/png', data: shade(800, 500), width: 800, height: 500 } },
    add({ type: 'image', id: 'picture', asset: 'view', x: 1000, y: 7000, width: 8000, height: 5000 }),
  ])

  it('compresses the drawing and its pixels, and is read the same', async () => {
    const plainBytes = toPDF(viewed, registry, ['a3'], plain)
    const packed = toPDF(viewed, registry, ['a3'])
    // 800 × 500 pixels are 1.2 MB as they are.
    expect(plainBytes.length).toBeGreaterThan(1_200_000)
    expect(packed.length).toBeLessThan(plainBytes.length / 10)
    const text = new TextDecoder('latin1').decode(packed)
    expect(text).toContain('/Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns 800 >>')
    const page = await (await open(packed)).getPage(1)
    expect((await page.getTextContent()).items.map((item: any) => item.str)).toContain('Séjour 24,32 m² (été)')
    // The picture comes out of the file with the pixels it went in with.
    const list = await page.getOperatorList()
    const name = list.argsArray[list.fnArray.lastIndexOf(85)][0]
    const image: { width: number; height: number; data: Uint8ClampedArray } = await new Promise((resolve) => page.objs.get(name, resolve))
    expect([image.width, image.height]).toEqual([800, 500])
    const channels = image.data.length / (800 * 500)
    const at = (x: number, y: number) => Array.from(image.data.subarray((y * 800 + x) * channels, (y * 800 + x) * channels + 3))
    expect(at(400, 250)).toEqual([128, 128, 128])
    expect(at(799, 0)).toEqual([255, 0, 128])
  })

  it('lists the pictures on the sheets with how large they print, and embeds a smaller one given in place of one', () => {
    const [picture, ...others] = pdfPictures(viewed, registry, ['a3']).sort((a, b) => b.width - a.width)
    expect(picture).toMatchObject({ width: 800, height: 500, printed: { width: 160, height: 100 } })
    // The scan, 3 m wide at 1:50.
    expect(others).toMatchObject([{ width: 3, height: 2, printed: { width: 60, height: 40 } }])
    // The A4 lies elsewhere on the page: neither is on it, and neither goes in its file.
    expect(pdfPictures(viewed, registry, ['a4'])).toEqual([])
    expect(new TextDecoder('latin1').decode(toPDF(viewed, registry, ['a4']))).not.toContain('/Subtype /Image')

    const measured = new Map<string, number>()
    const whole = toPDF(viewed, registry, ['a3'], { measured })
    expect(measured.get(picture.href)).toBeGreaterThan(1000)
    const smaller = new Map([[picture.href, `data:image/jpeg;base64,${jpeg}`]])
    const light = toPDF(viewed, registry, ['a3'], { pictures: smaller, measured })
    expect(measured.get(picture.href)).toBe(Buffer.from(jpeg, 'base64').length)
    const text = new TextDecoder('latin1').decode(light)
    // The scan was a JPEG already: the two are embedded as two JPEGs, drawn where they were.
    expect(text.match(/\/Filter \/DCTDecode/g)).toHaveLength(2)
    expect(text).not.toContain('/Predictor')
    expect(light.length).toBeLessThan(whole.length)
  })

  // Eight PDFs of a sheet with a 3D view: over vitest's 5 s on CI's machines.
  it('writes a drawn PDF again with other pictures, the same as one drawn anew', { timeout: 30_000 }, () => {
    const [picture] = pdfPictures(viewed, registry, ['a3']).sort((a, b) => b.width - a.width)
    const smaller = new Map([[picture.href, `data:image/jpeg;base64,${jpeg}`]])
    const draft = pdfDraft(viewed, registry, ['a3'])
    for (const options of [{}, { pictures: smaller }, plain, {}]) expect(pdfFromDraft(draft, options)).toEqual(toPDF(viewed, registry, ['a3'], options))
  })

  it('names its sheets in the bookmarks, says what the drawing is, and puts each layer of the drawing on a layer of its own', async () => {
    const layered = applyOps(createDocument('House'), [
      { op: 'set_document', info: { project: 'Maison Dupont', author: 'Zoé' } },
      { op: 'add_layer', layer: { id: 'walls', name: 'Murs', order: 'a1' } },
      { op: 'add_layer', layer: { id: 'notes', name: 'Notes 注', order: 'a2' } },
      add({ type: 'paper', id: 'first', name: 'Rez-de-chaussée', layer: 'layer_1', x: 0, y: 0, width: 21000, height: 14850, scale: 50 }),
      add({ type: 'paper', id: 'second', layer: 'layer_1', x: 30000, y: 0, width: 21000, height: 14850, scale: 50 }),
      add({ type: 'wall', layer: 'walls', a: { x: 2000, y: 2000 }, b: { x: 8000, y: 2000 }, thickness: 200 }),
      add({ type: 'text', layer: 'notes', x: 3000, y: 5000, text: 'Séjour', size: 220 }),
    ])
    const pdf = await open(toPDF(layered, registry))
    expect((await pdf.getOutline()).map((item: any) => item.title)).toEqual(['Rez-de-chaussée', '2'])
    const { info } = (await pdf.getMetadata()) as any
    expect([info.Title, info.Author]).toEqual(['Maison Dupont', 'Zoé'])
    // The layers that draw something, by their names.
    const config = await pdf.getOptionalContentConfig()
    expect([...config].map(([, group]: any) => group.name).sort()).toEqual(['Murs', 'Notes 注'])
    // Written with other names, from the editor, in its language.
    expect((await (await open(toPDF(layered, registry, undefined, { outline: ['A', 'B'] }))).getOutline()).map((item: any) => item.title)).toEqual(['A', 'B'])
  })

  it('prints its colours as they are, in greys, or with black lines and grey fills', () => {
    const coloured = applyOps(viewed, [
      add({ type: 'rect', x: 1000, y: 1000, width: 2000, height: 1000, style: { stroke: '#ff0000', fill: '#00ff00' } }),
      add({ type: 'text', x: 3000, y: 3000, text: 'Bleu', size: 220, style: { stroke: '#0000ff' } }),
    ])
    const commands = (colours?: 'colour' | 'grey' | 'black') => new TextDecoder('latin1').decode(toPDF(coloured, registry, ['a3'], { ...plain, colours }))
    const colours = (text: string, operator: 'rg' | 'RG') => [...text.matchAll(new RegExp(`([\\d.]+) ([\\d.]+) ([\\d.]+) ${operator}\\b`, 'g'))].map((match) => match.slice(1, 4).map(Number))
    const grey = ([r, g, b]: number[]) => r === g && g === b
    expect(colours(commands(), 'RG')).toContainEqual([1, 0, 0])
    expect(colours(commands(), 'rg')).toContainEqual([0, 1, 0])
    // In greys: every colour a shade of grey, the pixels too.
    const greys = commands('grey')
    expect([...colours(greys, 'rg'), ...colours(greys, 'RG')].every(grey)).toBe(true)
    // The view's pixels in one channel; a JPEG is left as it is, the editor giving a grey copy in its place.
    expect(greys).toContain('/Width 800 /Height 500 /ColorSpace /DeviceGray')
    expect(commands()).toContain('/Width 800 /Height 500 /ColorSpace /DeviceRGB')
    // With black lines: every line and text black, or white; fills grey.
    const black = commands('black')
    expect(colours(black, 'RG').every(([r, g, b]) => (r === 0 && g === 0 && b === 0) || r + g + b > 2.9)).toBe(true)
    expect(colours(black, 'rg').every(grey)).toBe(true)
    expect(colours(black, 'rg')).toContainEqual([0, 0, 0])
  })

  // The export window draws the sheets a page at a time, shows them as they come, then writes those ticked from the same drawing.
  it('draws a page at a time, and writes some of its pages with only the pictures they draw', { timeout: 30_000 }, async () => {
    const drawing = pdfDrawing(viewed, registry, ['a4', 'a3'])
    expect(drawing.papers).toEqual(['a4', 'a3'])
    expect(drawing.next()).toBe(true)
    expect(drawing.draft.pages.map((page) => page.paper)).toEqual(['a4'])
    // The first page can be written and read before the second is drawn.
    expect((await open(pdfFromDraft(drawing.draft, { pages: [0] }))).numPages).toBe(1)
    expect(drawing.next()).toBe(false)
    expect(drawing.next()).toBe(false)
    expect(pdfFromDraft(drawing.draft)).toEqual(toPDF(viewed, registry, ['a4', 'a3']))
    const sorted = (pictures: PdfPicture[]) => pictures.map(({ href, width, height, printed }) => ({ href, width, height, printed })).sort((a, b) => b.width - a.width)
    expect(sorted(draftPictures(drawing.draft))).toEqual(sorted(pdfPictures(viewed, registry, ['a4', 'a3'])))
    expect(draftPictures(drawing.draft, [0])).toEqual([])

    // The A4 alone: no picture goes in its file. The A3 alone: its pictures, under the names its page draws them by.
    expect(new TextDecoder('latin1').decode(pdfFromDraft(drawing.draft, { pages: [0] }))).not.toContain('/Subtype /Image')
    const a3 = await open(pdfFromDraft(drawing.draft, { pages: [1] }))
    expect(a3.numPages).toBe(1)
    const list = await (await a3.getPage(1)).getOperatorList()
    // Each picture drawn (paintImageXObject, 85) is found in the file.
    expect(list.fnArray.filter((fn: number) => fn === 85)).toHaveLength(2)
    // Both pages, the other way round.
    const both = await open(pdfFromDraft(drawing.draft, { pages: [1, 0] }))
    expect(Math.round(((await both.getPage(1)).getViewport({ scale: 1 }).width * 25.4) / 72)).toBe(420)
  })
})
