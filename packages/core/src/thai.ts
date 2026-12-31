/**
 * Where the vowels and tone marks of Thai go above and under a consonant. Browsers read that from
 * tables of the font (GSUB and GPOS); the PDF writer draws letter by letter, so it is worked out
 * here from the boxes of the letters.
 */

/** The room left between a tone mark and the vowel under it, in shares of the letter size. */
export const THAI_GAP = 0.03
/** How far marks move to the left over a consonant with a tall stem, in shares of the letter size. */
export const THAI_TALL_SHIFT = 0.15

/** What is drawn above a consonant, close to it: the vowels, the mark of a short one, and the ring of sara am. */
const UPPER = new Set(['\u0e31', '\u0e34', '\u0e35', '\u0e36', '\u0e37', '\u0e47', '\u0e4d'])
/** What goes above those: the four tone marks and the mark of a silent letter. */
const TONE = new Set(['\u0e48', '\u0e49', '\u0e4a', '\u0e4b', '\u0e4c'])
/** What is drawn under a consonant. */
const LOWER = new Set(['\u0e38', '\u0e39', '\u0e3a'])
/** Consonants whose stem reaches up to where the marks are. */
const TALL = new Set(['\u0e1b', '\u0e1d', '\u0e1f', '\u0e2c'])

/** A letter to draw, and how far from where the pen is: in shares of the letter size, to the right and up. */
export interface PlacedLetter {
  char: string
  dx: number
  dy: number
}

/** Whether a text has marks that must be placed. */
export function hasThaiMarks(text: string): boolean {
  for (const ch of text) {
    if (UPPER.has(ch) || TONE.has(ch) || LOWER.has(ch) || ch === '\u0e33') return true
  }
  return false
}

/** The letters of a text in the order they are drawn, each with its shift. `box` gives a letter's left, bottom, right and top in shares of the letter size, or null when it is not known. */
export function placeThai(text: string, box: (char: string) => [number, number, number, number] | null): PlacedLetter[] {
  // The font draws sara am as its ring and aa in one glyph, so it stays one letter (and is copied as typed), except over a tall consonant, where the ring and the tone mark move left: then it is the ring, the tone mark and aa.
  const rewritten = text.replace(/([\u0e48-\u0e4c]?)\u0e33/g, (all, tone, at, whole) => (TALL.has(whole[at - 1]) ? '\u0e4d' + tone + '\u0e32' : all))
  const letters = [...rewritten]

  const result: PlacedLetter[] = []
  let base: string | null = null
  let rememberedTop: number | null = null

  for (const [i, ch] of letters.entries()) {
    if (UPPER.has(ch)) {
      const b = box(ch)
      const dx = base !== null && TALL.has(base) ? -THAI_TALL_SHIFT : 0
      rememberedTop = b ? b[3] : null
      result.push({ char: ch, dx, dy: 0 })
    } else if (TONE.has(ch)) {
      const dx = base !== null && TALL.has(base) ? -THAI_TALL_SHIFT : 0
      let dy = 0
      // Before a sara am that stays whole, the ring it holds is what the mark clears.
      if (rememberedTop === null && letters[i + 1] === '\u0e33') rememberedTop = box('\u0e4d')?.[3] ?? null
      if (rememberedTop !== null && base !== null) {
        const toneBox = box(ch)
        if (toneBox) {
          dy = Math.max(0, rememberedTop + THAI_GAP - toneBox[1])
        }
      }
      result.push({ char: ch, dx, dy })
    } else if (LOWER.has(ch)) {
      let dy = 0
      if (base !== null) {
        const baseBox = box(base)
        const vowelBox = box(ch)
        if (baseBox && vowelBox && baseBox[1] < -0.1) {
          dy = Math.min(0, baseBox[1] - THAI_GAP - vowelBox[3])
        }
      }
      result.push({ char: ch, dx: 0, dy })
    } else {
      base = ch
      rememberedTop = null
      result.push({ char: ch, dx: 0, dy: 0 })
    }
  }

  return result
}
