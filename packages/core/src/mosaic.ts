import { childrenOf, isLocked, isVisible, MOSAIC_PIECES, rootOf } from './document'
import type { Vec2 } from './geometry'
import { MOSAIC_LAST_ROW, MOSAIC_MAX_COLUMNS, MOSAIC_MAX_ROWS, MOSAIC_MAX_SPAN, type Document, type Node, type NodeOf } from './schema'

/**
 * A mosaic is a board that lays out pictures and views (`MOSAIC_PIECES`, its children) in cells
 * on a grid: so many columns and at least so many rows, more when they need them, the rows sharing
 * its height. Each piece covers as many columns and rows as its `cell` says. One given a place
 * (`cell.column` and `cell.row`, where it was dropped) is there, empty places before it or not;
 * the others take the first place free, reading across from the top left, in their order, so that
 * a small piece fills a hole left by a large one before it.
 * This file is the grid alone; where each piece is then drawn is `mosaic-layout.ts`.
 */

export type Mosaic = NodeOf<'mosaic'>
export type MosaicPiece = NodeOf<'image'> | NodeOf<'camera'> | NodeOf<'elevation'> | NodeOf<'planview'>

/** How many columns a mosaic has when it does not say. */
export const MOSAIC_COLUMNS = 3

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** How many columns and rows a piece covers, and where it is put, when it says (`at`, from 0). */
export interface Span {
  columns: number
  rows: number
  at?: GridPlace
}

/** A place on the grid of a mosaic: its column and its row, from 0 at the top left. */
export interface GridPlace {
  column: number
  row: number
}

const whole = (value: unknown, fallback: number, most: number) => Math.min(most, Math.max(1, Math.round(Number.isFinite(value as number) ? (value as number) : fallback)))

/** How many columns a mosaic has, from 1 to `MOSAIC_MAX_COLUMNS`. */
export const mosaicColumns = (mosaic: Pick<Mosaic, 'columns'>): number => whole(mosaic.columns, MOSAIC_COLUMNS, MOSAIC_MAX_COLUMNS)

/** How many rows a mosaic has at least, from 1 to `MOSAIC_MAX_ROWS`: what it holds may take more. */
export const mosaicRows = (mosaic: Pick<Mosaic, 'rows'>): number => whole(mosaic.rows, 1, MOSAIC_MAX_ROWS)

export const isMosaicPiece = (node: Node | undefined): node is MosaicPiece => !!node && MOSAIC_PIECES.includes(node.type)

/**
 * Whether something is picked where `scope` is edited: what is there, and the pictures and views
 * of a mosaic there, which are picked, selected and moved as things of their own, without going
 * into it (`openMosaics`).
 */
export function pickedIn(doc: Document, id: string, scope: string): boolean {
  const node = doc.nodes[id]
  if (!node) return false
  if (node.parent === scope) return true
  const holder = node.parent ? doc.nodes[node.parent] : undefined
  return holder?.type === 'mosaic' && holder.parent === scope
}

/** Whether any of these is a piece of a mosaic, sized and placed by its cell rather than by hand. */
export const laidOutAmong = (doc: Document, ids: string[]): boolean => ids.some((id) => {
  const parent = doc.nodes[id]?.parent
  return !!parent && doc.nodes[parent]?.type === 'mosaic'
})

/** A selection without the pieces of a mosaic it holds as well: the mosaic takes them along. */
export function withoutHeldPieces(doc: Document, ids: string[]): string[] {
  const chosen = new Set(ids)
  const kept = ids.filter((id) => {
    const parent = doc.nodes[id]?.parent
    return !(parent && chosen.has(parent) && doc.nodes[parent]?.type === 'mosaic')
  })
  return kept.length === ids.length ? ids : kept
}

/** What a mosaic lays out: the pictures and views it holds that are shown, in their order. */
export function mosaicPieces(doc: Document, mosaicId: string): MosaicPiece[] {
  return childrenOf(doc, mosaicId).filter((node): node is MosaicPiece => isMosaicPiece(node) && isVisible(doc, node))
}

/** How many columns and rows a piece covers, at most as many columns as its mosaic has, and its place when it is given one. */
export function spanOf(piece: { cell?: { columns?: number; rows?: number; column?: number; row?: number } }, columns: number): Span {
  const span: Span = { columns: Math.min(columns, whole(piece.cell?.columns, 1, MOSAIC_MAX_SPAN)), rows: whole(piece.cell?.rows, 1, MOSAIC_MAX_SPAN) }
  const { column, row } = piece.cell ?? {}
  if (column === undefined || row === undefined) return span
  return { ...span, at: { column: whole(column, 1, columns) - 1, row: whole(row, 1, MOSAIC_LAST_ROW) - 1 } }
}

/**
 * Where each span goes on a grid of `columns` columns: the first place, reading across from the
 * top left, where it fits among those before it. With the number of rows they take.
 */
export function placeSpans(spans: Span[], columns: number): { at: GridPlace[]; rows: number } {
  const taken = new Set<number>()
  const key = (column: number, row: number) => row * columns + column
  const free = (column: number, row: number, span: Span) => {
    if (column < 0 || row < 0 || column + span.columns > columns) return false
    for (let r = row; r < row + span.rows; r++) for (let c = column; c < column + span.columns; c++) if (taken.has(key(c, r))) return false
    return true
  }
  let rows = 0
  const take = (column: number, row: number, span: Span): GridPlace => {
    for (let r = row; r < row + span.rows; r++) for (let c = column; c < column + span.columns; c++) taken.add(key(c, r))
    rows = Math.max(rows, row + span.rows)
    return { column, row }
  }
  // Those given a place first, in their order: one whose place is taken already, or past the side, goes with the others.
  const at: (GridPlace | null)[] = spans.map((span) => (span.at && free(span.at.column, span.at.row, span) ? take(span.at.column, span.at.row, span) : null))
  // There is always room below everything placed: no more rows are looked through than they all take.
  const most = spans.reduce((sum, span) => Math.max(sum, span.at ? span.at.row + span.rows : 0), 0) + spans.reduce((sum, span) => sum + span.rows, 0)
  return {
    at: at.map((placed, i) => {
      if (placed) return placed
      const span = spans[i]
      for (let row = 0; row <= most; row++) for (let column = 0; column < columns; column++) if (free(column, row, span)) return take(column, row, span)
      return take(0, most, span)
    }),
    rows,
  }
}

/** The inside of a mosaic, where its cells are: its box less its padding, never less than nothing. */
function inside(mosaic: Mosaic): Box {
  const padding = Math.min(Math.max(0, mosaic.padding ?? 0), mosaic.width / 2, mosaic.height / 2)
  return { x: mosaic.x + padding, y: mosaic.y + padding, width: mosaic.width - 2 * padding, height: mosaic.height - 2 * padding }
}

/** The size of a column and of a row of a mosaic with `rows` rows, and the gap between them. */
function tracks(mosaic: Mosaic, rows: number): { column: number; row: number; gap: number; box: Box } {
  const box = inside(mosaic)
  const columns = mosaicColumns(mosaic)
  // A gap never leaves less than a tenth of the box to the cells.
  const gap = Math.min(Math.max(0, mosaic.gap ?? 0), (box.width * 0.9) / Math.max(1, columns - 1), (box.height * 0.9) / Math.max(1, rows - 1))
  return { column: (box.width - gap * (columns - 1)) / columns, row: (box.height - gap * (rows - 1)) / rows, gap, box }
}

/** The box of the cells from (`column`, `row`) covering `span`. */
function cellBox(t: ReturnType<typeof tracks>, column: number, row: number, span: Span): Box {
  return { x: t.box.x + column * (t.column + t.gap), y: t.box.y + row * (t.row + t.gap), width: span.columns * t.column + (span.columns - 1) * t.gap, height: span.rows * t.row + (span.rows - 1) * t.gap }
}

export interface MosaicLayout {
  /** The cell of each piece, in the order given. */
  cells: Box[]
  /** The places of the grid no piece covers, where more can go. */
  empty: Box[]
  rows: number
}

/** Where the pieces of a mosaic go, given how many columns and rows each covers; the rows it is given are shown, empty places where nothing is. */
export function mosaicLayout(mosaic: Mosaic, spans: Span[]): MosaicLayout {
  const columns = mosaicColumns(mosaic)
  const placed = placeSpans(spans, columns)
  const rows = Math.max(mosaicRows(mosaic), placed.rows)
  const t = tracks(mosaic, rows)
  const cells = spans.map((span, i) => cellBox(t, placed.at[i].column, placed.at[i].row, span))
  const covered = new Set<number>()
  spans.forEach((span, i) => {
    for (let r = placed.at[i].row; r < placed.at[i].row + span.rows; r++) for (let c = placed.at[i].column; c < placed.at[i].column + span.columns; c++) covered.add(r * columns + c)
  })
  const empty: Box[] = []
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) if (!covered.has(r * columns + c)) empty.push(cellBox(t, c, r, { columns: 1, rows: 1 }))
  return { cells, empty, rows }
}

/** The layout of a mosaic of the drawing, with the pieces it lays out. */
export function mosaicLayoutOf(doc: Document, mosaic: Mosaic): MosaicLayout & { pieces: MosaicPiece[] } {
  const pieces = mosaicPieces(doc, mosaic.id)
  const columns = mosaicColumns(mosaic)
  return { ...mosaicLayout(mosaic, pieces.map((piece) => spanOf(piece, columns))), pieces }
}

const within = (box: Box, p: Vec2, margin = 0) => p.x >= box.x - margin && p.x <= box.x + box.width + margin && p.y >= box.y - margin && p.y <= box.y + box.height + margin

/** Whether a point is on a mosaic. */
export const onMosaic = (mosaic: Mosaic, p: Vec2): boolean => within(mosaic, p)

/** The place of a mosaic's grid under `p`, among the rows it shows; in its margin or a gap, the nearest. */
export function gridPlaceAt(doc: Document, mosaic: Mosaic, p: Vec2): GridPlace {
  const { rows } = mosaicLayoutOf(doc, mosaic)
  const t = tracks(mosaic, rows)
  const clamp = (n: number, most: number) => Math.min(most, Math.max(0, n))
  return {
    column: clamp(Math.floor((p.x - t.box.x + t.gap / 2) / Math.max(t.column + t.gap, 1e-9)), mosaicColumns(mosaic) - 1),
    row: clamp(Math.floor((p.y - t.box.y + t.gap / 2) / Math.max(t.row + t.gap, 1e-9)), rows - 1),
  }
}

/** Whether a piece put at `at`, covering `span`, covers the place `p`. */
export const covers = (at: GridPlace, span: Span, p: GridPlace): boolean => p.column >= at.column && p.column < at.column + span.columns && p.row >= at.row && p.row < at.row + span.rows

/**
 * The mosaic of a page or a component that something put at `p` goes in: the one on top of those
 * shown there, that are not locked. None when there is none.
 */
export function mosaicAt(doc: Document, rootId: string, p: Vec2): Mosaic | null {
  let found: Mosaic | null = null
  for (const node of Object.values(doc.nodes)) {
    if (node.type !== 'mosaic' || !onMosaic(node, p) || !isVisible(doc, node) || isLocked(doc, node) || rootOf(doc, node.parent)?.id !== rootId) continue
    if (!found || node.order > found.order) found = node
  }
  return found
}
