import { eyeHeightOf, fovOf, lookOf, pitchOf, solidAt, type Camera, type Solid, type Vec2 } from '@opencalque/core'

/*
 * How a 3D view gone into is moved (#99): turned round what is in the middle of it, moved, walked
 * nearer, made to see it all, and walked through (#92). Worked out on a camera whose numbers are
 * kept whole, then rounded as a viewpoint keeps them (`cameraPatch`) only to be stored: rounded at
 * each step, a drag up and down went by jumps. Kept apart from the view so that it can be tested.
 */

/** Where it is first looked at from: from which way (degrees, 0 looking north) and how far down. */
const FIRST = { turn: 35, down: 30 }
/** How wide the lens is at first, in degrees across. */
const FOV = 40

/** How steeply the eye looks down as it turns, in degrees: as steeply as a camera can (`pitchOf`). */
const MOST_OVER = 60

/** The box round the building, as `boxOf` gives it. */
export interface BuildingBox {
  centre: Vec2
  middle: number
  /** How high its foot is, where the ground is taken to be. */
  bottom: number
  reach: number
  corners: Vec2[]
}

/** The box round the building, on the plan and in height, and its corners on the plan. */
export function boxOf(solids: Solid[], floors: { base: number; height: number }[]): BuildingBox {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity]
  let [bottom, top] = [Infinity, -Infinity]
  for (const solid of solids) {
    for (const p of solid.outline) {
      minX = Math.min(minX, p.x)
      minY = Math.min(minY, p.y)
      maxX = Math.max(maxX, p.x)
      maxY = Math.max(maxY, p.y)
    }
    bottom = Math.min(bottom, solid.bottom)
    top = Math.max(top, solid.top)
  }
  for (const floor of floors) {
    bottom = Math.min(bottom, floor.base)
    top = Math.max(top, floor.base + floor.height)
  }
  if (!Number.isFinite(minX)) [minX, minY, maxX, maxY] = [-5000, -5000, 5000, 5000]
  if (!Number.isFinite(bottom)) [bottom, top] = [0, 3000]
  const corners = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ]
  return { centre: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, middle: (bottom + top) / 2, bottom, reach: Math.hypot(maxX - minX, maxY - minY, top - bottom) / 2, corners }
}

/** `camera` moved `right` mm to its right, `up` mm higher and `ahead` mm forward on the plan, looking the same way. */
export function stepped(camera: Camera, right: number, up: number, ahead: number): Camera {
  const look = lookOf(camera) ?? { x: 0, y: -1 }
  const [dx, dy] = [-look.y * right + look.x * ahead, look.x * right + look.y * ahead]
  // Ahead goes the way it looks, down too when it looks down: walking in comes nearer the building.
  const rise = Math.tan((pitchOf(camera) * Math.PI) / 180) * ahead
  return { ...camera, a: { x: camera.a.x + dx, y: camera.a.y + dy }, b: { x: camera.b.x + dx, y: camera.b.y + dy }, eyeHeight: eyeHeightOf(camera) + up + rise }
}

export type Point3 = { x: number; y: number; z: number }

/** Which way `camera` looks, tilted, as a unit vector. */
function aheadOf(camera: Camera): Point3 {
  const look = lookOf(camera) ?? { x: 0, y: -1 }
  const tilt = (pitchOf(camera) * Math.PI) / 180
  return { x: look.x * Math.cos(tilt), y: look.y * Math.cos(tilt), z: Math.sin(tilt) }
}

/**
 * The point the middle of the view shows: the storey, plan or ground there, else as far ahead as the middle of the building.
 * It lies on the line the eye looks along, so that turning round it starts from where the eye is, never jumping to look at the middle of the building.
 */
export function pivotOf(camera: Camera, box: BuildingBox, hits: Solid[], aspect: number): Point3 {
  const at = pointAt(camera, hits, 0.5, 0.5, aspect, box)
  if (at) return at
  const ahead = aheadOf(camera)
  const eye = { x: camera.a.x, y: camera.a.y, z: eyeHeightOf(camera) }
  const depth = Math.max(1000, (box.centre.x - eye.x) * ahead.x + (box.centre.y - eye.y) * ahead.y + (box.middle - eye.z) * ahead.z)
  return { x: eye.x + ahead.x * depth, y: eye.y + ahead.y * depth, z: eye.z + ahead.z * depth }
}

/** How close the wheel brings the eye to what is under the pointer, in mm, however much it is turned: it stops there, never going through. */
const CLOSEST = 250

/**
 * What is under the pointer at (`u`, `v`) of the view of `camera`, as a point, or null where nothing is.
 * Given the building's `box`, the ground at its foot is something too, as far as a few times the
 * building is off (not out towards the horizon): pressed on the ground, a turn went round a point as
 * far ahead as the middle of the building, and swept what was near across the view.
 */
export function pointAt(camera: Camera, hits: Solid[], u: number, v: number, aspect: number, box?: BuildingBox): Point3 | null {
  const hit = solidAt(hits, camera, u, v, aspect)
  if (hit) return { x: hit.at.x, y: hit.at.y, z: hit.height }
  if (!box) return null
  const ray = rayAt(camera, u, v, aspect)
  const ground = meetsLevel(ray, box.bottom)
  if (!ground) return null
  const at = { x: ground.x, y: ground.y, z: box.bottom }
  const far = Math.hypot(at.x - ray.from.x, at.y - ray.from.y, at.z - ray.from.z)
  return far <= 2 * (distanceTo(camera, box) + box.reach) ? at : null
}

/**
 * `camera` gone towards what is under the pointer at (`u`, `v`), along the ray through it (back from
 * it when `share` is negative), its distance to it multiplied by e^-`share`: steps shrink as it comes
 * near and grow as it goes away, a step back undoes a step in exactly (by a share of the distance each
 * way, in then out did not come back), and it stops short of it. The ground is under the pointer too
 * (`pointAt`); where nothing is, it goes by how far the building is. Its eye moves, never the way it looks.
 */
export function zoomedAt(camera: Camera, hits: Solid[], box: BuildingBox, u: number, v: number, aspect: number, share: number): Camera {
  const ray = rayAt(camera, u, v, aspect)
  const at = pointAt(camera, hits, u, v, aspect, box)
  const far = at ? Math.hypot(at.x - ray.from.x, at.y - ray.from.y, at.z - ray.from.z) : Math.max(1000, distanceTo(camera, box))
  let by = Math.max(CLOSEST, far) * (1 - Math.exp(-share))
  if (at && by > 0) by = Math.min(by, Math.max(0, far - CLOSEST))
  const k = by / Math.max(1e-9, Math.hypot(ray.way.x, ray.way.y, ray.way.z))
  const [dx, dy, dz] = [ray.way.x * k, ray.way.y * k, ray.way.z * k]
  return { ...camera, a: { x: camera.a.x + dx, y: camera.a.y + dy }, b: { x: camera.b.x + dx, y: camera.b.y + dy }, eyeHeight: eyeHeightOf(camera) + dz }
}

/** The least depth a move goes by, in mm: what is under the pointer as near as the wheel brings it (`CLOSEST`) or nearer. */
const SHALLOWEST = 100

/**
 * How far ahead of the eye of `camera` the point `at` is, in mm, along the way it looks: what a move
 * goes by. Not less than a metre, as it was, a wall 30 cm off ran three times as fast as the pointer.
 */
export function depthOf(camera: Camera, at: Point3): number {
  const ahead = aheadOf(camera)
  return Math.max(SHALLOWEST, (at.x - camera.a.x) * ahead.x + (at.y - camera.a.y) * ahead.y + (at.z - eyeHeightOf(camera)) * ahead.z)
}

/** `camera` moved `right` mm to its right and `up` mm up the screen, looking the same way: what is seen goes with the pointer however steeply it looks down. */
export function panned(camera: Camera, right: number, up: number): Camera {
  const look = lookOf(camera) ?? { x: 0, y: -1 }
  const tilt = (pitchOf(camera) * Math.PI) / 180
  // Up the screen is up and, looking down, forward too.
  const [ahead, rise] = [-Math.sin(tilt) * up, Math.cos(tilt) * up]
  const [dx, dy] = [-look.y * right + look.x * ahead, look.x * right + look.y * ahead]
  return { ...camera, a: { x: camera.a.x + dx, y: camera.a.y + dy }, b: { x: camera.b.x + dx, y: camera.b.y + dy }, eyeHeight: eyeHeightOf(camera) + rise }
}

/**
 * `camera` turned round `pivot`, `across` degrees round it and `up` degrees higher over it: the eye
 * and the way it looks turned together, first about the upright through `pivot`, then about the level
 * line across the view through it, so that `pivot` stays where it is in the picture, in the middle or
 * not. Turned round what was under the pointer, a turn no longer swept a near wall across the view
 * round a point far behind it, which the middle of the view showed once the wheel had come near the wall.
 * It looks down no more steeply than a camera does (`MOST_OVER`, `pitchOf`) and up no more than 10°.
 */
export function orbited(camera: Camera, pivot: Point3, across: number, up: number): Camera {
  const look = lookOf(camera) ?? { x: 0, y: -1 }
  const r = (across * Math.PI) / 180
  const round = (p: Vec2): Vec2 => ({ x: p.x * Math.cos(r) - p.y * Math.sin(r), y: p.x * Math.sin(r) + p.y * Math.cos(r) })
  const off = round({ x: camera.a.x - pivot.x, y: camera.a.y - pivot.y })
  const way = round(look)
  const pitch = pitchOf(camera)
  const to = Math.min(Math.max(-MOST_OVER, pitch - up), Math.max(10, pitch))
  // Tilted in the upright plane along the way it looks; what is across it stays.
  const tilt = ((to - pitch) * Math.PI) / 180
  const along = off.x * way.x + off.y * way.y
  const side = { x: off.x - way.x * along, y: off.y - way.y * along }
  const high = eyeHeightOf(camera) - pivot.z
  const [along2, high2] = [along * Math.cos(tilt) - high * Math.sin(tilt), along * Math.sin(tilt) + high * Math.cos(tilt)]
  const a = { x: pivot.x + side.x + way.x * along2, y: pivot.y + side.y + way.y * along2 }
  const reach = Math.max(1000, Math.hypot(camera.b.x - camera.a.x, camera.b.y - camera.a.y))
  return { ...camera, a, b: { x: a.x + way.x * reach, y: a.y + way.y * reach }, eyeHeight: pivot.z + high2, pitch: to }
}

/** How many lines of sight across and up `seesAny` sends when no corner of what it shows is in the picture. */
const PROBES = { across: 7, up: 5 }

/**
 * Whether `camera` sees any of `hits` in a picture of shape `aspect`: a corner of one, at its foot or
 * its top, in the picture and ahead of the eye; else one met by a line of sight across the picture (a
 * wall stood too close to have a corner in it). An eye that sees none was put where it is with
 * nothing there to look at, or the plan has been drawn elsewhere since.
 */
export function seesAny(camera: Camera, hits: Solid[], aspect: number): boolean {
  const look = lookOf(camera) ?? { x: 0, y: -1 }
  const tilt = (pitchOf(camera) * Math.PI) / 180
  const ahead = { x: look.x * Math.cos(tilt), y: look.y * Math.cos(tilt), z: Math.sin(tilt) }
  const right = { x: -look.y, y: look.x }
  const up = { x: -look.x * Math.sin(tilt), y: -look.y * Math.sin(tilt), z: Math.cos(tilt) }
  const across = Math.tan((fovOf(camera) * Math.PI) / 360)
  const high = across / Math.max(1e-6, aspect)
  const eye = { x: camera.a.x, y: camera.a.y, z: eyeHeightOf(camera) }
  // Ahead (`depth`), right and up are of unit length and square to one another: a point is in the
  // picture where it is no further right or up than the lens takes in at that depth.
  for (const solid of hits)
    for (const p of solid.outline)
      for (const z of [solid.bottom, solid.top]) {
        const [dx, dy, dz] = [p.x - eye.x, p.y - eye.y, z - eye.z]
        const depth = dx * ahead.x + dy * ahead.y + dz * ahead.z
        if (depth <= 1) continue
        if (Math.abs(dx * right.x + dy * right.y) <= across * depth && Math.abs(dx * up.x + dy * up.y + dz * up.z) <= high * depth) return true
      }
  for (let i = 0; i < PROBES.across; i++)
    for (let j = 0; j < PROBES.up; j++) if (solidAt(hits, camera, (i + 0.5) / PROBES.across, (j + 0.5) / PROBES.up, aspect)) return true
  return false
}

/** How far the eye of `camera` is from the middle of the building, in mm. */
export function distanceTo(camera: Camera, box: BuildingBox): number {
  return Math.hypot(camera.a.x - box.centre.x, camera.a.y - box.centre.y, eyeHeightOf(camera) - box.middle)
}

/** The eye the building is first looked at from: on a sphere round its middle, turned and looking down as `FIRST` says, far enough to see it all. */
export function cameraFor(box: BuildingBox, aspect: number): Camera {
  // The narrower of the lens's two angles decides how far it must be to take the building in.
  const across = (FOV * Math.PI) / 180
  const narrow = aspect >= 1 ? 2 * Math.atan(Math.tan(across / 2) / aspect) : across
  const distance = (Math.max(1000, box.reach) / Math.sin(narrow / 2)) * 1.05
  const [turn, down] = [(FIRST.turn * Math.PI) / 180, (FIRST.down * Math.PI) / 180]
  // Turned 0, it stands south of the building looking north (up the plan, Y down).
  const way = { x: Math.sin(turn), y: -Math.cos(turn) }
  const flat = distance * Math.cos(down)
  const a = { x: box.centre.x - way.x * flat, y: box.centre.y - way.y * flat }
  return {
    id: 'building',
    type: 'camera',
    parent: null,
    order: 'a0',
    a,
    b: box.centre,
    eyeHeight: box.middle + distance * Math.sin(down),
    pitch: -FIRST.down,
    fov: FOV,
  } as unknown as Camera
}

/*
 * Walking (#92, asked for there and built with #99, by the owner's choice): someone standing on a
 * floor at eye height, who looks round with the mouse and walks with the keys. Walls stop them; the
 * doors and openings through walls do not, as if open.
 */

/** How wide the lens is while walking, in degrees across: as wide as a person takes in. */
export const WALK_FOV = 70
/** How far from a wall the walker stays, in mm: half the width of a person. */
export const WALKER_RADIUS = 250
/** What of a wall stops the walker, in mm above the floor: from over a step to the top of a head; a wall stopping lower is stepped over, one starting higher (over a door) walked under. */
export const BODY = { from: 300, to: 1700 }

/**
 * The pointer on its way back from a side of the view, where the head kept turning: that side (-1
 * the left, 1 the right) and how near the middle it has come, from 0 at the middle to 0.5 at the edge.
 */
export interface WayBack {
  side: -1 | 1
  inmost: number
}
/** How far out again, as a share of the view's width, the pointer goes on its way back before it looks round as before. */
const OUT_AGAIN = 0.05

/**
 * How much a move of the pointer across the view turns the head while walking (`share`, of the
 * whole), and where it now is on its way back from a side (`back`). `at` is where it is across the
 * view (0 at its left, 1 at its right), `dx` how it moved, `atSide` the side it is in (`edgeOf`'s sign).
 * Brought back from a side, the pointer turns nothing towards the middle (the owner's choice): one
 * stops turning because the view is turned as wanted, and the way back undid half a turn. It looks
 * round as before once it reaches the middle, or goes out again a fair way (a jolt of the hand
 * does not count).
 */
export function lookAcross(back: WayBack | null, at: number, dx: number, atSide: number): { share: number; back: WayBack | null } {
  if (atSide === 1 || atSide === -1) back = { side: atSide, inmost: atSide * (at - 0.5) }
  if (!back) return { share: 1, back: null }
  const out = back.side * (at - 0.5)
  if (out > back.inmost + OUT_AGAIN) return { share: 1, back: null }
  const share = Math.sign(dx) === -back.side ? 0 : 1
  // At the middle, the way back ends, the move that reached it turning nothing still.
  return { share, back: out <= 0 ? null : { side: back.side, inmost: Math.min(back.inmost, out) } }
}

/** `camera` turned `turn` degrees clockwise on the plan and tilted `tilt` degrees up, where it stands. */
export function looked(camera: Camera, turn: number, tilt: number): Camera {
  const look = lookOf(camera) ?? { x: 0, y: -1 }
  const reach = Math.max(1000, Math.hypot(camera.b.x - camera.a.x, camera.b.y - camera.a.y))
  const r = (turn * Math.PI) / 180
  const d = { x: look.x * Math.cos(r) - look.y * Math.sin(r), y: look.x * Math.sin(r) + look.y * Math.cos(r) }
  return { ...camera, b: { x: camera.a.x + d.x * reach, y: camera.a.y + d.y * reach }, pitch: Math.min(60, Math.max(-60, pitchOf(camera) + tilt)) }
}

/** Someone standing at `at` on the plan, their eyes at `height`, looking level the way `look` points. */
export function standing(at: Vec2, height: number, look: Vec2): Camera {
  const way = Math.hypot(look.x, look.y) > 1e-9 ? { x: look.x / Math.hypot(look.x, look.y), y: look.y / Math.hypot(look.x, look.y) } : { x: 0, y: -1 }
  return { id: 'walker', type: 'camera', parent: null, order: 'a0', a: at, b: { x: at.x + way.x * 1000, y: at.y + way.y * 1000 }, eyeHeight: height, pitch: 0, fov: WALK_FOV } as unknown as Camera
}

/** The line from the eye of `camera` through the point (`u`, `v`) of the picture, 0 to 1 from its top left: where it starts, and its way. */
export function rayAt(camera: Camera, u: number, v: number, aspect: number): { from: Point3; way: Point3 } {
  const look = lookOf(camera) ?? { x: 0, y: -1 }
  const tilt = (pitchOf(camera) * Math.PI) / 180
  const ahead = { x: look.x * Math.cos(tilt), y: look.y * Math.cos(tilt), z: Math.sin(tilt) }
  const right = { x: -look.y, y: look.x, z: 0 }
  const up = { x: -look.x * Math.sin(tilt), y: -look.y * Math.sin(tilt), z: Math.cos(tilt) }
  const across = Math.tan((fovOf(camera) * Math.PI) / 360)
  const [sx, sy] = [(2 * u - 1) * across, (1 - 2 * v) * (across / Math.max(1e-6, aspect))]
  return { from: { x: camera.a.x, y: camera.a.y, z: eyeHeightOf(camera) }, way: { x: ahead.x + sx * right.x + sy * up.x, y: ahead.y + sx * right.y + sy * up.y, z: ahead.z + sx * right.z + sy * up.z } }
}

/**
 * Where the point `at` (on the plan, `z` mm over the floor it stands on) is in the picture of
 * `camera`, 0 to 1 from its top left as `rayAt` takes them (whose inverse it is), past 0 and 1 when
 * outside it; null when it is behind the eye, or too near it to say.
 */
export function projected(camera: Camera, at: Point3, aspect: number): { u: number; v: number } | null {
  const look = lookOf(camera) ?? { x: 0, y: -1 }
  const tilt = (pitchOf(camera) * Math.PI) / 180
  const ahead = { x: look.x * Math.cos(tilt), y: look.y * Math.cos(tilt), z: Math.sin(tilt) }
  const right = { x: -look.y, y: look.x, z: 0 }
  const up = { x: -look.x * Math.sin(tilt), y: -look.y * Math.sin(tilt), z: Math.cos(tilt) }
  const d = { x: at.x - camera.a.x, y: at.y - camera.a.y, z: at.z - eyeHeightOf(camera) }
  const dot = (v: Point3) => d.x * v.x + d.y * v.y + d.z * v.z
  const depth = dot(ahead)
  if (depth < 1) return null
  const across = Math.tan((fovOf(camera) * Math.PI) / 360)
  return { u: (dot(right) / depth / across + 1) / 2, v: (1 - (dot(up) / depth) * (Math.max(1e-6, aspect) / across)) / 2 }
}

/** Where `ray` meets the level plane `height` ahead of its start, on the plan; null when it does not. */
export function meetsLevel(ray: { from: Point3; way: Point3 }, height: number): Vec2 | null {
  if (Math.abs(ray.way.z) < 1e-9) return null
  const t = (height - ray.from.z) / ray.way.z
  return t > 0 ? { x: ray.from.x + ray.way.x * t, y: ray.from.y + ray.way.y * t } : null
}

/** What stops a walker on a floor at `floor`: the outlines of the pieces of wall that cross their body. */
export function obstaclesOf(walls: Solid[], floor: number): Vec2[][] {
  return walls.filter((solid) => solid.role === 'wall' && solid.bottom < floor + BODY.to && solid.top > floor + BODY.from).map((solid) => solid.outline)
}

/** Whether a walker standing at `p` would be in one of `obstacles`, or nearer one than `radius`. */
export function blocked(p: Vec2, obstacles: Vec2[][], radius = WALKER_RADIUS): boolean {
  for (const outline of obstacles) {
    let inside = false
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [a, b] = [outline[j], outline[i]]
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
      // How far the walker is from that side of it.
      const [dx, dy] = [b.x - a.x, b.y - a.y]
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / Math.max(1e-9, dx * dx + dy * dy)))
      if (Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) < radius) return true
    }
    if (inside) return true
  }
  return false
}

/**
 * `camera` walked `ahead` mm the way it looks and `right` mm to its right, level whatever way it
 * looks up or down, as far as `obstacles` let it: against a wall it slides along it, rather than stopping dead.
 */
export function walked(camera: Camera, ahead: number, right: number, obstacles: Vec2[][], radius = WALKER_RADIUS): Camera {
  const look = lookOf(camera) ?? { x: 0, y: -1 }
  const step = { x: look.x * ahead - look.y * right, y: look.y * ahead + look.x * right }
  const length = Math.hypot(step.x, step.y)
  if (length < 1e-6) return camera
  // In steps no longer than the walker is wide, so that a quick move does not go through a thin wall.
  const count = Math.min(64, Math.ceil(length / (radius / 2)))
  let at = camera.a
  for (let i = 0; i < count; i++) {
    const d = { x: step.x / count, y: step.y / count }
    const tries = [{ x: at.x + d.x, y: at.y + d.y }, { x: at.x + d.x, y: at.y }, { x: at.x, y: at.y + d.y }]
    // Put down against a wall, or in it, they walk out of it freely.
    const stuck = blocked(at, obstacles, radius)
    const next = tries.find((p) => stuck || !blocked(p, obstacles, radius))
    if (!next) break
    at = next
  }
  const [dx, dy] = [at.x - camera.a.x, at.y - camera.a.y]
  return { ...camera, a: at, b: { x: camera.b.x + dx, y: camera.b.y + dy } }
}
