import { DEFAULT_MATERIAL, type Document } from './schema'

/*
 * What walls and floors are made of. A wall or a floor of no material of its own is of a built-in
 * one, always: masonry (`DEFAULT_MATERIAL`, white) and screed (`FLOOR_MATERIAL`, the light tint
 * rooms are drawn with), each drawn as it is until it is changed, which puts it in the drawing's
 * materials. The drawing may say which material the walls and floors drawn next are given
 * (`settings.defaults`): a default is for what is drawn from then on, and changes nothing drawn
 * already (the owner's choice).
 */

/** The built-in material floors of no material of their own are made of: a screed, of the light tint rooms are drawn with. */
export const FLOOR_MATERIAL = 'floor'

/** The material walls drawn next are given: the one the drawing says, when it has it, else the built-in masonry. */
export function wallDefault(doc: Document): string {
  const id = doc.settings?.defaults?.walls
  return id && doc.materials?.[id] ? id : DEFAULT_MATERIAL
}

/** The material floors of rooms made next are given: the one the drawing says, when it has it, else the built-in screed. */
export function floorDefault(doc: Document): string {
  const id = doc.settings?.defaults?.floors
  return id && doc.materials?.[id] ? id : FLOOR_MATERIAL
}

/** The material a wall is made of: its own, when the drawing has it, else the built-in masonry. */
export function wallMaterialOf(doc: Document, wall: { material?: string }): string {
  return wall.material && doc.materials?.[wall.material] ? wall.material : DEFAULT_MATERIAL
}

/** The material a room's floor is made of: its own, when the drawing has it, else the built-in screed. */
export function floorMaterialOf(doc: Document, room: { material?: string }): string {
  return room.material && doc.materials?.[room.material] ? room.material : FLOOR_MATERIAL
}

/** What a wall drawn now is given of a material: the default for walls, said only when it is not the built-in one. */
export function newWallMaterial(doc: Document): { material?: string } {
  const id = wallDefault(doc)
  return id === DEFAULT_MATERIAL ? {} : { material: id }
}

/** What a room made now is given of a material: the default for floors, said only when it is not the built-in one. */
export function newFloorMaterial(doc: Document): { material?: string } {
  const id = floorDefault(doc)
  return id === FLOOR_MATERIAL ? {} : { material: id }
}
