import type { PdfPicture } from '@opencalque/core'
import { language, msg, t } from './i18n'

/*
 * How heavy an exported PDF is. Its lines and texts are vectors, drawn the same at every quality,
 * and compressed: what makes a PDF heavy is its pictures (the views kept of 3D viewpoints, photos,
 * scans, pictures laid as a floor). A lower quality embeds a smaller copy of each, with as many
 * pixels as it needs where it prints largest, as a JPEG.
 */

export type PdfQuality = 'best' | 'high' | 'medium' | 'low'

export interface QualityLevel {
  id: PdfQuality
  name: string
  note: string
  /** The pixels a picture keeps per inch of paper; none keeps every pixel. */
  dpi?: number
  /** How faithful its JPEG is, from 0 to 1. */
  jpeg?: number
}

export const PDF_QUALITIES: QualityLevel[] = [
  { id: 'best', name: msg('Best'), note: msg('Pictures as they are, every pixel kept') },
  { id: 'high', name: msg('High'), note: msg('Pictures at 300 dpi: as sharp as a printer prints'), dpi: 300, jpeg: 0.9 },
  { id: 'medium', name: msg('Medium'), note: msg('Pictures at 150 dpi: for the screen and an office printer'), dpi: 150, jpeg: 0.82 },
  { id: 'low', name: msg('Low'), note: msg('Pictures at 100 dpi: the lightest file, to send by email'), dpi: 100, jpeg: 0.65 },
]

/** A quality as it is stored, or the usual one for what is not one (a preference from elsewhere). */
export const qualityOf = (value: unknown): PdfQuality => PDF_QUALITIES.find((level) => level.id === value)?.id ?? 'high'

/** The bytes a data URL in base64 holds. */
export const dataBytes = (href: string) => Math.floor(((href.length - href.indexOf(',') - 1) * 3) / 4)

/** Copies already made, by quality (and whether in greys) then by the data URL of the picture: none where it would not be smaller. */
const made = new Map<string, Map<string, Promise<string | null>>>()

/** Lets go of the smaller copies made, once the export window is closed: they can be large. */
export function forgetSmallerPictures(): void {
  made.clear()
}

const isJpeg = (href: string) => href.startsWith('data:image/jpeg')

/**
 * The pictures of a PDF made lighter for a quality: for each, by its data URL, a JPEG of as many
 * pixels as the quality needs where it prints largest, laid on white as a PDF lays it. A picture
 * this would not make lighter (a JPEG already that small, a drawing that a JPEG makes heavier) is
 * left out, and goes in as it is. In `grey`, the copies are in greys, and a JPEG always has one, at
 * its best too: the PDF writes other pixels in greys itself, but cannot undo a JPEG's compression.
 */
export async function smallerPictures(pictures: PdfPicture[], quality: PdfQuality, grey = false): Promise<Map<string, string>> {
  const level = PDF_QUALITIES.find((each) => each.id === quality)
  const out = new Map<string, string>()
  if (!level || (!level.dpi && !grey)) return out
  const key = grey ? `${quality} grey` : quality
  let copies = made.get(key)
  if (!copies) made.set(key, (copies = new Map()))
  for (const picture of pictures) {
    if (!level.dpi && !isJpeg(picture.href)) continue
    let copy = copies.get(picture.href)
    if (!copy) {
      copy = smaller(picture, level, grey).catch(() => null)
      copies.set(picture.href, copy)
    }
    const href = await copy
    if (href) out.set(picture.href, href)
  }
  return out
}

/** The most pixels a side of a copy is given: past it, browsers may refuse to draw the canvas. */
const MOST_PIXELS = 8000

async function smaller(picture: PdfPicture, level: QualityLevel, grey: boolean): Promise<string | null> {
  const inch = 25.4
  const needed = level.dpi ? Math.max((picture.printed.width / inch) * level.dpi, (picture.printed.height / inch) * level.dpi) : Infinity
  const factor = Math.min(1, needed / Math.max(picture.width, picture.height), MOST_PIXELS / Math.max(picture.width, picture.height))
  // A grey copy of a JPEG is needed whatever it weighs: the PDF cannot make one of it.
  const needs = grey && isJpeg(picture.href)
  // A JPEG already about that small is taken as it is: made again, it would only lose some more.
  if (!needs && isJpeg(picture.href) && factor > 0.9) return null
  const [width, height] = [Math.max(1, Math.round(picture.width * factor)), Math.max(1, Math.round(picture.height * factor))]
  const image = new Image()
  image.src = picture.href
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: grey })
  if (!context) return null
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, width, height)
  if (grey) {
    // By how light each colour looks, as the PDF greys its colours (`tone` in the core).
    const pixels = context.getImageData(0, 0, width, height)
    const data = pixels.data
    for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])
    context.putImageData(pixels, 0, 0)
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', level.jpeg ?? 0.95))
  if (!blob) return null
  // Not worth it unless clearly lighter than the picture it stands for.
  if (!needs && blob.size > dataBytes(picture.href) * 0.9) return null
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/**
 * The size a PDF comes out at with these copies of its pictures in place of them: what it holds
 * besides its pictures (`base`), then each picture as a copy, or as it goes in itself (`whole`,
 * measured when a PDF was made with it; else the size of the picture, which is about it).
 */
export function pdfSizeWith(base: number, pictures: PdfPicture[], whole: ReadonlyMap<string, number>, copies: ReadonlyMap<string, string>): number {
  return pictures.reduce((sum, picture) => {
    const copy = copies.get(picture.href)
    return sum + (copy ? dataBytes(copy) : (whole.get(picture.href) ?? dataBytes(picture.href)))
  }, base)
}

/** A size in bytes as the user reads it: "840 KB", "12.4 MB", in their units' names and decimal mark. */
export function formatBytes(bytes: number): string {
  const number = (value: number, digits: number) => new Intl.NumberFormat(language(), { maximumFractionDigits: digits }).format(value)
  if (bytes < 1000 * 1000) return t('{n} KB', { n: number(Math.max(1, bytes / 1000), 0) })
  const megabytes = bytes / (1000 * 1000)
  return t('{n} MB', { n: number(megabytes, megabytes < 10 ? 1 : 0) })
}
