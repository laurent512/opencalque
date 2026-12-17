/*
 * Drawings to open in a test or a probe (`pnpm probe`), written in a few lines rather than as JSON
 * by hand: ids, `order` keys, layers and the fields every node of a type needs are filled in.
 *
 *   const d = building()                       // a page, a layer
 *   const [ground, first] = d.levels(2)        // 'Level 0', 'Level 1', 2700 high
 *   d.box(0, 0, 4000, 3000, { parent: ground })  // four walls, joined
 *   d.room('Kitchen', 2000, 1500, { parent: ground })
 *   const sheet = d.page('Sheet')
 *   d.planView('Kitchen', { x: -500, y: -500, width: 5000, height: 4000 }, { at: [0, 0], parent: sheet, page: 'page_1' })
 *   d.json()                                   // the text of the file, for `choose` or `opencalque.open`
 *
 * It writes only plain JSON and imports nothing of the app, so a test and a probe in the browser
 * build the same drawing. Every method returns the id of what it added; `node(...)` adds anything
 * else, as the format has it (docs/FORMAT.md, schema/).
 */

type Point = [number, number]
type Extra = Record<string, unknown> & { parent?: string | null; id?: string; name?: string }

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

/** The n-th `order` key, in increasing order, as fractional indexing writes them ('a0' … 'az', 'b00' …). */
export function orderKey(n: number): string {
  if (n < 62) return 'a' + DIGITS[n]
  const m = n - 62
  if (m < 62 * 62) return 'b' + DIGITS[Math.floor(m / 62)] + DIGITS[m % 62]
  throw new Error('Too many nodes under one parent for orderKey.')
}

export class Building {
  readonly nodes: Record<string, Record<string, unknown>> = {}
  readonly layers: Record<string, Record<string, unknown>> = { layer_1: { id: 'layer_1', name: 'Layer 1', order: 'a0' } }
  readonly extra: Record<string, unknown> = {}
  /** The page new nodes go on unless given a `parent`. */
  page1 = 'page_1'
  private counts = new Map<string, number>()
  private next = 0

  constructor() {
    this.nodes.page_1 = { id: 'page_1', type: 'page', name: 'Page 1', parent: null, order: 'a0' }
    this.counts.set('null', 1)
  }

  private order(parent: string | null): string {
    const key = String(parent)
    const n = this.counts.get(key) ?? 0
    this.counts.set(key, n + 1)
    return orderKey(n)
  }

  /** Adds a node of any type; `parent` defaults to the first page, `layer` to Layer 1 (left out of pages, levels and groups). */
  node(type: string, fields: Extra = {}): string {
    const id = fields.id ?? `${type}_${++this.next}`
    const parent = fields.parent === undefined ? (type === 'page' ? null : this.page1) : fields.parent
    const layered = !['page', 'level', 'group'].includes(type)
    this.nodes[id] = { type, order: this.order(parent), ...(layered ? { layer: 'layer_1' } : {}), ...fields, id, parent }
    return id
  }

  page(name: string, fields: Extra = {}): string {
    return this.node('page', { name, parent: null, ...fields })
  }

  /** A level of the building, on the first page unless given a `parent`. */
  level(name: string, fields: Extra = {}): string {
    return this.node('level', { name, height: 2700, ...fields })
  }

  /** `count` levels named 'Level 0', 'Level 1'…, bottom first. */
  levels(count: number, fields: Extra = {}): string[] {
    return Array.from({ length: count }, (_, i) => this.level(`Level ${i}`, fields))
  }

  wall(a: Point, b: Point, fields: Extra = {}): string {
    return this.node('wall', { a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, height: 2700, ...fields })
  }

  /** Walls through the points in turn, closed back to the first: a room's outline. Returns their ids. */
  walls(points: Point[], fields: Extra = {}): string[] {
    return points.map((p, i) => this.wall(p, points[(i + 1) % points.length], fields))
  }

  /** Four walls around a rectangle, from its corner (x, y). */
  box(x: number, y: number, width: number, height: number, fields: Extra = {}): string[] {
    return this.walls([[x, y], [x + width, y], [x + width, y + height], [x, y + height]], fields)
  }

  /** A room: a name at a point inside walls, its floor found from them (`roomAt`). */
  room(name: string, x: number, y: number, fields: Extra = {}): string {
    return this.node('room', { name, x, y, ...fields })
  }

  /** A door (or, with `kind: 'arch.window'`, a window) at a point of a wall's middle, turned along it. */
  door(x: number, y: number, fields: Extra = {}): string {
    return this.node('parametric', { kind: 'arch.door', props: { width: 900 }, x, y, rotation: 0, ...fields })
  }

  rect(x: number, y: number, width: number, height: number, fields: Extra = {}): string {
    return this.node('rect', { x, y, width, height, ...fields })
  }

  group(name: string, fields: Extra = {}): string {
    return this.node('group', { name, ...fields })
  }

  /** A sheet of paper, A3 landscape at 1:100 unless told otherwise, from its corner (x, y) in mm of the drawing. */
  sheet(name: string, x = 0, y = 0, fields: Extra = {}): string {
    return this.node('paper', { name, x, y, width: 42000, height: 29700, scale: 100, ...fields })
  }

  /** A plan view: the part `area` of a plan, drawn at `at`. On another page (`parent`), say whose plan it shows with `page` (a page's id, or a level's where the plan has levels); `scale` 2 draws it twice as large. */
  planView(name: string, area: { x: number; y: number; width: number; height: number }, { at = [0, 0] as Point, ...fields }: Extra & { at?: Point } = {}): string {
    return this.node('planview', { name, area, x: at[0], y: at[1], ...fields })
  }

  /** The drawing, as an object. */
  document(): Record<string, unknown> {
    return { format: 'opencalque', version: 18, id: 'doc_test', name: 'Test', unit: 'mm', layers: this.layers, nodes: this.nodes, ...this.extra }
  }

  /** The text of the file, to open with `choose(...)` in a test or `opencalque.open(...)` in a probe. */
  json(): string {
    return JSON.stringify(this.document())
  }
}

/** A drawing to build: one page, one layer, nothing on them yet. */
export const building = () => new Building()
