import { boundsOfPoints, buildingsOf, buildScene, childrenOf, cutOut, floorOpenings, floorOutlines, levelsShown, lookedAt, pageOf, printedScene, rootOf, sceneBounds, storeysOf, toSVG, type Bounds, type Camera, type Document, type Solid } from '@opencalque/core'
import { svgToCanvas } from '../actions/file'
import { registry } from '../extensions'
import type { Sheet } from './render'
import { plansOf, storeysIn3d } from './storeys'

/*
 * The plan of each level a 3D view shows, laid flat on its floor (`plans` in its Visibility modifiers, #99): the
 * export's SVG of what is drawn there (`toSVG`), painted by the browser (`svgToCanvas`) for each
 * building of the page apart, cut round it (`cutTo`): one picture over a page some 140 m wide had a
 * pixel for every 9 cm. Its lines are thickened, so that they survive being seen small and slanted.
 * It is laid only over the floor of its level (`floorOutlines`: its walls and the rooms they close),
 * which is all of it a 3D shows: a rectangle round the building stood out of it as a white board.
 */

/**
 * How many pixels a plan is painted with for each mm of it (one for every 5 mm), and the most and
 * the least on its longer side.
 */
const SHEET_DENSITY = 0.2
const SHEET_MOST = 4096
const SHEET_LEAST = 512
/**
 * What a level holds that is not of its plan, left out of the plan laid on its floor: papers and
 * what each shows (a title block), views and what they draw, tables, a sun and its shade. Only what
 * is built and what is drawn of it on the plan is laid there.
 */
const NOT_ON_FLOOR: ReadonlySet<string> = new Set(['paper', 'mosaic', 'camera', 'elevation', 'planview', 'table', 'sun', 'link'])
/** How many pixels its lines are thickened by: lines of a pixel all but vanish once the sheet is seen small and slanted. */
const SHEET_INK = 2
/** How far over its floor a level's plan is laid, in mm: over the ceiling of the level under it (20 mm thick). */
export const SHEET_LIFT = 40

/** The plans painted, by what they were painted for (`stamp`) and by plan and area: painted once while the drawing is the same, however the views move. */
const painted = new WeakMap<object, Map<string, Promise<HTMLCanvasElement>>>()

/**
 * The sheets of the plans `camera` lays flat, each over the floor of its level as its view raises
 * it (spread apart with it), cut round each building of its page; none when it lays none. Painted
 * once for each `stamp`: what stays the same while only viewpoints move (the solids a view raised).
 * Those of the levels `only` names, else of those its Visibility modifiers lay (`plansOf`).
 */
export async function floorSheets(doc: Document, camera: Camera, stamp: object = doc.nodes, only: ReadonlySet<string> = plansOf(storeysIn3d(doc, camera))): Promise<Sheet[]> {
  if (only.size === 0) return []
  const root = rootOf(doc, lookedAt(doc, camera))
  const page = root ? pageOf(doc, root.id) : undefined
  if (!root || !page) return []
  // The levels of a page that has some (the page itself holds only them), else the plan alone.
  const raised = storeysOf(doc, root.id, undefined, levelsShown(camera).spread)
  const levels = raised.filter(({ id }) => doc.nodes[id]?.type === 'level')
  const storeys = (levels.length > 0 ? levels : raised).filter(({ id }) => only.has(id))
  if (storeys.length === 0) return []
  const buildings = buildingsOf(doc, page.id)
  // A plan with nothing drawn lays nothing: no blank sheet.
  const drawn = buildings.length > 0 ? null : plansBox(doc, storeys.map(({ id }) => id))
  if (buildings.length === 0 && !drawn) return []
  const areas = buildings.length > 0 ? buildings.map(grownForSheet) : [drawn!]
  const all = areas.reduce((box, b) => ({ minX: Math.min(box.minX, b.minX), minY: Math.min(box.minY, b.minY), maxX: Math.max(box.maxX, b.maxX), maxY: Math.max(box.maxY, b.maxY) }))
  let cache = painted.get(stamp)
  if (!cache) painted.set(stamp, (cache = new Map()))
  const sheets = await Promise.all(
    storeys.flatMap(({ id, base }) => {
      let svg: string | null = null
      // Its floor, by building, less its floor openings (`floorOpenings`), where there is none to lay
      // it on; a plan with no walls, a rectangle round what it draws.
      const floor = cutOut(
        floorOutlines(doc, id).map((outline) => ({ outline, holes: [] })),
        floorOpenings(doc, id),
      )
      return areas.flatMap((area) => {
        const pieces = floor.filter((piece) => overlaps(boundsOfPoints(piece.outline), area))
        // A building with nothing on this level has no floor of it.
        if (floor.length > 0 && pieces.length === 0) return []
        return [{ area, shapes: pieces.length > 0 ? pieces.map((piece) => piece.outline) : undefined, holes: pieces.some((piece) => piece.holes.length > 0) ? pieces.map((piece) => piece.holes) : undefined }]
      }).map(async ({ area, shapes, holes }): Promise<Sheet> => {
        const key = `${id} ${area.minX} ${area.minY} ${area.maxX} ${area.maxY}`
        let picture = cache.get(key)
        if (!picture) {
          svg ??= toSVG(doc, id, registry, { area: all, only: childrenOf(doc, id).filter((node) => !NOT_ON_FLOOR.has(node.type)).map((node) => node.id) })
          picture = svgToCanvas(cutTo(svg, area), sheetPixels(area)).then(thickened)
          cache.set(key, picture)
        }
        return { node: id, picture: await picture, rect: { x: area.minX, y: area.minY, w: area.maxX - area.minX, h: area.maxY - area.minY }, shapes, ...(holes ? { holes } : {}), height: base + SHEET_LIFT }
      })
    }),
  )
  return sheets
}

/** Thin slabs under the sheets, only to find them under the pointer: a click on a plan laid flat is on its level. */
export const sheetSlabs = (sheets: Sheet[]): Solid[] =>
  sheets.flatMap((sheet) =>
    (sheet.shapes ?? [cornersOf({ minX: sheet.rect.x, minY: sheet.rect.y, maxX: sheet.rect.x + sheet.rect.w, maxY: sheet.rect.y + sheet.rect.h })]).map((outline) => ({ node: sheet.node, role: 'object' as const, outline, bottom: sheet.height - SHEET_LIFT, top: sheet.height })),
  )

const overlaps = (a: Bounds | null, b: Bounds): boolean => a !== null && a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY

export const cornersOf = (b: Bounds) => [
  { x: b.minX, y: b.minY },
  { x: b.maxX, y: b.minY },
  { x: b.maxX, y: b.maxY },
  { x: b.minX, y: b.maxY },
]

/** `b` with room round it for its plan: its walls' outer lines, what is drawn just outside, a margin. */
function grownForSheet(b: Bounds): Bounds {
  const margin = Math.max(1500, 0.08 * Math.max(b.maxX - b.minX, b.maxY - b.minY))
  return { minX: b.minX - margin, minY: b.minY - margin, maxX: b.maxX + margin, maxY: b.maxY + margin }
}

/** The SVG of a level (`toSVG`), showing `area` of it alone. */
const cutTo = (svg: string, area: Bounds): string => svg.replace(/viewBox="[^"]*"/, `viewBox="${area.minX} ${area.minY} ${area.maxX - area.minX} ${area.maxY - area.minY}"`)

/** How many pixels the plan of `area` is painted with on its longer side. */
const sheetPixels = (area: Bounds): number => Math.round(Math.min(SHEET_MOST, Math.max(SHEET_LEAST, SHEET_DENSITY * Math.max(area.maxX - area.minX, area.maxY - area.minY))))

/** The plan `picture` with its dark lines made `SHEET_INK` pixels thicker. */
function thickened(picture: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas')
  Object.assign(out, { width: picture.width, height: picture.height })
  const ctx = out.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.globalCompositeOperation = 'darken'
  for (let dx = 0; dx <= SHEET_INK; dx++) for (let dy = 0; dy <= SHEET_INK; dy++) ctx.drawImage(picture, dx - SHEET_INK / 2, dy - SHEET_INK / 2)
  return out
}

/** Where plans with no walls are cut, with a margin: round all they draw, every sheet the same, so that they lie one over the other; null when they draw nothing. */
function plansBox(doc: Document, plans: string[]): Bounds | null {
  let box: Bounds | null = null
  for (const id of plans) {
    const b = sceneBounds(printedScene(buildScene(doc, id, registry).filter((item) => !NOT_ON_FLOOR.has(item.node.type))))
    if (b) box = box ? { minX: Math.min(box.minX, b.minX), minY: Math.min(box.minY, b.minY), maxX: Math.max(box.maxX, b.maxX), maxY: Math.max(box.maxY, b.maxY) } : b
  }
  if (!box) return null
  const b = box
  const margin = Math.max(500, 0.06 * Math.max(b.maxX - b.minX, b.maxY - b.minY))
  return { minX: b.minX - margin, minY: b.minY - margin, maxX: b.maxX + margin, maxY: b.maxY + margin }
}
