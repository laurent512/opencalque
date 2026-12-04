import { describe, expect, it } from 'vitest'
import { architecture } from '../../ext-architecture/src'
import { applyOps, cameraSun, createComponent, declarativeExtension, drawnAltitude, createDocument, kindOf, nearestPair, nodePrimitives, onlySunsMoved, printedPrims, shadeShapes, type Primitive, parseDocument, pointInPolygon, readDocument, Registry, serializeDocument, SHADE_FILL, SOFT_LAYERS, sunFor, sunlight, sunOf, sunSpot, timeNear, type Document, type NodeOf, type Op } from '../src'

/*
 * The sun (ARCHITECTURE, "The sun"): the shade it casts on the plan, the floors it lights through the
 * openings, and how a sun is drawn, moved through the day and saved.
 */
const registry = new Registry().use(architecture)

const add = (doc: Document, ...nodes: Record<string, unknown>[]): Document => applyOps(doc, nodes.map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never })))
const wall = (id: string, a: [number, number], b: [number, number]) => ({ type: 'wall', id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 200, height: 2600 })
/** A room 5 m by 4 m inside walls 200 thick and 2600 high, a window 1200 wide in its north wall, from X = 2500. */
const room = (): Document =>
  add(
    createDocument('Room'),
    wall('n', [0, 0], [5000, 0]),
    wall('e', [5000, 0], [5000, 4000]),
    wall('s', [5000, 4000], [0, 4000]),
    wall('w', [0, 4000], [0, 0]),
    { type: 'parametric', id: 'win', kind: 'arch.window', props: { width: 1200 }, x: 2500, y: 0 },
    { type: 'room', id: 'r', name: 'Living', x: 2500, y: 2000 },
  )

const area = (outline: { x: number; y: number }[]) => Math.abs(outline.reduce((sum, p, i) => sum + p.x * outline[(i + 1) % outline.length].y - outline[(i + 1) % outline.length].x * p.y, 0)) / 2
const total = (outlines: { x: number; y: number }[][]) => outlines.reduce((sum, outline) => sum + area(outline), 0)
const FROM_NORTH = { x: 0, y: -1 }
const FROM_SOUTH = { x: 0, y: 1 }

describe('the shade of the sun on the plan', () => {
  it('lights the floor through a window the sun shines into, behind it and as wide', () => {
    const light = sunlight(room(), 'page_1', registry, FROM_NORTH, 45)!
    expect(light.lit.length).toBeGreaterThan(0)
    const points = light.lit.flat()
    // Within the room, south of the window, no wider than the window.
    expect(Math.min(...points.map((p) => p.x))).toBeGreaterThan(2500 - 1)
    expect(Math.max(...points.map((p) => p.x))).toBeLessThan(3700 + 1)
    expect(Math.min(...points.map((p) => p.y))).toBeGreaterThan(100)
    expect(Math.max(...points.map((p) => p.y))).toBeLessThan(4000)
    // At 45°, about as deep as the window is high, less the thickness of the wall it goes through.
    expect(total(light.lit)).toBeGreaterThan(0.3 * 1200 * 1000)
    expect(total(light.lit)).toBeLessThan(1200 * 1500)
  })

  it('lights one patch through a window of two panes, smooth, its frame and the bar between its panes casting nothing', () => {
    const light = sunlight(room(), 'page_1', registry, FROM_NORTH, 45)!
    expect(light.lit).toHaveLength(1)
    // Its corners rounded, and its edge fading through narrower layers.
    expect(light.lit[0].length).toBeGreaterThan(8)
    // From a little wider than it to a little narrower: the patch exactly among them, its middle in all.
    const areas = light.layers.map((layer) => total(layer.lit))
    expect(areas).toEqual([...areas].sort((a, b) => b - a))
    expect(areas[0]).toBeGreaterThan(total(light.lit))
    expect(areas.at(-1)!).toBeLessThan(total(light.lit))
    expect(areas.at(-1)!).toBeGreaterThan(0)
    // The shade, wider, stays out from under the ceiling: nothing of it inside the room.
    expect(light.layers[0].shade.flat().some((p) => p.x > 200 && p.x < 4800 && p.y > 200 && p.y < 3800)).toBe(false)
  })

  it('reaches further into the room when the sun is lower', () => {
    const high = sunlight(room(), 'page_1', registry, FROM_NORTH, 60)!
    const low = sunlight(room(), 'page_1', registry, FROM_NORTH, 30)!
    const deepest = (light: typeof high) => Math.max(...light.lit.flat().map((p) => p.y))
    expect(deepest(low)).toBeGreaterThan(deepest(high))
  })

  it('lights nothing inside when the sun is behind the wall with the window', () => {
    expect(total(sunlight(room(), 'page_1', registry, FROM_SOUTH, 45)!.lit)).toBeLessThan(1000)
  })

  it('casts the shade of the building on the ground away from the sun, as long as it is high at 45°', () => {
    const light = sunlight(room(), 'page_1', registry, FROM_SOUTH, 45)!
    const ys = light.shade.flat().map((p) => p.y)
    // North of the north face (Y = -100), by the height of the walls and of the ceiling on them.
    expect(Math.min(...ys)).toBeLessThan(-100 - 2550)
    expect(Math.min(...ys)).toBeGreaterThan(-100 - 2700)
    // None of it inside, which the ceiling covers: in there it is what is lit that is drawn.
    expect(light.shade.flat().some((p) => p.x > 200 && p.x < 4800 && p.y > 200 && p.y < 3800)).toBe(false)
  })

  it('casts nothing at night', () => {
    expect(sunlight(room(), 'page_1', registry, FROM_SOUTH, -2)).toBeNull()
  })

  it('puts a ceiling over a space the walls close with no room named there, and none over a room open to the sky', () => {
    // A hall north of the room, named nothing, its window the one between them: the hall is roofed,
    // and the sun does not come down into it and on through that window.
    const hall = add(room(), wall('hn', [0, -3000], [5000, -3000]), wall('he', [5000, -3000], [5000, 0]), wall('hw', [0, 0], [0, -3000]))
    expect(total(sunlight(hall, 'page_1', registry, FROM_NORTH, 45)!.lit)).toBe(0)
    // Without its room, the room is still under a ceiling, the sun coming in by its window only.
    const unnamed = applyOps(room(), [{ op: 'remove_node', id: 'r' }])
    expect(total(sunlight(unnamed, 'page_1', registry, FROM_NORTH, 45)!.lit)).toBeCloseTo(total(sunlight(room(), 'page_1', registry, FROM_NORTH, 45)!.lit), -3)
    // Open to the sky, a courtyard: its floor is open ground, which only its walls shade, as far as they are high.
    const open = applyOps(room(), [{ op: 'update_node', id: 'r', patch: { open: true } }])
    const light = sunlight(open, 'page_1', registry, FROM_NORTH, 45)!
    expect(light.lit).toEqual([])
    const shaded = (p: { x: number; y: number }) => light.shade.some((outline) => pointInPolygon(p, outline))
    expect(shaded({ x: 1000, y: 2000 })).toBe(true)
    expect(shaded({ x: 1000, y: 3500 })).toBe(false)
  })

  it('shades the floor lit through a window with what stands in the way', () => {
    // A wall 6 m high 3 m north of the window, as the other wing of an L would be.
    const wing = add(room(), { ...wall('wing', [1000, -3000], [5000, -3000]), height: 6000 })
    const shaded = total(sunlight(wing, 'page_1', registry, FROM_NORTH, 45)!.lit)
    const free = total(sunlight(room(), 'page_1', registry, FROM_NORTH, 45)!.lit)
    expect(shaded).toBeLessThan(free * 0.5)
  })

  it('keeps the plan it raised while only suns and viewpoints change', () => {
    const doc = add(room(), { type: 'sun', id: 'sun', x: 8000, y: 0, date: '2026-06-21', time: '15:00' })
    const later = applyOps(doc, [{ op: 'update_node', id: 'sun', patch: { time: '16:00' } }])
    expect(onlySunsMoved(doc.nodes, later.nodes)).toBe(true)
    expect(onlySunsMoved(doc.nodes, applyOps(doc, [{ op: 'update_node', id: 'n', patch: { height: 3000 } }]).nodes)).toBe(false)
  })
})

/*
 * Slabs of one object stacked each on the last, as a tree's clumps are cut in slices, are cast as
 * one where together they are convex: the same shade, one outline to unite instead of one a slice.
 * Here a ball in slices and an hourglass, each against the same slabs as objects of their own, which
 * are never cast together.
 */
describe('the shade of slabs stacked into one object', () => {
  const ring = (r: string) => Array.from({ length: 16 }, (_, k) => [`${r} * cos(${k * 22.5})`, `${r} * sin(${k * 22.5})`])
  const slab = (r0: string, r1: string, z0: string, z1: string) => ({ path: ring(r0), upper: ring(r1), bottom: z0, top: z1 })
  /** A ball 2 m across from the ground in eight slices, the angle of each from its foot to its top. */
  const BALL = Array.from({ length: 8 }, (_, k) => [-90 + k * 22.5, -90 + (k + 1) * 22.5])
  const ballSlab = ([a, b]: number[]) => slab(`1000 * cos(${a})`, `1000 * cos(${b})`, `1000 + 1000 * sin(${a})`, `1000 + 1000 * sin(${b})`)
  const shapes = new Registry().use(architecture).use(
    declarativeExtension({
      format: 'opencalque-extension',
      formatVersion: 1,
      id: 'test.stacks',
      name: 'Stacks',
      version: '1.0.0',
      objects: [
        { kind: 'test.ball', label: 'Ball', params: [], draw: [{ ellipse: { cx: 0, cy: 0, rx: 1000, ry: 1000 } }], solids: BALL.map(ballSlab) },
        // Narrowing to a waist 200 across a metre up, then widening again: no hull of it is its shade.
        { kind: 'test.hourglass', label: 'Hourglass', params: [], draw: [{ ellipse: { cx: 0, cy: 0, rx: 1000, ry: 1000 } }], solids: [slab('1000', '100', '0', '1000'), slab('100', '1000', '1000', '2000')] },
        {
          kind: 'test.slab',
          label: 'Slab',
          params: ['r0', 'r1', 'z0', 'z1'].map((key) => ({ key, label: key, type: 'number', default: 1 })),
          draw: [{ ellipse: { cx: 0, cy: 0, rx: 'r0', ry: 'r0' } }],
          solids: [slab('r0', 'r1', 'z0', 'z1')],
        },
      ],
    } as never),
  )
  const shadeOfAll = (...nodes: Record<string, unknown>[]) => total(sunlight(add(createDocument('Stacks'), ...nodes), 'page_1', shapes, FROM_SOUTH, 40)!.shade)
  /** The slabs of a stack as objects of their own, from the rings and heights given. */
  const apart = (slabs: [number, number, number, number][]) => slabs.map(([r0, r1, z0, z1], i) => ({ type: 'parametric', id: `s${i}`, kind: 'test.slab', props: { r0, r1, z0, z1 }, x: 0, y: 0 }))
  const at = (deg: number) => (deg * Math.PI) / 180

  it('casts a convex stack as it casts its slices', () => {
    const slices = BALL.map(([a, b]): [number, number, number, number] => [1000 * Math.cos(at(a)), 1000 * Math.cos(at(b)), 1000 + 1000 * Math.sin(at(a)), 1000 + 1000 * Math.sin(at(b))])
    const whole = shadeOfAll({ type: 'parametric', id: 'b', kind: 'test.ball', props: {}, x: 0, y: 0 })
    expect(whole).toBeGreaterThan(0)
    expect(Math.abs(whole - shadeOfAll(...apart(slices))) / whole).toBeLessThan(0.005)
  })

  it('casts a stack with a waist slice by slice, not as the hull of it', () => {
    const whole = shadeOfAll({ type: 'parametric', id: 'h', kind: 'test.hourglass', props: {}, x: 0, y: 0 })
    expect(Math.abs(whole - shadeOfAll(...apart([[1000, 100, 0, 1000], [100, 1000, 1000, 2000]]))) / whole).toBeLessThan(0.005)
  })
})

describe('a sun', () => {
  const withSun = (patch: Record<string, unknown> = {}) => add(room(), { type: 'sun', id: 'sun', x: 8000, y: 0, date: '2026-06-21', time: '15:00', ...patch })
  const sunNode = (doc: Document) => doc.nodes.sun as NodeOf<'sun'>

  it('is in the south-west in Paris on a summer afternoon, and the plan turned turns it', () => {
    const doc = withSun()
    const { position, towards } = sunOf(doc, sunNode(doc))!
    expect(position.azimuth).toBeGreaterThan(200)
    expect(position.azimuth).toBeLessThan(260)
    // North up: the south-west is at the bottom left.
    expect(towards.x).toBeLessThan(0)
    expect(towards.y).toBeGreaterThan(0)
    const turned = applyOps(doc, [{ op: 'update_node', id: 'page_1', patch: { north: 180 } }])
    expect(sunOf(turned, sunNode(turned))!.towards.x).toBeCloseTo(-towards.x)
  })

  it('draws its shade and lit floors under all else and out of its box', () => {
    const doc = withSun({ time: '13:00' })
    const prims = nodePrimitives(sunNode(doc), { doc, registry, depth: 0 })
    const shade = prims.filter((p) => p.kind === 'path' && p.backdrop === 'floor')
    expect(shade.length).toBeGreaterThan(0)
    expect(shade.every((p) => p.aside)).toBe(true)
    expect(nodePrimitives(sunNode(withSun({ time: '13:00', shadows: false })), { doc: withSun({ shadows: false }), registry, depth: 0 }).some((p) => p.backdrop === 'floor')).toBe(false)
    // In the colours it gives, a shared colour followed; else see-through ones of its own.
    // Drawn in layers, each narrower and as see-through as it takes for all of them over one another to be of the colour: the edges fade.
    const layered = (fills: (string | undefined)[], colour: string) => {
      expect(fills.every((fill) => fill?.slice(0, 7) === colour.slice(0, 7))).toBe(true)
      const each = parseInt(fills[0]!.slice(7, 9), 16) / 255
      expect(1 - (1 - each) ** SOFT_LAYERS).toBeCloseTo(parseInt(colour.slice(7, 9), 16) / 255, 1)
    }
    layered(shade.map((p) => p.fill), SHADE_FILL)
    const coloured = applyOps(withSun({ time: '13:00', shade: 'var(--dusk)', sunlit: '#ff000080' }), [{ op: 'add_color', color: { id: 'dusk', name: 'Dusk', value: '#20304080' } } as never])
    layered(nodePrimitives(sunNode(coloured), { doc: coloured, registry, depth: 0 }).filter((p) => p.backdrop === 'floor').map((p) => p.fill), '#20304080')
    // At night, the sun is drawn on the horizon, with no shade.
    const night = withSun({ time: '23:30' })
    expect(nodePrimitives(sunNode(night), { doc: night, registry, depth: 0 }).some((p) => p.backdrop === 'floor')).toBe(false)
  })

  it('casts its shade as far as its length says, the sun drawn lower, on the plan and in a view', () => {
    const farthest = (doc: Document) => {
      const prims = nodePrimitives(sunNode(doc), { doc, registry, depth: 0 }).filter((p) => p.backdrop === 'floor' && p.kind === 'path')
      return Math.max(...prims.flatMap((p) => (p.kind === 'path' ? p.points.map((q) => Math.hypot(q.x - 2500, q.y - 2000)) : [])))
    }
    const real = farthest(withSun({ time: '18:00' }))
    const twice = farthest(withSun({ time: '18:00', reach: 2 }))
    expect(twice).toBeGreaterThan(real * 1.5)
    expect(drawnAltitude(45, 2)).toBeCloseTo((Math.atan(0.5) * 180) / Math.PI)
    expect(drawnAltitude(45)).toBe(45)
    const viewed = add(withSun({ reach: 2 }), { type: 'camera', id: 'c', a: { x: 2500, y: 3500 }, b: { x: 2500, y: 2500 } })
    expect(cameraSun(viewed, viewed.nodes.c as NodeOf<'camera'>)!.altitude).toBeCloseTo(drawnAltitude(sunOf(viewed, sunNode(viewed))!.position.altitude, 2))
  })

  it('changes its hour when the sun is dragged along its path', () => {
    const doc = withSun()
    const sun = sunNode(doc)
    const kind = kindOf(sun)
    const handles = kind.handles!(sun, registry, doc)
    expect(handles[1]).toEqual(sunSpot(doc, sun))
    const morning = applyOps(doc, [{ op: 'update_node', id: 'sun', patch: { time: '09:00' } }])
    const there = sunSpot(morning, sunNode(morning))
    expect(kind.moveHandle!(sun, 1, there, registry, doc)).toEqual({ time: '09:00' })
    expect(timeNear(doc, sun, there)).toBe('09:00')
    // Its centre moves it.
    expect(kind.moveHandle!(sun, 0, { x: 9000, y: 500 }, registry, doc)).toEqual({ x: 9000, y: 500 })
  })

  it('lights the views of its page, the one a viewpoint names or else the first', () => {
    const doc = add(withSun(), { type: 'sun', id: 'sun2', x: 9000, y: 0, date: '2026-12-21', time: '12:00' }, { type: 'camera', id: 'c', a: { x: 2500, y: 3500 }, b: { x: 2500, y: 2500 } })
    const camera = doc.nodes.c as NodeOf<'camera'>
    expect(sunFor(doc, camera, 'page_1')?.id).toBe('sun')
    expect(sunFor(doc, { ...camera, sun: 'sun2' }, 'page_1')?.id).toBe('sun2')
    expect(sunFor(doc, { ...camera, sun: 'gone' }, 'page_1')?.id).toBe('sun')
  })

  it('stays on its page: no component holds one', () => {
    const doc = withSun()
    expect(() => createComponent(doc, registry, ['sun'], 'Plan')).toThrow(/sun stays on the page/)
    const component = createComponent(doc, registry, ['n', 'sun'], 'Plan')
    expect(Object.values(component.doc.nodes).find((n) => n.type === 'sun')?.parent).toBe('page_1')
  })

  it('is saved in version 8 of the format, which a drawing without one does not need', () => {
    expect(JSON.parse(serializeDocument(withSun())).version).toBe(8)
    expect(JSON.parse(serializeDocument(room())).version).toBeLessThan(8)
    expect(parseDocument(JSON.parse(serializeDocument(withSun()))).nodes.sun.type).toBe('sun')
    // Version 7 drawings come up unchanged.
    const old = { ...JSON.parse(serializeDocument(room())), version: 7 }
    expect(readDocument(old).doc.nodes.n).toEqual(room().nodes.n)
  })

  it('refuses a day or an hour that is not written as one', () => {
    expect(() => withSun({ date: '21/06/2026' })).toThrow()
    expect(() => withSun({ time: '3pm' })).toThrow()
  })
})

describe('the nearest pair of points of an outline and of a hole', () => {
  /** Every pair tried in order, as the shade did before: the reference. */
  const everyPair = (ring: { x: number; y: number }[], inner: { x: number; y: number }[]): [number, number] => {
    let [best, at, from] = [Infinity, 0, 0]
    for (let i = 0; i < ring.length; i++)
      for (let j = 0; j < inner.length; j++) {
        const d = (ring[i].x - inner[j].x) ** 2 + (ring[i].y - inner[j].y) ** 2
        if (d < best) [best, at, from] = [d, i, j]
      }
    return [at, from]
  }

  it('is the pair trying every pair in order finds, ties included', () => {
    let seed = 11
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
    for (let round = 0; round < 400; round++) {
      // Points on a coarse grid in some rounds, so that pairs as near as each other are many.
      const coarse = round % 2 === 0
      const point = (spread: number) => (coarse ? { x: Math.round(rand() * 8) * 100, y: Math.round(rand() * 8) * 100 } : { x: rand() * spread - spread / 2, y: rand() * spread - spread / 2 })
      const ring = Array.from({ length: 3 + Math.floor(rand() * 200) }, () => point(10_000))
      const inner = Array.from({ length: 3 + Math.floor(rand() * 60) }, () => (rand() < 0.3 ? point(40_000) : point(3_000)))
      expect(nearestPair(ring, inner), `round ${round}`).toEqual(everyPair(ring, inner))
    }
  })
})

describe('the shade as the screen paints it', () => {
  /** Whether a point is in the shade the screen paints: in a shape the veil covers and in none it cuts. */
  const painted = (prims: Primitive[], key: string, p: { x: number; y: number }) => {
    const of = prims.filter((prim): prim is Primitive & { kind: 'path' } => prim.kind === 'path' && prim.veil?.key === key)
    return of.some((prim) => !prim.veil!.cut && pointInPolygon(p, prim.points)) && !of.some((prim) => prim.veil!.cut && pointInPolygon(p, prim.points))
  }
  // Midday in Sydney: the sun in the north, which shines through the window in the north wall.
  const sun = { type: 'sun', id: 'sun', x: -3000, y: 2000, date: '2026-06-21', time: '12:30' }
  const south = (doc: Document) => applyOps(doc, [{ op: 'set_document', settings: { site: { latitude: -33.87, longitude: 151.21, timeZone: 'Australia/Sydney' } } }])

  it('covers what the exact shade covers, but along its edges, where the exact one is smoothed', () => {
    const doc = south(add(room(), sun))
    const live = nodePrimitives(doc.nodes.sun, { doc, registry, depth: 0, live: true })
    const exact = nodePrimitives(doc.nodes.sun, { doc, registry, depth: 0 })
    // The exact shade: its middle layer of the soft edge, drawn as see-through as the rest.
    const layers = exact.filter((prim): prim is Primitive & { kind: 'path' } => prim.kind === 'path' && prim.backdrop === 'floor')
    expect(layers.length).toBeGreaterThan(0)
    const light = sunlight(doc, 'page_1', registry, sunOf(doc, doc.nodes.sun as NodeOf<'sun'>)!.towards, drawnAltitude(sunOf(doc, doc.nodes.sun as NodeOf<'sun'>)!.position.altitude, undefined))!
    let [agree, near, all] = [0, 0, 0]
    for (let x = -6000; x <= 11_000; x += 125)
      for (let y = -6000; y <= 10_000; y += 125) {
        const p = { x, y }
        const inExact = light.shade.some((outline) => pointInPolygon(p, outline))
        const nearEdge = light.layers.some((layer) => layer.shade.some((outline) => pointInPolygon(p, outline))) !== light.layers.every((layer) => layer.shade.some((outline) => pointInPolygon(p, outline)))
        if (nearEdge) {
          near++
          continue
        }
        all++
        if (inExact === painted(live, 'sun:sun:shade', p)) agree++
      }
    expect(all).toBeGreaterThan(1000)
    expect(agree / all).toBeGreaterThan(0.99)
    // The sunlit floors too: the middle of each exact patch is painted, a point of the floor far from any is not.
    expect(light.lit.length).toBeGreaterThan(0)
    for (const patch of light.lit) {
      const middle = { x: patch.reduce((sum, p) => sum + p.x, 0) / patch.length, y: patch.reduce((sum, p) => sum + p.y, 0) / patch.length }
      if (pointInPolygon(middle, patch)) expect(painted(live, 'sun:sun:lit', middle), JSON.stringify(middle)).toBe(true)
    }
    const farFromSun = { x: 200 + 50, y: 200 + 50 }
    expect(light.lit.some((patch) => pointInPolygon(farFromSun, patch))).toBe(painted(live, 'sun:sun:lit', farFromSun))
  })

  it('is drawn for the screen only: what is printed and exported draws the exact shade', () => {
    const doc = add(room(), sun)
    const live = nodePrimitives(doc.nodes.sun, { doc, registry, depth: 0, live: true })
    const veiled = live.filter((prim) => prim.veil)
    expect(veiled.length).toBeGreaterThan(0)
    expect(veiled.every((prim) => prim.screen && prim.aside && prim.texture && prim.backdrop === 'floor')).toBe(true)
    expect(printedPrims(live).some((prim) => prim.veil)).toBe(false)
    expect(nodePrimitives(doc.nodes.sun, { doc, registry, depth: 0 }).some((prim) => prim.veil)).toBe(false)
  })
})

describe('the plan raised for the shade', () => {
  const FROM_WEST = { x: -1, y: 0 }
  it('is not raised again when only what is never raised changed, and is when what a component holds did', () => {
    let doc = add(room(), { type: 'dimension', id: 'dim', a: { x: 0, y: -1000 }, b: { x: 5000, y: -1000 }, offset: -300 })
    doc = applyOps(doc, [
      { op: 'add_node', node: { type: 'component', id: 'box', parent: null, name: 'Box', height: 900 } as never },
      { op: 'add_node', node: { type: 'rect', id: 'top', parent: 'box', x: 0, y: 0, width: 600, height: 600 } as never },
      { op: 'add_node', node: { type: 'instance', id: 'placed', parent: 'page_1', component: 'box', x: 7000, y: 1000 } as never },
    ])
    const first = shadeShapes(doc, 'page_1', registry, FROM_WEST, 30)!
    // A dimension moved: the same plan, the same shapes.
    const moved = applyOps(doc, [{ op: 'update_node', id: 'dim', patch: { offset: -600 } }])
    expect(shadeShapes(moved, 'page_1', registry, FROM_WEST, 30)).toBe(first)
    // What the component holds made larger: its placement casts a larger shadow.
    const larger = applyOps(moved, [{ op: 'update_node', id: 'top', patch: { width: 1500 } }])
    const after = shadeShapes(larger, 'page_1', registry, FROM_WEST, 30)!
    expect(after).not.toBe(first)
    expect(after.outside).not.toEqual(first.outside)
  })
})

describe('a shade shorter than a quarter of the real sun', () => {
  const sun = (reach: number) => ({ type: 'sun', id: 'sun', x: -3000, y: 2000, date: '2026-06-21', time: '17:00', reach })

  it('down to none: the sun overhead, nothing shaded beside the building', () => {
    expect(drawnAltitude(30, 0)).toBe(90)
    const doc = add(room(), sun(0))
    const live = nodePrimitives(doc.nodes.sun, { doc, registry, depth: 0, live: true })
    const shadeRings = live.filter((prim): prim is Primitive & { kind: 'path' } => prim.kind === 'path' && prim.veil?.key === 'sun:sun:shade' && !prim.veil.cut)
    // Each shadow is what casts it: nothing reaches a metre out of the walls.
    expect(shadeRings.some((ring) => pointInPolygon({ x: 2500, y: -1000 }, ring.points) || pointInPolygon({ x: 6000, y: 2000 }, ring.points))).toBe(false)
  })

  it('is saved in version 12 of the format, which older versions refuse; a longer one is not', () => {
    for (const reach of [0, 0.1]) {
      const saved = JSON.parse(serializeDocument(add(room(), sun(reach))))
      expect(saved.version).toBe(12)
      expect(readDocument(saved).doc.nodes.sun).toMatchObject({ reach })
    }
    expect(JSON.parse(serializeDocument(add(room(), sun(0.25)))).version).toBe(8)
    expect(JSON.parse(serializeDocument(add(room(), sun(2)))).version).toBe(8)
  })
})
