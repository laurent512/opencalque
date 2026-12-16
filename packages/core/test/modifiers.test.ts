import { dxfLines } from './dxf-read'
import { describe, expect, it } from 'vitest'
import {
  LEVEL_ALONE,
  applyOps,
  levelsShown,
  movedModifiers,
  viewLevels,
  patternStrokes,
  PATTERN_FINEST,
  buildScene,
  clipSegment,
  cloneOps,
  createDocument,
  hitTest,
  moveOps,
  parseDocument,
  Registry,
  sceneBounds,
  serializeDocument,
  toDXF,
  toSVG,
  transformOps,
  type Document,
  type Extension,
  type Op,
} from '../src'

/** An extension with a modifier that pushes everything 1000 to the right, to see the order modifiers run in. */
const shifting: Extension = {
  id: 'test.shift',
  name: 'Shift',
  version: '1',
  activate: (api) =>
    api.registerModifier({
      type: 'test.shift',
      label: 'Shift',
      params: [{ key: 'by', label: 'By', type: 'number', default: 1000 }],
      apply: (prims, params) => prims.map((p) => (p.kind === 'path' ? { ...p, points: p.points.map((q) => ({ x: q.x + params.by, y: q.y })) } : p)),
    }),
}
const registry = new Registry().use(shifting)
const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } }) as Op
const crop = (x: number, y: number, width: number, height: number) => ({ type: 'crop', frame: { x, y }, params: { width, height } })
const scene = (doc: Document) => buildScene(doc, 'page_1', registry)
const node = (doc: Document, id: string) => doc.nodes[id] as any

// A line from 0 to 4000, shown only between 1000 and 2000.
const base = applyOps(createDocument(), [add({ type: 'line', id: 'line', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, modifiers: [crop(1000, -500, 1000, 1000)] })])

describe('modifiers', () => {
  it('leave the node as it is and change only what is drawn', () => {
    expect(node(base, 'line')).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 4000, y: 0 } })
    const [item] = scene(base)
    expect(item.prims[0].clip).toHaveLength(1)
    // What is selected and framed is the part that shows.
    expect(sceneBounds(scene(base))).toMatchObject({ minX: 1000, maxX: 2000 })
  })

  it('make the hidden part impossible to click', () => {
    expect(hitTest(scene(base), { x: 1500, y: 0 }, 10)?.id).toBe('line')
    expect(hitTest(scene(base), { x: 3000, y: 0 }, 10)).toBeNull()
  })

  it('survive saving and opening, including kinds this version does not know', () => {
    const unknown = applyOps(base, [{ op: 'update_node', id: 'line', patch: { modifiers: [{ type: 'from.the.future', params: { amount: 3 } }, crop(0, -500, 500, 1000)] } }])
    const reopened = parseDocument(JSON.parse(serializeDocument(unknown)))
    expect(node(reopened, 'line').modifiers).toEqual(node(unknown, 'line').modifiers)
    // The unknown one is skipped; the crop after it still applies.
    expect(sceneBounds(scene(reopened))).toMatchObject({ minX: 0, maxX: 500 })
  })

  it('can be switched off without being removed', () => {
    const off = applyOps(base, [{ op: 'update_node', id: 'line', patch: { modifiers: [{ ...crop(1000, -500, 1000, 1000), enabled: false }] } }])
    expect(sceneBounds(scene(off))).toMatchObject({ minX: 0, maxX: 4000 })
  })

  it('apply in the order of the list, each to the result of the one before', () => {
    const shift = { type: 'test.shift' }
    const window = crop(1000, -500, 1000, 1000)
    const drawn = (modifiers: unknown[]) => scene(applyOps(base, [{ op: 'update_node', id: 'line', patch: { modifiers } }]))[0].prims[0] as any
    // Cropped then shifted: the line moves, the window it is seen through does not.
    const cropFirst = drawn([window, shift])
    expect(cropFirst.points[0].x).toBe(1000)
    expect(cropFirst.clip[0][0].x).toBe(1000)
    // Two crops leave what is inside both.
    const twice = applyOps(base, [{ op: 'update_node', id: 'line', patch: { modifiers: [window, crop(1500, -500, 2000, 1000)] } }])
    expect(sceneBounds(scene(twice))).toMatchObject({ minX: 1500, maxX: 2000 })
    expect(hitTest(scene(twice), { x: 1200, y: 0 }, 10)).toBeNull()
  })

  it('on a group apply to everything in it, after the modifiers of what is inside', () => {
    const grouped = applyOps(createDocument(), [
      add({ type: 'group', id: 'g', modifiers: [crop(0, -500, 3000, 1000)] }),
      add({ type: 'line', id: 'in', parent: 'g', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, modifiers: [crop(1000, -500, 5000, 1000)] }),
    ])
    expect(sceneBounds(scene(grouped))).toMatchObject({ minX: 1000, maxX: 3000 })
  })

  it('go with the node when it is moved, copied, turned or scaled', () => {
    const moved = applyOps(base, moveOps(base, base.nodes.line, { x: 500, y: 0 }))
    expect(node(moved, 'line').modifiers[0].frame).toMatchObject({ x: 1500, y: -500 })
    expect(sceneBounds(scene(moved))).toMatchObject({ minX: 1500, maxX: 2500 })

    const copy = cloneOps(base, 'line', { x: 0, y: 2000 })
    const copied = applyOps(base, copy.ops)
    expect(node(copied, copy.id).modifiers[0].frame).toMatchObject({ x: 1000, y: 1500 })

    const doubled = applyOps(base, transformOps(base, [base.nodes.line], { pivot: { x: 0, y: 0 }, scale: 2 }, registry))
    expect(sceneBounds(scene(doubled))).toMatchObject({ minX: 2000, maxX: 4000 })

    const turned = applyOps(base, transformOps(base, [base.nodes.line], { pivot: { x: 0, y: 0 }, rotation: 90 }, registry))
    const shown = sceneBounds(scene(turned))!
    expect([Math.round(shown.minY), Math.round(shown.maxY)]).toEqual([1000, 2000])
  })

  it('are honoured by the SVG export and cut into the DXF export', () => {
    const svg = toSVG(base, 'page_1', registry)
    expect(svg).toContain('<clipPath id="clip1">')
    expect(svg).toContain('clip-path="url(#clip1)"')
    // The one line runs from x 1000 to x 2000.
    const [[x1, , x2]] = dxfLines(toDXF(base, 'page_1', registry))
    expect([x1, x2]).toEqual([1000, 2000])
  })

  it('cuts a segment to the part inside a convex outline, whichever way round it is listed', () => {
    const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
    for (const outline of [square, [...square].reverse()]) {
      expect(clipSegment({ x: -5, y: 5 }, { x: 20, y: 5 }, outline)).toEqual([{ x: 0, y: 5 }, { x: 10, y: 5 }])
      expect(clipSegment({ x: -5, y: 20 }, { x: 20, y: 20 }, outline)).toBeNull()
      expect(clipSegment({ x: 2, y: 2 }, { x: 8, y: 8 }, outline)).toEqual([{ x: 2, y: 2 }, { x: 8, y: 8 }])
    }
  })

  it('draws the pattern of a fill inside each closed shape, cut to it, and leaves the shape as it was', () => {
    const square = (style: Record<string, unknown>) => applyOps(createDocument(), [add({ type: 'rect', id: 'r', x: 0, y: 0, width: 1000, height: 1000, style })])
    const prims = (doc: ReturnType<typeof square>) => buildScene(doc, 'page_1', registry)[0].prims
    const plain = prims(square({ fill: '#ffffff' }))
    expect(plain).toHaveLength(1)
    // Lines a hundred apart, turned 45 degrees: the square itself, then its hatching.
    const lined = prims(square({ fill: '#ffffff', pattern: { kind: 'Lines' } }))
    expect(lined[0]).toMatchObject({ closed: true, fill: '#ffffff' })
    expect(lined.length).toBeGreaterThan(10)
    expect(lined.slice(1).every((p) => p.kind === 'path' && !p.closed && p.clip?.length === 1 && p.own)).toBe(true)
    // A wider spacing draws fewer strokes; a pattern nobody knows, or 'None', draws none.
    expect(prims(square({ pattern: { kind: 'Lines', spacing: 400 } })).length).toBeLessThan(lined.length)
    expect(prims(square({ pattern: { kind: 'None' } }))).toHaveLength(1)
    expect(prims(square({ pattern: { kind: 'From the future' } }))).toHaveLength(1)
    for (const kind of ['Cross', 'Planks', 'Tiles', 'Dots', 'Zigzag']) expect(prims(square({ pattern: { kind } })).length).toBeGreaterThan(5)
    // Its strokes take the colour given, or a soft grey.
    expect(prims(square({ pattern: { kind: 'Lines', stroke: '#b91c1c' } }))[1]).toMatchObject({ stroke: '#b91c1c' })
    // A weight of their own, and an opacity laid over their colour; without, the usual fine line.
    expect(lined[1]).toMatchObject({ strokeWidth: 0.6 })
    expect(prims(square({ pattern: { kind: 'Lines', stroke: '#b91c1c', strokeWidth: 1.4, opacity: 0.5 } }))[1]).toMatchObject({ stroke: '#b91c1c80', strokeWidth: 1.4 })
  })
})
describe('a pattern laid over shapes of different sizes', () => {
  /** The distance between the starts of two strokes side by side along a row, the first row's. */
  const pitch = (length: number, pattern: { kind: string; spacing?: number }) => {
    const strokes = patternStrokes([{ x: 0, y: 0 }, { x: length, y: 0 }, { x: length, y: 150 }, { x: 0, y: 150 }], pattern)
    const row = strokes.filter(([a]) => Math.abs(a.y - strokes[0][0].y) < 1e-6).map(([a]) => a.x).sort((p, q) => p - q)
    return row[1] - row[0]
  }

  it('is as fine on a long wall as on a short one, and no finer than it can be drawn', () => {
    // Dots asked for 1 mm apart: drawn 40 mm apart on both, where they used to be widened shape by shape.
    expect(pitch(3875, { kind: 'Dots', spacing: 1 })).toBeCloseTo(PATTERN_FINEST.Dots, 6)
    expect(pitch(1500, { kind: 'Dots', spacing: 1 })).toBeCloseTo(PATTERN_FINEST.Dots, 6)
    // At its usual spacing, the same on both.
    expect(pitch(3875, { kind: 'Dots' })).toBeCloseTo(pitch(1500, { kind: 'Dots' }), 6)
  })

  it('is widened only over a shape too large to cover at that spacing', () => {
    const floor = 200_000
    const strokes = patternStrokes([{ x: 0, y: 0 }, { x: floor, y: 0 }, { x: floor, y: floor }, { x: 0, y: floor }], { kind: 'Dots' })
    expect(strokes.length).toBeLessThanOrEqual(5000)
  })
})

describe('a view’s Visibility modifiers', () => {
  const view = (params: unknown, enabled?: boolean) => ({ modifiers: [{ type: 'levels', params: params as Record<string, unknown>, ...(enabled === undefined ? {} : { enabled }) }] })

  /** A view with the Visibility of its current level (`level`) and of the other levels (`levels`), as given. */
  const both = (mine: unknown, theirs: unknown) => ({ modifiers: [{ type: 'level', params: mine as Record<string, unknown> }, { type: 'levels', params: theirs as Record<string, unknown> }] })

  it('shows the level it stands on alone, whole, closed, no plan laid, as built, when they say nothing or are switched off', () => {
    expect(levelsShown({})).toEqual(LEVEL_ALONE)
    expect(levelsShown(view({}))).toEqual(LEVEL_ALONE)
    expect(levelsShown(both({}, {}))).toEqual(LEVEL_ALONE)
    expect(levelsShown(view({ levels: { l1: false }, spread: 2000 }, false))).toEqual(LEVEL_ALONE)
  })

  it('reads the level it stands on from one, each other level left out or seen through and what they show from the other, apart', () => {
    const shown = levelsShown(both({ shows: ['structure'], ceilings: false }, { levels: { l0: false, l1: 0.4, l2: 1, l3: 'x', l4: true }, plans: true, spread: 1500 }))
    // Only those it shows: solid (1, true) or seen through.
    expect(shown.fades).toEqual({ l1: 0.4, l2: 1, l4: 1 })
    expect(shown.own).toEqual({ shows: ['structure'], ceilings: false, plans: false })
    // Not as the level it stands on: whole, but for what they say.
    expect(shown.others).toEqual({ shows: null, ceilings: true, plans: true })
    expect(shown.spread).toBe(1500)
    // Each alone: the other levels without the current level's, and the reverse.
    expect(levelsShown(view({ ceilings: false })).own).toEqual(LEVEL_ALONE.own)
    expect(levelsShown({ modifiers: [{ type: 'level', params: { plans: true } }] })).toEqual({ ...LEVEL_ALONE, own: { shows: null, ceilings: true, plans: true } })
  })

  it('keeps what a file gives within bounds; an elevation shows a level named, seen through or solid, and no other', () => {
    const shown = levelsShown(both({ shows: 'all', ceilings: 'no' }, { levels: { a: -2, b: Number.NaN, c: 7 }, spread: 1e9 }))
    expect(shown.fades).toEqual({ c: 1 })
    expect([shown.own.shows, shown.own.ceilings, shown.spread]).toEqual([null, true, 1e5])
    expect([...viewLevels(view({ levels: { a: 0, b: 0.5, c: false, d: true, e: 'x' } }))]).toEqual(['b', 'd'])
    expect(viewLevels(view({ levels: { d: true } }, false)).size).toBe(0)
    expect(viewLevels({}).size).toBe(0)
  })
})

describe('a view’s modifiers, which have no place', () => {
  it('stay as they are when the view is moved or turned, a crop beside them moving with it', () => {
    const doc = applyOps(createDocument('Plan'), [
      { op: 'add_node', node: { type: 'camera', id: 'c', parent: 'page_1', a: { x: 0, y: 0 }, b: { x: 0, y: -1000 }, modifiers: [{ type: 'level', params: {} }, { type: 'levels', params: {} }] } as never },
    ])
    const camera = doc.nodes.c
    expect(movedModifiers(camera, { x: 500, y: 0 })).toEqual({})
    const both = { ...camera, modifiers: [{ type: 'levels', params: {} }, { type: 'crop', frame: { x: 0, y: 0 }, params: { width: 10, height: 10 } }] }
    expect(movedModifiers(both as never, { x: 500, y: 0 }).modifiers).toEqual([{ type: 'levels', params: {} }, { type: 'crop', frame: { x: 500, y: 0 }, params: { width: 10, height: 10 } }])
  })
})
