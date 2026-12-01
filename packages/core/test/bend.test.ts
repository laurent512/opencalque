import { describe, expect, it } from 'vitest'
import { applyOps, buildScene, createDocument, dist, Registry, snapOpeningToWall, type Op, type Vec2 } from '../src'

/** A door or a window in a curved wall is drawn along the curve, its ends at the ends of its gap. */

// A window 1200 wide that draws its frame as a box across the wall, and a pane along its middle.
const registry = new Registry().use({
  id: 'test',
  name: 'Test',
  version: '1',
  activate: (api) =>
    api.registerParametric({
      kind: 'test.window',
      label: 'Window',
      params: [{ key: 'width', label: 'Width', type: 'number', default: 1200 }],
      build: (props) => [
        { kind: 'path', points: [{ x: 0, y: -100 }, { x: props.width, y: -100 }, { x: props.width, y: 100 }, { x: 0, y: 100 }], closed: true },
        { kind: 'path', points: [{ x: 0, y: 0 }, { x: props.width, y: 0 }] },
      ],
      opening: (props) => ({ from: 0, to: props.width as number }),
    }),
})

const add = (node: Record<string, unknown>): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } }) as Op
const wall = (bulge?: number) => applyOps(createDocument(), [add({ type: 'wall', id: 'w', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 200, ...(bulge ? { bulge } : {}) })])

function placed(bulge?: number) {
  const doc = wall(bulge)
  const at = snapOpeningToWall(doc, 'page_1', registry, { kind: 'test.window', props: {} }, { x: 2000, y: bulge ? -1950 : 0 }, 200, 1)!
  const withWindow = applyOps(doc, [add({ type: 'parametric', id: 'win', kind: 'test.window', props: {}, ...at })])
  return buildScene(withWindow, 'page_1', registry).find((item) => item.id === 'win')!.prims as any[]
}

describe('an opening in a curved wall', () => {
  it('draws its pane along the arc of the middle of the wall, its ends where they were', () => {
    // A half circle of radius 2000 about (2000, 0), bowing upwards.
    const pane = placed(-2000).find((p) => p.kind === 'path' && !p.closed).points as Vec2[]
    expect(pane.length).toBeGreaterThan(10)
    const centre = { x: 2000, y: 0 }
    for (const p of pane) expect(dist(p, centre)).toBeCloseTo(2000, 0)
    // Its ends are 1200 apart, as the straight window's were: it spans the same gap.
    expect(dist(pane[0], pane[pane.length - 1])).toBeCloseTo(1200, 0)
  })

  it('keeps the box of its frame across the wall: its sides on the two faces', () => {
    const frame = placed(-2000).filter((p) => p.kind === 'path' && p.closed).at(-1).points as Vec2[]
    const radii = frame.map((p) => dist(p, { x: 2000, y: 0 }))
    expect(Math.min(...radii)).toBeCloseTo(1900, 0)
    expect(Math.max(...radii)).toBeCloseTo(2100, 0)
  })

  it('is drawn straight in a straight wall, as before', () => {
    expect(placed().find((p) => p.kind === 'path' && !p.closed).points).toHaveLength(2)
  })
})
