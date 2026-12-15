import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyOps, buildScene, createDocument } from '@opencalque/core'
import { bundledExtensionFiles, bundledExtensions, standardRegistry } from '../src'

describe('the warehouse', () => {
  it('reads every extension in its folder', () => {
    const files = readdirSync(join(import.meta.dirname, '../extensions')).filter((file) => file.endsWith('.json'))
    expect(bundledExtensionFiles().sort()).toEqual(files.sort())
    expect(bundledExtensions()).toHaveLength(files.length)
  })

  it('draws the objects of the bundled extensions, not placeholders, with the standard registry', () => {
    const registry = standardRegistry()
    const table = registry.parametric.get('furn.table')
    expect(table).toBeDefined()
    const doc = applyOps(createDocument(), [{ op: 'add_node', node: { id: 't', type: 'parametric', parent: 'page_1', kind: 'furn.table', props: {}, x: 0, y: 0 } }])
    const [item] = buildScene(doc, 'page_1', registry)
    // A placeholder is a box with the kind's name written in it; a table is drawn with its chairs.
    expect(item.prims.some((prim) => prim.kind === 'text')).toBe(false)
    expect(item.prims.length).toBeGreaterThan(4)
  })
})

describe('the words objects are searched by', () => {
  it('are said in every language of their extension', () => {
    for (const extension of bundledExtensions()) {
      for (const [language, texts] of Object.entries(extension.translations ?? {})) {
        const unsaid = extension.objects.flatMap((object) => (object.keywords && !texts[object.keywords] ? [`${object.kind} (${language})`] : []))
        expect(unsaid).toEqual([])
      }
    }
  })

  it('find the television by "tv", and the doorbell by the intercom it is', () => {
    const registry = standardRegistry()
    const found = (word: string) => [...registry.parametric.values()].filter((kind) => `${kind.label} ${kind.keywords ?? ''}`.toLowerCase().includes(word)).map((kind) => kind.kind)
    expect(found('tv')).toEqual(expect.arrayContaining(['furn.tv', 'elec.tv']))
    expect(found('doorbell')).toContain('elec.intercom')
    expect(registry.translations.fr[registry.parametric.get('furn.tv')!.keywords!]).toContain('télé')
  })
})

describe('the curtain', () => {
  const registry = standardRegistry()
  const curtain = registry.parametric.get('furn.curtain')!
  /** Where its fabric reaches along the rail on the plan: the waves, each a path of more than two points. */
  const fabric = (props: Record<string, unknown>) => {
    const waves = curtain.build(registry.resolveProps(curtain, props), {}).flatMap((prim) => (prim.kind === 'path' && prim.points.length > 2 ? [prim.points.map((p) => Math.round(p.x))] : []))
    return waves.map((xs) => [Math.min(...xs), Math.max(...xs)])
  }
  const reach = (spans: number[][]) => [Math.min(...spans.map(([a]) => a)), Math.max(...spans.map(([, b]) => b))]

  it('covers its whole rail when shut, one panel or two', () => {
    expect(reach(fabric({ length: 2000, opened: 0 }))).toEqual([0, 2000])
    expect(reach(fabric({ length: 2000, opened: 0, double: false }))).toEqual([0, 2000])
  })

  it('opened, gathers each panel at its end of the rail, as far as said', () => {
    // Two panels fully open: each bunched into 15 % of its half, at either end.
    const open = fabric({ length: 2000, opened: 100 })
    expect(reach(open.filter(([a]) => a < 1000))).toEqual([0, 150])
    expect(reach(open.filter(([a]) => a >= 1000))).toEqual([1850, 2000])
    // One panel half open, gathered towards its start: mirrored, towards the other end.
    expect(reach(fabric({ length: 2000, opened: 50, double: false }))).toEqual([0, 1150])
    // What is asked past shut or fully open is taken as one of them.
    expect(fabric({ length: 2000, opened: 250 })).toEqual(open)
  })

  it('keeps as many folds open as shut, deeper as they gather', () => {
    const depth = (props: Record<string, unknown>) => {
      const ys = curtain.build(registry.resolveProps(curtain, props), {}).flatMap((prim) => (prim.kind === 'path' && prim.points.length > 2 ? prim.points.map((p) => p.y) : []))
      return Math.max(...ys) - Math.min(...ys)
    }
    expect(fabric({ opened: 100 })).toHaveLength(fabric({ opened: 0 }).length)
    expect(depth({ opened: 100 })).toBeGreaterThan(depth({ opened: 0 }) * 1.5)
  })
})

describe('the tree', () => {
  const registry = standardRegistry()
  const tree = registry.parametric.get('out.tree')!
  const solids = tree.solids!(registry.resolveProps(tree, { diameter: 4000, height: 6000 }), {})
  const widest = (ring: { x: number; y: number }[]) => Math.max(...ring.map((p) => Math.hypot(p.x, p.y)))

  // #76: a ball on a cylinder did not look like a tree.
  it('stands in 3D as a tree: a trunk flared at its foot, forking into limbs that hold a crown of clumps', () => {
    const [foot, trunk, ...rest] = solids
    expect(foot.bottom).toBe(0)
    expect(widest(foot.outline)).toBeGreaterThan(widest(foot.upper!))
    expect(trunk.bottom).toBeCloseTo(foot.top)
    expect(widest(trunk.upper!)).toBeLessThan(widest(trunk.outline))
    const limbs = rest.filter((s) => s.outline.length === 6)
    const clumps = rest.filter((s) => s.outline.length === 16)
    expect(limbs).toHaveLength(3)
    // The limbs start below the top of the trunk and lean out into the crown, above where it starts.
    for (const limb of limbs) {
      expect(limb.bottom).toBeLessThan(trunk.top)
      expect(limb.top).toBeGreaterThan(6000 * 0.35)
      expect(widest(limb.upper!)).toBeGreaterThan(widest(limb.outline) * 5)
    }
    // Nine clumps of eight slices, none turning more than 22.5° from the next (a line view draws a crease where faces turn more): the crown is wide and tall as the plan and its height say, starting where its leaves do.
    expect(clumps).toHaveLength(72)
    expect(Math.min(...clumps.map((s) => s.bottom))).toBeCloseTo(6000 * 0.35)
    expect(Math.max(...clumps.map((s) => s.top))).toBeCloseTo(6000)
    expect(Math.max(...clumps.map((s) => widest(s.outline)))).toBeCloseTo(2000)
  })

  // #76: a shrub, a column, a fir, as well as a round tree, each an object of its own, standing on the ground.
  const sized = (kind: string, size: Record<string, number> = {}) => {
    const object = registry.parametric.get(kind)!
    return object.solids!(registry.resolveProps(object, { diameter: 3000, height: 8000, ...size }), {})
  }
  it.each(['out.tree', 'out.tree.columnar', 'out.tree.conifer', 'out.shrub'])('%s stands on the ground, as tall as it is said to be and as wide as its crown on the plan', (kind) => {
    const solids = sized(kind)
    expect(Math.min(...solids.map((s) => s.bottom))).toBeCloseTo(0)
    expect(Math.max(...solids.map((s) => s.top))).toBeCloseTo(8000)
    // Within 1%: the slices of a shrub are not cut at its widest.
    expect(Math.max(...solids.map((s) => widest(s.outline)))).toBeGreaterThan(1485)
    expect(Math.max(...solids.map((s) => widest(s.outline)))).toBeLessThanOrEqual(1500.01)
  })

  it('has no trunk as a shrub', () => {
    // What stands on the ground of a shrub is its lowest clumps, out from the middle: no trunk there.
    const shrub = sized('out.shrub', { diameter: 1200, height: 900 })
    expect(shrub.filter((s) => s.bottom < 1).every((s) => widest(s.outline) > 300)).toBe(true)
  })
})
