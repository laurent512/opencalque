import { describe, expect, it } from 'vitest'
import { typedWeight } from './strokes'
import { familyOf, fontValue } from './systemFonts'

describe('fonts of the computer', () => {
  it('are stored with a fallback, and listed by their name', () => {
    expect(fontValue('Comic Neue')).toBe('"Comic Neue", sans-serif')
    expect(familyOf(fontValue('Comic Neue'))).toBe('Comic Neue')
    expect(familyOf("'Old Font', serif")).toBe('Old Font')
    // A quote in a name cannot break out of the CSS family.
    expect(fontValue('A"B')).toBe('"AB", sans-serif')
  })
})

describe('a typed weight', () => {
  it('is read in millimetres, with a comma or a unit, and kept within bounds', () => {
    expect(typedWeight('0.4')).toBe(0.4)
    expect(typedWeight('0,45 mm')).toBe(0.45)
    expect(typedWeight('0.001')).toBe(0.05)
    expect(typedWeight('500')).toBe(10)
    expect(typedWeight('')).toBeNull()
    expect(typedWeight('-1')).toBeNull()
    expect(typedWeight('thick')).toBeNull()
  })
})
