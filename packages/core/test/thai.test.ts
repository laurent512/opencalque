import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyOps, createDocument, hasThaiMarks, pdfFontCharacters, pdfFontNames, placeThai, readTrueType, Registry, THAI_GAP, THAI_TALL_SHIFT, toPDF, type NodeInput, type Op } from '../src'

type Box = [number, number, number, number]

/** Made-up letters: every consonant 0.6 tall, ญ ฐ ฎ ฏ with a part under the line, marks as Thai fonts draw them, left of the pen. */
const box = (char: string): Box | null => {
  if ('ัิีึื็ํ'.includes(char)) return [-0.5, 0.66, -0.07, 0.95]
  if ('่้๊๋์'.includes(char)) return [-0.16, 0.69, -0.08, 0.9]
  if ('ฺุู'.includes(char)) return [-0.26, -0.33, -0.07, -0.06]
  if ('ญฐฎฏ'.includes(char)) return [0.04, -0.26, 0.7, 0.59]
  return [0.04, 0, 0.5, 0.6]
}
const place = (text: string) => placeThai(text, box)
const chars = (text: string) => place(text).map((p) => p.char).join('')
const of = (text: string, char: string) => place(text).find((p) => p.char === char)!

describe('where Thai vowels and tone marks go', () => {
  it('knows which texts have marks to place', () => {
    for (const text of ['ที่', 'ทำ', 'ญู', 'สิทธิ์', 'ก็']) expect(hasThaiMarks(text)).toBe(true)
    for (const text of ['', 'Plan 12.5 m²', 'กา แฟ เธอ', '房间']) expect(hasThaiMarks(text)).toBe(false)
  })

  it('leaves letters that are not marks where they are, in their order', () => {
    expect(place('กา Aแฟ 1')).toEqual([...'กา Aแฟ 1'].map((char) => ({ char, dx: 0, dy: 0 })))
    expect(place('')).toEqual([])
  })

  it('lifts a tone mark above the vowel over the same consonant, and leaves the vowel', () => {
    for (const tone of '่้๊๋์') {
      expect(of(`ที${tone}`, tone).dy).toBeCloseTo(0.95 + THAI_GAP - 0.69)
      expect(of(`ที${tone}`, 'ี')).toEqual({ char: 'ี', dx: 0, dy: 0 })
    }
  })

  it('leaves a tone mark with no vowel above it, also when the consonant before has one', () => {
    expect(of('ก่', '่')).toEqual({ char: '่', dx: 0, dy: 0 })
    expect(of('ผู้', '้').dy).toBe(0)
    expect(of('ทีก่', '่').dy).toBe(0)
  })

  it('never lowers a tone mark that a font already draws high enough', () => {
    const high = (char: string): Box | null => (char === '่' ? [-0.16, 1.2, -0.08, 1.4] : box(char))
    expect(placeThai('ที่', high)[2].dy).toBe(0)
  })

  it('keeps sara am whole and as typed, with the tone mark lifted above the ring it holds', () => {
    expect(chars('ทำ')).toBe('ทำ')
    expect(chars('สำหรับ')).toBe('สำหรับ')
    expect(chars('น้ำ')).toBe('น้ำ')
    expect(of('น้ำ', '้').dy).toBeCloseTo(0.95 + THAI_GAP - 0.69)
    expect(of('น้ำ', 'ำ')).toEqual({ char: 'ำ', dx: 0, dy: 0 })
    expect(of('ทำ', 'ำ')).toEqual({ char: 'ำ', dx: 0, dy: 0 })
    // A font with no box for the ring leaves the mark where it is.
    expect(placeThai('น้ำ', (char) => (char === '\u0e4d' ? null : box(char)))[1].dy).toBe(0)
  })

  it('takes sara am apart over a tall consonant, ring, tone mark and aa, the marks to the left', () => {
    for (const tall of 'ปฝฟฬ') {
      expect(chars(`${tall}้ำ`)).toBe(`${tall}\u0e4d\u0e49\u0e32`)
      expect(place(`${tall}้ำ`).map((p) => p.dx)).toEqual([0, -THAI_TALL_SHIFT, -THAI_TALL_SHIFT, 0])
    }
    expect(chars('ปำ')).toBe('ป\u0e4d\u0e32')
  })

  it('moves the marks above a consonant with a tall stem to the left of the stem', () => {
    for (const tall of 'ปฝฟฬ') {
      expect(place(`${tall}ี่`).map((p) => p.dx)).toEqual([0, -THAI_TALL_SHIFT, -THAI_TALL_SHIFT])
      expect(of(`${tall}้า`, '้').dx).toBe(-THAI_TALL_SHIFT)
      expect(of(`${tall}ู`, 'ู')).toEqual({ char: 'ู', dx: 0, dy: 0 })
    }
    expect(of('ที่', '่').dx).toBe(0)
    expect(of('ปก่', '่').dx).toBe(0)
  })

  it('lowers a vowel under a consonant with a part under the line', () => {
    for (const deep of 'ญฐฎฏ') for (const low of 'ุู') expect(of(deep + low, low).dy).toBeCloseTo(-0.26 - THAI_GAP + 0.06)
    expect(of('กุ', 'ุ').dy).toBe(0)
  })

  it('places nothing it cannot measure, and marks with no consonant stay', () => {
    expect(placeThai('ปี่', () => null).map((p) => p.dy)).toEqual([0, 0, 0])
    expect(place('่')).toEqual([{ char: '่', dx: 0, dy: 0 }])
    expect(place('A่')[1]).toEqual({ char: '่', dx: 0, dy: 0 })
  })

  it.each(['NotoSansThai-Regular'])('keeps every tone mark off every vowel in %s', (name) => {
    const font = readTrueType(new Uint8Array(readFileSync(resolve(__dirname, '../../../fonts', `${name}.ttf`))))
    const real = (char: string): Box | null => {
      const found = font.box(font.glyph(char.codePointAt(0)!))
      return found && (found.map((v) => v / font.unitsPerEm) as Box)
    }
    const consonants = Array.from({ length: 46 }, (_, i) => String.fromCharCode(0x0e01 + i)).filter((c) => !'ฤฦ'.includes(c))
    expect(consonants).toHaveLength(44)
    let closest = Infinity
    for (const consonant of consonants)
      for (const vowel of 'ัิีึื็ํ')
        for (const tone of '่้๊๋์') {
          const [, under, over] = placeThai(consonant + vowel + tone, real)
          closest = Math.min(closest, real(tone)![1] + over.dy - (real(vowel)![3] + under.dy))
        }
    expect(closest).toBeGreaterThan(0)
    expect(font.box(font.glyph(0x20))).toBeNull()
  })
})

describe('Thai in a PDF', () => {
  const font = (name: string) => new Uint8Array(readFileSync(resolve(__dirname, '../../../fonts', name)))
  const fonts = [font('NotoSans-Regular.ttf'), font('NotoSansThai-Regular.ttf')]
  const registry = new Registry()
  const sheet = (text: string) =>
    applyOps(createDocument(), [
      { op: 'add_node', node: { type: 'paper', id: 'sheet', parent: 'page_1', x: 0, y: 0, width: 21000, height: 29700, scale: 100 } as NodeInput },
      { op: 'add_node', node: { type: 'text', id: 't', parent: 'page_1', x: 1000, y: 1000, size: 300, text } as NodeInput },
    ] as Op[])
  const print = (text: string) => new TextDecoder('latin1').decode(toPDF(sheet(text), registry, undefined, { fonts, compress: false }))

  it('loads the Thai font for a text that needs it, and has every letter in it', () => {
    expect(pdfFontNames(['ก'])).toEqual(['NotoSans', 'NotoSansThai', 'NotoSansSC'])
    expect(pdfFontCharacters(sheet('ห้อง'), registry)).toContain('ห')
    const thai = readTrueType(fonts[1])
    for (let code = 0xe01; code <= 0xe5b; code++) if (code < 0xe3b || code > 0xe3e) expect(thai.glyph(code), code.toString(16)).toBeGreaterThan(0)
  })

  it('raises a tone mark over a vowel, moves marks off a tall stem, and leaves the rest in one run', () => {
    expect(print('ที่')).toMatch(/\/F\d+ [\d.]+ Tf <\w{8}> Tj \/F\d+ [\d.]+ Tf [\d.]+ Ts <\w{4}> Tj 0 Ts/)
    expect(print('ป่า')).toMatch(/Tf <\w{4}> Tj \/F\d+ [\d.]+ Tf \[[\d.]+ <\w{4}> -[\d.]+\] TJ \/F\d+ [\d.]+ Tf <\w{4}> Tj/)
    expect(print('กา')).toMatch(/Tf <\w{8}> Tj/)
  })
})
