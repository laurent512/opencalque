import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyOps, createDocument, hasRtl, pdfFontCharacters, pdfFontNames, readTrueType, Registry, toPDF, visualLine, type NodeInput, type Op } from '../src'

/*
 * Arabic and Hebrew in a PDF: each line shaped and put in the order it shows, left to right, as a
 * browser would draw it; then printed in the fonts that have its letters.
 */

/** The line as drawn, its signs written as code points in hex where they are not ASCII. */
const drawn = (text: string) =>
  visualLine(text)
    .map(({ text }) => (/^[ -~]$/.test(text) ? text : `<${text.codePointAt(0)!.toString(16)}>`))
    .join('')

describe('a line written right to left', () => {
  it('leaves a line with nothing right to left as it is', () => {
    expect(hasRtl('Salon 12 m²')).toBe(false)
    expect(drawn('Salon (12)')).toBe('Salon (12)')
  })

  it('turns Hebrew round, its points staying on their letter', () => {
    expect(drawn('שלום')).toBe('<5dd><5d5><5dc><5e9>')
    // Shin with its dot: the dot follows its letter, both at the right.
    expect(drawn('שׁל')).toBe('<5dc><5e9><5c1>')
  })

  it('joins Arabic letters in the forms their neighbours ask for', () => {
    // بيت: beh at the start of the word, yeh in its middle, teh at its end.
    expect(drawn('بيت')).toBe('<fe96><fef4><fe91>')
    // غرفة: reh joins only the letter before it, so feh after it starts again.
    expect(drawn('غرفة')).toBe('<fe94><fed3><feae><fecf>')
    // A letter alone, and a vowel kept after its letter.
    expect(drawn('بَ')).toBe('<fe8f><64e>')
  })

  it('makes lam and alef one sign, final after a letter that joins it', () => {
    // سلام: seen joins the lam-alef, which joins nothing after it, so meem is alone.
    expect(drawn('سلام')).toBe('<fee1><fefc><feb3>')
    expect(drawn('لا')).toBe('<fefb>')
    expect(drawn('إلى')).toBe('<fef0><fedf><fe87>')
  })

  it('keeps the forms of Persian and Urdu letters', () => {
    // پ peh and گ gaf take their own forms, from the Presentation Forms-A.
    expect(drawn('پگ')).toBe('<fb93><fb58>')
  })

  it('keeps numbers left to right, with the point or comma between their digits', () => {
    expect(drawn('الطابق 2')).toBe('2 <fed6><fe91><fe8e><fec4><fedf><fe8d>')
    expect(drawn('3.5 م')).toBe('<fee1> 3.5')
    expect(drawn('1,250 م')).toBe('<fee1> 1,250')
  })

  it('places a part right to left within a line left to right, and the other way round', () => {
    // As browsers draw it: the number after the Arabic reads with it.
    expect(drawn('Salon غرفة 12')).toBe('Salon 12 <fe94><fed3><feae><fecf>')
    expect(drawn('غرفة Salon')).toBe('Salon <fe94><fed3><feae><fecf>')
    expect(drawn('Room שלום, OK')).toBe('Room <5dd><5d5><5dc><5e9>, OK')
  })

  it('turns brackets in a part read right to left', () => {
    expect(drawn('(نص)')).toBe('(<feba><fee7>)')
  })
})

describe('Arabic and Hebrew in a PDF', () => {
  const font = (name: string) => new Uint8Array(readFileSync(resolve(__dirname, '../../../fonts', name)))
  const arabic = font('NotoSansArabic-Regular.ttf')
  const hebrew = font('NotoSansHebrew-Regular.ttf')
  const latin = font('NotoSans-Regular.ttf')
  const registry = new Registry()
  const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as NodeInput })
  const sheet = (...texts: Record<string, unknown>[]) =>
    applyOps(createDocument(), [add({ type: 'paper', id: 'sheet', x: 0, y: 0, width: 21000, height: 29700, scale: 100 }), ...texts.map((text, i) => add({ type: 'text', id: `t${i}`, x: 1000, y: 1000 * (i + 1), size: 300, ...text }))])

  it('has a glyph in its font for every form a letter takes', () => {
    const shaped = readTrueType(arabic)
    const signs = ['بيت', 'سلام', 'لا', 'پگچژکی', 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'].flatMap((text) => visualLine(`${text} ${text}${text}`))
    for (const { text } of signs) if (text !== ' ') expect(shaped.glyph(text.codePointAt(0)!), text).toBeGreaterThan(0)
    expect(readTrueType(hebrew).glyph(0x5d0)).toBeGreaterThan(0)
  })

  it('loads the Arabic or the Hebrew font for a text that needs it', () => {
    expect(pdfFontNames(['س'])).toEqual(['NotoSans', 'NotoSansArabic', 'NotoSansSC'])
    expect(pdfFontNames(['ש'])).toEqual(['NotoSans', 'NotoSansHebrew', 'NotoSansSC'])
    expect(pdfFontNames(['ł'])).toEqual(['NotoSans', 'NotoSansSC'])
  })

  it('prints a line of Arabic shaped and turned round, a run set apart in it where it falls', () => {
    const doc = sheet({ text: 'سلام' }, { text: 'שלום' })
    expect(pdfFontCharacters(doc, registry)).toContain('س')
    const pdf = Buffer.from(toPDF(doc, registry, undefined, { fonts: [latin, arabic, hebrew], compress: false })).toString('latin1')
    expect(pdf).toMatch(/\/BaseFont \/[A-Z]{6}\+NotoSansArabic-Regular /)
    expect(pdf).toMatch(/\/BaseFont \/[A-Z]{6}\+NotoSansHebrew-Regular /)
    // The glyphs in the order they show, from the left: meem, lam-alef, seen at its start.
    expect(pdf).toContain('<0001> <fee1>')
    expect(pdf).toContain('<0002> <fefc>')
    expect(pdf).toContain('<0003> <feb3>')
    expect(pdf).toMatch(/Tf <000100020003> Tj/)
    // A word in bold: its run keeps its look, in its place on the page.
    const rich = sheet({ text: 'غرفة Salon', spans: [{ from: 5, to: 10, bold: true }] })
    const out = Buffer.from(toPDF(rich, registry, undefined, { fonts: [latin, arabic], compress: false })).toString('latin1')
    // Salon first on the page, outlined bold; then the Arabic, plain.
    expect(out).toMatch(/2 Tr [^\n]*<00010002000300040005> Tj\n[^\n]*0 Tr [^\n]*Tj/)
  })
})
