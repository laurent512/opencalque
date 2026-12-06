import { describe, expect, it } from 'vitest'
import { HEAVIEST_PEN, LIGHTEST_PEN, penAt, penOf, pensAround, pixelsOf, stepPen, typedPen } from './strokes'
import { familyName, familyValue } from './systemFonts'

describe('line weights', () => {
  it('names the pens of technical drawing, the series going on both ways', () => {
    expect([-4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(penAt)).toEqual([0.06, 0.09, 0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1, 1.4, 2, 2.8, 4, 5.6, 8, 11, 16])
  })

  it('steps through the pens, and from a weight of its own to the nearest pen beyond it', () => {
    expect(stepPen(0.35, 1)).toBe(0.5)
    expect(stepPen(0.35, -1)).toBe(0.25)
    expect(stepPen(0.42, 1)).toBe(0.5)
    expect(stepPen(0.42, -1)).toBe(0.35)
    expect(stepPen(2, 1)).toBe(2.8)
    expect(stepPen(11, 1)).toBe(16)
    expect(stepPen(3, -1)).toBe(2.8)
    expect(stepPen(0.06, -1)).toBeUndefined()
    expect(stepPen(0.05, 1)).toBe(0.06)
    expect(stepPen(90, 1)).toBeUndefined()
    // However far it is taken, up and back down, it lands on the same pens.
    let mm = 0.13
    for (let i = 0; i < 19; i++) mm = stepPen(mm, 1)!
    expect(mm).toBe(90)
    for (let i = 0; i < 19; i++) mm = stepPen(mm, -1)!
    expect(mm).toBe(0.13)
  })

  it('lists a weight among the three pens either side of it, fewer at the bounds', () => {
    expect(pensAround(0.35)).toEqual([0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1])
    expect(pensAround(0.42)).toEqual([0.18, 0.25, 0.35, 0.42, 0.5, 0.7, 1])
    expect(pensAround(8)).toEqual([2.8, 4, 5.6, 8, 11, 16, 22])
    expect(pensAround(0.09)).toEqual([0.06, 0.09, 0.13, 0.18, 0.25])
    expect(pensAround(HEAVIEST_PEN)).toEqual([45, 64, 90, 100])
    expect(pensAround(LIGHTEST_PEN)).toEqual([0.05, 0.06, 0.09, 0.13])
  })

  it('reads a typed weight, a comma for the point, within the bounds', () => {
    expect(typedPen('0.42')).toBe(0.42)
    expect(typedPen(' 0,6 ')).toBe(0.6)
    expect(typedPen('0.333')).toBe(0.33)
    expect(typedPen('0.01')).toBe(0.05)
    expect(typedPen('80')).toBe(80)
    expect(typedPen('500')).toBe(100)
    expect(typedPen('')).toBeUndefined()
    expect(typedPen('thick')).toBeUndefined()
    expect(typedPen('0')).toBeUndefined()
    expect(typedPen('-1')).toBeUndefined()
  })

  it('keeps a typed weight as it was typed once stored in pixels', () => {
    for (const mm of [0.05, 0.42, 1.25, 5, 100, ...[-4, -2, 0, 3, 7, 11, 16].map(penAt)]) expect(penOf(pixelsOf(mm))).toBe(mm)
  })
})

describe('fonts of the system', () => {
  it('keeps a font by its name in quotes, and reads the name back', () => {
    expect(familyValue('Segoe UI')).toBe('"Segoe UI"')
    expect(familyName(familyValue('Segoe UI'))).toBe('Segoe UI')
    expect(familyName(familyValue('Odd "quoted" \ name'))).toBe('Odd "quoted" \ name')
    expect(familyName('Arial, sans-serif')).toBe('Arial, sans-serif')
  })
})
