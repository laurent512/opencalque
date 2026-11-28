import { describe, expect, it } from 'vitest'
import { HATCH_LIMIT, HATCH_PATTERNS, hatchStrokes, PATTERNS, patternDefinition, patternStrokes, PatternSchema, previewOf } from '../src'

const square = (size: number) => [
  { x: 0, y: 0 },
  { x: size, y: 0 },
  { x: size, y: size },
  { x: 0, y: size },
]
const ORIGIN = { x: 0, y: 0, rotation: 0, scale: 1 }

describe('the patterns a fill can have', () => {
  it('each draws strokes over a shape, and its small picture is not empty', () => {
    for (const kind of HATCH_PATTERNS) {
      expect(patternStrokes(square(2000), { kind }).length, kind).toBeGreaterThan(3)
      const { spacing } = PATTERNS[kind]
      const preview = previewOf(PATTERNS[kind])
      expect(patternStrokes([{ x: 0, y: 0 }, { x: preview * spacing, y: 0 }, { x: preview * spacing, y: preview * spacing * 0.6 }, { x: 0, y: preview * spacing * 0.6 }], { kind }).length, kind).toBeGreaterThan(1)
    }
  })

  it('each stays under the limit of strokes over a floor of hundreds of square metres', () => {
    for (const kind of HATCH_PATTERNS) expect(patternStrokes(square(200_000), { kind }).length, kind).toBeLessThanOrEqual(HATCH_LIMIT)
  })

  it('draws each edge of a tiling once, however many tiles share it', () => {
    const key = ([a, b]: [{ x: number; y: number }, { x: number; y: number }]) => {
      const ends = [a, b].map((p) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`).sort()
      return ends.join(' ')
    }
    for (const kind of ['Herringbone', 'Hexagons', 'Bricks', 'Basketweave', 'Planks']) {
      const strokes = patternStrokes(square(3000), { kind, angle: 0 })
      expect(new Set(strokes.map(key)).size, kind).toBe(strokes.length)
    }
  })

  it('leaves gaps along a line of dashes', () => {
    const lines = patternStrokes(square(1000), { kind: 'Stone', angle: 0 })
    const solid = lines.filter(([a, b]) => Math.abs(b.x - a.x) > 999)
    expect(solid.length).toBeGreaterThan(5)
    expect(lines.length).toBeGreaterThan(solid.length * 3)
  })

  it('knows only its own names', () => {
    expect(patternDefinition('Concrete')).toBe(PATTERNS.Concrete)
    for (const kind of ['None', 'constructor', '__proto__', 'From the future']) expect(patternDefinition(kind)).toBeUndefined()
    expect(patternStrokes(square(1000), { kind: 'constructor' })).toEqual([])
  })

  it('draws nothing for a lattice whose tiles have no area, rather than looping', () => {
    const flat = { spacing: 100, tile: { u: [1, 0], v: [2, 0], strokes: [[0, 0, 1, 1]] } }
    expect(hatchStrokes(square(1000), flat, { spacing: 100, angle: 0 }, ORIGIN)).toEqual([])
    // Nor for a tile of more strokes than may be drawn at all.
    const crowded = { spacing: 100, tile: { u: [1, 0], v: [0, 1], strokes: Array.from({ length: 400 }, () => Array.from({ length: 400 }, (_, k) => k / 400)) } }
    expect(hatchStrokes(square(1000), crowded, { spacing: 100, angle: 0 }, ORIGIN).length).toBeLessThanOrEqual(HATCH_LIMIT)
  })

  it('are all named where models are told which there are', () => {
    const told = PatternSchema.shape.kind.description ?? ''
    for (const kind of HATCH_PATTERNS) expect(told, kind).toContain(`'${kind}'`)
  })
})
