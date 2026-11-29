import { ellipseArc, type Vec2 } from './geometry'
import type { Primitive } from './primitives'
import { finestOf, patternDefinition, type PatternDefinition, type PatternLines } from './patterns'

/*
 * What the pattern creator makes patterns of. A family is a kind of pattern with its sizes in mm
 * (bricks of a length and a course, planks of a herringbone, a scatter of stones), turned into a
 * definition (`familyPattern`): lines and a tile, in units of one of those sizes, so that the
 * spacing of a fill scales the whole pattern as it scales those that ship. Two families hold their
 * strokes as they are: shapes drawn on the plan and taken for a pattern (`shapesFamily`), and
 * families of lines as a .pat file of CAD programs describes them (`readPat`).
 */

/** How a row of a bond is moved along from the row before, as a part of a length. */
export const BOND_OFFSETS = [0, 1 / 2, 1 / 3, 1 / 4] as const

/** What a scatter scatters. */
export const SCATTER_SHAPES = ['dots', 'stones', 'pebbles', 'concrete'] as const

/** Lines of a family given in mm, as the creator edits them and a .pat file gives them. */
export type MillimetreLines = PatternLines

export type PatternFamily =
  | { type: 'lines'; gap: number; angle: number; crossed?: boolean; dash?: number; space?: number }
  | { type: 'bond'; length: number; height: number; offset: number; angle: number }
  | { type: 'herringbone'; length: number; width: number; angle: number }
  | { type: 'basketweave'; size: number; pieces: number; angle: number }
  | { type: 'hexagons'; size: number; angle: number }
  | { type: 'scatter'; shape: (typeof SCATTER_SHAPES)[number]; size: number; gap: number; seed: number; angle: number }
  | { type: 'shapes'; width: number; height: number; offset: number; angle: number; strokes: number[][] }
  | { type: 'lineset'; angle: number; lines: MillimetreLines[]; name?: string }

export type FamilyType = PatternFamily['type']

/**
 * A picture laid in rows as a pattern (a photograph of marble, of a carpet): the asset it is, how
 * large one is laid in mm, how far each row is moved along (a part of a width, as a bond's) and the
 * degrees it is turned by. It is drawn from the picture, not from strokes (`picture` on a primitive).
 */
export interface PictureFamily {
  type: 'picture'
  asset: string
  width: number
  height: number
  offset: number
  angle: number
}

/** The picture a fill's pattern is, when it is one: an asset and a size of more than nothing. */
export function pictureOfFill(pattern: { family?: Record<string, unknown> } | undefined): PictureFamily | null {
  const family = pattern?.family
  if (!family || family.type !== 'picture' || typeof family.asset !== 'string') return null
  const width = Number(family.width)
  const height = Number(family.height)
  if (!(width > 0) || !(height > 0)) return null
  const offset = Number(family.offset)
  const angle = Number(family.angle)
  return { type: 'picture', asset: family.asset, width, height, offset: Number.isFinite(offset) ? offset - Math.floor(offset) : 0, angle: Number.isFinite(angle) ? angle : 0 }
}

/** Each family as the creator starts it. */
export const FAMILY_STARTS: Record<Exclude<FamilyType, 'shapes'>, PatternFamily> = {
  lines: { type: 'lines', gap: 100, angle: 45 },
  bond: { type: 'bond', length: 225, height: 75, offset: 1 / 2, angle: 0 },
  herringbone: { type: 'herringbone', length: 400, width: 100, angle: 45 },
  basketweave: { type: 'basketweave', size: 200, pieces: 2, angle: 0 },
  hexagons: { type: 'hexagons', size: 100, angle: 0 },
  scatter: { type: 'scatter', shape: 'stones', size: 30, gap: 60, seed: 1, angle: 0 },
  lineset: { type: 'lineset', angle: 0, lines: [{ angle: 45, gap: 100 }] },
}

/** The most strokes a pattern of shapes, or a scatter, keeps in its tile; the most lines a family of lines has. */
const MAX_STROKES = 400
const MAX_LINES = 64
/** A size no smaller than this, in mm: a pattern finer would be a grey blur. */
const SMALLEST = 0.5

const positive = (value: number, fallback: number) => (Number.isFinite(value) && value > SMALLEST ? value : fallback)
const round = (value: number) => Math.round(value * 1e6) / 1e6

/** A definition, less its name: what a family draws. */
export type FamilyPattern = Required<Pick<PatternDefinition, 'spacing' | 'angle'>> & Pick<PatternDefinition, 'lines' | 'tile'>

/** The pattern a family draws, in units of one of its sizes. */
export function familyPattern(family: PatternFamily): FamilyPattern {
  const angle = Number.isFinite(family.angle) ? family.angle : 0
  switch (family.type) {
    case 'lines': {
      const gap = positive(family.gap, 100)
      const dashed = (family.dash ?? 0) > 0 && (family.space ?? 0) > 0 ? { dashes: [round(family.dash! / gap), round(-family.space! / gap)] } : {}
      return { spacing: gap, angle, lines: [{ angle: 0, gap: 1, ...dashed }, ...(family.crossed ? [{ angle: 90, gap: 1, ...dashed }] : [])] }
    }
    case 'bond': {
      const height = positive(family.height, 75)
      const length = positive(family.length, 225) / height
      const offset = Number.isFinite(family.offset) ? family.offset - Math.floor(family.offset) : 0
      return { spacing: height, angle, lines: [{ angle: 0, gap: 1 }], tile: { u: [round(length), 0], v: [round(offset * length), 1], strokes: [[0, 0, 0, 1]] } }
    }
    case 'herringbone': {
      // A block along and one across, on the lattice (1, 1), (r, -r): each draws its left side and its top, the rest being its neighbours'.
      const width = positive(family.width, 100)
      const r = round(Math.max(1, positive(family.length, 400) / width))
      return { spacing: width, angle, tile: { u: [1, 1], v: [r, -r], strokes: [[0, 1, 0, 0, r, 0], [r, 1, r, round(1 - r), round(r + 1), round(1 - r)]] } }
    }
    case 'basketweave': {
      const pieces = Math.min(8, Math.max(2, Math.round(family.pieces) || 2))
      const strokes = Array.from({ length: pieces - 1 }, (_, k) => (k + 1) / pieces).flatMap((at) => [[0, round(at), 1, round(at)], [round(1 + at), 0, round(1 + at), 1]])
      return { spacing: positive(family.size, 200), angle, lines: [{ angle: 0, gap: 1 }, { angle: 90, gap: 1 }], tile: { u: [2, 0], v: [1, 1], strokes } }
    }
    case 'hexagons': {
      const h = 0.866025
      return { spacing: positive(family.size, 100), angle, tile: { u: [2 * h, 0], v: [h, 1.5], strokes: [[0, 1, -h, 0.5, -h, -0.5, 0, -1]] } }
    }
    case 'scatter':
      return scatterPattern(family, angle)
    case 'shapes': {
      const width = positive(family.width, 100)
      const height = positive(family.height, 100)
      const unit = Math.min(width, height)
      const offset = Number.isFinite(family.offset) ? family.offset - Math.floor(family.offset) : 0
      const u = [round(width / unit), 0]
      const v = [round((offset * width) / unit), round(height / unit)]
      const strokes = family.strokes.slice(0, MAX_STROKES).map((stroke) => stroke.slice(0, 400).map((value) => round(value / unit)))
      return { spacing: unit, angle, tile: { u, v, strokes: withoutRepeats(strokes, u, v) } }
    }
    case 'lineset': {
      const lines = family.lines.filter((line) => line.gap > 0).slice(0, MAX_LINES)
      const unit = Math.max(SMALLEST, ...lines.map((line) => line.gap))
      return {
        spacing: round(unit),
        angle,
        lines: lines.map((line) => ({
          angle: line.angle,
          gap: round(line.gap / unit),
          ...(line.origin && (line.origin[0] || line.origin[1]) ? { origin: [round(line.origin[0] / unit), round(line.origin[1] / unit)] } : {}),
          ...(line.shift ? { shift: round(line.shift / unit) } : {}),
          ...(line.dashes?.length ? { dashes: line.dashes.slice(0, 32).map((length) => round(length / unit)) } : {}),
        })),
      }
    }
  }
}

/** A family of lines in units, in mm: as a .pat file gives it and the line rows show it. */
const millimetres = (line: PatternLines, unit: number): MillimetreLines => ({
  angle: line.angle,
  gap: round(line.gap * unit),
  ...(line.origin ? { origin: [round(line.origin[0] * unit), round(line.origin[1] * unit)] } : {}),
  ...(line.shift ? { shift: round(line.shift * unit) } : {}),
  ...(line.dashes ? { dashes: line.dashes.map((length) => round(length * unit)) } : {}),
})

/**
 * Drops each stroke of a tile that a neighbouring tile draws already: shapes drawn side by side to
 * show how they repeat would otherwise be drawn twice where they meet.
 */
function withoutRepeats(strokes: number[][], u: number[], v: number[]): number[][] {
  const key = (x0: number, y0: number, x1: number, y1: number) => {
    const [a, b] = [`${Math.round(x0 * 1000)},${Math.round(y0 * 1000)}`, `${Math.round(x1 * 1000)},${Math.round(y1 * 1000)}`]
    return a < b ? `${a} ${b}` : `${b} ${a}`
  }
  const seen = new Set<string>()
  const out: number[][] = []
  for (const stroke of strokes) {
    let run: number[] = []
    for (let k = 0; k + 3 < stroke.length; k += 2) {
      const [x0, y0, x1, y1] = stroke.slice(k, k + 4)
      const copies = [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => key(x0 + i * u[0] + j * v[0], y0 + i * u[1] + j * v[1], x1 + i * u[0] + j * v[0], y1 + i * u[1] + j * v[1])))
      if (copies.some((copy) => seen.has(copy))) {
        if (run.length >= 4) out.push(run)
        run = []
        continue
      }
      seen.add(key(x0, y0, x1, y1))
      run = run.length === 0 ? [x0, y0, x1, y1] : [...run, x1, y1]
    }
    if (run.length >= 4) out.push(run)
  }
  return out
}

/**
 * A pattern of shapes drawn on the plan: the strokes of what is selected, laid from the top left
 * corner of the box round them, which is one tile. `outlines` are runs of points in the drawing.
 */
export function shapesFamily(outlines: Vec2[][], angle = 0): PatternFamily | null {
  const points = outlines.flat()
  if (points.length < 2) return null
  const [minX, maxX] = [Math.min(...points.map((p) => p.x)), Math.max(...points.map((p) => p.x))]
  const [minY, maxY] = [Math.min(...points.map((p) => p.y)), Math.max(...points.map((p) => p.y))]
  if (maxX - minX < SMALLEST || maxY - minY < SMALLEST) return null
  const strokes = outlines
    .filter((outline) => outline.length >= 2)
    .slice(0, MAX_STROKES)
    .map((outline) => outline.slice(0, 200).flatMap((p) => [round(p.x - minX), round(p.y - minY)]))
  return { type: 'shapes', width: round(maxX - minX), height: round(maxY - minY), offset: 0, angle, strokes }
}

/** A seeded run of numbers from 0 to 1: the same seed lays the same scatter everywhere. */
function seeded(seed: number): () => number {
  let state = Math.floor(seed) | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * A scatter: dots, stones, pebbles or the stones and specks of concrete, laid at random but from a
 * seed, on a tile that wraps round so that it repeats without a seam. The tile is five gaps wide.
 */
function scatterPattern(family: Extract<PatternFamily, { type: 'scatter' }>, angle: number): FamilyPattern {
  const gap = positive(family.gap, 60)
  const tile = gap * 5
  const radius = Math.min(0.4, positive(family.size, 30) / 2 / tile)
  const random = seeded(family.seed)
  const items: { x: number; y: number; r: number; speck: boolean }[] = []
  const wanted = Math.min(MAX_STROKES, Math.round((tile / gap) ** 2))
  const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const [dx, dy] = [Math.abs(a.x - b.x), Math.abs(a.y - b.y)]
    return Math.hypot(Math.min(dx, 1 - dx), Math.min(dy, 1 - dy))
  }
  for (let n = 0; n < wanted; n++) {
    const speck = family.shape === 'dots' || (family.shape === 'concrete' && n % 3 !== 0)
    const r = speck ? radius * 0.3 : radius * (0.6 + random() * 0.4)
    for (let tries = 0; tries < 60; tries++) {
      const at = { x: random(), y: random() }
      if (items.every((item) => distance(item, at) > item.r + r + 0.3 / (tile / gap))) {
        items.push({ ...at, r, speck })
        break
      }
    }
  }
  const strokes = items.map(({ x, y, r, speck }) => {
    const turn = random() * Math.PI * 2
    if (speck) return [round(x - r * Math.cos(turn)), round(y - r * Math.sin(turn)), round(x + r * Math.cos(turn)), round(y + r * Math.sin(turn))]
    const corners = family.shape === 'pebbles' ? 9 : family.shape === 'concrete' ? 3 : 4 + Math.floor(random() * 4)
    const squash = family.shape === 'pebbles' ? 0.65 + random() * 0.35 : 1
    const ring = Array.from({ length: corners }, (_, k) => {
      const a = (k / corners) * Math.PI * 2
      const reach = r * (family.shape === 'pebbles' ? 0.9 + random() * 0.15 : 0.55 + random() * 0.45)
      const [px, py] = [reach * Math.cos(a), reach * Math.sin(a) * squash]
      return [round(x + px * Math.cos(turn) - py * Math.sin(turn)), round(y + px * Math.sin(turn) + py * Math.cos(turn))]
    })
    return [...ring, ring[0]].flat()
  })
  return { spacing: round(tile), angle, tile: { u: [1, 0], v: [0, 1], strokes } }
}

/** One pattern of a .pat file: its name, what it says it is, and its lines in the file's units, laid as Y points down. */
export interface PatFilePattern {
  name: string
  description: string
  lines: MillimetreLines[]
}

/** The most patterns read from one .pat file. */
const MAX_PAT_PATTERNS = 2000

/**
 * The patterns of a .pat file, as AutoCAD, Revit and other CAD programs write them: a line
 * `*NAME, description`, then one line per family, `angle, x, y, shift, gap, dashes…`. The file says
 * its unit in a comment (`;%UNITS=MM` or `INCH`, as Revit writes it), else it is unknown: AutoCAD's
 * own files are in inches, its ISO ones in mm. CAD programs have Y pointing up, this one down, so
 * every family is mirrored to look as it did there.
 */
export function readPat(text: string): { patterns: PatFilePattern[]; unit: 'mm' | 'inch' | null } {
  const patterns: PatFilePattern[] = []
  let unit: 'mm' | 'inch' | null = null
  let current: PatFilePattern | null = null
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const said = /^;\s*%\s*UNITS\s*=\s*(\w+)/i.exec(line)
    if (said) unit = /^inch/i.test(said[1]) ? 'inch' : /^mm|^millim/i.test(said[1]) ? 'mm' : unit
    if (line === '' || line.startsWith(';')) continue
    if (line.startsWith('*')) {
      if (patterns.length >= MAX_PAT_PATTERNS) break
      const [name, ...description] = line.slice(1).split(',')
      current = { name: name.trim(), description: description.join(',').trim(), lines: [] }
      patterns.push(current)
      continue
    }
    // Revit's settings for the whole pattern (;%TYPE=MODEL) are comments; other lines starting with % are too.
    if (!current || line.startsWith('%') || current.lines.length >= MAX_LINES) continue
    const values = line.split(/[,\s]+/).filter((part) => part !== '').map(Number)
    if (values.length < 5 || values.some((value) => !Number.isFinite(value))) continue
    const [angle, x, y, shift, gap, ...dashes] = values
    if (gap === 0) continue
    // Seen with Y pointing down, a family at `angle` runs at -angle, through (x, -y), each line moved
    // `-gap` across from the one before; counted the other way, the gap is the same and the shift goes back.
    const across = -gap
    current.lines.push({
      angle: round(-angle),
      ...(x || y ? { origin: [round(x), round(-y)] } : {}),
      gap: Math.abs(across),
      ...((across > 0 ? shift : -shift) ? { shift: round(across > 0 ? shift : -shift) } : {}),
      ...(dashes.length > 0 ? { dashes: dashes.slice(0, 32) } : {}),
    })
  }
  return { patterns: patterns.filter((pattern) => pattern.lines.length > 0), unit }
}

/**
 * The lines a set of primitives draws, as runs of points, for a pattern made of them: paths, and
 * ellipses as polygons. Hatching, text and what is drawn on the screen only are left out.
 */
export function primitiveOutlines(prims: Primitive[]): Vec2[][] {
  return prims.flatMap((prim): Vec2[][] => {
    if (prim.texture || prim.screen || prim.aside) return []
    if (prim.kind === 'path') return prim.points.length >= 2 ? [prim.closed ? [...prim.points, prim.points[0]] : prim.points] : []
    if (prim.kind === 'ellipse') return [ellipseArc({ ...prim, from: 0, to: 360 })]
    return []
  })
}

/** The shipped patterns that a family of the creator draws, with the sizes that make them. */
const SHIPPED_FAMILIES: Record<string, PatternFamily> = {
  Lines: { type: 'lines', gap: 100, angle: 45 },
  Cross: { type: 'lines', gap: 150, angle: 45, crossed: true },
  Tiles: { type: 'lines', gap: 300, angle: 0, crossed: true },
  Planks: { type: 'bond', length: 1200, height: 150, offset: 1 / 3, angle: 0 },
  Bricks: { type: 'bond', length: 225, height: 75, offset: 1 / 2, angle: 0 },
  Herringbone: { type: 'herringbone', length: 320, width: 80, angle: 45 },
  Basketweave: { type: 'basketweave', size: 200, pieces: 2, angle: 0 },
  Hexagons: { type: 'hexagons', size: 100, angle: 0 },
}

/**
 * A family that draws a pattern as it is, for a copy of it to change in the creator: the family
 * that makes it, else its lines as a .pat file gives them, else its tile as shapes laid in rows
 * (the scattered patterns, insulation, glass). Null for a pattern neither describes.
 */
export function familyToCopy(kind: string, definition: PatternDefinition): PatternFamily | null {
  if (Object.hasOwn(SHIPPED_FAMILIES, kind)) return SHIPPED_FAMILIES[kind]
  const angle = definition.angle ?? 0
  const unit = definition.spacing
  const tile = definition.tile
  if (!tile && definition.lines?.length) return { type: 'lineset', angle, lines: definition.lines.map((line) => millimetres(line, unit)) }
  if (tile && !definition.lines?.length && tile.u[1] === 0 && tile.u[0] > 0 && tile.v[1] > 0) {
    return { type: 'shapes', width: round(tile.u[0] * unit), height: round(tile.v[1] * unit), offset: round(tile.v[0] / tile.u[0]), angle, strokes: tile.strokes.map((stroke) => stroke.map((value) => round(value * unit))) }
  }
  return null
}

/** What a fill's pattern is drawn from: its own family, when it carries one, as made once and kept. */
const fromFamily = new WeakMap<object, PatternDefinition | null>()

/**
 * The pattern a fill or a material draws: the sizes it carries (`family`), or else the preset it
 * names (`kind`). None for a family this version does not know, or a kind it does not.
 */
export function fillDefinition(pattern: { kind: string; family?: Record<string, unknown> }): PatternDefinition | undefined {
  const family = pattern.family
  if (!family || typeof family !== 'object') return patternDefinition(pattern.kind)
  let made = fromFamily.get(family)
  if (made === undefined) {
    made = FAMILY_TYPES.has(String(family.type)) ? familyPattern(family as PatternFamily) : null
    fromFamily.set(family, made)
  }
  return made ?? patternDefinition(pattern.kind)
}

const FAMILY_TYPES = new Set(['lines', 'bond', 'herringbone', 'basketweave', 'hexagons', 'scatter', 'shapes', 'lineset'])

/**
 * The family whose sizes a pattern that ships is given by, when it has one (bricks: a length and a
 * course; lines: a gap): its sizes are then those of that family, changed in its fields. A pattern
 * of none (pebbles, grain, double lines…) is only made larger or smaller as a whole, and turned
 * (the fill's `spacing` and `angle`). Either way it stays that pattern (the owner's choice: a
 * pattern is what it draws, its sizes are its parameters).
 */
export function sizedFamily(kind: string): PatternFamily | null {
  return Object.hasOwn(SHIPPED_FAMILIES, kind) ? SHIPPED_FAMILIES[kind] : null
}

/** Whether a fill's pattern is no longer the preset it names but one of its own: lines read from a .pat file, shapes of the plan. */
export function ownPattern(pattern: { kind: string; family?: Record<string, unknown> }): boolean {
  const family = pattern.family
  return !!family && FAMILY_TYPES.has(String(family.type)) && family.type !== sizedFamily(pattern.kind)?.type
}

/**
 * The family a fill's pattern is drawn from, to be shown and changed: its own, or that of the
 * preset it names, at the size and angle a fill of a drawing made before gave it. None for a preset
 * that has no family (`sizedFamily`).
 */
export function familyOfFill(pattern: { kind: string; spacing?: number; angle?: number; family?: Record<string, unknown> }): PatternFamily | null {
  if (pattern.family && FAMILY_TYPES.has(String(pattern.family.type))) return pattern.family as PatternFamily
  const family = sizedFamily(pattern.kind)
  const definition = patternDefinition(pattern.kind)
  if (!family || !definition) return null
  const scale = pattern.spacing === undefined ? 1 : Math.max(finestOf(definition), pattern.spacing) / definition.spacing
  return scaledFamily(family, scale, pattern.angle ?? family.angle)
}

/** A family of lines, bricks, a herringbone, a basketweave or hexagons with its sizes multiplied by `scale`, turned by `angle`. */
function scaledFamily(family: PatternFamily, scale: number, angle: number): PatternFamily {
  const by = (value: number) => round(value * scale)
  switch (family.type) {
    case 'lines':
      return { ...family, angle, gap: by(family.gap), ...(family.dash ? { dash: by(family.dash), space: by(family.space ?? family.dash / 2) } : {}) }
    case 'bond':
      return { ...family, angle, length: by(family.length), height: by(family.height) }
    case 'herringbone':
      return { ...family, angle, length: by(family.length), width: by(family.width) }
    case 'basketweave':
    case 'hexagons':
      return { ...family, angle, size: by(family.size) }
    default:
      return { ...family, angle }
  }
}
