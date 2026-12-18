import { leavesOf, levelAbove, levelBelow } from './document'
import { applyTransform, type Vec2 } from './geometry'
import type { Registry } from './registry'
import type { Document, Node, NodeOf } from './schema'
import { heightAboveFloor, propsInPlace } from './walls/mount'

/*
 * What goes through the floors of a building: stairs, and openings through a floor or a ceiling
 * (`ParametricKind.stairwell`). The 3D (`massing`) and sections (`elevation.ts`) read the same cuts.
 * Two of them may lie over one another (a stair drawn on both of its floors, up on one and down on
 * the other, as plans draw it): they are taken out together (`opened`), never listed as holes one
 * beside the other, which a renderer fills in again.
 */

/** An opening through a floor, placed on the plan. */
export interface PlacedWell {
  outline: Vec2[]
  way: 'up' | 'down' | 'floor'
  depth: number
}

/** The opening an object goes through to another floor (`ParametricKind.stairwell`), placed on the plan; null when none. */
export function stairwellOf(doc: Document, node: NodeOf<'parametric'>, registry: Registry): PlacedWell | null {
  const kind = registry.parametric.get(node.kind)
  if (!kind?.stairwell) return null
  try {
    const well = kind.stairwell(propsInPlace(doc, node, registry))
    if (!well || well.outline.length < 3) return null
    // From the floor it is drawn on: less deep for one raised over it.
    const depth = Number(well.depth) - (heightAboveFloor(node, registry) ?? 0)
    if (well.way === 'down' && !(depth > 0)) return null
    const way = well.way === 'down' || well.way === 'floor' ? well.way : 'up'
    return { outline: well.outline.map((p) => applyTransform(p, node)), way, depth: way === 'down' ? depth : 0 }
  } catch {
    return null
  }
}

/** The openings of the plan `plan` that go one of `ways`, as shown (`seen`). */
function wellsOn(doc: Document, plan: string, registry: Registry, seen: (node: Node) => boolean, ways: PlacedWell['way'][]): Vec2[][] {
  return leavesOf(doc, plan).flatMap((leaf) => {
    if (leaf.type !== 'parametric' || !registry.parametric.get(leaf.kind)?.stairwell || !seen(leaf)) return []
    const well = stairwellOf(doc, leaf, registry)
    return well && ways.includes(well.way) ? [well.outline] : []
  })
}

/**
 * What the level over `pageId` has going through its floor (an opening through it, a stair going
 * down), as shown (`seen`): cut out of the ceilings of `pageId`. None for a plan that is not a
 * level, or the highest.
 */
export function floorCuts(doc: Document, pageId: string, registry: Registry, seen: (node: Node) => boolean): Vec2[][] {
  const level = doc.nodes[pageId]
  const over = level?.type === 'level' ? levelAbove(doc, level) : undefined
  return over ? wellsOn(doc, over.id, registry, seen, ['floor', 'down']) : []
}

/**
 * What goes through the slabs of `pageId`, as shown (`seen`): its own stairs and openings going
 * through the floor or down from it, and on a level, those of the level under it going up (a
 * stair, a ceiling opening), which come up through its floor.
 */
export function slabCuts(doc: Document, pageId: string, registry: Registry, seen: (node: Node) => boolean): Vec2[][] {
  const under = levelBelow(doc, pageId)
  return [...wellsOn(doc, pageId, registry, seen, ['floor', 'down']), ...(under ? wellsOn(doc, under.id, registry, seen, ['up']) : [])]
}
