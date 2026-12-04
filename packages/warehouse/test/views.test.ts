import { describe, expect, it } from 'vitest'
import { applyOps, boundsOf, buildScene, createDocument, type Bounds, type ParametricKind, type Primitive } from '@opencalque/core'
import { standardRegistry } from '../src'

/*
 * Every object that ships is drawn three ways, by lists nothing ties together: its plan (`draw`),
 * its elevations (`front`, `side`, `back`) and its solids in 3D (`solids`). Here they are held to
 * one another, at the sizes an object is offered at and far from them, since a person makes a shrub
 * of a tree and a bench of a table. Only what is nearly always a mistake fails: an elevation wider
 * or narrower than the plan, a 3D taller or lower than the elevation, an object standing free that
 * an elevation from behind draws as a box. How each view should look is a matter of eye, not of
 * test: `.claude/skills/objects/SKILL.md` says it, and `pnpm objects <kind>` draws the views.
 */

/** Kinds held back from a rule, by why. A known fault is written here until it is mended. */
const EXCEPT: Record<string, { kinds: string[]; from: 'widths' | 'behind' }> = {
  // Against two walls, never seen from behind.
  'in a corner': { kinds: ['arch.sofa.corner'], from: 'behind' },
  // Known: its mirrors stand out on the plan and not from the side.
  'car mirrors': { kinds: ['out.car'], from: 'widths' },
  // Known: its chairs are pulled out on the plan and tucked in from the side.
  'table chairs': { kinds: ['furn.table'], from: 'widths' },
  // Known: made shorter than its pillows and blanket, the blanket's folded corner draws past its foot.
  'bed blanket': { kinds: ['furn.bed', 'furn.bed.single'], from: 'widths' },
  // Known: its front keeps a bowl 240 mm wide however narrow it is made.
  'wall-hung bowl': { kinds: ['arch.toilet.wallhung'], from: 'widths' },
  // Known: made small with an open hearth, its front stays wider than its plan.
  'fireplace hearth': { kinds: ['arch.fireplace'], from: 'widths' },
  // Known: nothing draws it from behind.
  'car behind': { kinds: ['out.car'], from: 'behind' },
}
const excepted = (kind: string, from: 'widths' | 'behind') => Object.values(EXCEPT).some((e) => e.from === from && e.kinds.includes(kind))

const registry = standardRegistry()

/** How far two views may disagree, in mm: a part of the size, and a little more for small objects. */
const slack = (size: number) => 30 + size * 0.06

/** The parameters at their defaults, then the lengths smaller, larger, and stretched one way then the other, and each other choice of a list, and each ready configuration, at every one of those sizes. */
function variants(kind: ParametricKind): [string, Record<string, unknown>][] {
  const defaults = Object.fromEntries(kind.params.map((p) => [p.key, p.default]))
  const lengths = kind.params.filter((p) => p.unit === 'length' && typeof p.default === 'number' && p.default > 0).map((p) => p.key)
  const scaled = (by: (i: number) => number) => ({ ...defaults, ...Object.fromEntries(lengths.map((key, i) => [key, Math.round((defaults[key] as number) * by(i))])) })
  const list: [string, Record<string, unknown>][] = [['defaults', defaults]]
  if (lengths.length > 0) list.push(['smaller', scaled(() => 0.4)], ['larger', scaled(() => 2)])
  if (lengths.length > 1) list.push(['first long', scaled((i) => (i === 0 ? 2 : 0.4))], ['first short', scaled((i) => (i === 0 ? 0.4 : 2))])
  const choices = kind.params.flatMap((p) => (p.options ?? []).filter((option) => option !== p.default).map((option) => [p.key, option] as const))
  // Its ready configurations (a base unit with a sink, a hob, a dishwasher) at every one of those sizes too.
  const models = (kind.models ?? []).flatMap((model) => list.map(([name, props]): [string, Record<string, unknown>] => [`${name}, ${model.label}`, { ...props, ...model.props }]))
  return [...list, ...choices.flatMap(([key, option]) => list.map(([name, props]): [string, Record<string, unknown>] => [`${name}, ${option}`, { ...props, [key]: option }])), ...models]
}

/** What the plan draws of it, its words left out, placed at the origin as the drawing places it. */
function planOf(kind: ParametricKind, props: Record<string, unknown>): Bounds {
  const doc = applyOps(createDocument('Object'), [{ op: 'add_node', node: { type: 'parametric', id: 'o', parent: 'page_1', kind: kind.kind, props, x: 0, y: 0 } as never }])
  return boundsOf(buildScene(doc, 'page_1', registry).find((item) => item.id === 'o')!.prims.filter((p) => p.kind !== 'text'))!
}
const drawn = (prims: Primitive[] | undefined) => (prims ? boundsOf(prims.filter((p) => p.kind !== 'text')) : null)
const near = (a: number, b: number) => Math.abs(a - b) <= slack(Math.max(a, b))

/** What stands on the floor and is drawn in elevations: furniture, trees, cars. Not openings, nor what is fixed on a wall. */
const standing = [...registry.parametric.values()].filter((kind) => kind.height && !kind.opening && kind.mount?.on !== 'wall' && !kind.drawnBy)
const cases = standing.flatMap((kind) => variants(kind).map(([name, props]) => [kind.kind, name, kind, registry.resolveProps(kind, props)] as const))

describe('every object that stands, at every size', () => {
  it.each(cases.filter(([id]) => !excepted(id, 'widths')))('%s (%s): its elevations are as wide as its plan', (_, __, kind, props) => {
    const plan = planOf(kind, props)
    const [wide, deep] = [plan.maxX - plan.minX, plan.maxY - plan.minY]
    for (const [view, box, across] of [
      ['front', drawn(kind.front?.(props)), wide],
      ['side', drawn(kind.side?.(props)), deep],
      ['back', drawn(kind.back?.(props)), wide],
    ] as const) {
      if (!box) continue
      const seen = box.maxX - box.minX
      expect(near(seen, across), `${view} is ${Math.round(seen)} mm across where the plan is ${Math.round(across)}`).toBe(true)
      // A stair going down is drawn down through the floor.
      if (kind.stairwell?.(props)?.way !== 'down') expect(box.maxY, `${view} goes below the floor`).toBeLessThanOrEqual(1)
    }
  })

  it.each(cases.filter(([, , kind]) => kind.solids))('%s (%s): its solids stand within its plan, as tall as its elevation', (_, __, kind, props) => {
    const solids = kind.solids!(props, {})
    expect(solids.length, 'no solids: it disappears from 3D views').toBeGreaterThan(0)
    const points = solids.flatMap((solid) => [...solid.outline, ...(solid.upper ?? [])])
    expect(points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)), 'a point of its solids is not a number').toBe(true)
    expect(solids.every((s) => Number.isFinite(s.bottom) && Number.isFinite(s.top) && s.top > s.bottom), 'a slab with no height is left out of 3D views').toBe(true)
    const plan = planOf(kind, props)
    const box = boundsOf([{ kind: 'path', points, closed: true } as Primitive])!
    const size = Math.max(plan.maxX - plan.minX, plan.maxY - plan.minY)
    for (const side of ['minX', 'minY'] as const) expect(plan[side] - box[side], `its solids reach past its plan (${side})`).toBeLessThanOrEqual(slack(size))
    for (const side of ['maxX', 'maxY'] as const) expect(box[side] - plan[side], `its solids reach past its plan (${side})`).toBeLessThanOrEqual(slack(size))
    const front = drawn(kind.front?.(props))
    const top = Math.max(...solids.map((s) => s.top))
    if (front) expect(near(top, -front.minY), `its solids are ${Math.round(top)} mm tall, its front ${Math.round(-front.minY)}`).toBe(true)
  })

  // An elevation draws what says nothing of a side as a box. What stands free is seen from every
  // side: from behind as well as in front, or a tree seen from behind is a rectangle.
  const free = standing.filter((kind) => !kind.mount && (kind.front || kind.side) && !excepted(kind.kind, 'behind'))
  it.each(free.map((kind) => [kind.kind, kind]))('%s, standing free, says how it looks from in front, from the side and from behind', (_, kind) => {
    expect([kind.front, kind.side, kind.back].map(Boolean), 'front, side, back').toEqual([true, true, true])
  })

  it('holds back only kinds that ship and still break the rule', () => {
    const listed = Object.values(EXCEPT).flatMap((e) => e.kinds)
    expect(listed.filter((kind) => !registry.parametric.has(kind))).toEqual([])
    // Mended, a kind comes off the list: what is held back from "behind" still has no back.
    const mended = Object.values(EXCEPT).flatMap((e) => (e.from === 'behind' ? e.kinds.filter((kind) => registry.parametric.get(kind)?.back) : []))
    expect(mended).toEqual([])
  })
})
