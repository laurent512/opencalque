import { describe, expect, it } from 'vitest'
import {
  applyOps,
  buildScene,
  createDocument,
  familyOfFill,
  ownPattern,
  familyToCopy,
  familyPattern,
  fillDefinition,
  hatchStrokes,
  patternStrokes,
  PATTERNS,
  primitiveOutlines,
  readPat,
  shapesFamily,
  type Document,
  type Op,
  type PatternDefinition,
  type Vec2,
} from '../src'
import { registry } from './support/house'

const square = (size: number, at = 0): Vec2[] => [
  { x: at, y: at },
  { x: at + size, y: at },
  { x: at + size, y: at + size },
  { x: at, y: at + size },
]
const strokesOf = (definition: PatternDefinition, size = 2000) => hatchStrokes(square(size), definition, { spacing: definition.spacing, angle: definition.angle ?? 0 }, { x: 0, y: 0 })
const key = ([a, b]: [Vec2, Vec2]) => [a, b].map((p) => `${Math.round(p.x * 10)},${Math.round(p.y * 10)}`).sort().join(' ')
const rect = (style: Record<string, unknown>): Op => ({ op: 'add_node', node: { type: 'rect', id: 'r', parent: 'page_1', x: 0, y: 0, width: 1000, height: 1000, style } as never })
const prims = (doc: Document) => buildScene(doc, 'page_1', registry).find((item) => item.id === 'r')!.prims

describe('a fill carrying the sizes of its pattern', () => {
  it('is drawn from them rather than from the preset it names, and from the preset when it carries none', () => {
    const bricks = (pattern: Record<string, unknown>) => prims(applyOps(createDocument(), [rect({ fill: '#ffffff', pattern })])).filter((p) => p.kind === 'path' && p.texture).length
    const preset = bricks({ kind: 'Bricks' })
    expect(preset).toBeGreaterThan(5)
    // Bricks twice as long and twice as high: about a quarter of the joints.
    const larger = bricks({ kind: 'Bricks', family: { type: 'bond', length: 450, height: 150, offset: 0.5, angle: 0 } })
    expect(larger).toBeLessThan(preset / 2)
    // A family this version does not know: the preset it names.
    expect(bricks({ kind: 'Bricks', family: { type: 'from the future' } })).toBe(preset)
  })

  it('draws the shipped pattern it was copied from as that pattern draws itself', () => {
    expect(fillDefinition({ kind: 'Concrete' })).toBe(PATTERNS.Concrete)
    const family = familyOfFill({ kind: 'Herringbone' })!
    const same = (a: PatternDefinition, b: PatternDefinition) => expect(new Set(strokesOf(a).map(key))).toEqual(new Set(strokesOf(b).map(key)))
    same(fillDefinition({ kind: 'Herringbone', family: family as never })!, PATTERNS.Herringbone)
  })

  it('stays the pattern it names with its sizes changed; only lines of a .pat file or shapes of the plan make one of its own', () => {
    expect(ownPattern({ kind: 'Herringbone', family: { type: 'herringbone', length: 600, width: 80, angle: 45 } })).toBe(false)
    expect(ownPattern({ kind: 'Herringbone' })).toBe(false)
    expect(ownPattern({ kind: 'Lines', family: { type: 'lineset', angle: 0, lines: [{ angle: 0, gap: 3 }] } })).toBe(true)
    expect(ownPattern({ kind: 'Gravel', family: { type: 'shapes', width: 10, height: 10, offset: 0, angle: 0, strokes: [] } })).toBe(true)
  })

  it('gives the sizes a fill of a drawing made before drew a preset at, scaled and turned, and draws them so', () => {
    // Planks 1200 by 150, drawn 120 wide and turned a quarter.
    const family = familyOfFill({ kind: 'Planks', spacing: 120, angle: 90 })
    expect(family).toEqual({ type: 'bond', length: 960, height: 120, offset: 1 / 3, angle: 90 })
    // The same strokes, to a hundredth of a mm, over a box whose sides fall on no joint.
    const box = [{ x: 7, y: 11 }, { x: 2993, y: 11 }, { x: 2993, y: 2989 }, { x: 7, y: 2989 }]
    const key = ([p, q]: [Vec2, Vec2]) => [p, q].map((v) => `${v.x.toFixed(2)},${v.y.toFixed(2)}`).sort().join(' ')
    expect(new Set(patternStrokes(box, { kind: 'Planks', family: family as never }).map(key))).toEqual(new Set(patternStrokes(box, { kind: 'Planks', spacing: 120, angle: 90 }).map(key)))
    // A preset of no family is scaled as a whole, by its spacing.
    expect(familyOfFill({ kind: 'Gravel', spacing: 500 })).toBeNull()
  })

  it('takes neither the spacing nor the angle a fill of a drawing made before gave its preset', () => {
    const draw = (pattern: Record<string, unknown>) => prims(applyOps(createDocument(), [rect({ fill: '#ffffff', pattern })])).filter((p) => p.kind === 'path' && p.texture).length
    const own = { kind: 'Lines', family: { type: 'lines', gap: 100, angle: 0 } }
    expect(draw({ ...own, spacing: 10 })).toBe(draw(own))
  })
})

describe('the families a hatch is made of', () => {
  it('draw what the patterns that ship draw, for the same sizes', () => {
    const same = (a: PatternDefinition, b: PatternDefinition) => expect(new Set(strokesOf(a).map(key))).toEqual(new Set(strokesOf(b).map(key)))
    same(familyPattern({ type: 'bond', length: 225, height: 75, offset: 0.5, angle: 0 }), PATTERNS.Bricks)
    same(familyPattern({ type: 'herringbone', length: 320, width: 80, angle: 45 }), PATTERNS.Herringbone)
    same(familyPattern({ type: 'hexagons', size: 100, angle: 0 }), PATTERNS.Hexagons)
    same(familyPattern({ type: 'lines', gap: 300, angle: 0, crossed: true }), PATTERNS.Tiles)
  })

  it('lay a herringbone of any proportions without a gap or an overlap', () => {
    for (const length of [100, 250, 330, 470]) {
      const { tile } = familyPattern({ type: 'herringbone', length, width: 100, angle: 0 })
      const r = length / 100
      const blocks = [
        [0, r, 0, 1],
        [r, r + 1, 1 - r, 1],
      ]
      for (let n = 0; n < 400; n++) {
        const [x, y] = [((n * 7.31) % 20) - 10 + 0.013, ((n * 3.77) % 20) - 10 + 0.017]
        let hits = 0
        for (let i = -40; i <= 40; i++)
          for (let j = -10; j <= 10; j++)
            for (const [x0, x1, y0, y1] of blocks) {
              const [ox, oy] = [i * tile!.u[0] + j * tile!.v[0], i * tile!.u[1] + j * tile!.v[1]]
              if (x > x0 + ox && x < x1 + ox && y > y0 + oy && y < y1 + oy) hits++
            }
        expect(hits, `${length} at ${x}, ${y}`).toBe(1)
      }
    }
  })

  it('scatter the same way for the same variant, another way for another, and no more than they may', () => {
    const scatter = (seed: number) => familyPattern({ type: 'scatter', shape: 'stones', size: 30, gap: 60, seed, angle: 0 })
    expect(scatter(3)).toEqual(scatter(3))
    expect(scatter(3).tile!.strokes).not.toEqual(scatter(4).tile!.strokes)
    expect(familyPattern({ type: 'scatter', shape: 'dots', size: 1, gap: 0.6, seed: 1, angle: 0 }).tile!.strokes.length).toBeLessThanOrEqual(400)
  })

  it('make a pattern of shapes drawn on the plan, drawing once what two tiles share', () => {
    // A square tile of 100 with a line across it: the right side is the left side of the next.
    const family = shapesFamily(primitiveOutlines([{ kind: 'path', points: square(100, 500), closed: true }, { kind: 'path', points: [{ x: 500, y: 550 }, { x: 600, y: 550 }] }]))!
    expect(family).toMatchObject({ type: 'shapes', width: 100, height: 100 })
    const strokes = strokesOf(familyPattern(family), 1000)
    expect(new Set(strokes.map(key)).size).toBe(strokes.length)
  })
})

describe('a copy of a pattern that ships', () => {
  it('is made of a family that draws what the pattern draws, for every pattern', () => {
    for (const [kind, definition] of Object.entries(PATTERNS)) {
      const family = familyToCopy(kind, definition)
      expect(family, kind).not.toBeNull()
      const copied = new Set(strokesOf(familyPattern(family!)).map(key))
      const original = strokesOf(definition).map(key)
      // All but what falls on the very edge of the area, which the shape cuts off anyway.
      expect(original.filter((stroke) => !copied.has(stroke)).length, kind).toBeLessThanOrEqual(original.length * 0.1)
    }
  })
})

describe('a .pat file', () => {
  const file = `;%UNITS=INCH
; A comment
*ANSI31, ANSI Iron, Brick, Stone masonry
45, 0,0, 0,.125
*DASHDOT, Dashes and dots
0, 0,0, .2,.25, .5,-.25,0,-.25
*EMPTY, nothing usable
`
  it('gives its patterns and its unit, each family seen as it is in CAD programs, where Y points up', () => {
    const { patterns, unit } = readPat(file)
    expect(unit).toBe('inch')
    expect(patterns.map((pattern) => pattern.name)).toEqual(['ANSI31', 'DASHDOT'])
    expect(patterns[0]).toMatchObject({ description: 'ANSI Iron, Brick, Stone masonry', lines: [{ angle: -45, gap: 0.125 }] })
    // Counted the other way across, the shift goes back.
    expect(patterns[1].lines[0]).toMatchObject({ angle: -0, gap: 0.25, shift: -0.2, dashes: [0.5, -0.25, 0, -0.25] })
  })

  it('draws its dashes and its dots', () => {
    const { patterns } = readPat(file)
    const made = familyPattern({ type: 'lineset', angle: 0, lines: patterns[1].lines.map((line) => ({ ...line, gap: line.gap * 25.4, shift: (line.shift ?? 0) * 25.4, dashes: line.dashes!.map((d) => d * 25.4) })) })
    const strokes = strokesOf(made, 500)
    const lengths = new Set(strokes.map(([a, b]) => Math.round(Math.hypot(b.x - a.x, b.y - a.y))))
    // Dashes of half an inch, and dots drawn short.
    expect(lengths.has(13)).toBe(true)
    expect([...lengths].some((length) => length < 2)).toBe(true)
  })

  it('reads nothing but patterns, however long or broken', () => {
    expect(readPat('*A\n1, 2\nnot numbers, 1, 2, 3, 4\n').patterns).toEqual([])
    const long = Array.from({ length: 3000 }, (_, i) => `*P${i}\n0, 0,0, 0,1`).join('\n')
    expect(readPat(long).patterns.length).toBe(2000)
  })
})
