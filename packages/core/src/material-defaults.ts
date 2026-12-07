import type { Registry } from './registry'
import type { Document, Node, NodeOf } from './schema'

/*
 * What walls and floors are made of. A wall or a floor of no material of its own (or of one the
 * drawing does not have) is not specified yet: a wall is drawn in white (`UNSPECIFIED_WALL_FILL`),
 * a floor in the light tint rooms are drawn with, on the screen as on paper, so that what is left to
 * say shows and nothing changes on export (the owner's choice). There is no default material: the
 * wall tool draws walls of the material last chosen for it (`wallMaterial` in the editor's store).
 */

/** The colour a wall of no material is drawn in, everywhere: white, as walls are (`WALL_FILL`), for the lists that show it. */
export const UNSPECIFIED_WALL_FILL = '#ffffff'

/** The material a wall is made of, when it is one the drawing has; none when it is not specified. */
export function wallMaterialOf(doc: Document, wall: { material?: string }): string | undefined {
  return wall.material && doc.materials?.[wall.material] ? wall.material : undefined
}

/** Whether a node is made of a material as a wall is: a wall, or an object whose kind is (a column, `ParametricKind.material`). */
export function madeLikeWall(node: Node | undefined, registry: Registry): node is NodeOf<'wall'> | NodeOf<'parametric'> {
  return node?.type === 'wall' || (node?.type === 'parametric' && !!registry.parametric.get(node.kind)?.material)
}

/** The material a room's floor is made of, when it is one the drawing has; none when it is not specified. */
export function floorMaterialOf(doc: Document, room: { material?: string }): string | undefined {
  return room.material && doc.materials?.[room.material] ? room.material : undefined
}
