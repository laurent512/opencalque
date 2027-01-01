import { componentsOf, newId } from './document'
import type { TitleField } from './kinds'
import type { NodeInput, Op } from './ops'
import type { Document, NodeOf } from './schema'

/**
 * What is on every sheet: a title, a logo, a north arrow, drawn once for the whole drawing. It is
 * a component that says the sheet it was drawn on (`sheet`, in millimetres of real paper) and is
 * drawn in those millimetres. Every paper draws it over itself, at its own scale, unless it asks
 * to be `plain`; nothing is chosen and nothing is copied. A drawing has one.
 *
 * It is separate from the title block, which a paper lays out by itself from what the drawing and
 * the sheet say, or draws as the drawing's own (`ownTitleBlockOf`): a component too, one a drawing.
 */

/** What the drawing puts on every sheet, if it does. */
export const sheetContentOf = (doc: Document): NodeOf<'component'> | undefined => componentsOf(doc).find((component) => component.sheet !== undefined)

/** The title block the drawing has of its own, in use or kept aside: a component drawn in millimetres of real paper. The one in use, should a file hold several. */
export function ownTitleBlockOf(doc: Document): NodeOf<'component'> | undefined {
  const own = componentsOf(doc).filter((component) => component.titleBlock !== undefined)
  return own.find((component) => component.titleBlock) ?? own[0]
}

/** Whether a component is part of the sheets rather than something to place: what is on every sheet, or the drawing's own title block. */
export const isOfSheets = (component: NodeOf<'component'>): boolean => component.sheet !== undefined || component.titleBlock !== undefined

/** The operations that put the drawing's own title block in use, or back aside; none when it has none, or is so already. */
export function useOwnTitleBlockOps(doc: Document, use: boolean): Op[] {
  const own = ownTitleBlockOf(doc)
  return own && own.titleBlock !== use ? [{ op: 'update_node', id: own.id, patch: { titleBlock: use } }] : []
}

/** The size of the title block a drawing starts its own from, in mm of paper: as wide as the title blocks of ISO 7200. */
const [START_WIDTH, START_HEIGHT] = [180, 60]

/**
 * The operations that give the drawing a title block of its own, in use, to be changed from there:
 * a box of cells, each with its caption (`labels`, in the user's language) over the field that says
 * it. `id` is the component's.
 */
export function startTitleBlockOps(name: string, labels: Partial<Record<TitleField, string>>): { ops: Op[]; id: string } {
  const id = newId('component')
  const [left, right, top, low] = [110, 145, 18, 36]
  const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: id, ...node } as NodeInput })
  const line = (x1: number, y1: number, x2: number, y2: number) => add({ type: 'line', a: { x: x1, y: y1 }, b: { x: x2, y: y2 }, style: { strokeWidth: 0.6 } })
  const cell = (field: TitleField, x: number, y: number, size = 3.5, bold = false) => [
    ...(labels[field] ? [add({ type: 'text', x: x + 2, y: y + 3.5, text: labels[field], size: 2 })] : []),
    add({ type: 'text', x: x + 2, y: y + 5.5 + size, text: `{${field}}`, size, ...(bold ? { bold } : {}) }),
  ]
  return {
    id,
    ops: [
      { op: 'add_node', node: { type: 'component', id, name, titleBlock: true } },
      add({ type: 'rect', x: 0, y: 0, width: START_WIDTH, height: START_HEIGHT, style: { fill: 'none', strokeWidth: 1.2 } }),
      line(0, top, START_WIDTH, top),
      line(0, low, START_WIDTH, low),
      line(left, 0, left, START_HEIGHT),
      line(right, top, right, START_HEIGHT),
      line(right, (low + START_HEIGHT) / 2, START_WIDTH, (low + START_HEIGHT) / 2),
      ...cell('project', 0, 0, 5, true),
      ...cell('client', left, 0),
      ...cell('address', 0, top, 3),
      ...cell('author', left, top),
      ...cell('date', right, top),
      ...cell('sheet', 0, low, 5, true),
      ...cell('scale', left, low),
      ...cell('format', right, low, 2.5),
      ...cell('number', right, (low + START_HEIGHT) / 2, 3),
    ],
  }
}

/** The operations that put another title block in the place of the drawing's own: `ops` bring the component `id` in, which is put in use. */
export function replaceTitleBlockOps(doc: Document, ops: Op[], id: string): Op[] {
  const former = componentsOf(doc).filter((component) => component.titleBlock !== undefined)
  return [...former.map((component): Op => ({ op: 'remove_node', id: component.id })), ...ops, { op: 'update_node', id, patch: { titleBlock: true } }]
}

/** The operation that starts what is on every sheet, empty, for a sheet of this size in millimetres of paper. */
export function sheetContentOps(sheet: { width: number; height: number }, name: string): { ops: Op[]; id: string } {
  const id = newId('component')
  return { ops: [{ op: 'add_node', node: { type: 'component', id, name, sheet } }], id }
}
