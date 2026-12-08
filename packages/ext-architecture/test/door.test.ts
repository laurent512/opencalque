import type { Primitive } from '@opencalque/core'
import { describe, expect, it } from 'vitest'
import { door } from '../src/openings'
import { doorSolids } from '../src/openingSolids'

/** A double door whose leaves differ (#90): a leaf and a half, its main leaf on the side its hinge says. */

const DEFAULTS = Object.fromEntries(door.params.map((p) => [p.key, p.default]))
const props = (more: Record<string, unknown>) => ({ ...DEFAULTS, width: 1300, type: 'Double', ...more })
const env = { wallThickness: 200 }

/** Each leaf on the plan, drawn heavy from its hinge: where its hinge is along the wall, and how long it is. */
function leaves(more: Record<string, unknown>) {
  return door
    .build(props(more), env)
    .filter((p): p is Extract<Primitive, { kind: 'path' }> => p.kind === 'path' && p.strokeWidth === 2)
    .map(({ points: [a, b] }) => ({ hinge: Math.round(a.x), length: Math.round(Math.hypot(b.x - a.x, b.y - a.y)) }))
    .sort((a, b) => a.hinge - b.hinge)
}

describe('a double door', () => {
  it('has two equal leaves unless its split says otherwise', () => {
    expect(leaves({})).toEqual([
      { hinge: 0, length: 650 },
      { hinge: 1300, length: 650 },
    ])
    expect(leaves({ split: undefined })).toEqual(leaves({}))
  })

  it('has its main leaf as wide as its split, on the side its hinge says', () => {
    expect(leaves({ split: 70 })).toEqual([
      { hinge: 0, length: 910 },
      { hinge: 1300, length: 390 },
    ])
    expect(leaves({ split: 70, hinge: 'Right' })).toEqual([
      { hinge: 0, length: 390 },
      { hinge: 1300, length: 910 },
    ])
    // Neither leaf vanishes, whatever a file says.
    expect(Math.min(...leaves({ split: 100 }).map((l) => l.length))).toBeGreaterThan(0)
    expect(leaves({ split: 0 })[0].length).toBeLessThan(leaves({ split: 10 })[0].length)
    expect(leaves({ split: 'nonsense' })).toEqual(leaves({}))
  })

  it('offers its hinge only once its leaves differ', () => {
    const hinge = door.params.find((p) => p.key === 'hinge')!
    expect(hinge.shown!(props({}))).toBe(false)
    expect(hinge.shown!(props({ split: 70 }))).toBe(true)
    expect(door.params.find((p) => p.key === 'split')!.shown!(props({ type: 'Single' }))).toBe(false)
  })

  it('is seen from in front parted where its leaves meet', () => {
    const parting = (more: Record<string, unknown>) =>
      door
        .front!(props(more))
        .filter((p): p is Extract<Primitive, { kind: 'path' }> => p.kind === 'path' && !p.closed && p.points[0].x === p.points[1].x)
        .map((p) => Math.round(p.points[0].x))
    expect(parting({})).toEqual([650])
    expect(parting({ split: 70 })).toEqual([910])
    expect(parting({ split: 70, hinge: 'Right' })).toEqual([390])
  })

  it('has its leaves in 3D as wide as on the plan', () => {
    // Each leaf's slab, opened at 90°: as deep out of the wall as it is wide.
    const reach = (more: Record<string, unknown>) =>
      doorSolids(props(more), env)
        .filter((s) => s.side === 1 && !s.finish)
        .map((s) => Math.round(Math.max(...s.outline.map((p) => p.y)) - 100))
        .sort((a, b) => a - b)
    expect(reach({ split: 70 })).toEqual([360, 880])
  })
})
