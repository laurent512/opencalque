import { areaFinder, isVisible, newId, type AreaFinder, type Document, type Node, type NodeInput, type Primitive, type Vec2 } from '@opencalque/core'
import { registry } from '../../extensions'
import { t } from '../../i18n'
import { cancel, commit, layerHere, preview } from '../../store'
import { formatArea } from '../../units'
import { AREA_HATCH, currentStyle } from '../shapes'
import { get, type Canvas, type Move, type Press } from '../runtime'

/*
 * The Fill area tool, as CAD programs hatch by a point picked inside: a click inside what lines,
 * shapes, walls and objects close fills it, with what stands inside left out (`areaFinder`), as a
 * closed shape of no outline of its own (the lines round it are there already), in the fill and
 * pattern chosen in the bar above the tools, else hatched with lines. The area a click would fill is
 * shown under the pointer before it.
 */

/** Ends closer than this on the screen, in pixels, are taken as meeting: what a hand leaves open drawing. */
const GAP_PIXELS = 3
/** How far round the pointer an area is looked for first, in pixels: most fit on the screen. */
const REACH_PIXELS = 300
/** What bounds no area: words, measures, rooms (whose walls do), tables, sheets, mosaics and what is not drawn. */
const UNBOUNDING = new Set<Node['type']>(['text', 'annotation', 'dimension', 'autodimensions', 'room', 'table', 'paper', 'sun', 'camera', 'construction', 'gridline', 'image', 'link', 'mosaic'])

/** Whether what a node draws can close an area: drawn, with lines (an area filled before has none). */
const bounding = (doc: Document, node: Node) => !UNBOUNDING.has(node.type) && isVisible(doc, node) && !('style' in node && node.style?.stroke === 'none')

/** The areas of the drawing as it is (before the area shown), kept while it and the zoom stay the same. */
let kept: { doc: Document; scope: string; zoom: number; finder: AreaFinder } | null = null

/** What finds the areas of the drawing under what is shown, from what the canvas draws of it, the area shown left out. */
function finderFor(c: Canvas, doc: Document, scope: string, zoom: number): AreaFinder {
  if (kept?.doc === doc && kept.scope === scope && kept.zoom === zoom) return kept.finder
  const prims: Primitive[] = c.scene.flatMap((item) => (item.id === c.placed || !bounding(doc, item.node) ? [] : item.prims))
  // Looked for first within what a few hundred pixels of the screen show round the pointer.
  kept = { doc, scope, zoom, finder: areaFinder(prims, GAP_PIXELS / zoom, REACH_PIXELS / zoom) }
  return kept.finder
}

/** The shape a click at `p` would add: the area round it, filled as the bar says. */
function fillAt(c: Canvas, p: Vec2, quick: boolean): { node: NodeInput; area: number } | 'further' | null {
  const s = get()
  const found = finderFor(c, s.base ?? s.doc, s.scope, s.view.zoom)(p, quick)
  if (found === 'further') return found
  if (!found || found.points.length < 3) return null
  const chosen = currentStyle(true).style ?? {}
  // Nothing chosen to fill with: hatched with lines, as a fill area is for.
  const look = chosen.fill || chosen.pattern ? { fill: chosen.fill, pattern: chosen.pattern } : { pattern: { ...AREA_HATCH } }
  const style = Object.fromEntries(Object.entries({ ...look, stroke: 'none' }).filter(([, value]) => value !== undefined))
  const points = found.points.map((q) => ({ x: Math.round(q.x * 100) / 100, y: Math.round(q.y * 100) / 100 }))
  return { node: { id: c.placed, type: 'polyline', parent: s.scope, ...layerHere(s), closed: true, points, style } as NodeInput, area: found.area }
}

/** With the tool in use and nothing pressed: the area a click would fill, filled, and how large it is. */
export const fillHover = (c: Canvas, world: Vec2, out: Parameters<Move<'idle'>>[5]) => {
  const fill = fillAt(c, world, true)
  if (fill === 'further') {
    // Too large to find while the pointer moves: a click looks for it.
    cancel()
    out.status = t('A large area, or none: click to look for it')
    return
  }
  if (!fill) {
    cancel()
    out.status = t('No closed area here: click inside lines, shapes or walls that close all the way round')
    return
  }
  out.previewed = preview([{ op: 'add_node', node: fill.node }])
  out.status = t('Click to fill this area: {area}', { area: formatArea(fill.area) })
}

/** A click keeps the area shown; the tool stays, for the next. */
export const fillDown: Press = (c, _e, _at, world) => {
  const s = get()
  if (!s.base) {
    // Pressed with nothing shown yet (a finger, a stylus): the area there, found now.
    const fill = fillAt(c, world, false)
    if (!fill || fill === 'further' || !preview([{ op: 'add_node', node: fill.node }])) return
  }
  commit()
  c.placed = newId()
}
