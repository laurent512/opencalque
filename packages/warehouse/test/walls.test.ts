import { describe, expect, it } from 'vitest'
import { applyOps, boundsOf, buildScene, createDocument, mountedOn, mountOf, snapMountToWall, type Document, type NodeOf, type Op } from '@opencalque/core'
import { standardRegistry } from '../src'

/*
 * How every object that ships stands to walls (ARCHITECTURE §4, "Fixed on walls"). An object whose
 * kind says `mount` is put against the wall the pointer nears, turned to stand out of it, and
 * follows the wall when it changes; one that says nothing is left where it is put, as it was drawn.
 * A WC that said nothing once stayed square to the page beside a wall it should have gone against:
 * so each new kind is either made to go against walls or written below, with why it does not.
 */

/** The kinds that are not put against a wall, by why. Everything else that ships must say `mount`. */
const NOT_AGAINST_WALLS: Record<string, string[]> = {
  // In a wall, by their own snap (`snapOpeningToWall`), not against its face.
  'in a wall': ['arch.door', 'arch.window', 'arch.wallopening'],
  'standing in the room': ['arch.stair', 'arch.stair.l', 'arch.stair.u', 'arch.stair.spiral', 'arch.chair', 'arch.chair.high', 'arch.officechair', 'furn.table', 'office.reception', 'office.waiting', 'office.table.high', 'office.table.canteen', 'office.booth', 'office.phonebooth'],
  // Its two backs go against two walls, which a snap to one cannot put it against.
  'in a corner': ['arch.sofa.corner'],
  'on the ceiling': ['elec.light', 'elec.pendant', 'elec.spot', 'elec.strip', 'elec.junction', 'elec.smoke', 'elec.fan', 'elec.motion'],
  'notes on the drawing': ['arch.compass', 'note.north', 'note.scalebar', 'note.level', 'note.level.plan'],
  // In the garden or the street, where no wall is.
  outside: ['out.tree', 'out.tree.columnar', 'out.tree.conifer', 'out.shrub', 'out.car'],
  // Over the walls, on their top, reaching past them all round: Roof over the walls fits it to them.
  'over the walls': ['arch.roof'],
  // In a roof, where it is on the plan: the slope over it is what it is set in.
  'in a roof': ['arch.roofwindow', 'arch.roofopening'],
  // Under the ceiling, its ends resting on walls: put where it spans, not against a face. A column
  // stands where the structure needs it, free or in a wall, which it merges with: not against a face.
  'the structure': ['arch.lintel', 'arch.boxing', 'arch.column'],
  // An opening or a slot in a ceiling or a floor: where the pipes go through, not against a face.
  'in a ceiling or a floor': ['arch.slabopening'],
}

/** What is fixed on a face and goes into the wall rather than out of it: drawn inside the wall, its back on the face. */
const INTO_THE_WALL = ['arch.wallslot']

const registry = standardRegistry()
const free = new Set(Object.values(NOT_AGAINST_WALLS).flat())

/** A wall 6 m long and 200 thick along X: the face below it, the room's, at y = 100. */
const WALL = { type: 'wall', id: 'w', a: { x: 0, y: 0 }, b: { x: 6000, y: 0 }, thickness: 200 }
const FACE = 100

const plan = (...nodes: Record<string, unknown>[]): Document =>
  applyOps(createDocument('Plan'), [WALL, ...nodes].map((node): Op => ({ op: 'add_node', node: { parent: 'page_1', ...node } as never })))

describe('every object that ships', () => {
  it('either goes against walls or is listed as one that does not, with why', () => {
    const kinds = [...registry.parametric.keys()]
    const unsaid = kinds.filter((kind) => !free.has(kind) && !mountOf({ type: 'parametric', kind } as NodeOf<'parametric'>, registry))
    expect(unsaid, 'kinds that neither go against walls nor are listed here').toEqual([])
    // Nor is one listed that goes against walls, or that no longer ships.
    expect([...free].filter((kind) => !registry.parametric.has(kind) || mountOf({ type: 'parametric', kind } as NodeOf<'parametric'>, registry))).toEqual([])
  })

  const mounted = [...registry.parametric.values()].filter((kind) => kind.mount)
  it.each(mounted.map((kind) => [kind.kind]))('%s, put near a wall turned any way, goes on its face, turned to stand out of it into the room', (kind) => {
    for (const rotation of [0, 90, 180, 270]) {
      const at = snapMountToWall(plan(), 'page_1', registry, { kind, props: {}, rotation }, { x: 3000, y: 400 }, 600, 10)
      expect(at, `${kind} at ${rotation}°`).not.toBeNull()
      const doc = plan({ type: 'parametric', id: 'o', kind, props: {}, ...at })
      expect(mountedOn(doc, doc.nodes.o, registry)?.face, `${kind} at ${rotation}°`).toBe('right')
      // What it draws touches the face and stays out of the wall, on the room's side; a slot, in the wall, on the face's side. Its words left out.
      const drawn = boundsOf(buildScene(doc, 'page_1', registry).find((item) => item.id === 'o')!.prims.filter((p) => p.kind !== 'text'))!
      if (INTO_THE_WALL.includes(kind)) {
        expect(drawn.maxY, `${kind} at ${rotation}°: the side on the face`).toBeCloseTo(FACE, 0)
        expect(drawn.minY).toBeLessThan(FACE)
        expect(drawn.minY).toBeGreaterThanOrEqual(-FACE)
        continue
      }
      expect(drawn.minY, `${kind} at ${rotation}°: the side nearest the wall`).toBeCloseTo(FACE, 0)
      expect(drawn.maxY).toBeGreaterThan(FACE)
    }
  })

  // Placed from the library, it follows the pointer by its middle, not by its insertion point: a
  // television, resized by its ends, was held by its left end. What has a box is put by the middle
  // of its box, a radiator's valve standing out of it at one end.
  it.each(mounted.filter((kind) => !kind.box).map((kind) => [kind.kind]))('%s, put near a wall, has its middle under the pointer', (kind) => {
    const at = snapMountToWall(plan(), 'page_1', registry, { kind, props: {} }, { x: 3000, y: 400 }, 600, 10)
    const doc = plan({ type: 'parametric', id: 'o', kind, props: {}, ...at })
    const drawn = boundsOf(buildScene(doc, 'page_1', registry).find((item) => item.id === 'o')!.prims.filter((p) => p.kind !== 'text'))!
    expect(Math.abs((drawn.minX + drawn.maxX) / 2 - 3000)).toBeLessThanOrEqual(10)
  })
})
