import { describe, expect, it } from 'vitest'
import { applyOps, countedAreas } from '../src'
import { houseDoc, wall } from './support/house'

/** A building of 10 × 6 m drawn round by a rectangle, with a shaft, a round void and a room in it. */
const doc = houseDoc([
  { type: 'rect', id: 'outline', name: 'Floor 2', x: 0, y: 0, width: 10000, height: 6000, counted: 'add' },
  { type: 'rect', id: 'shaft', name: 'Lift shaft', x: 1000, y: 1000, width: 2000, height: 1500, counted: 'less' },
  { type: 'ellipse', id: 'void', cx: 5000, cy: 3000, rx: 500, ry: 500, counted: 'less' },
  { type: 'polyline', id: 'terrace', name: 'Terrace', points: [{ x: 0, y: 7000 }, { x: 4000, y: 7000 }, { x: 0, y: 10000 }], closed: true, counted: 'add' },
  { type: 'rect', id: 'plain', x: 0, y: 0, width: 5000, height: 5000 },
  { type: 'polyline', id: 'open', points: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 0, y: 3000 }], counted: 'add' },
  wall('n', [20000, 0], [24000, 0], 100),
  wall('e', [24000, 0], [24000, 3000], 100),
  wall('s', [24000, 3000], [20000, 3000], 100),
  wall('w', [20000, 3000], [20000, 0], 100),
  { type: 'room', id: 'stair', name: 'Stairs', x: 22000, y: 1500, counted: 'less' },
  { type: 'room', id: 'lost', name: 'Nowhere', x: 90000, y: 90000, counted: 'add' },
])
const of = (id: string, from = doc) => countedAreas(from, 'page_1').find((one) => one.id === id)

describe('countedAreas', () => {
  it('lists only what is marked, in the order of the drawing', () => {
    expect(countedAreas(doc, 'page_1').map((one) => one.id)).toEqual(['outline', 'shaft', 'void', 'terrace', 'stair'])
  })
  it('gives the area of a shape added in square metres', () => {
    expect(of('outline')).toEqual({ id: 'outline', name: 'Floor 2', area: 60, from: { shape: 'rect', a: 10, b: 6 } })
    expect(of('terrace')?.area).toBe(6)
  })
  it('gives the area of one taken away below zero', () => {
    expect(of('shaft')?.area).toBe(-3)
  })
  it('rounds to two decimals', () => {
    expect(of('void')?.area).toBe(-0.79)
  })
  it('says no name as an empty one', () => {
    expect(of('void')?.name).toBe('')
  })
  it('takes the floor inside its walls for a room', () => {
    expect(of('stair')).toEqual({ id: 'stair', name: 'Stairs', area: -11.31 })
  })
  it('leaves out what is hidden', () => {
    expect(of('shaft', applyOps(doc, [{ op: 'update_node', id: 'shaft', patch: { visible: false } }]))).toBeUndefined()
  })
  it('leaves out a shape that is not closed and a room no wall goes round', () => {
    expect(of('open')).toBeUndefined()
    expect(of('lost')).toBeUndefined()
  })
  it('lists nothing on a page with nothing marked', () => {
    expect(countedAreas(houseDoc([]), 'page_1')).toEqual([])
  })
})
