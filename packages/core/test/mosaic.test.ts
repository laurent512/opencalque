import { describe, expect, it } from 'vitest'
import {
  applyEdit,
  autoMosaicOps,
  cellStepOps,
  framingOps,
  mosaicDropOf,
  mosaicMoveOps,
  pictureExtent,
  buildScene,
  childrenOf,
  cloneOps,
  createDocument,
  hitTest,
  leavesOf,
  mosaicPlaceOps,
  gridPlaceAt,
  mosaicLayout,
  moveOps,
  openMosaics,
  pickedIn,
  parseDocument,
  placeInOps,
  placeSpans,
  Registry,
  removeOps,
  serializeDocument,
  toSVG,
  withoutHeldPieces,
  type Document,
  type NodeOf,
  type Op,
} from '../src'

const registry = new Registry()
const edit = (doc: Document, ops: Op[]) => applyEdit(doc, ops, registry).doc
const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } }) as Op
const picture = (id: string, width: number, height: number): Op => ({ op: 'add_asset', asset: { id, mime: 'image/png', data: 'iVBORw0KGgo=', width, height } })

/** A mosaic 3000 × 2000 of three columns, no gap, and the pictures given (id: [width, height] in pixels). */
function board(pictures: Record<string, [number, number]>, mosaic: Record<string, unknown> = {}, cells: Record<string, Record<string, unknown>> = {}): Document {
  const ops: Op[] = [add({ type: 'mosaic', id: 'm', x: 0, y: 0, width: 3000, height: 2000, columns: 3, ...mosaic })]
  for (const [id, [w, h]] of Object.entries(pictures)) {
    ops.push(picture(`a-${id}`, w, h), add({ type: 'image', id, parent: 'm', asset: `a-${id}`, x: 0, y: 0, width: 10, height: 10, ...(cells[id] ? { cell: cells[id] } : {}) }))
  }
  return edit(createDocument(), ops)
}
const image = (doc: Document, id: string) => doc.nodes[id] as NodeOf<'image'>
const box = (doc: Document, id: string) => {
  const { x, y, width, height } = image(doc, id)
  return { x, y, width, height }
}

describe('mosaic grid', () => {
  it('puts each piece in the first place it fits, reading across, a small one in a hole left before it', () => {
    const { at, rows } = placeSpans(
      [
        { columns: 2, rows: 2 },
        { columns: 1, rows: 1 },
        { columns: 2, rows: 1 },
        { columns: 1, rows: 1 },
      ],
      3,
    )
    expect(at).toEqual([
      { column: 0, row: 0 },
      { column: 2, row: 0 },
      { column: 0, row: 2 },
      { column: 2, row: 1 },
    ])
    expect(rows).toBe(3)
  })

  it('shares its height among its rows and its width among its columns, less its gap and padding', () => {
    const mosaic = { id: 'm', type: 'mosaic', parent: 'page_1', order: 'a0', x: 0, y: 0, width: 3200, height: 2100, columns: 3, gap: 100, padding: 50 } as NodeOf<'mosaic'>
    const { cells, empty, rows } = mosaicLayout(mosaic, [
      { columns: 2, rows: 1 },
      { columns: 1, rows: 1 },
      { columns: 1, rows: 1 },
    ])
    expect(rows).toBe(2)
    // Columns of (3100 - 200) / 3, rows of (2000 - 100) / 2.
    expect(cells[0]).toEqual({ x: 50, y: 50, width: 2 * (2900 / 3) + 100, height: 950 })
    expect(cells[1].x).toBeCloseTo(50 + 2 * (2900 / 3 + 100))
    expect(cells[2]).toMatchObject({ x: 50, y: 1100 })
    // The two places of the second row nothing covers, to show on screen.
    expect(empty).toHaveLength(2)
  })

  it('shows one row of empty places when it holds nothing', () => {
    const doc = board({})
    expect(mosaicLayout(doc.nodes.m as NodeOf<'mosaic'>, []).empty).toHaveLength(3)
  })

  it('shows the rows it is given, and more when its pieces need them', () => {
    const empty = board({}, { rows: 2 })
    expect(mosaicLayout(empty.nodes.m as NodeOf<'mosaic'>, []).empty).toHaveLength(6)
    // One picture in the first of two rows: the row half the height.
    const one = board({ p: [100, 100] }, { rows: 2 })
    expect(box(one, 'p')).toMatchObject({ x: 0, y: 0, width: 1000, height: 1000 })
    // Seven pictures in three columns of two rows given: a third row.
    const seven = board(Object.fromEntries('abcdefg'.split('').map((id) => [id, [100, 100] as [number, number]])), { rows: 2 })
    expect(mosaicLayout(seven.nodes.m as NodeOf<'mosaic'>, Array(7).fill({ columns: 1, rows: 1 })).rows).toBe(3)
  })
})

describe('pictures in a mosaic', () => {
  it('fill their cell, cropped to its shape about their middle', () => {
    // Cells of 1000 × 2000 (one row): a square picture shows its middle half across.
    const doc = board({ p: [400, 400] })
    expect(box(doc, 'p')).toEqual({ x: 0, y: 0, width: 1000, height: 2000 })
    expect(image(doc, 'p').crop).toEqual({ x: 0.25, y: 0, width: 0.5, height: 1 })
  })

  it('or fit in it whole, in its middle', () => {
    const doc = board({ p: [400, 400] }, {}, { p: { fit: 'fit' } })
    expect(box(doc, 'p')).toEqual({ x: 0, y: 500, width: 1000, height: 1000 })
    expect(image(doc, 'p').crop).toBeUndefined()
  })

  it('keep the middle of what they showed when their cell changes shape', () => {
    let doc = board({ p: [400, 400] })
    // Shown from further left, then the cell made wider than tall: the part shown is still about there.
    doc = edit(doc, [{ op: 'update_node', id: 'p', patch: { crop: { x: 0.1, y: 0, width: 0.5, height: 1 } } }])
    expect(image(doc, 'p').crop).toEqual({ x: 0.1, y: 0, width: 0.5, height: 1 })
    doc = edit(doc, [{ op: 'update_node', id: 'm', patch: { height: 500 } }])
    expect(image(doc, 'p').crop).toEqual({ x: 0, y: 0.25, width: 1, height: 0.5 })
  })

  it('are framed by hand: moved in their cell, or shown larger, and keep it when their cell changes shape', () => {
    // A square picture in a cell 1000 × 2000: the whole of it 2000 × 2000.
    let doc = board({ p: [400, 400] })
    expect(pictureExtent(image(doc, 'p'))).toEqual({ x: -500, y: 0, width: 2000, height: 2000 })
    // Shown twice as large about its top left corner: a quarter of it across, half of it down.
    doc = edit(doc, framingOps(image(doc, 'p'), { x: 0, y: 0, width: 4000, height: 4000 }))
    expect(image(doc, 'p').crop).toEqual({ x: 0, y: 0, width: 0.25, height: 0.5 })
    // Never past its cell: moved too far, it still covers it.
    doc = edit(doc, framingOps(image(doc, 'p'), { x: 500, y: 500, width: 4000, height: 4000 }))
    expect(image(doc, 'p').crop).toEqual({ x: 0, y: 0, width: 0.25, height: 0.5 })
    // The cell made square: still twice as large as it need be, about the same middle (kept inside the picture).
    doc = edit(doc, [{ op: 'update_node', id: 'm', patch: { height: 1000 } }])
    expect(image(doc, 'p').crop).toEqual({ x: 0, y: 0, width: 0.5, height: 0.5 })
  })

  it('are made a column or a row larger or smaller on one side, where the grid allows it', () => {
    const doc = board({ a: [100, 100], b: [100, 100], c: [100, 100] })
    const after = (id: string, side: 'left' | 'right' | 'top' | 'bottom', grow: boolean) => {
      const ops = cellStepOps(doc, id, side, grow)
      return ops && edit(doc, ops)
    }
    // Wider to the right: it keeps its place, the one it now covers takes the first place free, the other stays.
    const right = after('a', 'right', true)!
    expect(image(right, 'a').cell).toEqual({ columns: 2, column: 1, row: 1 })
    expect(box(right, 'a')).toMatchObject({ x: 0, y: 0, width: 2000 })
    expect(box(right, 'c')).toMatchObject({ x: 2000, y: 0 })
    expect(box(right, 'b')).toMatchObject({ x: 0, y: 1000 })
    // Wider to the left: it starts a column earlier, and the one there goes to the first place free.
    const left = after('b', 'left', true)!
    expect(box(left, 'b')).toMatchObject({ x: 0, y: 0, width: 2000 })
    expect(box(left, 'a')).toMatchObject({ x: 0, y: 1000 })
    // Taller downwards, and back: the others where they were.
    const down = after('a', 'bottom', true)!
    expect(image(down, 'a').cell).toEqual({ rows: 2, column: 1, row: 1 })
    expect(cellStepOps(down, 'a', 'bottom', false)).toEqual([{ op: 'update_node', id: 'a', patch: { cell: { column: 1, row: 1 } } }])
    // Against the edge, or as small as it can be: nothing.
    expect(cellStepOps(doc, 'a', 'left', true)).toBeNull()
    expect(cellStepOps(doc, 'c', 'top', true)).toBeNull()
    expect(cellStepOps(doc, 'a', 'right', false)).toBeNull()
  })

  it('say, while dragged, what letting go would do and where the cells would then be, a row more when one is needed', () => {
    // Full: three pictures in three columns; a fourth, from outside, held over the second place.
    const doc = edit(board({ a: [100, 100], b: [100, 100], c: [100, 100] }), [picture('a-d', 100, 100), add({ type: 'image', id: 'd', asset: 'a-d', x: 0, y: 5000, width: 500, height: 500 })])
    const drop = mosaicDropOf(doc, [doc.nodes.d], { x: 1500, y: 500 }, { x: 1500, y: -4500 }, registry)!
    expect(drop.ops).toEqual(mosaicMoveOps(doc, [doc.nodes.d], { x: 1500, y: 500 }, { x: 1500, y: -4500 }, registry))
    // Two rows of three, for four pieces: the one dropped in the second place, as it would be.
    expect(drop.cells).toHaveLength(4)
    expect(drop.targets).toEqual([{ x: 1000, y: 0, width: 1000, height: 1000 }])
    // Off any mosaic, from outside: nothing to do with mosaics. Dragged off the one it is in: what it does, and no cells.
    expect(mosaicDropOf(doc, [doc.nodes.d], { x: 1500, y: 6000 }, { x: 1500, y: 1000 }, registry)).toBeNull()
    const off = mosaicDropOf(doc, [doc.nodes.a], { x: 500, y: 6000 }, { x: 0, y: 6000 }, registry)!
    expect(off.ops.length).toBeGreaterThan(0)
    expect(off.cells).toEqual([])
  })

  it('are whole again, at their own proportions, when dragged out', () => {
    // A square picture cropped to a cell 1000 × 2000, dragged off: a square 1000 × 1000 in the middle of where its cell was, moved as dragged.
    const doc = board({ p: [400, 400] })
    const ops = mosaicMoveOps(doc, [doc.nodes.p], { x: 5000, y: 5000 }, { x: 4000, y: 0 }, registry)!
    const out = edit(doc, ops)
    expect(out.nodes.p.parent).toBe('page_1')
    expect(box(out, 'p')).toEqual({ x: 4000, y: 500, width: 1000, height: 1000 })
    expect(image(out, 'p').crop).toBeUndefined()
  })

  it('are laid out again when one is added, taken away, put first or given more columns', () => {
    let doc = board({ p: [100, 100], q: [100, 100], r: [100, 100] })
    expect([box(doc, 'p').x, box(doc, 'q').x, box(doc, 'r').x]).toEqual([0, 1000, 2000])
    doc = edit(doc, removeOps(doc, ['p']))
    expect([box(doc, 'q').x, box(doc, 'r').x]).toEqual([0, 1000])
    doc = edit(doc, placeInOps(doc, ['r'], 'm', { id: 'q', after: false }))
    expect([box(doc, 'r').x, box(doc, 'q').x]).toEqual([0, 1000])
    doc = edit(doc, [{ op: 'update_node', id: 'r', patch: { cell: { columns: 2 } } }])
    expect(box(doc, 'r')).toMatchObject({ x: 0, width: 2000 })
    expect(box(doc, 'q').x).toBe(2000)
  })

  it('are cut to their cell, whatever their picture', () => {
    const doc = board({ p: [400, 400] })
    const drawn = buildScene(doc, 'page_1', registry)[0].prims.filter((prim) => prim.kind === 'image')
    expect(drawn).toHaveLength(1)
    expect(drawn[0]).toMatchObject({ x: -500, y: 0, width: 2000, height: 2000 })
    expect(drawn[0].clip?.[0]).toEqual([
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 1000, y: 2000 },
      { x: 0, y: 2000 },
    ])
    expect(toSVG(doc, 'page_1', registry)).toContain('clip-path')
  })

  it('go with it when it is moved, and are copied with it', () => {
    let doc = board({ p: [100, 100] })
    doc = edit(doc, moveOps(doc, doc.nodes.m, { x: 500, y: 100 }))
    expect(box(doc, 'p')).toMatchObject({ x: 500, y: 100 })
    const { ops, id } = cloneOps(doc, 'm', { x: 0, y: 5000 })
    doc = edit(doc, ops)
    const copy = childrenOf(doc, id)
    expect(copy).toHaveLength(1)
    expect(copy[0]).toMatchObject({ type: 'image', y: 5100 })
  })

  it('takes only pictures and views', () => {
    const doc = board({})
    expect(() => edit(doc, [add({ type: 'rect', parent: 'm', x: 0, y: 0, width: 10, height: 10 })])).toThrow(/mosaic/)
    const rect = edit(doc, [add({ type: 'rect', id: 'r', x: 0, y: 0, width: 10, height: 10 })])
    expect(placeInOps(rect, ['r'], 'm')).toEqual([])
  })
})

describe('a mosaic on the page', () => {
  it('is one thing, picked up anywhere on it, its pieces among the leaves of the page', () => {
    const doc = board({ p: [100, 100] }, { gap: 200 })
    const scene = buildScene(doc, 'page_1', registry)
    expect(scene.map((item) => item.id)).toEqual(['m'])
    // In the gap between two cells, as on a picture.
    expect(hitTest(scene, { x: 1050, y: 500 }, 1)?.id).toBe('m')
    expect(hitTest(scene, { x: 2950, y: 1500 }, 1)?.id).toBe('m')
    expect(leavesOf(doc, 'page_1').map((n) => n.id)).toEqual(['p'])
  })

  it('is opened on the canvas: its pieces picked on their own, its board taking it', () => {
    const doc = board({ p: [100, 100] }, { gap: 200 })
    const scene = openMosaics(doc, buildScene(doc, 'page_1', registry), registry)
    expect(scene.map((item) => item.id)).toEqual(['m', 'p'])
    expect(hitTest(scene, { x: 500, y: 500 }, 1)?.id).toBe('p')
    // Between the cells, and on an empty place: the mosaic.
    expect(hitTest(scene, { x: 1050, y: 500 }, 1)?.id).toBe('m')
    expect(hitTest(scene, { x: 2500, y: 500 }, 1)?.id).toBe('m')
    // Its board draws none of its pieces: no picture in it.
    expect(scene[0].prims.some((prim) => prim.kind === 'image')).toBe(false)
    // A picture of a mosaic on the page is picked on the page; with its mosaic, the mosaic takes it along.
    expect(pickedIn(doc, 'p', 'page_1')).toBe(true)
    expect(pickedIn(doc, 'p', 'm')).toBe(true)
    expect(withoutHeldPieces(doc, ['m', 'p'])).toEqual(['m'])
    expect(withoutHeldPieces(doc, ['p'])).toEqual(['p'])
  })

  it('takes what is dropped on an empty place there, and swaps two dropped on one another', () => {
    // Three columns of two rows given, two pictures: p and q in the first row.
    const doc = board({ p: [100, 100], q: [100, 100] }, { rows: 2 })
    const mosaic = doc.nodes.m as NodeOf<'mosaic'>
    expect(gridPlaceAt(doc, mosaic, { x: 2500, y: 1500 })).toEqual({ column: 2, row: 1 })
    // p dropped on the last place of the second row: there, the place before it left empty, q where it was.
    let moved = edit(doc, mosaicPlaceOps(doc, 'm', ['p'], { x: 2500, y: 1500 }, true))
    expect(box(moved, 'p')).toMatchObject({ x: 2000, y: 1000 })
    expect(box(moved, 'q')).toMatchObject({ x: 1000, y: 0 })
    expect(mosaicLayout(moved.nodes.m as NodeOf<'mosaic'>, [{ columns: 1, rows: 1, at: { column: 2, row: 1 } }, { columns: 1, rows: 1, at: { column: 1, row: 0 } }]).empty).toHaveLength(4)
    // Dragged there by the move gesture, the same.
    expect(edit(doc, mosaicMoveOps(doc, [doc.nodes.p], { x: 2500, y: 1500 }, { x: 0, y: 0 }, registry)!).nodes.p).toMatchObject({ x: 2000, y: 1000 })
    // q dropped on p: they swap.
    moved = edit(moved, mosaicPlaceOps(moved, 'm', ['q'], { x: 2500, y: 1500 }, true))
    expect(box(moved, 'q')).toMatchObject({ x: 2000, y: 1000 })
    expect(box(moved, 'p')).toMatchObject({ x: 1000, y: 0 })
    // Auto lays them out anew, in their order, none kept in a place.
    const auto = edit(moved, autoMosaicOps(moved, 'm', registry))
    expect([image(auto, 'p').cell?.column, image(auto, 'q').cell?.column]).toEqual([undefined, undefined])
  })

  it('gives each piece the cells that suit its shape (Auto), the last row filled across', () => {
    // Cells of 1000 × 1000 once two rows: a wide picture two columns, a tall one two rows.
    let doc = board({ wide: [2000, 1000], tall: [1000, 2000], a: [100, 100], b: [100, 100] })
    doc = edit(doc, autoMosaicOps(doc, 'm', registry))
    expect(image(doc, 'wide').cell).toEqual({ columns: 2 })
    expect(image(doc, 'tall').cell).toEqual({ rows: 2 })
    expect(box(doc, 'wide')).toMatchObject({ x: 0, y: 0, width: 2000, height: 1000 })
    expect(box(doc, 'tall')).toMatchObject({ x: 2000, y: 0, width: 1000, height: 2000 })
    // a and b share the second row's two places.
    expect([box(doc, 'a').y, box(doc, 'b').y]).toEqual([1000, 1000])
    // Done again, nothing changes.
    expect(autoMosaicOps(doc, 'm', registry)).toEqual([])
  })

  it('fills a place left empty by widening the piece beside it (Auto)', () => {
    // The wide one across the top left, the tall one down the right: the square one takes the two places under the wide one.
    let doc = board({ wide: [2000, 1000], tall: [1000, 2000], square: [100, 100] })
    doc = edit(doc, autoMosaicOps(doc, 'm', registry))
    expect(image(doc, 'square').cell).toEqual({ columns: 2 })
    expect(box(doc, 'square')).toMatchObject({ x: 0, y: 1000, width: 2000, height: 1000 })
  })

  it('fills the rows it is given (Auto)', () => {
    // Three square pictures in three columns of two rows: each made two rows tall.
    let doc = board({ a: [100, 100], b: [100, 100], c: [100, 100] }, { rows: 2 })
    doc = edit(doc, autoMosaicOps(doc, 'm', registry))
    expect(['a', 'b', 'c'].map((id) => box(doc, id).height)).toEqual([2000, 2000, 2000])
  })

  it('is saved as version 15, and read back the same', () => {
    const doc = board({ p: [400, 400] })
    const saved = serializeDocument(doc)
    expect(JSON.parse(saved).version).toBe(15)
    const read = parseDocument(JSON.parse(saved))
    expect(read.nodes.m).toEqual(doc.nodes.m)
    expect(read.nodes.p).toEqual(doc.nodes.p)
    // Without one, as before.
    expect(JSON.parse(serializeDocument(createDocument())).version).toBeLessThan(15)
  })
})
