import { generateKeyBetween } from 'fractional-indexing'
import { applyOps, childrenOf, createDocument, leavesOf, moveOps, openingSpan, wallFollowOps, type Document, type Node, type Op, type Registry } from '../src'

/*
 * Edits made at random, as the editor makes them, for the tests that check that what is kept from
 * one state of a drawing to the next is what would be worked out from nothing: whole things moved
 * as the Select tool moves them (joined walls following), wall ends dragged, doors and windows slid
 * along their walls, things and layers hidden and shown, walls put on top, added and deleted.
 */

/** A generator of numbers from a seed, so that a failure can be run again. */
export function random(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** One edit of the page, at random; none when what it chose is not there. */
export function randomEdit(doc: Document, page: string, rand: () => number, step: number, registry: Registry): Op[] {
  const leaves = leavesOf(doc, page)
  const pick = <T,>(list: T[]): T | undefined => list[Math.floor(rand() * list.length)]
  const walls = leaves.filter((node): node is Node & { type: 'wall' } => node.type === 'wall')
  const openings = leaves.filter((node) => openingSpan(node, registry) !== null)
  const wall = pick(walls)
  const shift = () => Math.round((rand() - 0.5) * 1200)
  const choice = rand()
  if (choice < 0.25) {
    // Something on the page, as the Select tool moves it: a group with all it holds.
    const top = childrenOf(doc, page).filter((node) => node.type !== 'paper')
    const node = pick(top)
    if (!node) return []
    const d = { x: shift(), y: shift() }
    return [...moveOps(doc, node, d), ...wallFollowOps(doc, [node], d, registry)]
  }
  if (wall && choice < 0.4) return [{ op: 'update_node', id: wall.id, patch: { a: { x: wall.a.x + shift(), y: wall.a.y + shift() } } }]
  if (wall && choice < 0.48) {
    const [dx, dy] = [shift(), shift()]
    return [{ op: 'update_node', id: wall.id, patch: { a: { x: wall.a.x + dx, y: wall.a.y + dy }, b: { x: wall.b.x + dx, y: wall.b.y + dy } } }]
  }
  const opening = pick(openings)
  if (opening && 'x' in opening && choice < 0.6) return [{ op: 'update_node', id: opening.id, patch: { x: opening.x + shift() } }]
  const any = pick(leaves)
  if (any && choice < 0.66) return [{ op: 'update_node', id: any.id, patch: { visible: any.visible === false } }]
  const groups = leaves.length > 0 ? Object.values(doc.nodes).filter((node) => node.type === 'group') : []
  const group = pick(groups)
  if (group && choice < 0.71) {
    // A group hidden or shown, or put at the bottom or the top of what is beside it.
    if (rand() < 0.5) return [{ op: 'update_node', id: group.id, patch: { visible: group.visible === false } }]
    const beside = childrenOf(doc, group.parent!).map((node) => node.order).sort()
    return [{ op: 'update_node', id: group.id, patch: { order: rand() < 0.5 ? generateKeyBetween(null, beside[0]) : generateKeyBetween(beside[beside.length - 1], null) } }]
  }
  const layer = pick(Object.values(doc.layers))
  if (layer && choice < 0.74) return [{ op: 'update_layer', id: layer.id, patch: { visible: layer.visible === false } }]
  if (wall && choice < 0.8) {
    const top = leaves.reduce((most, node) => (node.parent === wall.parent && node.order > most ? node.order : most), wall.order)
    return [{ op: 'update_node', id: wall.id, patch: { order: generateKeyBetween(top, null) } }]
  }
  if (wall && choice < 0.9) return [{ op: 'add_node', node: { ...wall, id: `copy-${step}`, order: undefined, a: { x: wall.a.x + shift(), y: wall.a.y }, b: { x: wall.b.x, y: wall.b.y + shift() } } as never }]
  if (any && any.type !== 'page' && choice < 0.95) return [{ op: 'remove_node', id: any.id }]
  if (wall && walls.length > 2) return [{ op: 'remove_node', id: wall.id }]
  return []
}

/**
 * A plan made to be edited at random: walls of two materials, some in groups (one inside another)
 * and joined to walls outside them, doors and windows in walls of both, rooms, furniture alone and
 * in a group, dimensions. What the drawings of 1.0 do not have, as none of their walls is in a group.
 */
export function groupedPlan(): Document {
  const ops: Op[] = [
    { op: 'add_material', material: { id: 'brick', name: 'Brick' } },
    { op: 'add_material', material: { id: 'plaster', name: 'Plaster' } },
  ]
  const add = (node: Record<string, unknown>) => ops.push({ op: 'add_node', node: { parent: 'page_1', ...node } } as Op)
  const wall = (id: string, a: [number, number], b: [number, number], more: Record<string, unknown> = {}) =>
    add({ type: 'wall', id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, material: 'brick', ...more })
  add({ type: 'group', id: 'north', name: 'North' })
  add({ type: 'group', id: 'inner', parent: 'north', name: 'Inner' })
  wall('n1', [0, 0], [8000, 0], { parent: 'north' })
  wall('n2', [8000, 0], [8000, 5000], { parent: 'inner' })
  wall('s1', [8000, 5000], [0, 5000])
  wall('s2', [0, 5000], [0, 0])
  wall('mid', [4000, 0], [4000, 5000], { material: 'plaster', thickness: 100, parent: 'north' })
  wall('lining', [200, 300], [3800, 300], { material: 'plaster', thickness: 50 })
  add({ type: 'parametric', id: 'd1', kind: 'arch.door', props: { width: 900 }, x: 4000, y: 2500, rotation: 90, parent: 'north' })
  add({ type: 'parametric', id: 'd2', kind: 'arch.door', props: { width: 900 }, x: 2000, y: 5000, rotation: 0 })
  add({ type: 'parametric', id: 'w1', kind: 'arch.window', props: { width: 1200 }, x: 6000, y: 0, rotation: 0, parent: 'inner' })
  add({ type: 'room', id: 'r1', x: 2000, y: 2500 })
  add({ type: 'room', id: 'r2', x: 6000, y: 2500 })
  add({ type: 'group', id: 'living', name: 'Living' })
  add({ type: 'parametric', id: 'sofa', kind: 'arch.sofa', props: {}, x: 5000, y: 1500, rotation: 0, parent: 'living' })
  add({ type: 'rect', id: 'table', x: 5200, y: 3000, width: 1000, height: 700, parent: 'living' })
  add({ type: 'dimension', id: 'dim', a: { x: 0, y: 0 }, b: { x: 8000, y: 0 }, offset: -800 })
  return applyOps(createDocument('Plan'), ops)
}
