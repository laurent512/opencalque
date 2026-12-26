import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import { applyEdit, applyOps, buildScene, copyNodes, pasteNodes, kindOf, pieceCell, planViewNotes, SMALLEST_PLAN_AREA, createDocument, FORMAT_VERSION, nodePrimitives, parseDocument, planViewFrame, primitiveBounds, Registry, serializeDocument, type Document, type NodeOf, type Op, type Primitive, viewFadedLayers, viewLayers } from '../src'

/*
 * A plan view (ARCHITECTURE §10, "Views: one way to work in them", step 3): part of a plan drawn
 * elsewhere, at its own scale and with its own layers, worked out from the plan each time.
 */
const registry = new Registry().use(architecture)

const wall = (id: string, a: [number, number], b: [number, number]) => ({ type: 'wall', id, parent: 'page_1', layer: 'layer_1', a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200 })

/** A room, a base unit on a layer of furniture, and a view of its north-west corner drawn twice as large to the right. */
function plan(extra: Op[] = []): Document {
  const layered = applyOps(createDocument('Room'), [{ op: 'add_layer', layer: { id: 'furniture', name: 'Furniture' } }])
  return applyOps(layered, [
    ...[wall('n', [0, 0], [4000, 0]), wall('e', [4000, 0], [4000, 3000]), wall('s', [4000, 3000], [0, 3000]), wall('w', [0, 3000], [0, 0])].map((node): Op => ({ op: 'add_node', node: node as never })),
    { op: 'add_node', node: { type: 'parametric', id: 'u1', parent: 'page_1', layer: 'furniture', kind: 'arch.baseunit', props: {}, x: 500, y: 100 } as never },
    { op: 'add_node', node: { type: 'planview', id: 'pv', parent: 'page_1', layer: 'layer_1', name: 'Kitchen', area: { x: -500, y: -500, width: 2000, height: 1500 }, x: 6000, y: 0, scale: 2 } as never },
    ...extra,
  ])
}

const drawn = (doc: Document): Primitive[] => nodePrimitives(doc.nodes.pv, { doc, registry, depth: 0 })
const inFrame = (doc: Document) => drawn(doc).filter((p) => !p.screen)

describe('a plan view', () => {
  it('draws the plan inside its area where it is drawn, as large as it says, cut to its frame', () => {
    const doc = plan()
    const prims = inFrame(doc)
    expect(prims.length).toBeGreaterThan(0)
    const frame = planViewFrame(doc.nodes.pv as NodeOf<'planview'>)
    expect(frame).toEqual([
      { x: 6000, y: 0 },
      { x: 10000, y: 0 },
      { x: 10000, y: 3000 },
      { x: 6000, y: 3000 },
    ])
    for (const p of prims) expect(p.clip?.at(-1)).toEqual(frame)
    // The north wall's corner at (0, 0) is drawn at 6000 + (0 + 500) × 2.
    const points = prims.flatMap((p) => (p.kind === 'path' ? p.points : []))
    expect(points.some((q) => Math.abs(q.x - 7000) < 1e-6 && Math.abs(q.y - 1000) < 1e-6)).toBe(true)
    // Its walls are merged among themselves, not with the plan's.
    expect(prims.filter((p) => p.kind === 'path' && p.union !== undefined).every((p) => (p as { union: string }).union.startsWith('pv:'))).toBe(true)
  })

  it('leaves out what lies outside its area, and the views on the plan, itself among them', () => {
    const doc = plan([{ op: 'add_node', node: { type: 'planview', id: 'pv2', parent: 'page_1', area: { x: 0, y: 0, width: 4000, height: 3000 }, x: -500, y: -500 } as never }])
    // The second view's frame lies over the first's area: still not drawn in it.
    const frame = planViewFrame(doc.nodes.pv as NodeOf<'planview'>)
    const prims = inFrame(doc)
    expect(prims.length).toBeGreaterThan(0)
    // What is drawn shows within its frame (a wall going out of the area is cut there), and what is
    // all outside the area, as the south wall at Y 3000, is not drawn at all.
    for (const p of prims) {
      const box = primitiveBounds(p)
      expect(box).not.toBeNull()
      expect(box!.maxY).toBeLessThanOrEqual(frame[2].y + 1e-6)
      expect(box!.minX).toBeGreaterThanOrEqual(frame[0].x - 1e-6)
    }
    const southAt = (3000 + 500) * 2
    expect(prims.some((p) => p.kind === 'path' && p.points.every((q) => Math.abs(q.y - southAt) < 200))).toBe(false)
    // And the plan is drawn once in a scene, with no view inside a view.
    expect(() => buildScene(doc, 'page_1', registry)).not.toThrow()
  })

  it('cuts its walls to its frame, so that they take no line from a wall of the plan they would lie over', () => {
    // Drawn just right of the plan, the view's north wall, uncut, would run on to the left across the plan's east wall.
    const doc = applyOps(plan(), [{ op: 'update_node', id: 'pv', patch: { x: 4500 } }])
    const frame = planViewFrame(doc.nodes.pv as NodeOf<'planview'>)
    const walls = inFrame(doc).filter((p) => p.kind === 'path' && p.union !== undefined)
    expect(walls.length).toBeGreaterThan(0)
    for (const p of walls) for (const q of (p as { points: { x: number; y: number }[] }).points) expect(q.x).toBeGreaterThanOrEqual(frame[0].x - 20 - 1e-6)
  })

  it('shows the layers as the plan does, but those its Layers modifier sets otherwise', () => {
    const doc = plan()
    const hidden = applyOps(doc, [{ op: 'update_layer', id: 'furniture', patch: { visible: false } }])
    const shownAgain = applyOps(hidden, [{ op: 'update_node', id: 'pv', patch: { modifiers: [{ type: 'layers', params: { layers: { furniture: true } } }] } }])
    expect(inFrame(hidden).length).toBeLessThan(inFrame(doc).length)
    expect(inFrame(shownAgain).length).toBe(inFrame(doc).length)
  })

  it('fades a layer its Layers modifier sets to "faded": drawn as before, its ink see-through, the other layers whole', () => {
    const doc = plan()
    const faded = applyOps(doc, [{ op: 'update_node', id: 'pv', patch: { modifiers: [{ type: 'layers', params: { layers: { furniture: 'faded' } } }] } }])
    const before = inFrame(doc)
    const after = inFrame(faded)
    expect(after.length).toBe(before.length)
    const alpha = (color: string | undefined) => (color && /^#[0-9a-f]{8}$/i.test(color) ? parseInt(color.slice(7), 16) / 255 : 1)
    const changed = after.filter((p, i) => JSON.stringify(p) !== JSON.stringify(before[i]))
    expect(changed.length).toBeGreaterThan(0)
    for (const p of changed) expect(Math.min(alpha(p.stroke), p.fill ? alpha(p.fill) : 1, p.faded ?? 1)).toBeLessThan(0.5)
    // The walls, on the layer the view does not set, are drawn as they were.
    expect(after.filter((p) => p.kind === 'path' && p.union !== undefined)).toEqual(before.filter((p) => p.kind === 'path' && p.union !== undefined))
    // A view that only shows does not tell other views to fade: an elevation reads it as shown.
    expect(viewLayers(faded.nodes.pv)).toEqual({ furniture: true })
    expect(viewFadedLayers(faded.nodes.pv)).toEqual(new Set(['furniture']))
  })

  it('outlines its area on the plan, on screen only, and is selected anywhere in its frame', () => {
    const doc = plan()
    const screen = drawn(doc).filter((p) => p.screen)
    expect(screen.some((p) => p.kind === 'path' && p.dash && p.points[0].x === -500)).toBe(true)
    const scene = buildScene(doc, 'page_1', registry)
    const item = scene.find((one) => one.id === 'pv')!
    expect(item.bounds!.maxX).toBeGreaterThanOrEqual(10000)
  })

  it('comes in format 16: a drawing of 15 opens unchanged', () => {
    const doc = plan()
    expect(FORMAT_VERSION).toBeGreaterThanOrEqual(16)
    const { pv: _, ...nodes } = doc.nodes
    const older = parseDocument(JSON.parse(JSON.stringify({ ...doc, version: 15, nodes })))
    expect(older.version).toBe(FORMAT_VERSION)
    expect(Object.keys(older.nodes).sort()).toEqual(Object.keys(nodes).sort())
  })

  it('is saved as format 16, which an older version refuses; without one, a drawing is saved as before', () => {
    expect(JSON.parse(serializeDocument(plan())).version).toBe(16)
    const { pv: _, ...nodes } = plan().nodes
    expect(JSON.parse(serializeDocument({ ...plan(), nodes })).version).toBeLessThan(16)
  })

  it('holds its own notes in the coordinates of the plan, drawn in it only, where it puts the plan', () => {
    const doc = plan([{ op: 'add_node', node: { type: 'text', id: 'note', parent: 'pv', layer: 'layer_1', x: 500, y: 300, text: 'Sink', size: 100 } as never }])
    const texts = inFrame(doc).filter((p) => p.kind === 'text')
    expect(texts).toHaveLength(1)
    // At 6000 + (500 + 500) × 2 across and (300 + 500) × 2 down.
    expect(primitiveBounds(texts[0])!.minX).toBeGreaterThan(7900)
    expect(primitiveBounds(texts[0])!.minY).toBeGreaterThan(1300)
    // Not on the plan, whose scene has the view and not the note; over the plan once gone into it.
    expect(buildScene(doc, 'page_1', registry).some((item) => item.id === 'note')).toBe(false)
    const notes = planViewNotes(doc, 'pv', registry)
    expect(notes.map((item) => item.id)).toEqual(['note'])
    expect(notes[0].bounds!.minX).toBeGreaterThan(400)
    expect(notes[0].bounds!.maxX).toBeLessThan(2000)
    // What is of the plan goes on the plan.
    expect(() => applyOps(doc, [{ op: 'add_node', node: { type: 'wall', id: 'w9', parent: 'pv', a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, thickness: 100 } as never }])).toThrow(/plan view/)
  })

  it('goes in a mosaic, drawn whole in the middle of its cell, filling it one way', () => {
    const doc = plan([{ op: 'add_node', node: { type: 'mosaic', id: 'm', parent: 'page_1', x: 20000, y: 0, width: 6000, height: 4000, columns: 2 } as never }])
    const { doc: laid } = applyEdit(doc, [{ op: 'update_node', id: 'pv', patch: { parent: 'm' } }], registry)
    const view = laid.nodes.pv as NodeOf<'planview'>
    const frame = planViewFrame(view)
    const cell = pieceCell(laid, 'pv')!
    const [width, height] = [frame[2].x - frame[0].x, frame[2].y - frame[0].y]
    // As large as the cell holds: as wide as it, or as high, never past it.
    expect(Math.min(cell.width - width, cell.height - height)).toBeCloseTo(0, 1)
    expect(width).toBeLessThanOrEqual(cell.width + 1e-3)
    expect(height).toBeLessThanOrEqual(cell.height + 1e-3)
    // In its middle.
    expect(frame[0].x - cell.x).toBeCloseTo(cell.x + cell.width - frame[2].x, 1)
    expect(frame[0].y - cell.y).toBeCloseTo(cell.y + cell.height - frame[2].y, 1)
  })

  it('is sized by the corners and sides of its area on the plan, what it still shows staying put, and shows another part when the area moves whole', () => {
    const view = plan().nodes.pv as NodeOf<'planview'>
    const handles = kindOf(view).handles!(view, registry)
    expect(handles).toHaveLength(9)
    const moveHandle = (index: number, p: { x: number; y: number }) => kindOf(view).moveHandle!(view, index, p, registry)
    // The bottom right corner: larger, drawn where it was.
    expect(moveHandle(2, { x: 2000, y: 1500 })).toEqual({ area: { x: -500, y: -500, width: 2500, height: 2000 }, x: 6000, y: 0 })
    // The left side: more on the left, the view moved left by as much, twice as large.
    expect(moveHandle(7, { x: -1000, y: 123 })).toEqual({ area: { x: -1000, y: -500, width: 2500, height: 1500 }, x: 5000, y: 0 })
    // The top side, past the bottom: no smaller than the least it shows.
    const squeezed = (moveHandle(4, { x: 0, y: 5000 }) as Partial<NodeOf<'planview'>>).area!
    expect(squeezed.height).toBe(SMALLEST_PLAN_AREA)
    expect(squeezed.y + squeezed.height).toBe(1000)
    // The whole area, by its corner: another part of the plan, in the same frame.
    expect(moveHandle(8, { x: 0, y: 0 })).toEqual({ area: { x: 0, y: 0, width: 2000, height: 1500 } })
  })

  it('shown on another page, draws the plan it looks at, which outlines its area', () => {
    const doc = plan([
      { op: 'add_node', node: { type: 'page', id: 'sheet', name: 'Sheet' } as never },
      { op: 'update_node', id: 'pv', patch: { parent: 'sheet', page: 'page_1' } },
    ])
    expect(inFrame(doc).length).toBeGreaterThan(0)
    // The plan draws its area, there to find it, and the sheet draws the view.
    const mark = buildScene(doc, 'page_1', registry).find((item) => item.id === 'pv')
    expect(mark?.foreign).toBe(true)
    expect(buildScene(doc, 'sheet', registry).some((item) => item.id === 'pv' && !item.foreign)).toBe(true)
  })

  it('copied alone, still shows its plan where it is pasted; copied with the walls, shows them where they land', () => {
    const doc = plan([
      { op: 'add_node', node: { type: 'page', id: 'sheet', name: 'Sheet' } as never },
      { op: 'add_node', node: { type: 'text', id: 'note', parent: 'pv', layer: 'layer_1', x: 500, y: 300, text: 'Sink', size: 100 } as never },
    ])
    const alone = pasteNodes(doc, copyNodes(doc, ['pv']), 'sheet', { x: 100, y: 100 }, 'layer_1')
    const copy = alone.doc.nodes[alone.ids[0]] as NodeOf<'planview'>
    expect(copy.page).toBe('page_1')
    expect(copy.area).toEqual({ x: -500, y: -500, width: 2000, height: 1500 })
    // Its notes come with it, on what they pointed at.
    expect(Object.values(alone.doc.nodes).filter((n) => n.parent === copy.id).map((n) => (n as NodeOf<'text'>).x)).toEqual([500])
    // Pasted on the page it looks at, it says no other.
    const here = pasteNodes(doc, copyNodes(doc, ['pv']), 'page_1', { x: 100, y: 100 }, 'layer_1')
    expect((here.doc.nodes[here.ids[0]] as NodeOf<'planview'>).page).toBeUndefined()
    // With the walls, its area and its notes go as they do.
    const all = pasteNodes(doc, copyNodes(doc, ['n', 'e', 's', 'w', 'pv']), 'page_1', { x: 10000, y: 0 }, 'layer_1')
    const moved = Object.values(all.doc.nodes).find((n): n is NodeOf<'planview'> => n.type === 'planview' && n.id !== 'pv')!
    expect(moved.area.x).toBe(9500)
    expect(moved.page).toBeUndefined()
    const note = Object.values(all.doc.nodes).find((n) => n.parent === moved.id) as NodeOf<'text'>
    expect(note.x).toBe(10500)
  })
})
