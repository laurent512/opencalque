import { describe, expect, it } from 'vitest'
import { standardRegistry } from '../../warehouse/src'
import { applyOps, buildScene, createDocument, HATCH_LIMIT, HATCH_PATTERNS, hatchStrokes, PATTERNS, patternDefinition, patternStrokes, PatternSchema, previewOf } from '../src'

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

describe('how far apart the strokes of a fill lie', () => {
  const room = (pattern: Record<string, unknown>, size = 2000) =>
    applyOps(createDocument(), [{ op: 'add_node', node: { type: 'rect', id: 'r', parent: 'page_1', x: 0, y: 0, width: size, height: size, style: { fill: '#ffffff', pattern } } as never }])
  const pitches = (doc: ReturnType<typeof room>) => new Set(buildScene(doc, 'page_1', standardRegistry())[0].prims.flatMap((p) => (p.kind === 'path' && p.texture ? [p.pitch] : [])))

  it('is as the pattern is drawn: a spacing asked finer than its finest is drawn at its finest, and said so', () => {
    // Dots asked 10 mm apart: drawn 40 mm apart, their finest, and the canvas told 40, not 10, which it faded away.
    expect(pitches(room({ kind: 'Dots', spacing: 10 }))).toEqual(new Set([PATTERNS.Dots.finest]))
  })

  it('follows the widening over a shape too large for its strokes', () => {
    const small = [...pitches(room({ kind: 'Concrete' }, 1000))][0]!
    const large = [...pitches(room({ kind: 'Concrete' }, 8000))][0]!
    expect(large).toBeGreaterThan(small)
  })
})
