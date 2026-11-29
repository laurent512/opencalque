import { DEFAULT_MATERIAL, type Document } from './schema'

/*
 * What a wall or a floor of no material of its own is made of: the material the drawing gives
 * walls by default, and the one it gives floors (`settings.defaults`), which may be any of its
 * materials (the owner's choice: being the default is a role, not a material). Until it says, two
 * built-in materials: the wall one (`DEFAULT_MATERIAL`, white) and the floor one
 * (`FLOOR_MATERIAL`, the light tint rooms are drawn with), each drawn as it is until it is changed,
 * which puts it in the drawing's materials.
 */

/** The built-in material floors of no material are made of until the drawing says another: the light tint rooms are drawn with. */
export const FLOOR_MATERIAL = 'floor'

/** The material walls of none are made of: the one the drawing says, when it has it, else the built-in wall one. */
export function wallDefault(doc: Document): string {
  const id = doc.settings?.defaults?.walls
  return id && doc.materials?.[id] ? id : DEFAULT_MATERIAL
}

/** The material floors of none are made of: the one the drawing says, when it has it, else the built-in floor one. */
export function floorDefault(doc: Document): string {
  const id = doc.settings?.defaults?.floors
  return id && doc.materials?.[id] ? id : FLOOR_MATERIAL
}

/** The material a wall is made of: its own, when the drawing has it, else the default for walls. */
export function wallMaterialOf(doc: Document, wall: { material?: string }): string {
  return wall.material && doc.materials?.[wall.material] ? wall.material : wallDefault(doc)
}

/** The material a room's floor is made of: its own, when the drawing has it, else the default for floors. */
export function floorMaterialOf(doc: Document, room: { material?: string }): string {
  return room.material && doc.materials?.[room.material] ? room.material : floorDefault(doc)
}
