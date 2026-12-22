import { layerIn, leavesOf, newId, rootOf } from './document'
import { applyTransform, type Vec2 } from './geometry'
import type { Solid } from './massing'
import type { NodeInput, Op } from './ops'
import type { BuildEnv, Registry } from './registry'
import type { Document, Node, NodeOf } from './schema'
import { downSlope, faceAt, roofFaces, slopeEnv, type RoofFace } from './underroofs'
import { wallArc, wallParallel, wallSides } from './walls'
import { isRailing, type Wall } from './walls/course'
import { heightAboveFloor, heightOf } from './walls/mount'

/*
 * Roofs (ARCHITECTURE, "Roofs"). A roof is an object of the built-in extension (`arch.roof`), drawn
 * from its parameters over a rectangle, the walls' outer faces, its eaves as far out as its
 * overhang and as high above the floor as its `z`: an L-shaped house is two roofs. What is here
 * fits one over walls already drawn.
 */

/** The kind of a roof, which the built-in extension draws. */
export const ROOF_KIND = 'arch.roof'

/** How far a roof put over walls reaches past their faces, in mm. */
export const ROOF_OVERHANG = 500

/** The most walls a roof is fitted over: past them, the rest are left out. */
const MOST_WALLS = 5000

/**
 * The roof over walls: the smallest rectangle round their outer faces, turned the way one of them
 * runs, its width along its longer side (a gable's ridge), its eaves at the top of the highest of
 * them, on `parent` and `layer`, of `props` but its size (its shape, pitch, overhang set beforehand),
 * its `id` given or made. Null for no wall.
 */
export function roofOverWalls(doc: Document, wallIds: string[], place: { parent: string; layer?: string; id?: string; props?: Record<string, unknown> }): { ops: Op[]; id: string } | null {
  const walls = wallIds
    .map((id) => doc.nodes[id])
    .filter((node): node is Wall => node?.type === 'wall' && !isRailing(node))
    .slice(0, MOST_WALLS)
  if (walls.length === 0) return null
  const points = walls.flatMap((wall) => {
    const sides = wallSides(wall)
    return [...wallParallel(wall, sides.right), ...wallParallel(wall, -sides.left)]
  })
  // The ways the straight walls run, each once: the roof is turned the way that boxes them tightest.
  const ways = new Map<number, number>()
  for (const wall of walls) {
    if (wallArc(wall)) continue
    const angle = (((Math.atan2(wall.b.y - wall.a.y, wall.b.x - wall.a.x) * 180) / Math.PI) % 90 + 90) % 90
    ways.set(Math.round(angle * 1000) / 1000, 0)
  }
  if (ways.size === 0) ways.set(0, 0)
  let best: { angle: number; u: [number, number]; v: [number, number]; area: number } | null = null
  for (const angle of ways.keys()) {
    const [ux, uy] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)]
    const us = points.map((p) => p.x * ux + p.y * uy)
    const vs = points.map((p) => -p.x * uy + p.y * ux)
    const u: [number, number] = [Math.min(...us), Math.max(...us)]
    const v: [number, number] = [Math.min(...vs), Math.max(...vs)]
    const area = (u[1] - u[0]) * (v[1] - v[0])
    if (!best || area < best.area - 1e-6) best = { angle, u, v, area }
  }
  let { angle, u, v } = best!
  // Its width the longer side: turned a quarter, the box's sides swap (its +Y then the old -X).
  if (v[1] - v[0] > u[1] - u[0]) {
    angle += 90
    ;[u, v] = [v, [-u[1], -u[0]]]
  }
  const r = (angle * Math.PI) / 180
  const along: Vec2 = { x: Math.cos(r), y: Math.sin(r) }
  const across: Vec2 = { x: -Math.sin(r), y: Math.cos(r) }
  const round = (n: number) => Math.round(n * 10) / 10
  const corner = { x: round(along.x * u[0] + across.x * v[0]), y: round(along.y * u[0] + across.y * v[0]) }
  const id = place.id ?? newId('roof')
  const node: NodeInput = {
    type: 'parametric',
    id,
    parent: place.parent,
    kind: ROOF_KIND,
    x: corner.x,
    y: corner.y,
    ...(angle % 360 !== 0 ? { rotation: round(angle % 360) } : {}),
    z: Math.max(...walls.map((wall) => heightOf(doc, wall))),
    props: { overhang: ROOF_OVERHANG, ...place.props, width: round(u[1] - u[0]), depth: round(v[1] - v[0]) },
    ...(layerIn(doc, place.parent, place.layer) ? { layer: layerIn(doc, place.parent, place.layer) } : {}),
  } as NodeInput
  return { ops: [{ op: 'add_node', node }], id }
}

/** The most roofs of a plan looked at for what is set in one: past them, the rest are left out. */
const MOST_ROOFS = 200

/**
 * The slopes of the roofs of a plan (`rootId`), as `massing` raises them, for what is set in one
 * (a roof window, #94) to know the slope it is in where massing is not at hand: on the plan, and
 * when it is placed.
 */
export function roofSlopesOn(doc: Document, rootId: string, registry: Registry): RoofFace[] {
  const kind = registry.parametric.get(ROOF_KIND)
  if (!kind?.solids) return []
  const roofs = leavesOf(doc, rootId)
    .filter((leaf): leaf is NodeOf<'parametric'> => leaf.type === 'parametric' && leaf.kind === ROOF_KIND)
    .slice(0, MOST_ROOFS)
  const solids: Solid[] = []
  for (const roof of roofs) {
    const z = heightAboveFloor(roof, registry) ?? 0
    try {
      for (const slab of kind.solids(registry.resolveProps(kind, roof.props), {})) {
        if (slab.outline.length < 3) continue
        const level = (h: number[] | undefined, at: number) => (h?.length === slab.outline.length ? h.map((one) => z + one) : slab.outline.map(() => z + at))
        solids.push({ node: roof.id, role: 'object', outline: slab.outline.map((p) => applyTransform(p, roof)), bottom: z + slab.bottom, top: z + slab.top, bottoms: level(slab.bottoms, slab.bottom), tops: level(slab.tops, slab.top) })
      }
    } catch {
      // A roof that fails to raise has no slope to set anything in.
    }
  }
  return roofFaces(solids)
}

/** What an object set in a roof is told of the slope over its insertion point (`BuildEnv.pitch`, `roofThickness`); nothing where no roof is, or for any other object. */
export function roofEnvOf(doc: Document, node: Node, registry: Registry): BuildEnv {
  if (node.type !== 'parametric' || !registry.parametric.get(node.kind)?.roof) return {}
  const root = rootOf(doc, node.parent)
  if (!root) return {}
  const face = faceAt(roofSlopesOn(doc, root.id, registry), { x: node.x, y: node.y })
  return face ? slopeEnv(face, node) : {}
}

/** How an object set in a roof at `p`, on the plan `scope` is in, is turned so that its own +Y runs down the slope there (its foot to the eaves); null where no roof slopes. */
export function roofTurnAt(doc: Document, scope: string, registry: Registry, p: Vec2): number | null {
  const root = rootOf(doc, scope)
  if (!root) return null
  const face = faceAt(roofSlopesOn(doc, root.id, registry), p)
  const down = face && downSlope(face)
  if (!down) return null
  const turn = (Math.atan2(-down.x, down.y) * 180) / Math.PI
  return Math.round((((turn % 360) + 360) % 360) * 1000) / 1000
}
