import { DEFAULT_MATERIAL, FLOOR_MATERIAL, ROOM_FILL, WALL_FILL, type Document, type Material, type Node, type Op, type Pattern, type Style } from '@opencalque/core'
import { msg, t } from './i18n'

/*
 * The materials that ship with the editor: what houses are built of, each drawn as plans usually
 * draw it. They are offered wherever a material is chosen, beside the drawing's own and not told
 * apart from them (the owner's choice), and come into the drawing the first time they are used or
 * changed (`materialInOps`), under an id of their own, so that a second use finds the first.
 */

/**
 * What a wall, or a floor of a material, keeps of a style: everything but the fill and pattern,
 * which are its material's. Undefined when nothing is left.
 */
export function withoutFill(style: Style | undefined): Style | undefined {
  if (!style) return undefined
  const { fill: _, pattern: __, ...rest } = style
  return Object.keys(rest).length > 0 ? rest : undefined
}

/**
 * The patch that takes off what a node drew of its own over its floor or its cut, which gives way to
 * its material's: a fill and a pattern of its style, and a hatch modifier, which would go on drawing
 * its strokes over the material's (as the floors of drawings made before materials did). Nothing
 * when it has none.
 */
export function unfilledPatch(node: Node): Record<string, unknown> {
  const patch: Record<string, unknown> = node.style && ('fill' in node.style || 'pattern' in node.style) ? { style: withoutFill(node.style) ?? null } : {}
  const modifiers = node.modifiers?.filter((modifier) => modifier.type !== 'hatch')
  if (node.modifiers && modifiers && modifiers.length !== node.modifiers.length) patch.modifiers = modifiers.length > 0 ? modifiers : null
  return patch
}

/** The families materials are listed under, in this order; what has none is among the others. */
export const MATERIAL_CATEGORIES: [id: string, name: string][] = [
  ['masonry', msg('Masonry')],
  ['wood', msg('Wood')],
  ['metal', msg('Metal and glass')],
  ['insulation', msg('Insulation')],
  ['plaster', msg('Plaster and render')],
  ['floors', msg('Floor finishes')],
  ['roofing', msg('Roofing')],
  ['ground', msg('Ground and outdoors')],
]
/** What the drawing has of no family: the materials made in it, listed first. */
export const OTHER_CATEGORY: [id: string, name: string] = ['other', msg('Custom')]

/** The families in the order they are listed: the drawing's own materials first. */
export const CATEGORY_ORDER: [id: string, name: string][] = [OTHER_CATEGORY, ...MATERIAL_CATEGORIES]

/** A material that ships: its id once in a drawing, its name in English (translated as it comes in), its family, its fill and its pattern. */
export interface ShippedMaterial {
  id: string
  name: string
  category: string
  fill: string
  pattern?: Pattern
}

const m = (id: string, name: string, category: string, fill: string, kind?: string, stroke?: string): ShippedMaterial => ({ id, name, category, fill, ...(kind ? { pattern: { kind, ...(stroke ? { stroke } : {}) } } : {}) })

/** The materials that ship, by family, each drawn as plans usually draw it. */
export const SHIPPED_MATERIALS: ShippedMaterial[] = [
  m('concrete', msg('Concrete'), 'masonry', '#d6d6d6', 'Concrete'),
  m('reinforced-concrete', msg('Reinforced concrete'), 'masonry', '#c9cacc', 'Concrete'),
  m('concrete-block', msg('Concrete block'), 'masonry', '#e3e3e3', 'Cross'),
  m('aerated-concrete', msg('Aerated concrete'), 'masonry', '#ebebe6', 'Sand'),
  m('brick', msg('Brick'), 'masonry', '#efc7b4', 'Lines'),
  m('stone', msg('Stone'), 'masonry', '#e6e1d6', 'Stone'),
  m('timber', msg('Timber'), 'wood', '#ecd6b0', 'Wood'),
  m('plywood', msg('Plywood'), 'wood', '#e9d3a8', 'Wood'),
  m('osb', msg('OSB'), 'wood', '#e3c98f', 'Aggregate'),
  m('steel', msg('Steel'), 'metal', '#d3d9e0', 'Steel'),
  m('aluminium', msg('Aluminium'), 'metal', '#e1e5ea', 'Steel'),
  m('zinc', msg('Zinc'), 'metal', '#c8cdd2', 'Lines'),
  m('glass', msg('Glass'), 'metal', '#e4f1f6', 'Glass'),
  m('mineral-wool', msg('Mineral wool'), 'insulation', '#fff6c9', 'Zigzag'),
  m('wood-fibre', msg('Wood fibre'), 'insulation', '#efe3c8', 'Zigzag'),
  m('insulation-board', msg('Insulation board'), 'insulation', '#f4f1de', 'Cross'),
  m('polystyrene', msg('Polystyrene'), 'insulation', '#f7f7f2', 'Dots'),
  m('plasterboard', msg('Plasterboard'), 'plaster', '#ffffff'),
  m('plaster', msg('Plaster'), 'plaster', '#fafafa'),
  m('render', msg('Render'), 'plaster', '#f0f0f0'),
  m('oak-parquet', msg('Oak parquet'), 'floors', '#dcc095', 'Planks'),
  m('herringbone-parquet', msg('Herringbone parquet'), 'floors', '#d9b98a', 'Herringbone'),
  // Marbles: the veins light on the dark ones, where the usual grey would not show.
  m('white-marble', msg('White marble'), 'floors', '#f3f1ec', 'Marble'),
  m('grey-marble', msg('Grey marble'), 'floors', '#cfcfcc', 'Marble', '#8d9096'),
  m('black-marble', msg('Black marble'), 'floors', '#3a3a3d', 'Marble', '#c9c9c9'),
  m('green-marble', msg('Green marble'), 'floors', '#5d7a68', 'Marble', '#d6e2d9'),
  m('pink-marble', msg('Pink marble'), 'floors', '#ead3cb', 'Marble', '#b8958a'),
  m('tiles', msg('Tiles'), 'floors', '#e8ebef', 'Tiles'),
  m('hexagonal-tiles', msg('Hexagonal tiles'), 'floors', '#e6e9ec', 'Hexagons'),
  m('polished-concrete', msg('Polished concrete'), 'floors', '#d9d9d6', 'Sand'),
  m('linoleum', msg('Linoleum'), 'floors', '#d8d2c4'),
  m('carpet', msg('Carpet'), 'floors', '#cfd8e6', 'Dots'),
  m('roof-tiles', msg('Roof tiles'), 'roofing', '#d9a48a', 'Bricks'),
  m('slate', msg('Slate'), 'roofing', '#a3aab0', 'Bricks'),
  m('earth', msg('Earth'), 'ground', '#dccbad', 'Earth'),
  m('gravel', msg('Gravel'), 'ground', '#e6e1d7', 'Gravel'),
  m('sand', msg('Sand'), 'ground', '#efe6cf', 'Sand'),
  m('aggregate', msg('Aggregate'), 'ground', '#ddd8ce', 'Aggregate'),
  m('paving', msg('Paving'), 'ground', '#dcd6cc', 'Basketweave'),
  m('asphalt', msg('Asphalt'), 'ground', '#a6a6a6', 'Sand'),
  m('grass', msg('Grass'), 'ground', '#d3e6b8', 'Grass'),
]

const shippedById = new Map(SHIPPED_MATERIALS.map((material) => [material.id, material]))

/** A material that ships, by its id. */
export const shippedMaterial = (id: string): ShippedMaterial | undefined => shippedById.get(id)

/**
 * The materials every drawing has, built in: masonry, which walls are made of until the drawing
 * makes another their default (white), and screed, which floors are (the light tint of rooms). Each is drawn as
 * here until it is changed, which puts it in the drawing's materials; neither can be deleted.
 */
export const BUILT_IN: Record<string, { name: string; fill: string }> = {
  // Named as materials are, by what they are (the owner's choice): a wall not said is masonry, a floor not said a screed.
  [DEFAULT_MATERIAL]: { name: msg('Masonry'), fill: WALL_FILL },
  [FLOOR_MATERIAL]: { name: msg('Screed'), fill: ROOM_FILL },
}

/** Whether a material is one of those every drawing has (`BUILT_IN`). */
export const isBuiltIn = (id: string): boolean => Object.hasOwn(BUILT_IN, id)

/**
 * The name a material goes by in the editor: one of the library, its name there in the user's
 * language, whatever name it came into the drawing under (the library is the app's, and a drawing
 * made in another language would show it in that one); else the name it was given.
 */
export function materialName(material: { id: string; name: string }): string {
  // A built-in one goes by the name it was given; "Default" was what the one of walls was called before it had a name, and "Wall" and "Floor" while it was named by its role.
  if (isBuiltIn(material.id)) return material.name && !['Default', 'Wall', 'Floor'].includes(material.name) ? material.name : t(BUILT_IN[material.id].name)
  const shipped = shippedMaterial(material.id)
  return shipped ? t(shipped.name) : material.name
}

/**
 * The materials that ship and are not in the drawing: neither under their own id, nor as one of the
 * same name (added before they were offered this way), which would show twice.
 */
export function shippedNotIn(doc: Document): ShippedMaterial[] {
  const names = new Set(Object.values(doc.materials ?? {}).map((material) => material.name))
  return SHIPPED_MATERIALS.filter((material) => !doc.materials?.[material.id] && !names.has(t(material.name)))
}

/** A material to choose: one of the drawing's, or one that ships, as it would come into it. */
export function materialLook(doc: Document, id: string): Pick<Material, 'name' | 'fill' | 'pattern'> | undefined {
  const own = doc.materials?.[id]
  if (own) return own
  if (isBuiltIn(id)) return { name: t(BUILT_IN[id].name), fill: BUILT_IN[id].fill }
  const shipped = shippedMaterial(id)
  return shipped && { ...shipped, name: t(shipped.name) }
}

/** The operation that brings a material that ships into the drawing, the first time it is used or changed: nothing for one there already. */
export function materialInOps(doc: Document, id: string, patch: Partial<Material> = {}): Op[] {
  // A built-in one is put in too once something is given it by its id: else what is of it would be of the default.
  if (isBuiltIn(id) && !doc.materials?.[id]) return [{ op: 'add_material', material: { id, name: t(BUILT_IN[id].name), fill: BUILT_IN[id].fill, ...patch } }]
  const shipped = doc.materials?.[id] ? undefined : shippedMaterial(id)
  if (!shipped) return []
  // Its family is not the drawing's to keep: it follows from its id (`categoryOf`).
  const { category: _, ...material } = shipped
  return [{ op: 'add_material', material: { ...material, name: t(shipped.name), ...patch } }]
}

/** The family a material is listed under: that of the one that ships under its id, else Custom, where those made in the drawing go. */
export function categoryOf(material: { id: string }): string {
  return shippedMaterial(material.id)?.category ?? OTHER_CATEGORY[0]
}

/** A material to choose, as the lists of materials show it: its id, its name, its colour and its pattern. */
export interface MaterialChoiceItem {
  id: string
  name: string
  fill: string
  pattern?: Pattern
}

/**
 * Every material that can be chosen for a wall or a floor: the built-in ones, then the drawing's
 * own, then those that ship (brought into the drawing when chosen). There is no "none": a wall or a
 * floor of none is shown as the default it is made of (the owner's choice).
 */
export function materialChoices(doc: Document): MaterialChoiceItem[] {
  return [
    ...Object.keys(BUILT_IN).map((id) => {
      const look = materialLook(doc, id)!
      return { id, name: materialName({ id, name: look.name }), fill: look.fill ?? WALL_FILL, pattern: look.pattern }
    }),
    ...Object.values(doc.materials ?? {})
      .filter((material) => !isBuiltIn(material.id))
      .map((material) => ({ id: material.id, name: materialName(material), fill: material.fill ?? '#ffffff', pattern: material.pattern })),
    ...shippedNotIn(doc).map((material) => ({ id: material.id, name: t(material.name), fill: material.fill, pattern: material.pattern })),
  ]
}
