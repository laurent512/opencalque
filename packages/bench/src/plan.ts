import { applyOps, createDocument, type Document, type Op } from '@opencalque/core'

/*
 * A plan made for measuring, of the size asked for: flats side by side, each of two rooms between
 * five walls, with a front door, a door between the rooms, two windows, a sofa and a table in a
 * group, a bed, the two rooms and two dimensions; and a sun beside them when asked for. Built from
 * numbers alone, so that it is the same plan on every computer and in every version that reads it.
 */
export interface PlanOptions {
  /** How many flats. */
  flats: number
  /** A sun beside the building, which draws its shade. */
  sun?: boolean
}

const W = 8000
const H = 6000

export function syntheticPlan({ flats, sun = false }: PlanOptions): Document {
  const ops: Op[] = []
  const add = (node: Record<string, unknown>) => ops.push({ op: 'add_node', node: { parent: 'page_1', ...node } } as Op)
  const columns = Math.ceil(Math.sqrt(flats))
  for (let i = 0; i < flats; i++) {
    const [ox, oy] = [(i % columns) * (W + 2000), Math.floor(i / columns) * (H + 2000)]
    const p = (x: number, y: number) => ({ x: ox + x, y: oy + y })
    const wall = (name: string, a: [number, number], b: [number, number]) => add({ type: 'wall', id: `f${i}-${name}`, a: p(...a), b: p(...b), thickness: 200 })
    wall('top', [0, 0], [W, 0])
    wall('right', [W, 0], [W, H])
    wall('bottom', [W, H], [0, H])
    wall('left', [0, H], [0, 0])
    wall('partition', [W / 2, 0], [W / 2, H])
    const object = (name: string, kind: string, at: [number, number], rotation: number, props: Record<string, unknown> = {}, parent?: string) =>
      add({ type: 'parametric', id: `f${i}-${name}`, kind, props, ...p(...at), rotation, ...(parent ? { parent } : {}) })
    object('front-door', 'arch.door', [W / 4, H], 0, { width: 900 })
    object('inner-door', 'arch.door', [W / 2, H / 2], 90, { width: 800 })
    object('window-1', 'arch.window', [W / 4, 0], 0, { width: 1200 })
    object('window-2', 'arch.window', [(3 * W) / 4, 0], 0, { width: 1200 })
    add({ type: 'group', id: `f${i}-living`, name: 'Living' })
    object('sofa', 'arch.sofa', [1200, 1500], 0, {}, `f${i}-living`)
    add({ type: 'rect', id: `f${i}-table`, parent: `f${i}-living`, ...p(1200, 3000), width: 1200, height: 800 })
    object('bed', 'furn.bed', [5200, 1500], 0)
    add({ type: 'room', id: `f${i}-room-1`, ...p(W / 4, (2 * H) / 3) })
    add({ type: 'room', id: `f${i}-room-2`, ...p((3 * W) / 4, (2 * H) / 3) })
    add({ type: 'dimension', id: `f${i}-width`, a: p(0, 0), b: p(W, 0), offset: -800 })
    add({ type: 'dimension', id: `f${i}-depth`, a: p(0, 0), b: p(0, H), offset: 800 })
  }
  if (sun) add({ type: 'sun', id: 'sun', x: -6000, y: -6000, date: '2026-03-21', time: '15:00' })
  return applyOps(createDocument('Bench'), ops)
}
