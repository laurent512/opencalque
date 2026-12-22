import { heldItems, isVisible, leavesOf, type Document, type Node, type Registry, type SceneItem } from '@opencalque/core'
import { Armchair, BrickWall, DoorOpen, Spline, Type, type LucideIcon } from 'lucide-react'
import { msg } from './i18n'
import { Stairs } from './icons'

/*
 * What a level drawn faint under a plan, or shown in 3D, shows of what it holds: each thing by what
 * it is, never by its layer, which is whatever each person made of it (the owner's choice, December
 * 2026: a level traced over wants its walls, not its furniture and its texts; a 3D its volumes).
 * One switch for each category, the same for every level but the one shown, which is whole (`LevelVisibility`).
 */

export type Category = 'structure' | 'openings' | 'floors' | 'objects' | 'notes' | 'lines'

/** Every category, in the order they are offered. */
export const CATEGORIES: readonly Category[] = ['structure', 'openings', 'floors', 'objects', 'notes', 'lines']

/** Those the 3D can show: texts, dimensions and lines raise nothing. */
export const CATEGORIES_3D: readonly Category[] = ['structure', 'openings', 'floors', 'objects']

/** What a level drawn faint under a plan shows when nothing says otherwise: what is traced over, not the furniture or the texts. */
export const SHOWN_2D: readonly Category[] = ['structure', 'openings', 'floors', 'lines']

/** What the 3D shows of a level when nothing says otherwise: all. */
export const SHOWN_3D: readonly Category[] = CATEGORIES_3D

export const CATEGORY_NAMES: Record<Category, string> = {
  structure: msg('Walls and structure'),
  openings: msg('Doors and windows'),
  floors: msg('Floors and stairs'),
  objects: msg('Furniture and objects'),
  notes: msg('Texts and dimensions'),
  lines: msg('Lines and shapes'),
}

/** The picture beside each in the list: the tools that draw them where there is one. */
export const CATEGORY_ICONS: Record<Category, LucideIcon> = {
  structure: BrickWall,
  openings: DoorOpen,
  floors: Stairs,
  objects: Armchair,
  notes: Type,
  lines: Spline,
}

const BY_TYPE: Partial<Record<Node['type'], Category>> = {
  wall: 'structure',
  divider: 'structure',
  room: 'floors',
  slab: 'floors',
  instance: 'objects',
  link: 'objects',
  line: 'lines',
  polyline: 'lines',
  rect: 'lines',
  ellipse: 'lines',
  image: 'lines',
  mosaic: 'lines',
  text: 'notes',
  annotation: 'notes',
  dimension: 'notes',
  radialDimension: 'notes',
  angleDimension: 'notes',
  autodimensions: 'notes',
  table: 'notes',
  gridline: 'notes',
  construction: 'notes',
  camera: 'notes',
  sun: 'notes',
  elevation: 'notes',
  planview: 'notes',
}

/**
 * The category of a thing on a level: a parametric object by what its kind is (an opening, a stair,
 * the rest of the architecture, an annotation; any other, furniture), the rest by its type. A kind
 * of an extension not in use is taken for an object.
 */
export function categoryOf(node: Node, registry: Registry): Category {
  if (node.type !== 'parametric') return BY_TYPE[node.type] ?? 'objects'
  const kind = registry.parametric.get(node.kind)
  if (!kind) return 'objects'
  // A roof window is a window, set in a roof rather than in a wall.
  if (kind.opening || (kind.roof && !kind.roof.open)) return 'openings'
  if (kind.stairwell || node.kind.startsWith('arch.stair')) return 'floors'
  if (kind.category === 'annotation') return 'notes'
  if (kind.category === 'architecture') return 'structure'
  return 'objects'
}

/**
 * Whether `node`, not a group, is drawn on a level drawn faint where only `shows` are. A sheet of
 * paper never: it is what the level is printed on, not part of it, and drawn it laid the desk and
 * its white sheet over the whole plan.
 */
export function drawnFaint(node: Node, registry: Registry, shows: ReadonlySet<Category>): boolean {
  return node.type !== 'paper' && shows.has(categoryOf(node, registry))
}

const shownOf = new WeakMap<SceneItem, { shows: string; items: SceneItem[] }>()
/**
 * What of an item of a level's scene is drawn where only `shows` are: all of it or nothing, but a
 * group holding some of each, each thing in it that is, as an item of its own (`heldItems`); a
 * group shown whole for anything it held drew the sheets of paper the plan was grouped with.
 * Worked out once for an item and the same categories.
 */
export function shownItems(doc: Document, item: SceneItem, registry: Registry, shows: ReadonlySet<Category>): SceneItem[] {
  if (item.node.type !== 'group') return drawnFaint(item.node, registry, shows) ? [item] : []
  const key = [...shows].join(',')
  const known = shownOf.get(item)
  if (known?.shows === key) return known.items
  const leaves = leavesOf(doc, item.node.id).filter((leaf) => isVisible(doc, leaf))
  const drawn = leaves.filter((leaf) => drawnFaint(leaf, registry, shows)).length
  const items = drawn === 0 ? [] : drawn === leaves.length ? [item] : heldItems(doc, item.node.id, registry).filter((held) => drawnFaint(held.node, registry, shows))
  shownOf.set(item, { shows: key, items })
  return items
}

/** The categories read from a file or set: those known, each once, in their order; null (what is shown when nothing says) for anything else. */
export function categoriesFrom(value: unknown): readonly Category[] | null {
  if (!Array.isArray(value)) return null
  return CATEGORIES.filter((one) => value.includes(one))
}
