import { PRINT_MM_PER_PIXEL } from '@opencalque/core'
import { msg } from './i18n'

/**
 * Line weights are stored in screen pixels, but chosen here as what they print at: the pens of
 * technical drawing (ISO 128), in millimetres, each about √2 the one before, a series with no end
 * (`penAt`). A weight is offered among the three pens either side of it (`pensAround`), and any
 * other from `LIGHTEST_PEN` to `HEAVIEST_PEN` can be typed.
 */

/** The lightest and heaviest weights, in printed millimetres: lighter, nothing prints; heavier is no line any more. */
export const LIGHTEST_PEN = 0.05
export const HEAVIEST_PEN = 100

/**
 * The pen `k` steps from 0.25 mm: 0.25 and 0.35 doubled on and on, rounded as pens are named
 * (… 0.09, 0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1, 1.4, 2, 2.8, 4, 5.6, 8, 11, 16 …).
 */
export function penAt(k: number): number {
  const raw = (((k % 2) + 2) % 2 === 0 ? 0.25 : 0.35) * 2 ** Math.floor(k / 2)
  return raw >= 10 ? Math.round(raw) : Math.round(raw * 100 + 1e-9) / 100
}

/**
 * The pen after a weight (`by` 1) or before it (-1), in printed millimetres: from a weight of its
 * own, the nearest pen beyond it. Undefined past `LIGHTEST_PEN` or `HEAVIEST_PEN`.
 */
export function stepPen(mm: number, by: 1 | -1): number | undefined {
  const near = Math.round(2 * Math.log2(Math.max(mm, LIGHTEST_PEN) / 0.25))
  const pens = [-2, -1, 0, 1, 2].map((d) => penAt(near + d))
  const pen = by > 0 ? pens.find((p) => p > mm + 0.001) : pens.reverse().find((p) => p < mm - 0.001)
  return pen !== undefined && pen >= LIGHTEST_PEN && pen <= HEAVIEST_PEN ? pen : undefined
}

/** A weight and the three pens either side of it (fewer near the bounds), lightest first. */
export function pensAround(mm: number): number[] {
  const below: number[] = []
  const above: number[] = []
  for (let i = 0, at: number | undefined = mm; i < 3 && (at = stepPen(at, -1)) !== undefined; i++) below.unshift(at)
  for (let i = 0, at: number | undefined = mm; i < 3 && (at = stepPen(at, 1)) !== undefined; i++) above.push(at)
  return [...below, mm, ...above]
}

/** A weight typed in printed millimetres (a comma for the point is taken), kept within the bounds and to a hundredth; undefined for what is not a number. */
export function typedPen(text: string): number | undefined {
  const mm = Number(text.trim().replace(',', '.'))
  if (!text.trim() || !Number.isFinite(mm) || mm <= 0) return undefined
  return Math.round(Math.min(HEAVIEST_PEN, Math.max(LIGHTEST_PEN, mm)) * 100) / 100
}

/** The printed width in mm of a weight in pixels, and back. */
export const penOf = (pixels: number) => Math.round(pixels * PRINT_MM_PER_PIXEL * 100) / 100
export const pixelsOf = (mm: number) => mm / PRINT_MM_PER_PIXEL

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
