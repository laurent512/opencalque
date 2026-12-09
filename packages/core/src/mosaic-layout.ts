import { boundsOf } from './scene'
import { viewScale } from './elevation'
import { moveOps, nodePrimitives } from './kinds'
import { placeInOps } from './groups'
import { generateNKeysBetween } from 'fractional-indexing'
import { newId, rootOf } from './document'
import type { Vec2 } from './geometry'
import { covers, gridPlaceAt, isMosaicPiece, mosaicAt, mosaicColumns, mosaicRows, mosaicLayout, mosaicLayoutOf, mosaicPieces, placeSpans, spanOf, type Box, type GridPlace, type Mosaic, type MosaicPiece, type Span } from './mosaic'
import { applyOps, type NodeInput, type Op } from './ops'
import { span } from './perf'
import type { Registry } from './registry'
import { MOSAIC_MAX_COLUMNS, MOSAIC_MAX_SPAN, type Document, type Node, type NodeOf } from './schema'

/**
 * Where each piece of a mosaic is drawn, from its cell (`mosaic.ts`): a picture fills its cell,
 * cropped to it about the middle of what it showed (`crop`), or fits in it whole; a viewpoint's
 * view takes the shape of its cell (`frame`); an elevation, a section or a plan view is drawn whole in the
 * middle of its cell, as large as the cell holds: it fills it one way. Rounded down to a scale
 * drawings are made at, it left as much as a quarter of its cell empty, beside 3D views that filled
 * theirs (the owner's choice). The mosaic is laid out again
 * whenever it or what it holds changes (`mosaicFollowOps`, in `applyEdit`), so nothing else has
 * to see to it.
 */

const tidy = (n: number) => Math.round(n * 1000) / 1000 + 0
const near = (a: unknown, b: unknown) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-3 : a === b)

/** The part of `patch` that changes `node`: values are compared to a thousandth, objects key by key. */
function changes(node: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> | null {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(patch)) {
    const was = node[key]
    if (value === null ? was === undefined : typeof value === 'object' && typeof was === 'object' && was !== null ? Object.entries(value as object).every(([k, v]) => near((was as Record<string, unknown>)[k], v)) && Object.keys(was).length === Object.keys(value as object).length : near(was, value)) continue
    out[key] = value
  }
  return Object.keys(out).length > 0 ? out : null
}

/** How wide a picture is for how high it is, whole: from its asset, else from what its box shows of it. */
export function pictureAspect(doc: Document, image: NodeOf<'image'>): number {
  const asset = doc.assets?.[image.asset]
  if (asset?.width && asset.height) return asset.width / asset.height
  const crop = image.crop
  return image.width / (crop?.width ?? 1) / (image.height / (crop?.height ?? 1))
}

/**
 * A picture in a cell: filling it, the part shown cropped to its shape about the middle of what it
 * showed; or fitting in it, whole and in its middle.
 */
function imagePatch(doc: Document, image: NodeOf<'image'>, cell: Box): Record<string, unknown> {
  const aspect = pictureAspect(doc, image)
  const shape = cell.width / cell.height
  const upright = { rotation: null }
  if (image.cell?.fit === 'fit') {
    const [width, height] = shape >= aspect ? [cell.height * aspect, cell.height] : [cell.width, cell.width / aspect]
    return { x: tidy(cell.x + (cell.width - width) / 2), y: tidy(cell.y + (cell.height - height) / 2), width: tidy(width), height: tidy(height), crop: null, ...upright }
  }
  // As much of the picture as has the shape of the cell, enlarged as much as what it showed was
  // (framed by hand, `framingOps`), its middle where the middle of what it showed was.
  const most = (cellShape: number) => (cellShape >= aspect ? [1, aspect / cellShape] : [cellShape / aspect, 1])
  const zoom = image.crop ? Math.max(1, most((image.crop.width * aspect) / image.crop.height)[0] / image.crop.width) : 1
  const [width, height] = most(shape).map((size) => size / zoom)
  const middle = { x: (image.crop?.x ?? 0) + (image.crop?.width ?? 1) / 2, y: (image.crop?.y ?? 0) + (image.crop?.height ?? 1) / 2 }
  const from = (centre: number, size: number) => tidy(Math.min(1 - size, Math.max(0, centre - size / 2)) * 1e6) / 1e6
  const whole = width > 0.9999 && height > 0.9999
  const crop = whole ? null : { x: from(middle.x, width), y: from(middle.y, height), width: tidy(width * 1e6) / 1e6, height: tidy(height * 1e6) / 1e6 }
  return { x: tidy(cell.x), y: tidy(cell.y), width: tidy(cell.width), height: tidy(cell.height), crop, ...upright }
}

/** A viewpoint's view in a cell: its frame is the cell. */
function cameraPatch(cell: Box): Record<string, unknown> {
  return { frame: { x: tidy(cell.x), y: tidy(cell.y), width: tidy(cell.width), height: tidy(cell.height) } }
}

/** What an elevation draws, printed, at scale 1 with its (x, y) at the origin: its box there, null when it draws nothing. A plan view, its frame. */
function viewExtent(doc: Document, view: NodeOf<'elevation'> | NodeOf<'planview'>, registry: Registry) {
  if (view.type === 'planview') return { minX: 0, minY: 0, maxX: view.area.width, maxY: view.area.height }
  const prims = nodePrimitives(view, { doc, registry, depth: 0 }).filter((p) => !p.screen && !p.aside)
  const box = boundsOf(prims)
  if (!box) return null
  const s = viewScale(view)
  return { minX: (box.minX - view.x) / s, minY: (box.minY - view.y) / s, maxX: (box.maxX - view.x) / s, maxY: (box.maxY - view.y) / s }
}

/** An elevation, a section or a plan view in a cell: whole, as large as its cell holds, in its middle. */
function viewPatch(doc: Document, view: NodeOf<'elevation'> | NodeOf<'planview'>, cell: Box, registry: Registry): Record<string, unknown> {
  const extent = viewExtent(doc, view, registry)
  if (!extent) return {}
  const [width, height] = [extent.maxX - extent.minX, extent.maxY - extent.minY]
  const most = Math.min(width > 0 ? cell.width / width : Infinity, height > 0 ? cell.height / height : Infinity)
  const scale = Math.min(20, Math.max(0.05, Number.isFinite(most) ? most : 1))
  const x = cell.x + (cell.width - width * scale) / 2 - extent.minX * scale
  const y = cell.y + (cell.height - height * scale) / 2 - extent.minY * scale
  return { x: tidy(x), y: tidy(y), scale: Math.abs(scale - 1) < 1e-9 ? null : tidy(scale * 1e6) / 1e6 }
}

/** Where a piece goes in its cell, as a patch of the piece. */
export function piecePatch(doc: Document, mosaic: Mosaic, piece: MosaicPiece, cell: Box, registry: Registry): Record<string, unknown> {
  if (piece.type === 'image') return imagePatch(doc, piece, cell)
  if (piece.type === 'camera') return cameraPatch(cell)
  return viewPatch(doc, piece, cell, registry)
}

/** The operations that put each piece of a mosaic where its cell is; none for what is there already. */
export function mosaicLayoutOps(doc: Document, mosaicId: string, registry: Registry): Op[] {
  const mosaic = doc.nodes[mosaicId]
  if (mosaic?.type !== 'mosaic') return []
  const { cells, pieces } = mosaicLayoutOf(doc, mosaic)
  return pieces.flatMap((piece, i): Op[] => {
    const patch = changes(piece as unknown as Record<string, unknown>, piecePatch(doc, mosaic, piece, cells[i], registry))
    return patch ? [{ op: 'update_node', id: piece.id, patch }] : []
  })
}

/**
 * The operations that lay out every mosaic of the drawing: for one read from a file written by hand
 * or by an older tool, whose pictures and views are not yet where their cells put them.
 */
export function mosaicsLayoutOps(doc: Document, registry: Registry): Op[] {
  return Object.values(doc.nodes).flatMap((node) => (node.type === 'mosaic' ? mosaicLayoutOps(doc, node.id, registry) : []))
}

/**
 * The operations that lay out again each mosaic `ops` changed: one added, changed or moved, or
 * one that something was put in, taken out of, or changed in. Made from `after`, the drawing with
 * `ops` applied; `before` tells where what was taken out had been.
 */
export function mosaicFollowOps(before: Document, after: Document, ops: Op[], registry: Registry): Op[] {
  const touched = new Set<string>()
  const note = (id: string | null | undefined) => {
    if (id && after.nodes[id]?.type === 'mosaic') touched.add(id)
  }
  for (const op of ops) {
    if (op.op === 'add_node') {
      note(op.node.id)
      note(op.node.parent)
    } else if (op.op === 'update_node') {
      note(op.id)
      note(before.nodes[op.id]?.parent)
      note(after.nodes[op.id]?.parent)
    } else if (op.op === 'remove_node') note(before.nodes[op.id]?.parent)
  }
  if (touched.size === 0) return []
  return span('edit: mosaics laid out', () => [...touched].flatMap((id) => mosaicLayoutOps(after, id, registry)))
}

/** How wide a piece is for how high, as it would best be shown: a picture's own shape, a view's, a 3D view a landscape. */
function pieceAspect(doc: Document, piece: MosaicPiece, registry: Registry): number {
  if (piece.type === 'image') return pictureAspect(doc, piece)
  if (piece.type === 'camera') return 3 / 2
  const extent = viewExtent(doc, piece, registry)
  return extent && extent.maxY > extent.minY ? (extent.maxX - extent.minX) / (extent.maxY - extent.minY) : 1
}

/**
 * The cells that suit what a mosaic holds (Auto): each piece covers one or two columns and one
 * or two rows, the shape nearest its own (a wide picture two columns, a tall one two rows), worked
 * out again as the rows those take change their height; then the places left empty are filled by
 * the pieces beside or above them, widened or made taller into them, down to the last row it is given.
 * Nothing else of the pieces changes.
 */
export function autoMosaicOps(doc: Document, mosaicId: string, registry: Registry): Op[] {
  const mosaic = doc.nodes[mosaicId]
  if (mosaic?.type !== 'mosaic') return []
  const pieces = mosaicPieces(doc, mosaicId)
  if (pieces.length === 0) return []
  const columns = mosaicColumns(mosaic)
  const aspects = pieces.map((piece) => pieceAspect(doc, piece, registry))
  const most = Math.min(2, columns)
  const candidates: Span[] = []
  for (let c = 1; c <= most; c++) for (let r = 1; r <= 2; r++) candidates.push({ columns: c, rows: r })
  let spans: Span[] = pieces.map(() => ({ columns: 1, rows: 1 }))
  for (let round = 0; round < 4; round++) {
    const { cells } = mosaicLayout(mosaic, spans)
    // The size of one column and one row as they come out now.
    const unit = cells.reduce((u, cell, i) => ({ width: Math.min(u.width, cell.width / spans[i].columns), height: Math.min(u.height, cell.height / spans[i].rows) }), { width: Infinity, height: Infinity })
    const gap = Math.max(0, mosaic.gap ?? 0)
    const shapeOf = (span: Span) => (span.columns * unit.width + (span.columns - 1) * gap) / (span.rows * unit.height + (span.rows - 1) * gap)
    // The shape nearest the piece's; of two as near, the smaller.
    const next = aspects.map((aspect) => candidates.reduce((best, span) => (Math.abs(Math.log(shapeOf(span) / aspect)) < Math.abs(Math.log(shapeOf(best) / aspect)) - 0.05 ? span : best)))
    if (next.every((span, i) => span.columns === spans[i].columns && span.rows === spans[i].rows)) break
    spans = next
  }
  // The places left empty filled, where that moves nothing else: each piece, from the last, widened
  // into the places after it in its rows, or made taller into those under it at the bottom.
  const placed = placeSpans(spans, columns)
  // The rows it shows: those it is given, empty ones too, or those its pieces take.
  const rows = Math.max(mosaicRows(mosaic), placed.rows)
  const keeps = (tried: Span[]) => {
    const again = placeSpans(tried, columns)
    return again.rows <= rows && again.at.every((at, i) => at.column === placed.at[i].column && at.row === placed.at[i].row)
  }
  for (let i = pieces.length - 1; i >= 0; i--) {
    for (const grow of [{ columns: 1, rows: 0 }, { columns: 0, rows: 1 }]) {
      while (spans[i].columns + grow.columns <= columns && placed.at[i].row + spans[i].rows + grow.rows <= rows) {
        const tried = spans.map((span, j) => (j === i ? { columns: span.columns + grow.columns, rows: span.rows + grow.rows } : span))
        if (!keeps(tried)) break
        spans = tried
      }
    }
  }
  // Laid out anew: in their order, none kept in a place of its own.
  return pieces.flatMap((piece, i) => cellOps(piece, spans[i], null))
}

/**
 * A piece made to cover `span`, in the place `place` of its mosaic's grid, or in none (taking the
 * first free, in its order): its `cell` changed, what is 1 left out. Nothing when it is so already.
 */
function cellOps(piece: MosaicPiece, span: Span, place: GridPlace | null): Op[] {
  const cell: Record<string, unknown> = { ...piece.cell, columns: span.columns, rows: span.rows }
  if (span.columns === 1) delete cell.columns
  if (span.rows === 1) delete cell.rows
  if (place) Object.assign(cell, { column: place.column + 1, row: place.row + 1 })
  else {
    delete cell.column
    delete cell.row
  }
  const was = (piece.cell ?? {}) as Record<string, unknown>
  const same = Object.keys(cell).length === Object.keys(was).length && Object.entries(cell).every(([key, value]) => was[key] === value)
  if (same) return []
  return [{ op: 'update_node', id: piece.id, patch: { cell: Object.keys(cell).length > 0 ? cell : null } }]
}

/** Whether two pieces' places on the grid overlap. */
const overlap = (a: GridPlace, as: Span, b: GridPlace, bs: Span) => a.column < b.column + bs.columns && b.column < a.column + as.columns && a.row < b.row + bs.rows && b.row < a.row + as.rows

/** A side of a piece's cell. */
export type CellSide = 'left' | 'right' | 'top' | 'bottom'
export const CELL_SIDES: CellSide[] = ['left', 'right', 'top', 'bottom']

/** The cell of a picture or a view in its mosaic, where its mosaic lays it out; null out of one. */
export function pieceCell(doc: Document, id: string): Box | null {
  const piece = doc.nodes[id]
  const mosaic = piece?.parent ? doc.nodes[piece.parent] : undefined
  if (mosaic?.type !== 'mosaic') return null
  const { cells, pieces } = mosaicLayoutOf(doc, mosaic)
  const index = pieces.findIndex((p) => p.id === id)
  return index < 0 ? null : cells[index]
}

/**
 * A piece's cell one column or row larger (`grow`) or smaller on one side, the other three staying
 * where they are on the grid. The others keep their places, but those it now covers, which take the
 * first places free. Null when it cannot (against the edge on that side, or as small as it can be).
 */
export function cellStepOps(doc: Document, id: string, side: CellSide, grow: boolean): Op[] | null {
  const piece = doc.nodes[id]
  const mosaic = piece?.parent ? doc.nodes[piece.parent] : undefined
  if (mosaic?.type !== 'mosaic' || !isMosaicPiece(piece)) return null
  const columns = mosaicColumns(mosaic)
  const pieces = mosaicPieces(doc, mosaic.id)
  const index = pieces.findIndex((p) => p.id === id)
  if (index < 0) return null
  const spans = pieces.map((p) => spanOf(p, columns))
  const placed = placeSpans(spans, columns).at
  const at = placed[index]
  const span = spans[index]
  const step = grow ? 1 : -1
  const across = side === 'left' || side === 'right'
  const next: Span = across ? { columns: span.columns + step, rows: span.rows } : { columns: span.columns, rows: span.rows + step }
  if (next.columns < 1 || next.rows < 1 || next.columns > columns || next.rows > MOSAIC_MAX_SPAN) return null
  // Where it then starts: moved by the step on the left or at the top, else where it is.
  const want = { column: side === 'left' ? at.column - step : at.column, row: side === 'top' ? at.row - step : at.row }
  if (want.column < 0 || want.row < 0 || want.column + next.columns > columns) return null
  return pieces.flatMap((other, j) => {
    if (j === index) return cellOps(other, next, want)
    return cellOps(other, spans[j], overlap(placed[j], spans[j], want, next) ? null : placed[j])
  })
}

/**
 * Pictures and views of a mosaic put at `p` (the first of `ids`; the others take the first places
 * free): on an empty place, there; on another piece, in its place, that piece going where the first
 * was (`swap`, when it was in this mosaic already) or to the first place free. Every other piece is
 * kept where it is, given its place, so that nothing else moves.
 */
export function mosaicPlaceOps(doc: Document, mosaicId: string, ids: string[], p: Vec2, swap: boolean): Op[] {
  const mosaic = doc.nodes[mosaicId]
  if (mosaic?.type !== 'mosaic') return []
  const columns = mosaicColumns(mosaic)
  const pieces = mosaicPieces(doc, mosaicId)
  const spans = pieces.map((piece) => spanOf(piece, columns))
  const placed = placeSpans(spans, columns).at
  const moving = new Set(ids)
  const first = pieces.findIndex((piece) => piece.id === ids[0])
  if (first < 0) return []
  const slot = gridPlaceAt(doc, mosaic, p)
  const places: (GridPlace | null)[] = pieces.map((piece, j) => (moving.has(piece.id) ? null : placed[j]))
  const under = pieces.findIndex((piece, j) => !moving.has(piece.id) && covers(placed[j], spans[j], slot))
  // Kept from running past the right side.
  const fitted = (place: GridPlace): GridPlace => ({ column: Math.max(0, Math.min(place.column, columns - spans[first].columns)), row: place.row })
  if (under >= 0) {
    places[first] = fitted(placed[under])
    places[under] = swap ? placed[first] : null
  } else places[first] = swap && covers(placed[first], spans[first], slot) ? placed[first] : fitted(slot)
  return pieces.flatMap((piece, j) => cellOps(piece, spans[j], places[j]))
}

/**
 * Pictures and views dragged by `d`, the pointer at `p`. Over a mosaic, they go in it, in the place
 * under the pointer, empty or another's (`mosaicPlaceOps`); the mosaic
 * lays them out, so they are not moved by `d`. Off the mosaic they were in, they leave it for what
 * holds it, moved by `d` from where it drew them. Null when they are not all pictures and views,
 * or neither go in a mosaic nor leave one: they are then moved as anything is.
 */
export function mosaicMoveOps(doc: Document, nodes: Node[], p: Vec2, d: Vec2, registry: Registry): Op[] | null {
  if (nodes.length === 0 || !nodes.every(isMosaicPiece)) return null
  const root = rootOf(doc, nodes[0].parent)
  if (!root) return null
  const ids = nodes.map((node) => node.id)
  const target = mosaicAt(doc, root.id, p)
  if (target) {
    // Those from elsewhere come in after the others; then each is put in its place (`mosaicPlaceOps`).
    const coming = ids.filter((id) => doc.nodes[id]?.parent !== target.id)
    const into = coming.length > 0 ? placeInOps(doc, coming, target.id, undefined, registry) : []
    const swap = nodes[0].parent === target.id
    return [...into, ...mosaicPlaceOps(into.length > 0 ? applyOps(doc, into) : doc, target.id, ids, p, swap)]
  }
  const from = nodes.map((node) => (node.parent === null ? undefined : doc.nodes[node.parent])).find((holder) => holder?.type === 'mosaic')
  if (!from?.parent) return null
  // A picture taken out is whole again, at its own proportions, as large as its cell held it.
  const whole = nodes.flatMap((node): Op[] => {
    if (node.type !== 'image' || (!node.crop && node.cell?.fit === 'fit')) return []
    const aspect = pictureAspect(doc, node)
    const [width, height] = node.width / node.height >= aspect ? [node.height * aspect, node.height] : [node.width, node.width / aspect]
    const x = node.x + d.x + (node.width - width) / 2
    const y = node.y + d.y + (node.height - height) / 2
    return [{ op: 'update_node', id: node.id, patch: { x: tidy(x), y: tidy(y), width: tidy(width), height: tidy(height), crop: null } }]
  })
  const moved = nodes.filter((node) => !whole.some((op) => op.op === 'update_node' && op.id === node.id))
  // Out of it, they keep no place on its grid.
  const placeless = nodes.filter(isMosaicPiece).flatMap((node) => (node.cell?.column !== undefined || node.cell?.row !== undefined ? cellOps(node, spanOf(node, MOSAIC_MAX_COLUMNS), null) : []))
  return [...placeInOps(doc, ids, from.parent, { id: from.id, after: true }, registry), ...moved.flatMap((node) => moveOps(doc, node, d)), ...whole, ...placeless]
}

/**
 * What a drag of pictures and views would do to mosaics, were they let go now: `ops`, those of
 * `mosaicMoveOps`, and the mosaic they would go in as it would then be laid out, the cell of each
 * of its pieces (`cells`, a row more when one is needed) and theirs (`targets`). The editor shows
 * that while the drag lasts and does it once, when they are let go: done at every movement of the
 * pointer, the mosaic was laid out again each time, a row added and taken away, every piece
 * changing its size and place under the pointer. Null where `mosaicMoveOps` has nothing to do.
 */
export interface MosaicDrop {
  ops: Op[]
  cells: Box[]
  targets: Box[]
}

export function mosaicDropOf(doc: Document, nodes: Node[], p: Vec2, d: Vec2, registry: Registry): MosaicDrop | null {
  const ops = mosaicMoveOps(doc, nodes, p, d, registry)
  if (!ops) return null
  const root = rootOf(doc, nodes[0].parent)
  const into = root ? mosaicAt(doc, root.id, p) : null
  const after = into ? applyOps(doc, ops) : null
  const mosaic = into && after ? after.nodes[into.id] : undefined
  if (mosaic?.type !== 'mosaic') return { ops, cells: [], targets: [] }
  const { cells, pieces } = mosaicLayoutOf(after!, mosaic)
  const moving = new Set(nodes.map((node) => node.id))
  return { ops, cells, targets: cells.filter((_, i) => moving.has(pieces[i].id)) }
}

/** The whole of a picture in a mosaic, where its cell (its box) shows the part `crop` says: the box it would fill uncropped. */
export function pictureExtent(image: NodeOf<'image'>): Box {
  const crop = image.crop ?? { x: 0, y: 0, width: 1, height: 1 }
  const width = image.width / crop.width
  const height = image.height / crop.height
  return { x: image.x - crop.x * width, y: image.y - crop.y * height, width, height }
}

/** Whether a picture is framed in its cell by hand: one of a mosaic, filling its cell (not shown whole). */
export function framedInCell(doc: Document, node: Node | undefined): node is NodeOf<'image'> {
  if (node?.type !== 'image' || node.cell?.fit === 'fit' || !node.parent) return false
  return doc.nodes[node.parent]?.type === 'mosaic'
}

/**
 * A picture of a mosaic framed by hand: the whole of it put at `extent` (moved, or made larger), as
 * much of it as covers its cell; what its cell shows is then the part of it there (`crop`).
 */
export function framingOps(image: NodeOf<'image'>, extent: Box): Op[] {
  const width = Math.max(extent.width, image.width)
  const height = Math.max(extent.height, image.height)
  const x = Math.min(image.x, Math.max(image.x + image.width - width, extent.x))
  const y = Math.min(image.y, Math.max(image.y + image.height - height, extent.y))
  const fraction = (n: number) => Math.round(n * 1e6) / 1e6 + 0
  const crop = { x: fraction((image.x - x) / width), y: fraction((image.y - y) / height), width: fraction(image.width / width), height: fraction(image.height / height) }
  const whole = crop.width > 0.9999 && crop.height > 0.9999
  return [{ op: 'update_node', id: image.id, patch: { crop: whole ? null : crop } }]
}

/**
 * A mosaic made of the pictures and views `ids` (the others among them left out), over the box they
 * fill, holding them in the order they are read, row by row from the top left; as many columns as
 * make it about square. Null when none of them is a picture or a view.
 */
export function mosaicOfOps(doc: Document, ids: string[], registry: Registry, name?: string): { ops: Op[]; id: string } | null {
  const pieces = ids.map((id) => doc.nodes[id]).filter(isMosaicPiece)
  if (pieces.length === 0) return null
  const boxes = pieces.map((piece) => boundsOf(nodePrimitives(piece, { doc, registry, depth: 0 }).filter((p) => !p.screen && !p.aside)))
  const all = boxes.reduce((b, box) => (!box ? b : !b ? box : { minX: Math.min(b.minX, box.minX), minY: Math.min(b.minY, box.minY), maxX: Math.max(b.maxX, box.maxX), maxY: Math.max(b.maxY, box.maxY) }), null)
  if (!all || all.maxX - all.minX < 1e-6 || all.maxY - all.minY < 1e-6) return null
  // Read row by row: by their middles, from the top, those of a row from the left.
  const middle = (i: number) => ({ x: boxes[i] ? (boxes[i]!.minX + boxes[i]!.maxX) / 2 : 0, y: boxes[i] ? (boxes[i]!.minY + boxes[i]!.maxY) / 2 : 0 })
  const tall = Math.max(...boxes.map((b) => (b ? b.maxY - b.minY : 0)))
  const order = pieces.map((_, i) => i).sort((i, j) => Math.round((middle(i).y - middle(j).y) / Math.max(tall / 2, 1e-6)) || middle(i).x - middle(j).x)
  const first = pieces[0]
  const holder = first.parent === null ? undefined : doc.nodes[first.parent]
  const parent = holder?.type === 'mosaic' ? holder.parent : first.parent
  const id = newId('mosaic')
  const [width, height] = [all.maxX - all.minX, all.maxY - all.minY]
  const columns = Math.min(MOSAIC_MAX_COLUMNS, Math.max(1, Math.ceil(Math.sqrt(pieces.length))))
  const keys = generateNKeysBetween(null, null, pieces.length)
  const ops: Op[] = [
    { op: 'add_node', node: { id, type: 'mosaic', parent, ...(first.layer === undefined ? {} : { layer: first.layer }), ...(name ? { name } : {}), x: all.minX, y: all.minY, width, height, columns, gap: Math.max(1, Math.round(Math.min(width, height) / 60)) } as NodeInput },
    ...order.map((i, k): Op => ({ op: 'update_node', id: pieces[i].id, patch: { parent: id, order: keys[k] } })),
  ]
  return { ops, id }
}
