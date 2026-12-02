import { describe, expect, it } from 'vitest'
import { standardRegistry } from '@opencalque/warehouse'
import { drag, scenariosOf, syntheticPlan } from '../src'

/*
 * The work a step of a gesture may do, counted rather than timed, so that it is the same on every
 * computer: on a plan of six flats with a sun, how many items of the scene each step draws again,
 * and how many shades it works out. A budget is never raised without saying why; each stage of
 * docs/INCREMENTAL.md lowers those it was meant to lower, down to what the step needs (`needs`).
 *
 * Today (stage 0): a sun is drawn from every object, so every step works out its shade; and walls,
 * rooms and objects are drawn from every object placed, so moving one draws them all again.
 */
const BUDGETS: Record<string, { itemsDrawn: number; shades: number; needs: string }> = {
  'drag a dimension': { itemsDrawn: 2, shades: 1, needs: 'the dimension, and no shade: a dimension casts none' },
  'drag an object': { itemsDrawn: 79, shades: 1, needs: 'the object; the shade once the drag ends' },
  'drag a wall': { itemsDrawn: 81, shades: 1, needs: 'the wall, the walls joined to it, the doors in it and the rooms beside it' },
  'drag a group': { itemsDrawn: 79, shades: 1, needs: 'the group; the shade once the drag ends' },
  'drag everything': { itemsDrawn: 91, shades: 1, needs: 'everything, the shade once the drag ends' },
}

describe('a step of a gesture on six flats with a sun', () => {
  const registry = standardRegistry()
  const doc = syntheticPlan({ flats: 6, sun: true })
  for (const scenario of scenariosOf(doc, registry)) {
    it(`${scenario.name}: draws no more than its budget`, () => {
      const budget = BUDGETS[scenario.name]
      expect(budget, `a budget for "${scenario.name}"`).toBeDefined()
      const measured = drag(doc, scenario.nodes, registry, 3)
      expect(measured.itemsDrawn, `items drawn again (needed: ${budget.needs})`).toBeLessThanOrEqual(budget.itemsDrawn)
      expect(measured.shades, 'shades worked out').toBeLessThanOrEqual(budget.shades)
    })
  }
})
