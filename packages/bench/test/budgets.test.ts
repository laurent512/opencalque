import { describe, expect, it } from 'vitest'
import { standardRegistry } from '@opencalque/warehouse'
import { drag, scenariosOf, syntheticPlan } from '../src'

/*
 * The work a step of a gesture may do, counted rather than timed, so that it is the same on every
 * computer: on a plan of six flats with a sun, how many items of the scene each step draws again,
 * how many shades it works out, and how many the release works out. A budget is never raised
 * without saying why; each stage of docs/INCREMENTAL.md lowers those it was meant to lower.
 *
 * Before stage 3, every step worked out the shade (a sun was drawn from every object) and drew
 * again every wall, room and object (they were drawn from every object placed): 79 items for an
 * object dragged. They are now drawn again where something they are drawn from changed, and the
 * screen paints the shade from the shadow of each thing (`live`): no exact shade is worked out,
 * neither during the gesture nor at its release. Each step draws the sun again, one item more than
 * when the shade waited for the release: what is raised can be anything a component holds, so a
 * sun is drawn from every type, and finds its plan raised the same when nothing raised changed.
 */
const BUDGETS: Record<string, { itemsDrawn: number; shades: number; releaseShades: number; needs: string }> = {
  'drag a dimension': { itemsDrawn: 2, shades: 0, releaseShades: 0, needs: 'the dimension, and the sun, whose plan is raised again to find it the same' },
  'drag an object': { itemsDrawn: 7, shades: 0, releaseShades: 0, needs: 'the object, the rooms it stands in and the walls near it; the shade painted, never worked out' },
  'drag a wall': { itemsDrawn: 29, shades: 0, releaseShades: 0, needs: 'the wall, the walls joined to it and to those, the doors in them and the rooms beside them' },
  'drag a group': { itemsDrawn: 5, shades: 0, releaseShades: 0, needs: 'the group and what stands near what it holds; the shade painted, never worked out' },
  'drag everything': { itemsDrawn: 91, shades: 0, releaseShades: 0, needs: 'everything, the sun drawn where it is with the shade it had; the shade painted, never worked out' },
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
      expect(measured.shades, 'shades worked out during the gesture').toBeLessThanOrEqual(budget.shades)
      expect(measured.releaseShades, 'shades worked out at the release').toBeLessThanOrEqual(budget.releaseShades)
    })
  }
})
