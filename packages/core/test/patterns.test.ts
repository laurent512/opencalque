import { describe, expect, it } from 'vitest'
import { standardRegistry } from '../../warehouse/src'
import { applyOps, buildScene, createDocument, distToSegment, HATCH_LIMIT, HATCH_PATTERNS, hatchStrokes, PATTERNS, patternDefinition, patternPeriod, patternStrokes, PatternSchema, previewOf, transformPrimitive, type Vec2 } from '../src'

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

describe('what a hatch was laid from', () => {
  const room = (pattern: Record<string, unknown>, size = 2000) =>
    applyOps(createDocument(), [{ op: 'add_node', node: { type: 'rect', id: 'r', parent: 'page_1', x: 0, y: 0, width: size, height: size, style: { fill: '#ffffff', pattern } } as never }])
  const laid = (doc: ReturnType<typeof room>) => new Set(buildScene(doc, 'page_1', standardRegistry())[0].prims.flatMap((p) => (p.kind === 'path' && p.texture ? [p.hatch] : [])))

  it('is one for all the strokes of a shape, at the size asked however large the shape, which its strokes are not', () => {
    const [small] = [...laid(room({ kind: 'Herringbone' }, 1000))]
    const large = laid(room({ kind: 'Herringbone' }, 40000))
    expect(large.size).toBe(1)
    const [hatch] = [...large]
    // The strokes over forty metres are widened to stay few; what they were laid from is not.
    expect(hatch!.step).toBe(small!.step)
    expect(hatch).toMatchObject({ definition: PATTERNS.Herringbone, turn: PATTERNS.Herringbone.angle ?? 0, origin: { x: 0, y: 0 } })
  })

  it('moves, turns and scales with what it is laid in, and is left out when that is mirrored', () => {
    const prim = { kind: 'path' as const, points: square(10), texture: true, hatch: { definition: PATTERNS.Bricks, step: 100, turn: 10, origin: { x: 0, y: 0 }, pitch: 40 } }
    expect(transformPrimitive(prim, { x: 50, y: 0, rotation: 90, scale: 2 }).hatch).toMatchObject({ step: 200, turn: 100, pitch: 80, origin: { x: 50, y: 0 } })
    expect(transformPrimitive(prim, { x: 0, y: 0, flipX: true }).hatch).toBeUndefined()
  })
})

describe('the rectangle a pattern repeats by', () => {
  /** How far a point is from the nearest stroke. */
  const nearest = (strokes: [Vec2, Vec2][], p: Vec2) => Math.min(...strokes.map(([a, b]) => distToSegment(p, a, b)))

  it('is found for every pattern that ships, as it is turned, and the pattern is the same one period further each way', () => {
    for (const kind of HATCH_PATTERNS) {
      const definition = PATTERNS[kind]
      const turn = definition.angle ?? 0
      const period = patternPeriod(definition, turn)
      expect(period, kind).not.toBeNull()
      const step = definition.spacing
      const [w, h] = [period!.width * step, period!.height * step]
      // Over two periods each way, and a unit round them, for the stroke nearest each point to be there.
      const box = [
        { x: -step, y: -step },
        { x: 2 * w + step, y: -step },
        { x: 2 * w + step, y: 2 * h + step },
        { x: -step, y: 2 * h + step },
      ]
      const drawn = { step: 0 }
      const strokes = hatchStrokes(box, definition, { spacing: step, angle: turn }, ORIGIN, drawn)
      expect(drawn.step, kind).toBe(step)
      for (let k = 0; k < 40; k++) {
        const p = { x: ((k * 0.618) % 1) * w, y: ((k * 0.382 + 0.1) % 1) * h }
        const here = nearest(strokes, p)
        expect(nearest(strokes, { x: p.x + w, y: p.y }), kind).toBeCloseTo(here, 6)
        expect(nearest(strokes, { x: p.x, y: p.y + h }), kind).toBeCloseTo(here, 6)
      }
    }
  })

  it('is the smallest there is, and none for a lattice turned off its axes', () => {
    // Blocks four widths long: a square of eight; turned as it ships, a lattice along the axes.
    expect(patternPeriod(PATTERNS.Herringbone, 0)).toEqual({ width: 8, height: 8 })
    expect(patternPeriod(PATTERNS.Herringbone, 45)).toMatchObject({ width: expect.closeTo(4 * Math.SQRT2, 9), height: expect.closeTo(Math.SQRT2, 9) })
    expect(patternPeriod(PATTERNS.Lines, 45)).toMatchObject({ width: expect.closeTo(Math.SQRT2, 9), height: expect.closeTo(Math.SQRT2, 9) })
    expect(patternPeriod(PATTERNS.Tiles, 30)).toBeNull()
  })
})
