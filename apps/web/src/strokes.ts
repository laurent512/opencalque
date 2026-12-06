import { PRINT_MM_PER_PIXEL } from '@opencalque/core'
import { msg } from './i18n'

/**
 * Line weights are stored in screen pixels, but chosen here as what they print at: the standard
 * pen sizes of technical drawing, in millimetres, those a plan uses, from hatching (0.13) to the
 * strongest outline (0.7). Others (1 and 1.4 were offered once) are still shown where they are used.
 */
export const PENS = [0.13, 0.18, 0.25, 0.35, 0.5, 0.7]

/** The printed width in mm of a weight in pixels, and back. */
export const penOf = (pixels: number) => Math.round(pixels * PRINT_MM_PER_PIXEL * 100) / 100
export const pixelsOf = (mm: number) => mm / PRINT_MM_PER_PIXEL

/** The thinnest and thickest weights that can be typed, in printed millimetres. */
const THINNEST = 0.05
const THICKEST = 10

/** A weight typed in printed millimetres ("0.4", "0,4 mm"), or null when it is not one. */
export function typedWeight(text: string): number | null {
  const mm = Number(text.trim().replace(/\s*mm$/i, '').replace(',', '.'))
  if (!text.trim() || !Number.isFinite(mm) || mm <= 0) return null
  return Math.round(Math.min(THICKEST, Math.max(THINNEST, mm)) * 100) / 100
}

/** The kinds of line: each a name and its pattern of dashes and gaps, in pixels. A solid line has none. */
export const DASHES: [name: string, pattern: number[] | null][] = [
  [msg('Solid'), null],
  [msg('Dashed'), [6, 4]],
  [msg('Long dashes'), [12, 5]],
  [msg('Dotted'), [1.5, 3.5]],
  [msg('Dash and dot'), [9, 3, 1.5, 3]],
]

/** Which of the kinds of line a stored pattern is: its position in `DASHES`, or -1 for one of its own. */
export const dashIndex = (pattern: unknown) => DASHES.findIndex(([, known]) => JSON.stringify(known) === JSON.stringify(pattern ?? null))
