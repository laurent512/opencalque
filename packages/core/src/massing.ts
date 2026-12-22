import { ceilingKind, childrenOf, DEFAULT_SLAB_THICKNESS, leavesOf, levelAbove, levelCeiling, levelsOn, rootOf, slabThickness, storeysOf } from './document'
import { applyTransform, inverseTransform, boundsOfPoints, boundsTouch, convexHull, dist, distToSegment, mid, norm, pointInPolygon, scale, sub, add, type Bounds, type Vec2 } from './geometry'
import { DEFAULT_WALL_HEIGHT, heightOf, heightsOf, outlineOf, shownOnPlan } from './elevation'
import { nodePrimitives } from './kinds'
import type { Primitive } from './primitives'
import type { Finish, KindSolid, ParametricKind, Registry } from './registry'
import { cutOut, floorOpenings, levelFloor, openBelow, opened, roomAt, roomRegions, type Region } from './rooms'
import type { Document, Node, NodeOf } from './schema'
import { ROOF_KIND } from './roofs'
import { floorCuts, slabCuts, stairwellOf } from './stairwells'
import { courseOf, isRailing, railingStyle } from './walls/course'
import { glassAcross, glassHeights, postsHeights, RAILING_BAR, RAILING_POST, railingBarSpots, railingCornerPost, railingPostSpots, railingPostSquare } from './walls/railing'
import { heightAboveFloor, heightInPlace, mountOf, propsInPlace, slabArrivedAt } from './walls/mount'
import { hostWall, openingSpan, wallOpenings } from './walls/openings'
import { readWallAndNear, wallBandPolygons, wallParts } from './walls/outline'
import { current, wallsIn } from './walls/spatial'
import { derivedFor, query } from './derive'
import { span } from './perf'
import { ceilingUnderRoofs, faceAt, heightOn, roofFaces, slopeEnv, slopeOf, stopped, wallUnderRoofs, type RoofFace } from './underroofs'

/*
 * The plan raised to its heights, as plain solids: what a viewpoint (`camera.ts`) looks at. Nothing
 * of it is stored; it is worked out from the plan each time, as an elevation is, from what the
 * elevations read (a wall's height, a door's or a window's sill and height, an object's height and
 * its height above the floor). Each solid is an outline on the plan standing from `bottom` to `top`
 * above the floor, which any renderer can raise. An object's solid carries the drawings the
 * drawing already makes of it (`drawings`), for a renderer to paint on its faces, so that a sink
 * shows its bowls and tap on its top and a base unit its doors on its front.
 */

/**
 * What a solid is of: a stretch of wall, an object, the glass of a window, a ceiling, a slab drawn
 * on the plan; or the walls of a stairwell going down through the floor ('shaft'), whose hole a
 * renderer cuts out of the ground it lays under everything.
 */
export type SolidRole = 'wall' | 'object' | 'glass' | 'ceiling' | 'shaft' | 'slab'

export interface Solid {
  /** The node it comes from: the wall, the object, the window, the room. */
  node: string
  role: SolidRole
  /** Its outline on the plan, closed (the last point is not repeated). */
  outline: Vec2[]
  /** What is cut out of it on the plan: a ceiling round a column. */
  holes?: Vec2[][]
  /** Where it starts and stops above the floor, in mm. */
  bottom: number
  top: number
  /** For an object: what the drawing draws of it, to be painted on its faces. */
  drawings?: SolidDrawings
  /** For a slab of an object its kind gives (`solids`): what it looks like. */
  finish?: Finish
  /** For a slab of light (`finish` 'light') that shines down in a cone: how many degrees across (`KindSolid.beam`). */
  beam?: number
  /** For a slab that narrows or widens as it goes up: its outline at its top, point for point (`KindSolid.upper`). */
  upper?: Vec2[]
  /**
   * Where its underside or its top slopes (a roof's slope, a wall or a ceiling under it): how high
   * it is over each point of its outline, then of each of its holes, in order, in a plane (`slopeOf`);
   * `bottom` and `top` are then the lowest and the highest of them.
   */
  bottoms?: number[]
  tops?: number[]
  /** Set in a roof (a roof window's frame and glass): left out with the roofs of a view open from above (`overhead`). */
  inRoof?: true
}

/** How high the underside and the top of `solid` are over each point of its outline, then of each of its holes, in order. */
export function solidHeights(solid: Pick<Solid, 'outline' | 'holes' | 'bottom' | 'top' | 'bottoms' | 'tops'>): { bottoms: number[]; tops: number[] } {
  const n = solid.outline.length + (solid.holes ?? []).reduce((sum, hole) => sum + hole.length, 0)
  const all = (given: number[] | undefined, level: number) => (given?.length === n ? given : new Array<number>(n).fill(level))
  return { bottoms: all(solid.bottoms, solid.bottom), tops: all(solid.tops, solid.top) }
}

/**
 * What the drawing draws of an object, and where each drawing goes on its solid, as elevations
 * place them. `top` is its plan, in the drawing's coordinates: on its top face where it lies.
 * `front`, `side` and `back` are what its kind draws seen from there, each in its own X across and
 * its own Y down: a point of a face at `p` on the plan and `z` above the floor is at X =
 * (p - origin)·along for the front and the back, (p - origin)·facing for a side, and Y = base - z.
 * A face takes the drawing of where it looks: within 45° of `facing` its front, past 135° its back,
 * else its side (`seenFrom`). A kind that draws none of them leaves those faces plain.
 */
export interface SolidDrawings {
  top: Primitive[]
  front?: Primitive[]
  side?: Primitive[]
  back?: Primitive[]
  /** Its insertion point on the plan (its own X = Y = 0). */
  origin: Vec2
  /** Its own X on the plan, as long as one of its millimetres. */
  along: Vec2
  /** The way it faces on the plan (its own +Y, or -Y for what stands out of its wall the other way), of length 1. */
  facing: Vec2
  /** How high above the floor its own Y = 0 is in those drawings: its underside, or for what is fixed on a wall, the point its height is measured to. */
  base: number
}

/** Marks a slab that goes up to the ceiling (`KindSolid.toCeiling`), until `massing` knows how high it is. */
const TO_CEILING = Symbol('to the ceiling')
/** Marks a slab of an object that hangs from the ceiling (`ParametricKind.hangs`): its heights are from the ceiling, until `massing` knows how high it is. */
const HUNG = Symbol('hung from the ceiling')

/** How large what is fixed on a wall with no height of its own is drawn, in mm: a socket's plate. */
const PLATE = 80
/** How thick the glass of a window is drawn, in mm: thick enough to show its frame. */
const PANE = 30
/** How thick a ceiling is, in mm. */
const SLAB = 20
/** How far a ceiling reaches past the faces of the walls around its room, in mm. */
const CEILING_REACH = 40
/** Below this, a stretch of wall over or under an opening is left out, in mm. */
const SLIVER = 1

/**
 * The page's walls, doors, windows, furniture and ceilings, as solids. `also` are points whose room
 * has a ceiling too, though no room is named there (where a viewpoint stands). Given `from`, where
 * the plan is looked at from, only the building there is raised (`buildingAround`): a page often
 * holds other plans, another floor or an elevation, which a view through a window must not show.
 */
export function massing(doc: Document, pageId: string, registry: Registry, also: Vec2[] = [], from?: Vec2, layers?: Readonly<Record<string, boolean>>): Solid[] {
  const solids: Solid[] = []
  // What the plan shows, but for the layers the view sets otherwise (`viewLayers`).
  const seen = (node: Node) => shownOnPlan(doc, node, layers)
  const shown = wallsIn(doc, pageId).filter(seen)
  const building = from ? buildingAround(shown, from) : null
  const walls = building?.walls ?? shown
  // What stands outside belongs to the building it is nearest: a tree at the end of the garden goes
  // with the house, a bed in another plan laid beside it on the page with that plan.
  const near = (outline: Vec2[]) => {
    const box = building && boundsOfPoints(outline)
    if (!building || !box) return true
    const here = boundsApart(box, building.bounds)
    return building.others.every((other) => here <= boundsApart(box, other))
  }
  // A ceiling over each room, so that what is seen from inside is closed: on a level, as high as its
  // ceilings are (`levelCeiling`; its walls go on up to the slab above); else as high as the highest wall.
  const root = rootOf(doc, pageId)
  const level = root?.type === 'level' ? root : undefined
  const ceiling = level ? levelCeiling(level) : walls.length > 0 ? Math.max(...walls.map((wall) => heightOf(doc, wall))) : DEFAULT_WALL_HEIGHT
  // The slopes of the roofs of the plan, which the walls and the ceilings under them stop at (`underroofs.ts`).
  const roofs = leavesOf(doc, pageId).filter((leaf): leaf is NodeOf<'parametric'> => leaf.type === 'parametric' && leaf.kind === ROOF_KIND && seen(leaf))
  const roofSolids = roofs.flatMap((roof) => {
    const own = objectSolids(doc, roof, registry)
    return own.some((solid) => near(solid.outline)) ? own : []
  })
  const faces = roofFaces(roofSolids)
  // What is cut out of them (#94, #112): where a roof opening takes them away (`roofOpen`), and the
  // holes of roof windows (`roofLined`), which the ceilings under them are cut by too.
  const inRoofs = faces.length === 0 ? [] : leavesOf(doc, pageId).filter((leaf): leaf is NodeOf<'parametric'> => leaf.type === 'parametric' && !!registry.parametric.get(leaf.kind)?.roof && seen(leaf))
  const roofOpen: Vec2[][] = []
  const roofLined: Vec2[][] = []
  for (const leaf of inRoofs.slice(0, MOST_ROOF_CUTS)) {
    const cut = roofCutOf(leaf, faces, registry)
    if (cut) (cut.open ? roofOpen : roofLined).push(cut.outline)
  }
  // A view that sets layers otherwise may show other doors and windows than the plan: raised for it alone.
  const raisedWalls: Solid[] = []
  for (const wall of walls) {
    const own = !layers && current(doc, wall) ? derivedFor(doc, registry).get(solidsOfWall, wall.id) : wallSolids(doc, wall, registry, seen)
    raisedWalls.push(...own)
    const height = heightOf(doc, wall)
    for (const solid of own) for (const fitted of faces.length > 0 ? underRoofs(solid, faces, height, roofOpen) : [stopped(solid, height)]) if (fitted.top - fitted.bottom > SLIVER) solids.push(fitted)
  }
  // What a stair cuts out of the ceiling it goes up through, on the plan; one going down through the
  // floor has walls round its opening down to the floor below, and that floor at their foot.
  const throughCeiling: Vec2[][] = []
  for (const leaf of leavesOf(doc, pageId)) {
    if ((leaf.type !== 'instance' && leaf.type !== 'parametric') || !seen(leaf)) continue
    const well = leaf.type === 'parametric' ? stairwellOf(doc, leaf, registry) : null
    if (well && near(well.outline)) {
      if (well.way === 'up') throughCeiling.push(well.outline)
      // Through the floor, it is cut out of the ceilings of the level under it (`floorCuts`), not here.
      else if (well.way === 'down') {
        // Its top just under the ground, which covers it round the opening.
        solids.push({ node: leaf.id, role: 'shaft', outline: grown(well.outline, SHAFT_WALL), holes: [well.outline], bottom: -well.depth - SLAB, top: -2 })
        solids.push({ node: leaf.id, role: 'wall', outline: well.outline, bottom: -well.depth - SLAB, top: -well.depth })
      }
    }
    if (openingSpan(leaf, registry)) {
      // Under a roof, cut at its underside, as the wall round it is: a window set over the eaves does not come out through the slope.
      if (leaf.type === 'parametric') for (const solid of openingSolids(doc, leaf, registry, from)) if (near(solid.outline)) solids.push(...(faces.length > 0 ? underRoofs(solid, faces, Infinity, roofOpen) : [solid]))
      continue
    }
    // A roof window lies in the slope over it; a roof opening raises nothing.
    if (leaf.type === 'parametric' && registry.parametric.get(leaf.kind)?.roof) {
      solids.push(...inSlope(leaf, faces, registry))
      continue
    }
    // An object is raised whole or not at all: kept slab by slab, a tree whose crown reached the
    // building lost its trunk, and stood in the air.
    const whole = objectSolids(doc, leaf, registry)
    if (!whole.some((solid) => near(solid.outline))) continue
    // A roof, holed where a roof window or a roof opening goes through it.
    const own = leaf.type === 'parametric' && leaf.kind === ROOF_KIND && roofOpen.length + roofLined.length > 0 ? whole.flatMap((solid) => holed(solid, [...roofOpen, ...roofLined])) : whole
    for (const solid of own) {
      // What goes up to the ceiling is made to, and what hangs from it hung there, a copy of what is kept.
      if (HUNG in solid) {
        const { [HUNG]: _, ...rest } = solid as Solid & { [HUNG]?: true }
        solids.push({ ...rest, bottom: ceiling + solid.bottom, top: ceiling + solid.top })
      } else if (!(TO_CEILING in solid)) solids.push(solid)
      else {
        const { [TO_CEILING]: _, ...rest } = solid as Solid & { [TO_CEILING]?: true }
        solids.push(ceiling > solid.bottom ? { ...rest, top: ceiling } : rest)
      }
    }
  }
  // Each space the walls close has a ceiling, the room named there or not (a hall, a corridor, the
  // stairs: without one, the sun shone down into them and on through their doors and windows), but
  // for a room open to the sky (`open`: a courtyard, a terrace), and the garden between the wall round
  // a plot and the house it holds (`plotGround`). A ceiling is its room's, to pick.
  const regions = new Map<Region, string>()
  const open = new Set<Region>()
  const rooms = leavesOf(doc, pageId).filter((leaf): leaf is NodeOf<'room'> => leaf.type === 'room')
  for (const room of rooms) {
    const region = room.open ? roomAt(doc, room.parent, room) : null
    if (region) open.add(region)
  }
  const garden = plotGround(doc, shown)
  span('3D: gardens open to the sky', () => {
    for (const region of roomRegions(doc, pageId)) if (garden(region)) open.add(region)
  })
  for (const room of rooms) {
    if (!seen(room)) continue
    const region = roomAt(doc, room.parent, room)
    if (region && !open.has(region) && !regions.has(region) && near(region.outline)) regions.set(region, room.id)
  }
  for (const region of roomRegions(doc, pageId)) if (!open.has(region) && !regions.has(region) && near(region.outline)) regions.set(region, '')
  for (const p of also) {
    const region = roomAt(doc, pageId, p)
    if (region && !open.has(region) && !regions.has(region)) regions.set(region, '')
  }
  // What goes through the floor of the level over this one comes through its ceilings; so do its
  // floor openings, cut out of them whatever their shape, over one ceiling or several.
  throughCeiling.push(...floorCuts(doc, pageId, registry, seen))
  const over = level ? levelAbove(doc, level) : undefined
  const openAbove = over ? floorOpenings(doc, over.id) : []
  // The slabs drawn on the plan, each its top `height` over the floor, cut where a stair or an
  // opening goes through the floor: one of this plan, or one going up from the level under it.
  // Where a room of the level under it is open to the sky, no slab is over it, drawn or the level's own.
  const cuts = slabCuts(doc, pageId, registry, seen)
  const sky = level ? openBelow(doc, level.id) : []
  // A floor opening drawn on the plan is no slab: it is cut out of those drawn there, whatever its
  // shape, and out of the level's own floor (`levelFloor`).
  const openings = root ? floorOpenings(doc, root.id) : []
  for (const leaf of leavesOf(doc, pageId)) {
    if (leaf.type !== 'slab' || leaf.hole || !seen(leaf) || !near(leaf.points)) continue
    const thickness = slabThickness(doc, leaf)
    for (const piece of opened({ outline: leaf.points, holes: [] }, [...openings, ...cuts, ...sky])) {
      const solid = slabSolid(piece.outline === leaf.points ? leaf : { ...leaf, points: piece.outline }, piece.holes, thickness)
      if (solid) solids.push(solid)
    }
  }
  // The level's own floor, under its walls and the spaces they close, as thick as its slab (`levelFloor`).
  if (level && (level.slab ?? 0) > 0) {
    for (const piece of levelFloor(doc, level.id).flatMap((whole) => opened(whole, cuts))) {
      if (piece.outline.length > MOST_SLAB_POINTS || !near(piece.outline)) continue
      const holes = piece.holes.slice(0, MOST_SLAB_HOLES)
      solids.push({ node: '', role: 'slab', outline: piece.outline, ...(holes.length > 0 ? { holes } : {}), bottom: -level.slab!, top: 0 })
    }
  }
  // As they stand on the plan, before the roofs stop them or raise them.
  const wallParts = raisedWalls.filter((solid) => solid.bottom >= 0 && solid.top - solid.bottom > SLIVER)
  for (const [region, node] of regions) {
    // Each a little larger than its room, into the walls around it, so that two rooms with no wall
    // between them have no crack between their ceilings; open where a stair in the room goes up.
    const outline = ceilingOutline(region.outline)
    // As high as the highest of the walls round it, whose faces it reaches into: a taller wing, or a
    // garden wall, elsewhere on the page leaves no gap over the walls of this room for light to come through.
    const box = boundsOfPoints(outline)
    const round = wallParts.filter((part) => box && boundsTouch(boundsOfPoints(part.outline)!, box) && part.outline.some((p) => pointInPolygon(p, outline)))
    // A room's own ceiling (a lowered one), else its level's when it says one; else on the walls round
    // it, as high as the highest. On a level, never over the slab above, which its walls go up through.
    const room = node ? doc.nodes[node] : undefined
    // Under the slab ('slab') is as high as the level, up to the slab over it; on a plan of no level, on its walls.
    const mine = room?.type === 'room' ? room.ceiling : undefined
    const own = typeof mine === 'number' ? mine : mine === 'slab' ? level?.height : level?.ceiling !== undefined ? ceiling : undefined
    const walled = round.length > 0 ? Math.max(...round.map((part) => part.top)) : ceiling
    const height = Math.min(own ?? walled, level ? level.height : Infinity)
    // Under a roof, its slopes; a false ceiling stays flat where the roof is higher.
    const lowered = room?.type === 'room' ? ceilingKind(doc, room) === 'lowered' : !!level && levelCeiling(level) < level.height
    for (const piece of opened({ outline, holes: region.holes }, [...throughCeiling, ...openAbove])) {
      if (piece.outline.length > MOST_SLAB_POINTS) continue
      const kept = piece.holes.slice(0, MOST_SLAB_HOLES)
      if (faces.length === 0) solids.push({ node, role: 'ceiling', outline: piece.outline, ...(kept.length > 0 ? { holes: kept } : {}), bottom: height, top: height + SLAB })
      else for (const part of ceilingUnderRoofs({ outline: piece.outline, holes: kept }, faces, height, lowered, SLAB, roofOpen, roofLined)) solids.push({ node, role: 'ceiling', ...part })
    }
  }
  return solids
}

/**
 * The building `rootId` is a plan of, raised: `massing` of each plan a view of it shows
 * (`storeysOf`), each level lifted to its floor, over the floor of `rootId`. A plan of a page that
 * has no levels is raised alone. `also` is of the plan `rootId` itself; `from` is looked from on
 * each floor, which picks its building there. Spread apart by `gap` (a 3D view's `spread`), each
 * level is that much further from the floor of `rootId` for each level between them.
 */
export function raisedBuilding(doc: Document, rootId: string, registry: Registry, also: Vec2[] = [], from?: Vec2, layers?: Readonly<Record<string, boolean>>, levels?: Readonly<Record<string, boolean>>, gap = 0): Solid[] {
  return raisedStoreys(doc, rootId, registry, also, from, layers, levels, gap).flatMap(({ solids }) => solids)
}

/**
 * `raisedBuilding`, plan by plan: the solids of each plan it raises (the page's own, then each level
 * from the lowest), apart. A level is then shown or left out by what is drawn, without raising the
 * building again (the page's 3D, `Stage3D`).
 */
export function raisedStoreys(doc: Document, rootId: string, registry: Registry, also: Vec2[] = [], from?: Vec2, layers?: Readonly<Record<string, boolean>>, levels?: Readonly<Record<string, boolean>>, gap = 0): { id: string; solids: Solid[] }[] {
  const storeys = storeysOf(doc, rootId, levels, gap)
  if (storeys.length === 1 && storeys[0].id === rootId) return [{ id: rootId, solids: massing(doc, rootId, registry, also, from, layers) }]
  return storeys.map(({ id, base }) => {
    const solids = massing(doc, id, registry, id === rootId ? also : [], from, layers)
    return { id, solids: base === 0 ? solids : solids.map((solid) => lifted(solid, base)) }
  })
}

/**
 * How high the ground is under the plans `raisedStoreys` gave for `rootId`, in mm as they are
 * raised: under the floor of the lowest of them that draws something (`drawn`, of what it raised;
 * all, when not given), so that a level shown under the one looked from stands on it rather than
 * under it; 0, the floor of `rootId`, when nothing is drawn. `gap` as `raisedStoreys` was given it.
 */
export function groundOf(doc: Document, rootId: string, storeys: { id: string; solids: Solid[] }[], gap = 0, drawn?: (solid: Solid) => boolean): number {
  const bases = new Map(storeysOf(doc, rootId, undefined, gap).map(({ id, base }) => [id, base]))
  let ground = Infinity
  for (const storey of storeys) if (storey.solids.some((solid) => !drawn || drawn(solid))) ground = Math.min(ground, bases.get(storey.id) ?? 0)
  return Number.isFinite(ground) ? ground : 0
}

/**
 * Whether `solid` is overhead: the ceiling of a room, or a roof and what is set in it. A view that
 * leaves them out (`ceilings` false on a viewpoint, or on the page's 3D) sees into the rooms from above.
 */
export function overhead(doc: Document, solid: Solid): boolean {
  if (solid.role === 'ceiling' || solid.inRoof) return true
  const node = doc.nodes[solid.node]
  return node?.type === 'parametric' && node.kind === ROOF_KIND
}

/**
 * Whether `solid` is of the stairwell built under a stair going down (`massing`): its walls, or the
 * floor at their foot. They stand for a floor below that is not drawn; where the level under it is
 * shown, they would shut the stair off from the room it comes down into.
 */
export function wellWall(doc: Document, solid: Solid): boolean {
  return solid.role === 'shaft' || (solid.role === 'wall' && doc.nodes[solid.node]?.type === 'parametric')
}

/** A solid raised by `by`, in mm, with the drawings on its faces. */
function lifted(solid: Solid, by: number): Solid {
  return {
    ...solid,
    bottom: solid.bottom + by,
    top: solid.top + by,
    ...(solid.bottoms ? { bottoms: solid.bottoms.map((z) => z + by) } : {}),
    ...(solid.tops ? { tops: solid.tops.map((z) => z + by) } : {}),
    ...(solid.drawings ? { drawings: { ...solid.drawings, base: solid.drawings.base + by } } : {}),
  }
}

/** A ceiling's outline (`massing`), by the outline of the space it is over: the same while the space is (`roomRegions` keeps them), and the shade cast by it with it. */
const ceilingOutlines = new WeakMap<Vec2[], Vec2[]>()
function ceilingOutline(space: Vec2[]): Vec2[] {
  let outline = ceilingOutlines.get(space)
  if (!outline) ceilingOutlines.set(space, (outline = grown(space, CEILING_REACH)))
  return outline
}

/** How thick the walls round a stairwell going down are, in mm. */
const SHAFT_WALL = 100

/** The most points of a slab's outline raised, and the most holes cut in it: past them, it is left out or uncut. */
const MOST_SLAB_POINTS = 5000
const MOST_SLAB_HOLES = 200

/**
 * A slab in 3D (`massing`): its outline from its top, `height` over the floor, down its `thickness`
 * (`slabThickness`: its own, else its level's), with the `holes` cut in it (`opened`).
 */
export function slabSolid(slab: NodeOf<'slab'>, holes: Vec2[][] = [], thickness = slab.thickness ?? DEFAULT_SLAB_THICKNESS): Solid | null {
  if (slab.points.length < 3 || slab.points.length > MOST_SLAB_POINTS || !(thickness > 0)) return null
  const top = slab.height ?? 0
  const cut = holes.slice(0, MOST_SLAB_HOLES)
  return { node: slab.id, role: 'slab', outline: slab.points, ...(cut.length > 0 ? { holes: cut } : {}), bottom: top - thickness, top }
}

/** How far apart two walls may be and still be of one building, in mm: past a gap left by mistake, short of the space between two plans. */
const SAME_BUILDING = 300
/**
 * The building at `p`: the wall nearest to it, the walls that meet or nearly meet it (within 300
 * mm, their thickness aside), those that meet them, and so on, with the box round them (`bounds`);
 * and the boxes of the page's other buildings (`others`), walls that meet in the same way. Plans
 * drawn apart on one page are other buildings; walls round the building (a garden wall) and what
 * they hold are part of it (`withinPlots`).
 */
export function buildingAround(walls: NodeOf<'wall'>[], p: Vec2): { walls: NodeOf<'wall'>[]; bounds: Bounds; others: Bounds[] } | null {
  if (walls.length === 0) return null
  let first = 0
  for (let i = 1; i < walls.length; i++) if (distToSegment(p, walls[i].a, walls[i].b) < distToSegment(p, walls[first].a, walls[first].b)) first = i
  const groups = wallGroups(walls, first)
  const boxOf = (found: number[]): Bounds => boundsOfPoints(found.flatMap((i) => [walls[i].a, walls[i].b]))!
  return { walls: groups[0].map((i) => walls[i]), bounds: boxOf(groups[0]), others: groups.slice(1).map(boxOf) }
}

/**
 * The walls of the building at `p` on the plan `parent` (`buildingAround`), but for railings: where
 * `p` is inside a space they close, or within `reach` of the face of one of them. Null elsewhere,
 * outside, away from walls. What the roof tool fits a roof over (#94).
 */
export function buildingWallsAt(doc: Document, parent: string, p: Vec2, reach = 0): NodeOf<'wall'>[] | null {
  const walls = wallsIn(doc, parent).filter((wall) => !isRailing(wall))
  if (walls.length === 0) return null
  // Its line may be a face (`justify`): a whole thickness off it is on the wall still.
  const onOne = walls.some((wall) => distToSegment(p, wall.a, wall.b) <= wall.thickness + reach)
  if (!onOne && !roomAt(doc, parent, p)) return null
  return buildingAround(walls, p)?.walls ?? null
}

/**
 * The walls of each building (as `buildingAround` finds them), as their indexes in `walls`: the
 * building of `first` first, the others in the order of their first wall.
 */
function wallGroups(walls: NodeOf<'wall'>[], first = 0): number[][] {
  return withinPlots(walls, joinedWalls(walls, first))
}

/** The walls that meet or nearly meet (within 300 mm, their thickness aside), as their indexes in `walls`, those of `first` first. */
function joinedWalls(walls: NodeOf<'wall'>[], first = 0): number[][] {
  const reach = (wall: NodeOf<'wall'>) => wall.thickness + SAME_BUILDING
  const boxes = walls.map((wall) => {
    const r = reach(wall)
    return { minX: Math.min(wall.a.x, wall.b.x) - r, minY: Math.min(wall.a.y, wall.b.y) - r, maxX: Math.max(wall.a.x, wall.b.x) + r, maxY: Math.max(wall.a.y, wall.b.y) + r }
  })
  const kept = new Set<number>()
  /** The walls of one building, from one of them. */
  const joined = (from: number): number[] => {
    const found = [from]
    kept.add(from)
    for (let at = 0; at < found.length; at++) {
      const i = found[at]
      for (let j = 0; j < walls.length; j++) {
        if (kept.has(j) || !boundsTouch(boxes[i], boxes[j]) || !wallsMeet(walls[i], walls[j])) continue
        kept.add(j)
        found.push(j)
      }
    }
    return found
  }
  const groups = walls.length > 0 ? [joined(first)] : []
  for (let i = 0; i < walls.length; i++) if (!kept.has(i)) groups.push(joined(i))
  return groups
}

/** Whether two walls are of one building: their lines within their half thicknesses and 300 mm of each other. */
const wallsMeet = (a: NodeOf<'wall'>, b: NodeOf<'wall'>) => segmentsApart(a.a, a.b, b.a, b.b) <= (a.thickness + b.thickness) / 2 + SAME_BUILDING

/**
 * `groups` with each one whose box lies inside another's taken into the largest that holds it, in
 * the place of the first of them: walls round a building are its plot (a garden wall), not a plan
 * drawn beside it, and what stands between them is the building's (#76: from a viewpoint in the
 * house, every tree in a walled garden went with the garden wall, whose box held it, and vanished).
 */
function withinPlots(walls: NodeOf<'wall'>[], groups: number[][]): number[][] {
  const boxes = groups.map((group) => boundsOfPoints(group.flatMap((i) => [walls[i].a, walls[i].b]))!)
  const area = (b: Bounds) => (b.maxX - b.minX) * (b.maxY - b.minY)
  const inside = (a: Bounds, b: Bounds) => a.minX >= b.minX && a.minY >= b.minY && a.maxX <= b.maxX && a.maxY <= b.maxY
  // The plot each is in: of the boxes holding it, its own among them, the largest, the first of equal ones.
  const plot = boxes.map((box, j) => {
    let best = j
    for (let k = 0; k < boxes.length; k++) {
      if (k === j || !inside(box, boxes[k])) continue
      const [a, b] = [area(boxes[k]), area(boxes[best])]
      if (a > b || (a === b && k < best)) best = k
    }
    return best
  })
  const merged = new Map<number, number[]>()
  groups.forEach((group, j) => {
    const into = merged.get(plot[j])
    if (into) into.push(...group)
    else merged.set(plot[j], [...group])
  })
  return [...merged.values()]
}

/** How far a wall's line may be from the edge of a floor it bounds, past its thickness, in mm. */
const ALONG_SLACK = 10

/**
 * Whether a space the walls close is the ground of a plot, open to the sky: the walls round it are
 * apart from those of a building standing inside it (not joined to them, `wallsMeet`), and lower than them (a garden
 * wall round the house, #76: its garden had a ceiling at the house's height, which shaded all of it
 * and cut its trees). A room's own walls are not lower than a closet standing in it, nor apart from
 * those round its courtyard.
 */
function plotGround(doc: Document, walls: NodeOf<'wall'>[]): (region: Region) => boolean {
  if (walls.length === 0 || walls.length > MOST_SORTED) return () => false
  /** The walls along a ring of a floor: those whose line is within their thickness of one of its edges. */
  const along = (ring: Vec2[]): number[] => {
    const box = boundsOfPoints(ring)
    if (!box) return []
    const found: number[] = []
    walls.forEach((wall, i) => {
      const r = wall.thickness + ALONG_SLACK
      const [minX, maxX, minY, maxY] = [Math.min(wall.a.x, wall.b.x) - r, Math.max(wall.a.x, wall.b.x) + r, Math.min(wall.a.y, wall.b.y) - r, Math.max(wall.a.y, wall.b.y) + r]
      if (maxX < box.minX || minX > box.maxX || maxY < box.minY || minY > box.maxY) return
      for (let k = 0; k < ring.length; k++) {
        const [p, q] = [ring[k], ring[(k + 1) % ring.length]]
        if (Math.max(p.x, q.x) < minX || Math.min(p.x, q.x) > maxX || Math.max(p.y, q.y) < minY || Math.min(p.y, q.y) > maxY) continue
        if (segmentsApart(wall.a, wall.b, p, q) > r) continue
        found.push(i)
        return
      }
    })
    return found
  }
  const highest = (found: number[]) => Math.max(...found.map((i) => heightOf(doc, walls[i])))
  return (region) => {
    if (region.holes.length === 0) return false
    const round = along(region.outline)
    if (round.length === 0) return false
    // Lower first, which is quick: a room round a closet or a courtyard is not, and is done with.
    const top = highest(round)
    const every = region.holes.map(along)
    const holes = every.filter((inside) => inside.length > 0 && highest(inside) > top)
    if (holes.length === 0) return false
    // Then apart: the walls joined to those round it, found from them among the walls along the space
    // alone (any that joins them to a building inside it stands in it, and is along it too); few, the
    // walls of a garden.
    const joined = new Set(round)
    const near = [...new Set(every.flat())].filter((i) => !joined.has(i))
    for (const queue = [...round]; queue.length > 0; ) {
      const i = queue.pop()!
      for (const j of near) {
        if (joined.has(j) || !wallsMeet(walls[i], walls[j])) continue
        joined.add(j)
        queue.push(j)
      }
    }
    return holes.some((inside) => inside.every((i) => !joined.has(i)))
  }
}

/** The most walls `buildingsOf` sorts into buildings: past it, a page is one building (the sort goes over every pair). */
const MOST_SORTED = 4000

/**
 * The buildings of a page that has levels: the walls of all its levels that meet or nearly meet on
 * the plan, whichever level they are on (as `buildingAround` finds them), each as the box round
 * them, from left to right. Plans drawn apart on one page (two versions of a flat side by side) are
 * two buildings, which its view in the editor shows or hides each by itself.
 */
export function buildingsOf(doc: Document, pageId: string): Bounds[] {
  const walls = [pageId, ...levelsOn(doc, pageId).map((level) => level.id)].flatMap((id) => wallsIn(doc, id))
  if (walls.length === 0) return []
  if (walls.length > MOST_SORTED) return [boundsOfPoints(walls.flatMap((wall) => [wall.a, wall.b]))!]
  return wallGroups(walls)
    .map((group) => boundsOfPoints(group.flatMap((i) => [walls[i].a, walls[i].b]))!)
    .sort((a, b) => a.minX - b.minX || a.minY - b.minY)
}

/** How far apart two boxes are: 0 when they touch or overlap. */
function boundsApart(a: Bounds, b: Bounds): number {
  return Math.hypot(Math.max(0, a.minX - b.maxX, b.minX - a.maxX), Math.max(0, a.minY - b.maxY, b.minY - a.maxY))
}

/** How far apart two segments are: 0 when they cross. */
function segmentsApart(a: Vec2, b: Vec2, c: Vec2, d: Vec2): number {
  const side = (p: Vec2, q: Vec2, r: Vec2) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  const crosses = side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
  return crosses ? 0 : Math.min(distToSegment(a, c, d), distToSegment(b, c, d), distToSegment(c, a, b), distToSegment(d, a, b))
}

/**
 * A wall as its solid stretches, each as high as the wall, and over and under each door or window
 * between them, the wall above its top and below its sill; in a window, its glass.
 */
/**
 * The solids of a wall of the drawing (`wallSolids`), kept while nothing it is raised from changes:
 * what its outline is drawn from (`readWallAndNear`), its page's height for walls, and the doors and
 * windows in it, which stand where it does. Raising the plan at each step of a drag worked out the
 * joints of every wall again, which was most of raising it.
 */
const solidsOfWall = query<string, Solid[], Registry>('solids of a wall', (r, id) => {
  // Its level, read on the way up to its plan, says how high a wall of no height of its own is.
  const wall = readWallAndNear(r, id)
  return wallSolids(r.untracked(), wall, r.env)
})

/**
 * A railing of glass raised in 3D: its glass panel across the middle of its thickness, seen
 * through (`role: 'glass'`), the handrail along its top and a metal post at each end and those
 * between, as high as the handrail's underside. The glass and the handrail are bands of the wall,
 * mitred at the corners where railings of glass meet (`wallBandPolygons`), as the plan draws it;
 * a corner has one post, turned along it, drawn by the first of the two railings there. Its line,
 * thickness and height are a wall's.
 */
function glassRailingSolids(doc: Document, wall: NodeOf<'wall'>, registry: Registry, height: number): Solid[] {
  const course = courseOf(wall)
  const length = course.length
  if (length < 1e-6 || height <= 0) return []
  const { glass, rail } = glassAcross(wall)
  const { glassBottom, glassTop, railBottom } = glassHeights(height)
  const out: Solid[] = []
  if (glassTop - glassBottom > SLIVER) {
    for (const outline of wallBandPolygons(wall, doc, registry, glass * 2)) out.push({ node: wall.id, role: 'glass', outline, bottom: glassBottom, top: glassTop })
  }
  for (const outline of wallBandPolygons(wall, doc, registry, rail * 2)) out.push({ node: wall.id, role: 'wall', outline, bottom: railBottom, top: height, finish: 'metal' })
  const half = Math.min(RAILING_POST, wall.thickness, length / 3) / 2
  const spots = railingPostSpots(length)
  for (let i = 0; i < spots.length; i++) {
    // At an end joined to another railing of glass, one post at the corner stands for both: the first railing there draws it.
    if (i === 0 || i === spots.length - 1) {
      const end = i === 0 ? 'a' : 'b'
      const corner = railingCornerPost(doc, wall, end, half)
      if (corner) {
        if (corner.owns) out.push({ node: wall.id, role: 'wall', outline: corner.outline, bottom: 0, top: railBottom, finish: 'metal' })
        continue
      }
      // A post at a free end stands flush with it, not sticking out past the glass and the handrail.
      out.push({ node: wall.id, role: 'wall', outline: railingPostSquare(wall, end === 'a' ? half : length - half, half), bottom: 0, top: railBottom, finish: 'metal' })
      continue
    }
    out.push({ node: wall.id, role: 'wall', outline: railingPostSquare(wall, spots[i], half), bottom: 0, top: railBottom, finish: 'metal' })
  }
  return out
}

/**
 * A railing of posts raised in 3D: its handrail along the top, a lower rail near the floor, the
 * posts (as a glass railing's, one at a corner shared with the other railing there) up to the
 * handrail, and upright bars between the rails. All of metal.
 */
function postsRailingSolids(doc: Document, wall: NodeOf<'wall'>, registry: Registry, height: number): Solid[] {
  const course = courseOf(wall)
  const length = course.length
  if (length < 1e-6 || height <= 0) return []
  const { baseBottom, baseTop, barBottom, barTop, railBottom } = postsHeights(height)
  const out: Solid[] = []
  for (const outline of wallBandPolygons(wall, doc, registry, 30)) {
    out.push({ node: wall.id, role: 'wall', outline, bottom: railBottom, top: height, finish: 'metal' })
    if (baseTop - baseBottom > SLIVER) out.push({ node: wall.id, role: 'wall', outline, bottom: baseBottom, top: baseTop, finish: 'metal' })
  }
  const half = Math.min(RAILING_POST, wall.thickness, length / 3) / 2
  const spots = railingPostSpots(length)
  for (let i = 0; i < spots.length; i++) {
    if (i === 0 || i === spots.length - 1) {
      const end = i === 0 ? 'a' : 'b'
      const corner = railingCornerPost(doc, wall, end, half)
      if (corner) {
        if (corner.owns) out.push({ node: wall.id, role: 'wall', outline: corner.outline, bottom: 0, top: railBottom, finish: 'metal' })
        continue
      }
      out.push({ node: wall.id, role: 'wall', outline: railingPostSquare(wall, end === 'a' ? half : length - half, half), bottom: 0, top: railBottom, finish: 'metal' })
      continue
    }
    out.push({ node: wall.id, role: 'wall', outline: railingPostSquare(wall, spots[i], half), bottom: 0, top: railBottom, finish: 'metal' })
  }
  const barHalf = Math.min(RAILING_BAR, wall.thickness) / 2
  for (const s of railingBarSpots(length, half)) {
    out.push({ node: wall.id, role: 'wall', outline: railingPostSquare(wall, s, barHalf), bottom: barBottom, top: barTop, finish: 'metal' })
  }
  return out
}

function wallSolids(doc: Document, wall: NodeOf<'wall'>, registry: Registry, seen = (node: Node) => shownOnPlan(doc, node)): Solid[] {
  const height = heightOf(doc, wall)
  if (railingStyle(wall) === 'glass') return glassRailingSolids(doc, wall, registry, height)
  if (railingStyle(wall) === 'posts') return postsRailingSolids(doc, wall, registry, height)
  const { pieces } = wallParts(wall, doc, registry)
  const out: Solid[] = pieces.map((piece) => ({ node: wall.id, role: 'wall', outline: piece.outline, bottom: 0, top: height }))
  const openings = wallOpenings(doc, wall, registry).filter(({ node }) => seen(node))
  for (let i = 0; i + 1 < pieces.length; i++) {
    const [before, after] = [pieces[i], pieces[i + 1]]
    if (before.end.length < 2 || after.start.length < 2) continue
    // Across the gap: the end of one stretch (right face to left) and the start of the next (left to right).
    const [right0, left0] = [before.end[0], before.end[before.end.length - 1]]
    const [left1, right1] = [after.start[0], after.start[after.start.length - 1]]
    const gap = [right0, left0, left1, right1]
    const middle = (before.to + after.from) / 2
    const opening = openings.find(({ from, to }) => from <= middle && to >= middle)
    const kind = opening && registry.parametric.get(opening.node.kind)
    if (!opening || !kind) {
      out.push({ node: wall.id, role: 'wall', outline: gap, bottom: 0, top: height })
      continue
    }
    // Where it is, even above the wall's top: a roof over the wall raises the wall round it (`wallUnderRoofs`).
    const [sill, head] = heightsOf(kind, registry.resolveProps(kind, opening.node.props), Infinity)
    const [bottom, top] = [sill, Number.isFinite(head) ? head : height]
    // Over it, even where it reaches above the wall: a roof over the wall raises it (`wallUnderRoofs`), and `massing` leaves out what is left of no height.
    out.push({ node: wall.id, role: 'wall', outline: gap, bottom: top, top: height })
    if (bottom > SLIVER) {
      out.push({ node: wall.id, role: 'wall', outline: gap, bottom: 0, top: bottom })
      // What starts above the floor is a window: glass across it, in the middle of the wall, unless its kind makes its own.
      if (top - bottom > SLIVER && !kind.solids) out.push({ node: opening.node.id, role: 'glass', outline: pane(mid(right0, left0), mid(left1, right1), norm(sub(left0, right0))), bottom, top })
    }
  }
  return out
}

/** A wall's solid under the roofs of its plan (`wallUnderRoofs`; a door's or a window's, of a wall of no top, `Infinity`), kept with it while the slopes over it and the wall's height are the same: a drag raises the plan again at every step. */
const fittedUnder = new WeakMap<Solid, { faces: RoofFace[]; height: number; open: Vec2[][]; solids: Solid[] }>()
function underRoofs(solid: Solid, faces: RoofFace[], height: number, open: Vec2[][]): Solid[] {
  const kept = fittedUnder.get(solid)
  const same = <T>(a: T[], b: T[]) => a.length === b.length && a.every((one, i) => one === b[i])
  if (kept && kept.height === height && same(kept.faces, faces) && same(kept.open, open)) return kept.solids
  const solids = wallUnderRoofs(solid, faces, height, open)
  fittedUnder.set(solid, { faces, height, open, solids })
  return solids
}

/** The most roof windows and roof openings cut out of the roofs of a plan: past them, the rest are left out. */
const MOST_ROOF_CUTS = 500

/**
 * What an object cuts out of the roofs (`RoofCut`), placed, told the slope over its insertion point;
 * kept with it while it and that slope are the same, so that the walls fitted under the roofs are
 * kept too (`fittedUnder`). Null where it cuts nothing, or no roof is over it.
 */
const cutsPlaced = new WeakMap<Node, { face: RoofFace | null; cut: { outline: Vec2[]; open: boolean } | null }>()
function roofCutOf(node: NodeOf<'parametric'>, faces: RoofFace[], registry: Registry): { outline: Vec2[]; open: boolean } | null {
  const kind = registry.parametric.get(node.kind)
  if (!kind?.roof) return null
  const face = faceAt(faces, { x: node.x, y: node.y })
  const kept = cutsPlaced.get(node)
  if (kept && kept.face === face) return kept.cut
  let cut: { outline: Vec2[]; open: boolean } | null = null
  try {
    const outline = face ? kind.roof.cut(registry.resolveProps(kind, node.props), slopeEnv(face, node)) : null
    if (outline && outline.length >= 3) cut = { outline: outline.slice(0, MOST_SLAB_POINTS).map((p) => applyTransform(p, node)), open: !!kind.roof.open }
  } catch {
    cut = null
  }
  cutsPlaced.set(node, { face, cut })
  return cut
}

/** A solid of a roof with `cuts` taken out of it: each piece left, its underside and top in the slope's planes still. */
function holed(solid: Solid, cuts: Vec2[][]): Solid[] {
  const box = boundsOfPoints(solid.outline)
  const near = cuts.filter((cut) => box && boundsTouch(boundsOfPoints(cut)!, box))
  if (near.length === 0) return [solid]
  const pieces = cutOut([{ outline: solid.outline, holes: solid.holes ?? [] }], near)
  if (pieces.length === 1 && pieces[0].outline === solid.outline && pieces[0].holes === (solid.holes ?? [])) return [solid]
  const { bottom: under, top: over } = slopeOf(solid)
  const { holes: _, upper: __, bottoms: ___, tops: ____, ...rest } = solid
  return pieces.map((piece) => {
    const points = [piece.outline, ...piece.holes].flat()
    const bottoms = points.map((p) => heightOn(under, p))
    const tops = points.map((p) => heightOn(over, p))
    return { ...rest, outline: piece.outline, ...(piece.holes.length > 0 ? { holes: piece.holes } : {}), bottom: Math.min(...bottoms), top: Math.max(...tops), bottoms, tops }
  })
}

/**
 * The solids of what is set in a roof (a roof window), laid in the slope over its insertion point:
 * each told that slope (`slopeEnv`), its heights over the roof's underside there, measured upright.
 * None where no roof is over it.
 */
function inSlope(node: NodeOf<'parametric'>, faces: RoofFace[], registry: Registry): Solid[] {
  const kind = registry.parametric.get(node.kind)
  const face = faceAt(faces, { x: node.x, y: node.y })
  if (!kind?.solids || !face) return []
  let slabs: KindSolid[] = []
  try {
    slabs = kind.solids(registry.resolveProps(kind, node.props), slopeEnv(face, node)).slice(0, MOST_SLABS)
  } catch {
    return []
  }
  const place = (ring: Vec2[]) => ring.map((p) => applyTransform(p, node))
  // Its plan is not painted on it: what is dashed overhead on the plan would be dashed on its frame.
  return slabs
    .filter((slab) => slab.outline.length >= 3 && slab.top > slab.bottom)
    .map((slab) => {
      const outline = place(slab.outline)
      const holes = (slab.holes ?? []).filter((hole) => hole.length >= 3).map(place)
      const points = [outline, ...holes].flat()
      const bottoms = points.map((p) => heightOn(face.under, p) + slab.bottom)
      const tops = points.map((p) => heightOn(face.under, p) + slab.top)
      return {
        node: node.id,
        role: slab.finish === 'glass' ? ('glass' as const) : ('object' as const),
        outline,
        ...(holes.length > 0 ? { holes } : {}),
        bottom: Math.min(...bottoms),
        top: Math.max(...tops),
        bottoms,
        tops,
        ...finishOf(slab),
        inRoof: true as const,
      }
    })
}

/** An outline made larger by `d` all round, each side moved out along its own perpendicular. */
function grown(outline: Vec2[], d: number): Vec2[] {
  const n = outline.length
  if (n < 3) return outline
  // Which way is out: the outline runs one way or the other round its area.
  let area = 0
  for (let i = 0; i < n; i++) area += outline[i].x * outline[(i + 1) % n].y - outline[(i + 1) % n].x * outline[i].y
  const out = area > 0 ? 1 : -1
  return outline.map((p, i) => {
    const [prev, next] = [outline[(i + n - 1) % n], outline[(i + 1) % n]]
    const normal = (a: Vec2, b: Vec2) => {
      const e = norm(sub(b, a))
      return { x: e.y * out, y: -e.x * out }
    }
    const [n1, n2] = [normal(prev, p), normal(p, next)]
    const bisector = { x: n1.x + n2.x, y: n1.y + n2.y }
    const length = Math.hypot(bisector.x, bisector.y)
    if (length < 1e-6) return p
    // Along the bisector, as far as keeps each side `d` away, but no further than 4 d at a sharp corner.
    const k = Math.min(4 * d, d / Math.max(0.25, (bisector.x * n1.x + bisector.y * n1.y) / length))
    return add(p, scale({ x: bisector.x / length, y: bisector.y / length }, k))
  })
}

/** A thin pane from `p` to `q`, `across` being the way across the wall. */
function pane(p: Vec2, q: Vec2, across: Vec2): Vec2[] {
  const half = scale(across, PANE / 2)
  return [add(p, half), add(q, half), sub(q, half), sub(p, half)]
}

/**
 * How high an object stands, in mm, from its underside to its top: what an elevation draws of it.
 * What is fixed on a wall is measured to its centre unless its kind says to its underside; with no
 * height of its own, it is a socket's plate. Null for what has no height: it is not raised.
 */
export function objectHeights(doc: Document, node: NodeOf<'instance'> | NodeOf<'parametric'>, registry: Registry): [number, number] | null {
  const z = heightAboveFloor(node, registry) ?? 0
  if (node.type === 'instance') {
    const component = doc.nodes[node.component]
    const tall = component?.type === 'component' && component.height ? component.height * (node.scale ?? 1) : undefined
    return tall && tall > 0 ? [z, z + tall] : null
  }
  const kind = registry.parametric.get(node.kind)
  if (!kind) return null
  const tall = kind.height?.(propsInPlace(doc, node, registry))
  const mount = mountOf(node, registry)
  if (mount?.on === 'wall') {
    const h = tall && tall > 0 ? tall : PLATE
    return mount.measured === 'bottom' ? [z, z + h] : [Math.max(0, z - h / 2), Math.max(0, z - h / 2) + h]
  }
  return tall && tall > 0 ? [z, z + tall] : null
}

/** The outline of an object on the plan as the drawing draws it: the convex outline of its shapes, its words left out (a height written beside it). */
export function footprint(doc: Document, node: Node, registry: Registry): Vec2[] {
  const points = nodePrimitives(node, { doc, registry, depth: 0 })
    .filter((p) => p.kind !== 'text')
    .flatMap(outlineOf)
  const hull = convexHull(points)
  // Nothing to stand up: drawn as a line, or not at all.
  if (hull.length < 3) return []
  const extent = Math.max(...hull.map((p) => dist(p, hull[0])))
  return extent > 1 ? hull : []
}

/** The most slabs one object is made of: what its kind gives past it is left out. */
const MOST_SLABS = 400

/**
 * An object in 3D: the slabs its kind makes it of (`solids`), placed where it stands; else its
 * outline on the plan raised from its underside to its top. Each carries the drawings to paint.
 */
/**
 * The solids of each parametric object, kept with the node they were made of, for as long as the
 * same extensions are in use: a node is never changed, only replaced, and what a parametric object
 * that is not an opening is made of depends on nothing else, but for how tall it is where its kind
 * works that out (`heightInPlace`) and the slab a stair comes up to (`slabArrivedAt`), kept with them. A plan edited is then raised again in the time it takes to
 * raise what the edit changed, and a renderer can tell the solids it has already by who they are.
 */
const raisedObjects = new WeakMap<object, { registry: Registry; version: number; tall: number | null; slab: number | null; solids: Solid[] }>()

function objectSolids(doc: Document, node: NodeOf<'instance'> | NodeOf<'parametric'>, registry: Registry): Solid[] {
  if (node.type === 'instance') return placedSolids(doc, node, registry)
  const kind = registry.parametric.get(node.kind)
  if (!kind || kind.opening) return raiseObject(doc, node, registry, kind)
  const tall = heightInPlace(doc, node, registry)
  const slab = slabArrivedAt(doc, node, registry)
  const kept = raisedObjects.get(node)
  if (kept && kept.registry === registry && kept.version === registry.version && kept.tall === tall && kept.slab === slab) return kept.solids
  const solids = raiseObject(doc, node, registry, kind)
  raisedObjects.set(node, { registry, version: registry.version, tall, slab, solids })
  return solids
}

/**
 * The solids of a component placed, kept while it, all its component holds and the layers are the
 * very same objects (what it is raised from), so that its shade is not worked out again at each
 * step of a drag of something else.
 */
const placementsRaised = new WeakMap<Node, { registry: Registry; version: number; layers: Document['layers']; held: Node[]; solids: Solid[] }>()

function placedSolids(doc: Document, node: NodeOf<'instance'>, registry: Registry): Solid[] {
  const held: Node[] = []
  const hold = (id: string, depth: number) => {
    const holder = doc.nodes[id]
    if (!holder || depth > 8) return
    held.push(holder)
    for (const child of childrenOf(doc, id)) {
      held.push(child)
      if (child.type === 'group') hold(child.id, depth + 1)
      if (child.type === 'instance') hold(child.component, depth + 1)
    }
  }
  hold(node.component, 0)
  const kept = placementsRaised.get(node)
  if (kept && kept.registry === registry && kept.version === registry.version && kept.layers === doc.layers && kept.held.length === held.length && kept.held.every((one, i) => one === held[i])) return kept.solids
  const solids = raiseObject(doc, node, registry, undefined)
  placementsRaised.set(node, { registry, version: registry.version, layers: doc.layers, held, solids })
  return solids
}

function raiseObject(doc: Document, node: NodeOf<'instance'> | NodeOf<'parametric'>, registry: Registry, kind: ParametricKind | undefined): Solid[] {
  if (node.type === 'parametric' && kind?.solids) {
    let slabs: ReturnType<NonNullable<typeof kind.solids>> = []
    // A kind's slabs that fail are not drawn: the object is drawn as its outline raised.
    try {
      slabs = kind.solids(propsInPlace(doc, node, registry), {}).slice(0, MOST_SLABS)
    } catch {
      slabs = []
    }
    slabs = slabs.filter((slab) => slab.outline.length >= 3 && slab.top > slab.bottom)
    if (slabs.length > 0) {
      // What hangs from the ceiling is hung there once it is known (`massing`), unless the object is
      // given a height of its own, which its underside is at.
      const hung = kind.hangs ? (node.z === undefined ? 'ceiling' : node.z - Math.min(...slabs.map((slab) => slab.bottom))) : null
      const z = hung === 'ceiling' ? 0 : (hung ?? objectHeights(doc, node, registry)?.[0] ?? heightAboveFloor(node, registry) ?? 0)
      const drawings = drawingsOf(doc, node, registry)
      const place = (ring: Vec2[]) => ring.map((p) => applyTransform(p, node))
      return slabs.map((slab) => ({
        node: node.id,
        role: slab.finish === 'glass' ? ('glass' as const) : ('object' as const),
        outline: place(slab.outline),
        ...(slab.holes?.length ? { holes: slab.holes.filter((hole) => hole.length >= 3).map(place) } : {}),
        bottom: z + slab.bottom,
        top: z + slab.top,
        // A slab that slopes (a roof's) is not painted: its elevations are drawn on upright planes,
        // and laid on its thin, sloping faces they drew lines across its eaves and its gable edge.
        ...(slab.bottoms?.length || slab.tops?.length ? {} : { drawings }),
        ...finishOf(slab),
        ...(slab.upper?.length === slab.outline.length && !slab.holes?.length ? { upper: place(slab.upper) } : {}),
        ...(slab.bottoms?.length === slab.outline.length && !slab.holes?.length ? { bottoms: slab.bottoms.map((h) => z + h) } : {}),
        ...(slab.tops?.length === slab.outline.length && !slab.holes?.length ? { tops: slab.tops.map((h) => z + h) } : {}),
        ...(slab.toCeiling && hung === null ? { [TO_CEILING]: true } : {}),
        ...(hung === 'ceiling' ? { [HUNG]: true } : {}),
      }))
    }
  }
  const heights = objectHeights(doc, node, registry)
  if (!heights) return []
  const outline = footprint(doc, node, registry)
  return outline.length >= 3 ? [{ node: node.id, role: 'object', outline, bottom: heights[0], top: heights[1], drawings: drawingsOf(doc, node, registry) }] : []
}

/**
 * A door or a window its kind makes in 3D (`ParametricKind.solids`): its frame, its leaves, its
 * glass, told the thickness of the wall it is in, placed where it is. One on no wall is not raised.
 * Seen `from` a point, what is to be seen from one side of the wall only (`side`) is left out from
 * the other: a leaf opened away from the viewpoint.
 */
/**
 * The solids of doors and windows, by the opening and the thickness of the wall it is in, which is
 * all they are made from (seen from nowhere in particular): the same ones from one state of the
 * drawing to the next, so that their shade is not worked out again when something else moved.
 */
const openingsRaised = new WeakMap<Node, { registry: Registry; version: number; thickness: number; solids: Solid[] }>()

function openingSolids(doc: Document, node: NodeOf<'parametric'>, registry: Registry, from?: Vec2): Solid[] {
  const kind = registry.parametric.get(node.kind)
  const wall = kind?.solids && hostWall(doc, node, registry)
  if (!kind?.solids || !wall) return []
  if (from) return raiseOpening(node, registry, kind, wall.thickness, from)
  const kept = openingsRaised.get(node)
  if (kept && kept.registry === registry && kept.version === registry.version && kept.thickness === wall.thickness) return kept.solids
  const solids = raiseOpening(node, registry, kind, wall.thickness)
  openingsRaised.set(node, { registry, version: registry.version, thickness: wall.thickness, solids })
  return solids
}

function raiseOpening(node: NodeOf<'parametric'>, registry: Registry, kind: ParametricKind, thickness: number, from?: Vec2): Solid[] {
  if (!kind.solids) return []
  let slabs: KindSolid[] = []
  try {
    slabs = kind.solids(registry.resolveProps(kind, node.props), { wallThickness: thickness }).slice(0, MOST_SLABS)
  } catch {
    return []
  }
  const place = (ring: Vec2[]) => ring.map((p) => applyTransform(p, node))
  const here = from && inverseTransform(from, node).y
  return slabs
    .filter((slab) => slab.outline.length >= 3 && slab.top > slab.bottom && !(slab.side && here !== undefined && Math.sign(here) === -slab.side))
    .map((slab) => ({
      node: node.id,
      role: slab.finish === 'glass' ? ('glass' as const) : ('object' as const),
      outline: place(slab.outline),
      ...(slab.holes?.length ? { holes: slab.holes.filter((hole) => hole.length >= 3).map(place) } : {}),
      bottom: slab.bottom,
      top: slab.top,
      ...finishOf(slab),
      ...(slab.upper?.length === slab.outline.length && !slab.holes?.length ? { upper: place(slab.upper) } : {}),
    }))
}

/** What a slab of a kind looks like in 3D: its finish but glass (a role of its own), and the beam of one giving light. */
function finishOf(slab: KindSolid): Pick<Solid, 'finish' | 'beam'> {
  if (slab.finish !== 'dark' && slab.finish !== 'metal' && slab.finish !== 'light') return {}
  return { finish: slab.finish, ...(slab.finish === 'light' && slab.beam && slab.beam > 0 ? { beam: Math.min(slab.beam, 170) } : {}) }
}

/**
 * What the drawing draws of an object, to be painted on its solid (`SolidDrawings`). Its words are
 * left out, and the outlines of what runs on into what stands beside it (`run`: a worktop), whose
 * edges its solids draw where they show and not where two worktops meet flush.
 */
export function drawingsOf(doc: Document, node: NodeOf<'instance'> | NodeOf<'parametric'>, registry: Registry): SolidDrawings {
  const drawn = (prims: Primitive[] | undefined) => prims?.filter((p) => (p.kind === 'path' && !(p.run && p.closed)) || p.kind === 'ellipse')
  const origin = applyTransform({ x: 0, y: 0 }, node)
  const along = sub(applyTransform({ x: 1, y: 0 }, node), origin)
  const ownY = norm(sub(applyTransform({ x: 0, y: 1 }, node), origin))
  // Its plan on its top, but what the plan draws there only (`planOnly`: the fronts under a worktop).
  const top = drawn(nodePrimitives(node, { doc, registry, depth: 0 }))!.filter((p) => !(p.kind === 'path' && p.planOnly))
  const base = heightAboveFloor(node, registry) ?? 0
  if (node.type !== 'parametric') return { top, origin, along, facing: ownY, base }
  const kind = registry.parametric.get(node.kind)
  const facing = mountOf(node, registry)?.out === 'up' ? { x: -ownY.x, y: -ownY.y } : ownY
  if (!kind) return { top, origin, along, facing, base }
  const props = propsInPlace(doc, node, registry)
  // A kind's drawing that fails is not painted: the object is still drawn, plain.
  const own = (draw: ((props: Record<string, any>) => Primitive[]) | undefined) => {
    try {
      return drawn(draw?.(props))
    } catch {
      return undefined
    }
  }
  return { top, front: own(kind.front), side: own(kind.side), back: own(kind.back), origin, along, facing, base }
}
