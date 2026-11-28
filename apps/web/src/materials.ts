import { type Document, type Material, type Node, type Op, type Pattern, type Style } from '@opencalque/core'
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

/** The patch that takes off a fill a node was given of its own, which gives way to its material's: nothing when it has none. */
export const unfilledPatch = (node: Node): Record<string, unknown> => (node.style && ('fill' in node.style || 'pattern' in node.style) ? { style: withoutFill(node.style) ?? null } : {})

/** A material that ships: its id once in a drawing, its name in English (translated as it comes in), its fill and its pattern. */
export interface ShippedMaterial {
  id: string
  name: string
  fill: string
  pattern?: Pattern
}

/** The materials that ship, each drawn as plans usually draw it. */
export const SHIPPED_MATERIALS: ShippedMaterial[] = [
  { id: 'concrete', name: msg('Concrete'), fill: '#d6d6d6', pattern: { kind: 'Concrete' } },
  { id: 'brick', name: msg('Brick'), fill: '#efc7b4', pattern: { kind: 'Lines' } },
  { id: 'concrete-block', name: msg('Concrete block'), fill: '#e3e3e3', pattern: { kind: 'Cross' } },
  { id: 'stone', name: msg('Stone'), fill: '#e6e1d6', pattern: { kind: 'Stone' } },
  { id: 'timber', name: msg('Timber'), fill: '#ecd6b0', pattern: { kind: 'Wood' } },
  { id: 'steel', name: msg('Steel'), fill: '#d3d9e0', pattern: { kind: 'Steel' } },
  { id: 'glass', name: msg('Glass'), fill: '#e4f1f6', pattern: { kind: 'Glass' } },
  { id: 'mineral-wool', name: msg('Mineral wool'), fill: '#fff6c9', pattern: { kind: 'Zigzag' } },
  { id: 'insulation-board', name: msg('Insulation board'), fill: '#f4f1de', pattern: { kind: 'Cross' } },
  { id: 'plasterboard', name: msg('Plasterboard'), fill: '#ffffff' },
  { id: 'plaster', name: msg('Plaster'), fill: '#fafafa' },
  { id: 'render', name: msg('Render'), fill: '#f0f0f0' },
  { id: 'earth', name: msg('Earth'), fill: '#dccbad', pattern: { kind: 'Earth' } },
  { id: 'gravel', name: msg('Gravel'), fill: '#e6e1d7', pattern: { kind: 'Gravel' } },
  { id: 'sand', name: msg('Sand'), fill: '#efe6cf', pattern: { kind: 'Sand' } },
  { id: 'aggregate', name: msg('Aggregate'), fill: '#ddd8ce', pattern: { kind: 'Aggregate' } },
  { id: 'oak-parquet', name: msg('Oak parquet'), fill: '#dcc095', pattern: { kind: 'Planks' } },
  { id: 'tiles', name: msg('Tiles'), fill: '#e8ebef', pattern: { kind: 'Tiles' } },
  { id: 'carpet', name: msg('Carpet'), fill: '#cfd8e6', pattern: { kind: 'Dots' } },
  { id: 'grass', name: msg('Grass'), fill: '#d3e6b8', pattern: { kind: 'Grass' } },
]

const shippedById = new Map(SHIPPED_MATERIALS.map((material) => [material.id, material]))

/** A material that ships, by its id. */
export const shippedMaterial = (id: string): ShippedMaterial | undefined => shippedById.get(id)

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
  const shipped = shippedMaterial(id)
  return shipped && { ...shipped, name: t(shipped.name) }
}

/** The operation that brings a material that ships into the drawing, the first time it is used or changed: nothing for one there already. */
export function materialInOps(doc: Document, id: string, patch: Partial<Material> = {}): Op[] {
  const shipped = doc.materials?.[id] ? undefined : shippedMaterial(id)
  if (!shipped) return []
  return [{ op: 'add_material', material: { ...shipped, name: t(shipped.name), ...patch } }]
}
