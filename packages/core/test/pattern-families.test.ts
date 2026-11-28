import { describe, expect, it } from 'vitest'
import {
  applyOps,
  buildScene,
  copyNodes,
  createDocument,
  familyOf,
  familyToCopy,
  familyPattern,
  hatchStrokes,
  OpError,
  pasteNodes,
  patternOps,
  PATTERNS,
  primitiveOutlines,
  readPat,
  removePatternOps,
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

describe("a drawing's own patterns", () => {
  it('are added, hatch a fill that gives their id, change it when changed, and leave it plain once removed', () => {
    let doc = applyOps(createDocument(), patternOps(createDocument(), 'Paving', { type: 'bond', length: 600, height: 300, offset: 0.5, angle: 0 }, 'paving'))
    expect(doc.patterns!.paving).toMatchObject({ name: 'Paving', spacing: 300, family: { type: 'bond', length: 600 } })
    doc = applyOps(doc, [rect({ fill: '#ffffff', pattern: { kind: 'paving' } })])
    const hatched = prims(doc).length
    expect(hatched).toBeGreaterThan(5)
    doc = applyOps(doc, patternOps(doc, 'Paving', { type: 'bond', length: 300, height: 150, offset: 0.5, angle: 0 }, 'paving'))
    expect(prims(doc).length).toBeGreaterThan(hatched)
    // Taken away with what refers to it: the fill keeps its colour and loses its pattern.
    doc = applyOps(doc, [{ op: 'add_material', material: { id: 'paved', name: 'Paved', fill: '#eeeeee', pattern: { kind: 'paving' } } }])
    doc = applyOps(doc, removePatternOps(doc, 'paving'))
    expect(doc.patterns).toEqual({})
    expect(doc.nodes.r.style).toEqual({ fill: '#ffffff' })
    expect(doc.materials!.paved.pattern).toBeUndefined()
    expect(prims(doc)).toHaveLength(1)
  })

  it('cannot take the name of a pattern that ships, nor be changed or removed when not there', () => {
    expect(() => applyOps(createDocument(), [{ op: 'add_pattern', pattern: { id: 'Gravel', name: 'Mine', spacing: 100 } }])).toThrow(OpError)
    expect(() => applyOps(createDocument(), [{ op: 'remove_pattern', id: 'nope' }])).toThrow(OpError)
    expect(() => applyOps(createDocument(), [{ op: 'add_pattern', pattern: { name: 'Bad', spacing: -1 } }])).toThrow(OpError)
  })

  it('go along when what is hatched with them is copied into another drawing', () => {
    let doc = applyOps(createDocument(), patternOps(createDocument(), 'Hex', { type: 'hexagons', size: 80, angle: 0 }, 'hex'))
    doc = applyOps(doc, [rect({ pattern: { kind: 'hex' } })])
    const pasted = pasteNodes(createDocument(), copyNodes(doc, ['r']), 'page_1', { x: 0, y: 0 })
    expect(pasted.doc.patterns?.hex).toMatchObject({ name: 'Hex' })
  })
})

describe('a plan drawn again after a pattern of the drawing changed', () => {
  it('draws again what is hatched with it, by its own fill or by its material, and keeps the rest', () => {
    let doc = applyOps(createDocument(), [
      ...patternOps(createDocument(), 'Paving', { type: 'bond', length: 600, height: 300, offset: 0.5, angle: 0 }, 'paving'),
      { op: 'add_pattern', pattern: { id: 'other', name: 'Other', spacing: 100, lines: [{ angle: 0, gap: 1 }] } },
      { op: 'add_material', material: { id: 'stone', name: 'Stone', fill: '#eeeeee', pattern: { kind: 'paving' } } },
      rect({ pattern: { kind: 'paving' } }),
      { op: 'add_node', node: { type: 'rect', id: 'plain', parent: 'page_1', x: 2000, y: 0, width: 500, height: 500 } as never },
      { op: 'add_node', node: { type: 'wall', id: 'w', parent: 'page_1', a: { x: 0, y: 3000 }, b: { x: 3000, y: 3000 }, thickness: 200, material: 'stone' } as never },
    ])
    const scene = buildScene(doc, 'page_1', registry)
    const item = (items: typeof scene, id: string) => items.find((one) => one.id === id)
    // Another pattern changed: nothing is drawn again.
    const other = applyOps(doc, [{ op: 'update_pattern', id: 'other', patch: { spacing: 200 } }])
    const kept = buildScene(other, 'page_1', registry, { doc, scene })
    for (const id of ['r', 'plain', 'w']) expect(item(kept, id), id).toBe(item(scene, id))
    // The pattern they are hatched with: the rectangle and the wall of that material are drawn again, the plain one kept.
    doc = other
    const changed = applyOps(doc, patternOps(doc, 'Paving', { type: 'bond', length: 300, height: 150, offset: 0.5, angle: 0 }, 'paving'))
    const again = buildScene(changed, 'page_1', registry, { doc, scene: kept })
    expect(item(again, 'plain')).toBe(item(kept, 'plain'))
    expect(item(again, 'r')).not.toBe(item(kept, 'r'))
    expect(item(again, 'w')).not.toBe(item(kept, 'w'))
    expect(item(again, 'r')!.prims.length).toBeGreaterThan(item(kept, 'r')!.prims.length)
  })
})

describe('the families of the pattern creator', () => {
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
    // Opened again in the creator, it is what it was.
    const made = { ...familyPattern(family), family: { type: 'shapes', width: 100, height: 100, offset: 0 } }
    expect(familyOf(made)).toMatchObject({ type: 'shapes', width: 100, height: 100 })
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
