import { eyeHeightOf, lookOf, pitchOf, type Camera, type Solid } from '@opencalque/core'
import { describe, expect, it } from 'vitest'
import { blocked, boxOf, lookAcross, cameraFor, depthOf, looked, meetsLevel, obstaclesOf, orbited, panned, pivotOf, pointAt, projected, rayAt, seesAny, standing, stepped, walked, zoomedAt, type Point3, type WayBack } from './eye'

/** A house of 10 by 8 m, two storeys high. */
const box = boxOf([], [{ base: 0, height: 5400 }])
const house = { ...box, centre: { x: 5000, y: 4000 }, reach: 6000 }

/** Where `at` is seen by `camera`: to its right, up its screen and ahead of it, in mm. */
function seen(camera: Camera, at: Point3) {
  const look = lookOf(camera)!
  const tilt = (pitchOf(camera) * Math.PI) / 180
  const ahead = { x: look.x * Math.cos(tilt), y: look.y * Math.cos(tilt), z: Math.sin(tilt) }
  const right = { x: -look.y, y: look.x, z: 0 }
  const up = { x: -look.x * Math.sin(tilt), y: -look.y * Math.sin(tilt), z: Math.cos(tilt) }
  const d = { x: at.x - camera.a.x, y: at.y - camera.a.y, z: at.z - eyeHeightOf(camera) }
  const dot = (v: Point3) => d.x * v.x + d.y * v.y + d.z * v.z
  return { right: dot(right), up: dot(up), ahead: dot(ahead) }
}

const same = (a: Camera, b: Camera) => {
  expect(a.a.x).toBeCloseTo(b.a.x, 3)
  expect(a.a.y).toBeCloseTo(b.a.y, 3)
  expect(eyeHeightOf(a)).toBeCloseTo(eyeHeightOf(b), 3)
  expect(pitchOf(a)).toBeCloseTo(pitchOf(b), 3)
  expect(lookOf(a)!.x).toBeCloseTo(lookOf(b)!.x, 6)
  expect(lookOf(a)!.y).toBeCloseTo(lookOf(b)!.y, 6)
}

describe('the eye of a 3D view gone into', () => {
  // Moved aside with the middle button and turned to look elsewhere, as the owner does before turning round the building.
  const wandered = looked(panned(stepped(cameraFor(house, 1.5), 0, 0, 8000), 6000, -2000), 25, 10)

  it('turns round what the middle of the view shows from where the eye is, never jumping back to the middle of the building', () => {
    for (const from of [cameraFor(house, 1.5), wandered, looked(wandered, 0, 30)]) {
      const pivot = pivotOf(from, house, [], 1.5)
      // Not turned yet, it has not moved.
      same(orbited(from, pivot, 0, 0), from)
      // Turned a little, it moved a little, and still sees the same point in the middle of the view.
      const turned = orbited(from, pivot, 2, 1)
      expect(Math.hypot(turned.a.x - from.a.x, turned.a.y - from.a.y, eyeHeightOf(turned) - eyeHeightOf(from))).toBeLessThan(0.05 * seen(from, pivot).ahead)
      const there = seen(turned, pivot)
      expect(Math.abs(there.right)).toBeLessThan(1)
      expect(Math.abs(there.up)).toBeLessThan(1)
      expect(there.ahead).toBeCloseTo(seen(from, pivot).ahead, 0)
    }
  })

  it('keeps what it turns round in the middle of the view however far it is turned, up, down and round', () => {
    const from = cameraFor(house, 1.5)
    const pivot = pivotOf(from, house, [], 1.5)
    for (const [across, up] of [[0, 80], [0, -80], [170, 50], [-300, 200], [45, -200]]) {
      const there = seen(orbited(from, pivot, across, up), pivot)
      expect(Math.abs(there.right)).toBeLessThan(1)
      expect(Math.abs(there.up)).toBeLessThan(1)
      expect(there.ahead).toBeGreaterThan(0)
    }
  })

  it('moves what it sees along with the pointer, however steeply it looks down', () => {
    for (const from of [cameraFor(house, 1.5), looked(wandered, 0, -50)]) {
      const pivot = pivotOf(from, house, [], 1.5)
      const before = seen(from, pivot)
      const moved = seen(panned(from, 700, 300), pivot)
      expect(moved.right).toBeCloseTo(before.right - 700, 3)
      expect(moved.up).toBeCloseTo(before.up - 300, 3)
      expect(moved.ahead).toBeCloseTo(before.ahead, 3)
    }
  })

  it('turns round a point off the middle of the view, which stays where it is in the picture', () => {
    const from = cameraFor(house, 1.5)
    // Where a point is in the picture: across and up, by how far ahead it is.
    const onScreen = (camera: Camera, at: Point3) => {
      const s = seen(camera, at)
      return { x: s.right / s.ahead, y: s.up / s.ahead }
    }
    const corner = { x: 0, y: 8000, z: 2000 }
    const before = onScreen(from, corner)
    for (const [across, up] of [[30, 0], [0, 20], [-90, -15], [200, 40]]) {
      const after = onScreen(orbited(from, corner, across, up), corner)
      expect(after.x).toBeCloseTo(before.x, 6)
      expect(after.y).toBeCloseTo(before.y, 6)
    }
  })

  it('turns round what the wheel came near, off the middle of the view, slowly, not round what the middle shows far off', () => {
    // Come near a post with the wheel, it is off the middle of the view, which looks past it, level, far away.
    const camera = { id: 'c', type: 'camera', parent: 'page_1', order: 'a0', a: { x: 5000, y: 30000 }, b: { x: 5000, y: 29000 }, eyeHeight: 1500 } as unknown as Camera
    const ray = rayAt(camera, 0.3, 0.5, 1.5)
    const spot = { x: ray.from.x + ray.way.x * 400, y: ray.from.y + ray.way.y * 400 }
    const post: Solid = { node: 'p', role: 'wall', outline: [{ x: spot.x - 100, y: spot.y - 10 }, { x: spot.x + 100, y: spot.y - 10 }, { x: spot.x + 100, y: spot.y + 100 }, { x: spot.x - 100, y: spot.y + 100 }], bottom: 0, top: 3000 } as Solid
    const at = pointAt(camera, [post], 0.3, 0.5, 1.5, house)!
    const near = Math.hypot(camera.a.x - at.x, camera.a.y - at.y, eyeHeightOf(camera) - at.z)
    expect(near).toBeLessThan(500)
    // Pressed on it, a turn of 5° moves the eye by a tenth of how near it is.
    const moved = (to: Camera) => Math.hypot(to.a.x - camera.a.x, to.a.y - camera.a.y)
    expect(moved(orbited(camera, at, 5, 0))).toBeLessThan(near * 0.1)
    // Round what the middle of the view shows, as it turned before, the eye swung metres, and the post with it across the view.
    expect(moved(orbited(camera, pivotOf(camera, house, [post], 1.5), 5, 0))).toBeGreaterThan(1000)
  })

  it('moves what is close at hand with the pointer, as far ahead as it is, not a metre at least', () => {
    const eye = { id: 'c', type: 'camera', parent: 'page_1', order: 'a0', a: { x: 0, y: 0 }, b: { x: 0, y: -1000 }, eyeHeight: 1500 } as unknown as Camera
    expect(depthOf(eye, { x: 0, y: -300, z: 1500 })).toBeCloseTo(300, 6)
  })

  describe('walking', () => {
    // A room of 4 by 3 m inside walls 200 mm thick, a door 900 mm wide in the middle of its south wall (a piece over it only), a window in its east wall (a piece under the sill).
    const box = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]
    const wall = (outline: { x: number; y: number }[], bottom: number, top: number) => ({ node: 'w', role: 'wall' as const, outline, bottom, top })
    const walls = [
      wall(box(-200, -200, 4200, 0), 0, 2500),
      wall(box(-200, 3000, 1550, 3200), 0, 2500),
      wall(box(2450, 3000, 4200, 3200), 0, 2500),
      wall(box(1550, 3000, 2450, 3200), 2100, 2500),
      wall(box(-200, 0, 0, 3000), 0, 2500),
      wall(box(4000, 0, 4200, 3000), 0, 900),
      wall(box(4000, 0, 4200, 3000), 2100, 2500),
    ]
    const obstacles = obstaclesOf(walls, 0)

    it('is stopped by walls and the piece under a window, never by the piece over a door', () => {
      expect(obstacles).toHaveLength(5)
      expect(blocked({ x: 2000, y: 1500 }, obstacles)).toBe(false)
      expect(blocked({ x: 2000, y: 100 }, obstacles)).toBe(true)
      expect(blocked({ x: 2000, y: 3100 }, obstacles)).toBe(false)
    })

    it('walks up to a wall and no further, slides along it, and goes out through the door', () => {
      const north = standing({ x: 2000, y: 1500 }, 1600, { x: 0, y: -1 })
      const against = walked(north, 5000, 0, obstacles)
      expect(against.a.y).toBeGreaterThanOrEqual(250 - 1)
      expect(against.a.y).toBeLessThan(400)
      // Walking north-west into it, it slides west along the wall.
      const slanted = walked(looked(against, -45, 0), 1000, 0, obstacles)
      expect(slanted.a.x).toBeLessThan(against.a.x - 500)
      expect(slanted.a.y).toBeCloseTo(against.a.y, 0)
      // South through the door, out of the room.
      const south = standing({ x: 2000, y: 1500 }, 1600, { x: 0, y: 1 })
      expect(walked(south, 3000, 0, obstacles).a.y).toBeGreaterThan(3500)
      // East, through the window: stopped.
      const east = standing({ x: 2000, y: 1500 }, 1600, { x: 1, y: 0 })
      expect(walked(east, 5000, 0, obstacles).a.x).toBeLessThan(4000)
    })

    it('walks out of a wall it was put down against', () => {
      const stuck = standing({ x: 2000, y: 100 }, 1600, { x: 0, y: 1 })
      const out = walked(stuck, 1000, 0, obstacles)
      expect(out.a.y).toBeGreaterThan(900)
      expect(blocked(out.a, obstacles)).toBe(false)
    })

    it('finds the point of a floor under the pointer', () => {
      const eye = looked(standing({ x: 0, y: 0 }, 5000, { x: 0, y: -1 }), 0, -45)
      const at = meetsLevel(rayAt(eye, 0.5, 0.5, 1.5), 0)!
      expect(at.x).toBeCloseTo(0, 3)
      expect(at.y).toBeCloseTo(-5000, 0)
      expect(meetsLevel(rayAt(looked(eye, 0, 60), 0.5, 0.5, 1.5), 0)).toBeNull()
    })
  })
})

describe('the wheel of a 3D view', () => {
  // A wall 4 m ahead, across the whole view, and the eye looking straight at it.
  const wall: Solid = { node: 'w', role: 'wall', outline: [{ x: -20000, y: -4000 }, { x: 20000, y: -4000 }, { x: 20000, y: -4200 }, { x: -20000, y: -4200 }], bottom: 0, top: 3000 } as Solid
  const eye = { id: 'c', type: 'camera', parent: 'page_1', order: 'a0', a: { x: 0, y: 0 }, b: { x: 0, y: -1000 }, eyeHeight: 1500 } as unknown as Camera
  const ahead = (camera: Camera) => camera.a.y + 4000

  it('goes towards what is under the pointer by a share of how far it is, so steps shrink as it comes near, and stops short of it', () => {
    let camera = eye
    const steps: number[] = []
    for (let i = 0; i < 40; i++) {
      const next = zoomedAt(camera, [wall], house, 0.5, 0.5, 1.5, 0.15)
      steps.push(ahead(camera) - ahead(next))
      camera = next
    }
    expect(steps[0]).toBeCloseTo((1 - Math.exp(-0.15)) * 4000, 0)
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeLessThanOrEqual(steps[i - 1] + 1e-6)
    expect(ahead(camera)).toBeGreaterThanOrEqual(249)
    // Back out, by as much.
    expect(ahead(zoomedAt(eye, [wall], house, 0.5, 0.5, 1.5, -0.15))).toBeCloseTo(4000 * Math.exp(0.15), 0)
  })

  it('comes back where it was when turned in then out by as much, wherever the pointer is', () => {
    for (const [u, v] of [[0.5, 0.5], [0.8, 0.3], [0.1, 0.9]]) {
      let camera = eye
      for (let i = 0; i < 5; i++) camera = zoomedAt(camera, [wall], house, u, v, 1.5, 0.2)
      for (let i = 0; i < 5; i++) camera = zoomedAt(camera, [wall], house, u, v, 1.5, -0.2)
      expect(camera.a.x).toBeCloseTo(eye.a.x, 3)
      expect(camera.a.y).toBeCloseTo(eye.a.y, 3)
      expect(eyeHeightOf(camera)).toBeCloseTo(eyeHeightOf(eye), 3)
    }
  })

  it('goes towards the ground under the pointer, as towards anything else', () => {
    // Looking down at the ground, nothing built in the way: it comes nearer the point under the pointer, which stays there.
    const down = { ...eye, pitch: -40 } as Camera
    const at = pointAt(down, [], 0.5, 0.5, 1.5, house)!
    expect(at.z).toBe(house.bottom)
    const near = zoomedAt(down, [], house, 0.5, 0.5, 1.5, 1)
    const still = pointAt(near, [], 0.5, 0.5, 1.5, house)!
    expect(still.x).toBeCloseTo(at.x, 0)
    expect(still.y).toBeCloseTo(at.y, 0)
    const far = (c: Camera) => Math.hypot(c.a.x - at.x, c.a.y - at.y, eyeHeightOf(c) - at.z)
    expect(far(near)).toBeCloseTo(far(down) * Math.exp(-1), 0)
  })

  it('goes along the ray under the pointer: what is there stays under it', () => {
    const at = pointAt(eye, [wall], 0.8, 0.3, 1.5)!
    const moved = zoomedAt(eye, [wall], house, 0.8, 0.3, 1.5, 0.3)
    const still = pointAt(moved, [wall], 0.8, 0.3, 1.5)!
    expect(still.x).toBeCloseTo(at.x, 0)
    expect(still.z).toBeCloseTo(at.z, 0)
  })
})

describe('whether an eye sees what the 3D shows', () => {
  const square = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]
  const wall = (outline: { x: number; y: number }[]) => ({ node: 'w', role: 'wall' as const, outline, bottom: 0, top: 2500 }) as Solid
  // A room of 4 by 3 m, far from where an eye moved about over an empty plan stands.
  const room = [square(10000, 10000, 14000, 10200), square(10000, 12800, 14000, 13000), square(10000, 10000, 10200, 13000), square(13800, 10000, 14000, 13000)].map(wall)

  it('sees the plan from where it is first framed on it', () => {
    expect(seesAny(cameraFor(boxOf(room, []), 1.5), room, 1.5)).toBe(true)
  })

  it('sees none of it from an eye moved about before it was drawn, looking away from it', () => {
    expect(seesAny(standing({ x: 0, y: 0 }, 1600, { x: -1, y: 0 }), room, 1.5)).toBe(false)
    expect(seesAny(standing({ x: 12000, y: 9000 }, 1600, { x: 0, y: -1 }), room, 1.5)).toBe(false)
  })

  it('sees a wall it stands close in front of, no corner of it in the picture', () => {
    const long = [wall(square(-20000, -100, 20000, 100))]
    expect(seesAny(standing({ x: 0, y: 1000 }, 1600, { x: 0, y: -1 }), long, 1.5)).toBe(true)
  })

  it('sees the room from inside it', () => {
    expect(seesAny(standing({ x: 12000, y: 11500 }, 1600, { x: 1, y: 0 }), room, 1.5)).toBe(true)
  })
})

describe('looking round while walking, back from a side', () => {
  /** The pointer moved across the view through `path` (0 at its left, 1 at its right), the side zone 8 % wide: what it turned, as a share of the view crossed. */
  const turned = (path: number[]) => {
    let back: WayBack | null = null
    let sum = 0
    for (let i = 1; i < path.length; i++) {
      const at = path[i]
      const side = at < 0.08 ? -1 : at > 0.92 ? 1 : 0
      const look = lookAcross(back, at, path[i] - path[i - 1], side)
      back = look.back
      sum += (path[i] - path[i - 1]) * look.share
    }
    return sum
  }
  const steps = (from: number, to: number) => Array.from({ length: 41 }, (_, i) => from + ((to - from) * i) / 40)

  it('turns as the pointer moves, never having been at a side', () => {
    expect(turned(steps(0.5, 0.8))).toBeCloseTo(0.3)
    expect(turned([...steps(0.5, 0.8), ...steps(0.8, 0.3)])).toBeCloseTo(-0.2)
  })
  it('turns nothing brought back from a side to the middle', () => {
    expect(turned([...steps(0.5, 0.97), ...steps(0.97, 0.5)])).toBeCloseTo(0.47)
    expect(turned([...steps(0.5, 0.02), ...steps(0.02, 0.5)])).toBeCloseTo(-0.48)
  })
  it('looks round as before past the middle', () => {
    expect(turned([...steps(0.97, 0.5), ...steps(0.5, 0.3)])).toBeCloseTo(-0.2)
  })
  it('looks round as before once gone out again a fair way, not for a jolt of the hand', () => {
    // Back to 0.7, out to 0.8: it turns out, then back in as before.
    expect(turned([...steps(0.97, 0.7), ...steps(0.7, 0.8), ...steps(0.8, 0.6)])).toBeCloseTo(0.1 - 0.2)
    // A jolt out of a pixel or two on the way back: the rest of the way still turns nothing.
    expect(turned([...steps(0.97, 0.7), 0.705, ...steps(0.7, 0.5)])).toBeCloseTo(0.005)
  })
})

describe('a point of the building in the picture', () => {
  it('is where the line from the eye through that point of the picture goes, and nowhere behind the eye', () => {
    const camera = cameraFor(house, 1.5)
    for (const [u, v] of [
      [0.5, 0.5],
      [0.1, 0.8],
      [0.9, 0.2],
    ]) {
      const ray = rayAt(camera, u, v, 1.5)
      const at = { x: ray.from.x + ray.way.x * 4, y: ray.from.y + ray.way.y * 4, z: ray.from.z + ray.way.z * 4 }
      const seen = projected(camera, at, 1.5)!
      expect(seen.u).toBeCloseTo(u, 6)
      expect(seen.v).toBeCloseTo(v, 6)
    }
    const ray = rayAt(camera, 0.5, 0.5, 1.5)
    expect(projected(camera, { x: ray.from.x - ray.way.x * 1000, y: ray.from.y - ray.way.y * 1000, z: ray.from.z - ray.way.z * 1000 }, 1.5)).toBeNull()
  })
})
