import { childrenOf, layersOf, leavesAcross, levelsOn, newId, pagesOf, rootOf, settingsOf } from './document'
import { add, boundsOfPoints, norm, perp, scale, sub, unionBounds, type Bounds, type Vec2 } from './geometry'
import { heightText, nodePrimitives } from './kinds'
import { applyOps, type Op } from './ops'
import { paperSize } from './papers'
import type { Registry } from './registry'
import { buildScene } from './scene'
import type { Document, Node, NodeOf } from './schema'
import { tableContent, tableItems, tableLayout } from './tables'
import { footprintsFor } from './derive/footprint'
import { faceAcross, faceStretch, fixedOnWall, heightAboveFloor, mountedOn } from './walls/mount'
import { courseOf, type Wall } from './walls/course'
import { primitiveBounds } from './primitives'
import { roomAt } from './rooms'

/*
 * The trades of a building, and the sheet each hands its craftsman (spec of the experts, §9): which
 * kinds of objects are whose, the layer each puts them on, what the plan of its sheet shows whole,
 * faded or not at all, and which tables go beside it. They are data of the core, so that the CLI,
 * the MCP server and the experts of the editor know them alike.
 */

/** A table a trade's sheet holds: its objects with their symbols, the same counted room by room, what controls what, the circuits and their diagram, the rooms, the floors, the walls, the openings. */
export type TradeTable = 'legend' | 'byRoom' | 'controls' | 'circuits' | 'diagram' | 'rooms' | 'floors' | 'walls' | 'openings'

export interface Trade {
  /** Also the id of the expert of the trade in the editor. */
  id: string
  /** In English: what the sheet and its page are called when no word is given. */
  name: string
  /** The layer its objects go on, in English when no word is given. */
  layer: string
  /** The kinds of parametric objects that are its own, by name or by a family ending with a dot ("furn."). */
  kinds: readonly string[]
  /** The trades whose objects its plan shows whole (the kitchen units the electrician places sockets over). */
  shows?: readonly string[]
  /** The trades whose objects its plan shows faded, light grey under its own (the furniture under the lights). */
  fades?: readonly string[]
  tables: readonly TradeTable[]
  /** What its sheet's plan shows: the whole plan, the part its objects stand in, larger, or no plan. */
  view: 'plan' | 'objects' | 'none'
  /** The scales its plan is drawn at, as N of 1:N, the largest drawing first: the first one the plan fits at. */
  scales: readonly number[]
  /** The sheet, as the name of a paper format and whether it lies landscape. */
  paper: { format: string; landscape: boolean }
  /** Other names it is asked for by, in English and French (`opencalque sheet electrical`). */
  aliases: readonly string[]
}

const A3 = { format: 'A3', landscape: true }
const PLAN_SCALES = [50, 100, 200, 500]

export const TRADES: readonly Trade[] = [
  {
    id: 'electrician',
    name: 'Electrical',
    layer: 'Electrical',
    kinds: ['elec.socket', 'elec.socket32', 'elec.switch', 'elec.pushbutton', 'elec.dimmer', 'elec.motion', 'elec.shutterswitch', 'elec.shutter', 'elec.board', 'elec.junction', 'elec.smoke', 'elec.network', 'elec.tv', 'elec.intercom', 'elec.remote', 'elec.fan'],
    // The electrician wires the lights too, and places the sockets of the worktop over the kitchen units.
    shows: ['lighting', 'kitchen'],
    tables: ['legend', 'byRoom', 'controls', 'circuits', 'diagram'],
    view: 'plan',
    scales: PLAN_SCALES,
    paper: A3,
    aliases: ['electrical', 'electricity', 'electric', 'elec', 'electricite', 'electricien'],
  },
  {
    id: 'lighting',
    name: 'Lighting',
    layer: 'Lighting',
    kinds: ['elec.light', 'elec.pendant', 'elec.spot', 'elec.strip', 'elec.walllight'],
    shows: ['electrician'],
    fades: ['interior', 'kitchen'],
    tables: ['legend', 'byRoom', 'controls'],
    view: 'plan',
    scales: PLAN_SCALES,
    paper: A3,
    aliases: ['lights', 'light', 'eclairage', 'eclairagiste', 'lumiere'],
  },
  {
    id: 'heating',
    name: 'Heating',
    layer: 'Heating',
    kinds: ['arch.radiator', 'arch.towelradiator', 'arch.boiler', 'arch.heatpump', 'arch.waterheater', 'arch.aircon', 'arch.fireplace', 'elec.radiator', 'elec.thermostat'],
    tables: ['legend', 'byRoom'],
    view: 'plan',
    scales: PLAN_SCALES,
    paper: A3,
    aliases: ['hvac', 'chauffage', 'chauffagiste', 'cvc'],
  },
  {
    id: 'kitchen',
    name: 'Kitchen',
    layer: 'Kitchen',
    kinds: ['arch.baseunit', 'arch.tallunit', 'arch.wallcabinet', 'arch.worktop', 'arch.splashback', 'arch.hood', 'arch.freezer'],
    fades: ['electrician', 'plumber'],
    tables: ['legend'],
    view: 'objects',
    scales: [20, 25, 50, 100],
    paper: A3,
    aliases: ['kitchens', 'cuisine', 'cuisiniste'],
  },
  {
    id: 'plumber',
    name: 'Plumbing',
    layer: 'Plumbing',
    kinds: ['arch.bathtub', 'arch.shower', 'arch.showertray', 'arch.toilet', 'arch.washer', 'arch.dryer'],
    shows: ['kitchen'],
    tables: ['legend', 'byRoom'],
    view: 'plan',
    scales: PLAN_SCALES,
    paper: A3,
    aliases: ['plumbing', 'plomberie', 'plombier', 'sanitary'],
  },
  {
    id: 'interior',
    name: 'Interior layout',
    layer: 'Furniture',
    kinds: ['furn.', 'arch.chair', 'arch.desk', 'arch.officechair', 'arch.banquette', 'arch.bedside', 'arch.chest', 'arch.sideboard', 'arch.wardrobe'],
    shows: ['kitchen'],
    tables: ['rooms', 'floors', 'legend'],
    view: 'plan',
    scales: PLAN_SCALES,
    paper: A3,
    aliases: ['furniture', 'interior', 'amenagement', 'mobilier', 'decoration'],
  },
  {
    id: 'landscape',
    name: 'Garden',
    layer: 'Garden',
    kinds: ['out.'],
    tables: ['legend'],
    view: 'plan',
    scales: PLAN_SCALES,
    paper: A3,
    aliases: ['garden', 'landscaping', 'jardin', 'paysage', 'paysagiste'],
  },
  {
    id: 'architect',
    name: 'Architecture',
    layer: 'Architecture',
    kinds: ['arch.door', 'arch.window', 'arch.wallopening', 'arch.wallslot', 'arch.roofwindow', 'arch.roofopening', 'arch.slabopening', 'arch.stair', 'arch.roof', 'arch.column', 'arch.lintel', 'arch.boxing'],
    tables: ['rooms', 'openings', 'walls'],
    view: 'plan',
    scales: PLAN_SCALES,
    paper: A3,
    aliases: ['architecture', 'structure', 'walls', 'architecte'],
  },
  {
    id: 'client',
    name: 'Programme and areas',
    layer: 'Programme',
    kinds: [],
    tables: ['rooms'],
    view: 'none',
    scales: [100],
    paper: { format: 'A4', landscape: false },
    aliases: ['programme', 'program', 'areas', 'surfaces', 'owner', 'amo'],
  },
]

const plain = (word: string) => word.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** The trade asked for by its id, its name or one of its other names, in any case and with or without accents. */
export function tradeNamed(word: string): Trade | undefined {
  const asked = plain(word)
  return TRADES.find((trade) => trade.id === asked || plain(trade.name) === asked || trade.aliases.includes(asked))
}

/** Whether a kind is one of a list, by its name or by a family the list ends with a dot ("furn."). */
const listed = (list: readonly string[], kind: string) => list.some((k) => (k.endsWith('.') ? kind.startsWith(k) : kind === k || kind.startsWith(`${k}.`)))

/** The trade a kind of parametric object belongs to, if one. */
export function tradeOfKind(kind: string): string | null {
  return TRADES.find((trade) => listed(trade.kinds, kind))?.id ?? null
}

/**
 * Whose a node drawn on a plan is, for the sheets: a parametric object its kind's trade's, a placed
 * component the furniture's, and what belongs to no trade (walls, rooms, doors, dimensions, notes)
 * the building's, which every sheet shows.
 */
function ownerOf(node: Node): string | null {
  if (node.type === 'instance') return 'interior'
  if (node.type !== 'parametric') return null
  const trade = tradeOfKind(node.kind)
  // Doors, windows and stairs are the building every craftsman works in.
  return trade === 'architect' ? null : trade
}

// ---------------------------------------------------------------------------------------------
// The sheet
// ---------------------------------------------------------------------------------------------

/** The words a sheet is written with, in the person's language: the editor passes them, an agent may, else English. */
export interface TradeSheetWords {
  /** The page's name; left out, the trade's. */
  page?: string
  /** The sheet's title, in its title block; left out, "<trade> — layout". */
  sheet?: string
  legend?: string
  byRoom?: string
  controls?: string
  /** The table of circuits (the power balance) and the single-line diagram. */
  circuits?: string
  diagram?: string
  rooms?: string
  floors?: string
  walls?: string
  openings?: string
  /** The heading of the text of mounting heights and remarks. */
  remarks?: string
  /** What an elevation is called, before its number. */
  elevation?: string
  /** What the plan is called over it, on a sheet that also holds elevations. */
  plan?: string
  /** The line at the foot of the sheet. */
  mention?: string
  /** The words of the tables (their columns, "total", "outside" for what is in no room), as a table's `labels`. */
  labels?: Record<string, string>
  /** The language code the tables name objects in, as a table's `language`. */
  language?: string
  /** The names of the layers each trade's objects are put on, by trade id, when they are made. */
  layers?: Record<string, string>
}

export const TRADE_SHEET_WORDS: Required<Omit<TradeSheetWords, 'page' | 'sheet' | 'labels' | 'language' | 'layers'>> = {
  legend: 'Legend',
  byRoom: 'Quantities by room',
  controls: 'What controls what',
  circuits: 'Circuits and power balance',
  diagram: 'Single-line diagram',
  rooms: 'Rooms',
  floors: 'Floors',
  walls: 'Walls',
  openings: 'Doors and windows',
  remarks: 'Mounting heights and remarks',
  elevation: 'Elevation',
  plan: 'Plan',
  mention: 'Indicative plan made with OpenCalque, to be checked by the installer.',
}

export interface TradeSheetRequest {
  /** The trade, by its id or another of its names (`tradeNamed`). */
  trade: string
  /** The page whose plan it is; left out, the first page with something drawn on it. */
  page?: string
  /** For a building, the ids of the levels it shows; left out, every level. */
  levels?: string[]
  /** A paper format ("A3", "A2", "ARCH D"…); left out, the trade's. */
  format?: string
  /** The scale, as N of 1:N; left out, the largest the plan fits at. */
  scale?: number
  /** The sheet's title; left out, the trade's. */
  title?: string
  /** The text of mounting heights and remarks; left out, the mounting heights of what is fixed on walls. */
  remarks?: string
  /** false leaves the objects where they are; left out, the trade's objects, and those of trades its plan does not show that share a layer with what it shows, are put on their trade's layer, so that the plan shows what it should. */
  tidy?: boolean
  words?: TradeSheetWords
}

export interface TradeSheet {
  ops: Op[]
  /** The page made for the sheet. */
  page: string
  papers: string[]
  views: string[]
  tables: string[]
  scale: number
  /** How many of the trade's objects the plan holds. */
  objects: number
  /** The objects put on another layer, by the name of that layer. */
  tidied: { layer: string; count: number }[]
  /** Layers the plan shows that still hold objects of trades it should not show (not tidied). */
  shared: string[]
  /** Whether the plan did not fit on the sheet at the smallest scale tried, and runs over its edge. */
  overflows: boolean
}

/** Sizes on the sheet, in mm of paper. */
const BORDER = 10
const PAD = 6
const GAP = 8
const TEXT = 2.5
const SMALLEST_TEXT = 1.8
/** The title block in its corner: 100 mm wide, at most this tall; a strip down the right edge is 70 mm wide (`titleBlock` in kinds.ts). */
const BLOCK_HEIGHT = 42
const STRIP_WIDTH = 70
/** Around what is drawn, room for its dimensions, in mm of the plan. */
const PLAN_MARGIN = 600
/** Around the objects of a trade drawn larger, the walls they stand against and a little more. */
const OBJECTS_MARGIN = 500
/** Most levels a sheet is asked for: each makes a view, maybe a sheet. */
const MOST_LEVELS = 20

/** What every sheet leaves out of the box of a plan: not the building. */
const NOT_THE_PLAN = new Set(['paper', 'planview', 'elevation', 'camera', 'mosaic', 'table', 'sun', 'image', 'text', 'annotation', 'autodimensions', 'level'])

/**
 * The operations that make the sheet a trade hands its craftsman: a page named after the trade, a
 * sheet with its title block, the plan of each level as a view showing the building, the trade's
 * objects and those it needs, others faded or hidden by their layers, its tables beside it (the legend
 * with symbols, the quantities by room, what controls what), its mounting heights, and a line at its
 * foot. The objects are first put on their trade's layer unless `tidy` is false. Throws, in English,
 * when it cannot be made.
 */
export function tradeSheetOps(doc: Document, registry: Registry, request: TradeSheetRequest): TradeSheet {
  const trade = typeof request.trade === 'string' ? tradeNamed(request.trade) : undefined
  if (!trade) throw new Error(`There is no trade called ${JSON.stringify(request.trade)}. Trades: ${TRADES.map((t) => t.id).join(', ')}.`)
  const words = { ...TRADE_SHEET_WORDS, ...request.words }
  const page = planPage(doc, request.page)
  const levels = levelsOn(doc, page)
  const asked = request.levels?.filter((id) => levels.some((level) => level.id === id))
  if (request.levels && (asked?.length ?? 0) === 0) throw new Error(`None of ${JSON.stringify(request.levels)} is a level of page ${page}.`)
  const plans = (levels.length === 0 ? [page] : asked ?? levels.map((level) => level.id)).slice(0, MOST_LEVELS)
  const paper = paperSize(request.format ?? trade.paper.format, trade.paper.landscape, 1)
  if (!paper) throw new Error(`There is no paper format called ${JSON.stringify(request.format)}.`)

  // Put things on their layers first, so that the views can show by layer what they should.
  const tidy = request.tidy === false ? { ops: [] as Op[], tidied: [] } : tidyOps(doc, trade, plans, words.layers)
  const tidied = tidy.ops.length > 0 ? applyOps(doc, tidy.ops) : doc
  const layers = layerStates(tidied, trade, plans)
  const ownCount = plans.flatMap((plan) => leavesAcross(tidied, plan)).filter((node) => node.type === 'parametric' && listed(trade.kinds, node.kind)).length

  const ops: Op[] = [...tidy.ops]
  const pageId = newId('page')
  ops.push({ op: 'add_node', node: { type: 'page', id: pageId, parent: null, name: request.words?.page ?? trade.name } as never })
  const layer = layersOf(tidied)[0]?.id
  const sheetTitle = request.title ?? request.words?.sheet ?? `${trade.name} — layout`
  const strip = tidied.settings?.titleBlock?.layout === 'strip'

  // The views: the plan of each level, cut to what the trade needs, and the elevations of the walls it fits out.
  const modifiers = [{ type: 'layers', params: { layers } }]
  const groups = trade.view === 'none' ? [] : plans.map((plan) => viewsOf(tidied, registry, trade, plan, plans.length > 1, modifiers, words))
  const drawn = groups.filter((group) => group.length > 0)
  if (trade.view !== 'none' && drawn.length === 0) {
    throw new Error(trade.view === 'objects' ? `There is none of the ${trade.name.toLowerCase()}'s objects on the plan to draw a sheet of.` : 'There is nothing drawn on the plan to make a sheet of.')
  }

  // The tables, measured on paper at the size their text has there, counting the plans of their sheet.
  const tablesFor = (plansOfSheet: string[]) => tableNodes(tidied, registry, trade, plansOfSheet.length === 1 ? plansOfSheet[0] : page, words)
  const remarks = request.remarks ?? mountingHeights(tidied, registry, trade, plans, words.language)
  const scales = request.scale !== undefined && Number.isFinite(request.scale) && request.scale > 0 ? [request.scale] : trade.scales
  const lay = (views: SheetView[], withTables: string[] | null) => ({ views, layout: layoutSheet(paper, strip, withTables ? tablesFor(withTables) : [], withTables ? remarks : '', words.remarks, views, scales) })

  // Everything on one sheet when it fits at a scale tried; else a sheet for each level, and its
  // elevations on a sheet of their own when they do not fit beside its plan.
  const together = lay(drawn.flat(), plans)
  const sheets =
    together.layout.fits || drawn.flat().length <= 1
      ? [together]
      : drawn.flatMap((group) => {
          const plan = group[0].plan
          const whole = lay(group, [plan])
          if (whole.layout.fits || group.length === 1) return [whole]
          return [lay(group.slice(0, 1), [plan]), lay(group.slice(1), null)]
        })

  const papers: string[] = []
  const views: string[] = []
  const tables: string[] = []
  let top = 0
  let overflows = false
  const scale = Math.max(...sheets.map((sheet) => sheet.layout.scale))
  for (const [index, sheet] of sheets.entries()) {
    const { layout } = sheet
    const s = layout.scale
    overflows ||= !layout.fits
    const paperId = newId('paper')
    papers.push(paperId)
    const first = sheet.views[0]
    const name = sheets.length > 1 ? `${sheetTitle} · ${first?.label ?? tidied.nodes[first?.plan ?? '']?.name ?? index + 1}` : sheetTitle
    ops.push({ op: 'add_node', node: { type: 'paper', id: paperId, parent: pageId, layer, name, x: 0, y: top, width: paper.width * s, height: paper.height * s, scale: s, titleBlock: { date: '{date}' } } as never })
    const at = (x: number, y: number) => ({ x: x * s, y: top + y * s })
    sheet.views.forEach((view, i) => {
      const place = at(layout.views[i].x, layout.views[i].y)
      const made = view.nodes(place, { parent: pageId, layer })
      views.push(made.id)
      ops.push(...made.ops)
      // What each view shows, written over it when a sheet holds several.
      if (sheet.views.length > 1 && view.label) ops.push({ op: 'add_node', node: { type: 'text', id: newId('text'), parent: pageId, layer, text: view.label, size: TEXT * 1.2 * s, bold: true, x: place.x, y: place.y - 1.5 * s } as never })
    })
    for (const placed of layout.tables) {
      const id = newId('table')
      tables.push(id)
      ops.push({ op: 'add_node', node: { ...placed.node, id, parent: pageId, layer, size: placed.text * s, ...at(placed.x, placed.y) } as never })
    }
    if (layout.remarks) ops.push({ op: 'add_node', node: { type: 'text', id: newId('text'), parent: pageId, layer, text: layout.remarks.text, size: TEXT * s, spans: [{ from: 0, to: words.remarks.length, bold: true }], ...at(layout.remarks.x, layout.remarks.y) } as never })
    ops.push({ op: 'add_node', node: { type: 'text', id: newId('text'), parent: pageId, layer, text: words.mention, size: 2 * s, ...at(BORDER + PAD, paper.height - BORDER - 2) } as never })
    top += (paper.height + 30) * s
  }

  const shared = sharedLayers(tidied, trade, plans, layers)
  return { ops, page: pageId, papers, views, tables, scale, objects: ownCount, tidied: tidy.tidied, shared, overflows }
}

/** A view of a sheet, not yet placed: how large it is drawn, in mm of the drawing, and the nodes that make it with its top left corner at a point. */
interface SheetView {
  plan: string
  width: number
  height: number
  label?: string
  nodes(topLeft: { x: number; y: number }, on: { parent: string; layer: string | undefined }): { id: string; ops: Op[] }
}

/**
 * The views of one plan on a trade's sheet: the plan, cut to the building or, for a trade drawn
 * larger, to the rooms its objects stand in; then, for the kitchen, an elevation of each wall face its
 * objects stand against, with its automatic dimensions. None when there is nothing to show.
 */
function viewsOf(doc: Document, registry: Registry, trade: Trade, plan: string, several: boolean, modifiers: unknown[], words: { elevation?: string; plan?: string }): SheetView[] {
  const box = planBox(doc, registry, plan, trade)
  if (!box) return []
  const name = doc.nodes[plan]?.type === 'level' ? doc.nodes[plan].name : undefined
  const area = { x: box.minX, y: box.minY, width: box.maxX - box.minX, height: box.maxY - box.minY }
  const out: SheetView[] = [
    {
      plan,
      width: area.width,
      height: area.height,
      label: several ? name : trade.view === 'objects' ? (words.plan ?? 'Plan') : undefined,
      nodes: (p, on) => {
        const id = newId('planview')
        return { id, ops: [{ op: 'add_node', node: { type: 'planview', id, ...on, name, page: plan, area, x: p.x, y: p.y, scale: 1, modifiers } as never }] }
      },
    },
  ]
  if (trade.view !== 'objects') return out
  // The faces its objects stand against, in the order of the walls, each once.
  const faces = new Map<string, { wall: Wall; face: 'left' | 'right'; room: Vec2[] | null }>()
  const footprint = footprintsFor(registry)
  for (const node of leavesAcross(doc, plan)) {
    if (node.type !== 'parametric' || !listed(trade.kinds, node.kind)) continue
    const on = mountedOn(doc, node, registry)
    if (!on || on.wall.bulge || (on.face !== 'left' && on.face !== 'right') || faces.has(`${on.wall.id} ${on.face}`)) continue
    const own = footprint(node)
    const room = own ? roomAt(doc, plan, { x: (own.minX + own.maxX) / 2, y: (own.minY + own.maxY) / 2 }) : null
    faces.set(`${on.wall.id} ${on.face}`, { wall: on.wall, face: on.face, room: room?.outline ?? null })
  }
  let number = 0
  for (const { wall, face, room } of [...faces.values()].slice(0, MOST_ELEVATIONS)) {
    const line = elevationLine(doc, wall, face, room)
    if (!line) continue
    number++
    const label = `${words.elevation ?? 'Elevation'} ${number}`
    const probe = { type: 'elevation', id: 'probe_elevation', parent: plan, layer: undefined, name: label, ...line, depth: ELEVATION_DEPTH, x: 0, y: 0, modifiers } as unknown as NodeOf<'elevation'>
    const drawnBox = elevationBox(doc, registry, probe)
    if (!drawnBox) continue
    out.push({
      plan,
      width: drawnBox.maxX - drawnBox.minX,
      height: drawnBox.maxY - drawnBox.minY,
      label,
      nodes: (p, on) => {
        const id = newId('elevation')
        return {
          id,
          ops: [
            { op: 'add_node', node: { ...probe, id, ...on, page: plan, x: p.x - drawnBox.minX, y: p.y - drawnBox.minY } as never },
            { op: 'add_node', node: { type: 'autodimensions', id: newId('autodimensions'), parent: id } as never },
          ],
        }
      },
    })
  }
  return out
}

/** How far in front of a face the line of its elevation is, seeing up to it, in mm: as the elevations of the editor are made. */
const ELEVATION_DEPTH = 1000
/** Most elevations a sheet draws for one plan. */
const MOST_ELEVATIONS = 12

/**
 * The line of an elevation of a face of a straight wall, `ELEVATION_DEPTH` in front of it, looking at
 * it: from corner to corner of the face, or of the room it is seen from when the wall runs on past it.
 */
function elevationLine(doc: Document, wall: Wall, face: 'left' | 'right', room: Vec2[] | null): { a: Vec2; b: Vec2 } | null {
  const course = courseOf(wall)
  const across = faceAcross(wall, face)
  const stretch = faceStretch(doc, wall, face)
  const inRoom = room?.map((p) => course.project(p).along)
  const from = inRoom ? Math.max(stretch[0], Math.min(...inRoom)) : stretch[0]
  const to = inRoom ? Math.min(stretch[1], Math.max(...inRoom)) : stretch[1]
  if (to - from < 1) return null
  // The way out of the face, into the room: to the right of the wall's line for its right face.
  const right = sub(course.offset(0, 1), course.offset(0, 0))
  const out = face === 'right' ? right : { x: -right.x, y: -right.y }
  const ends = [course.offset(from, across), course.offset(to, across)].map((p) => add(p, scale(out, ELEVATION_DEPTH)))
  // A view sees beyond its line on its left as it runs from a to b (`farSide`): the face must be there.
  const along = perp(norm(sub(ends[1], ends[0])))
  const [a, b] = along.x * out.x + along.y * out.y > 0 ? ends : [ends[1], ends[0]]
  return { a, b }
}

/** The box an elevation draws, with its automatic dimensions, from its (x, y) at 0. */
function elevationBox(doc: Document, registry: Registry, probe: NodeOf<'elevation'>): Bounds | null {
  const withIt = applyOps(doc, [
    { op: 'add_node', node: probe as never },
    { op: 'add_node', node: { type: 'autodimensions', id: 'probe_dimensions', parent: probe.id } as never },
  ])
  let box: Bounds | null = null
  for (const id of [probe.id, 'probe_dimensions']) for (const p of nodePrimitives(withIt.nodes[id], { doc: withIt, registry, depth: 0 })) if (!p.screen) box = unionBounds(box, primitiveBounds(p))
  return box
}

/** The page asked for, or the first that has something drawn. */
function planPage(doc: Document, asked: string | undefined): string {
  if (asked !== undefined) {
    const node = doc.nodes[asked]
    const root = node ? rootOf(doc, asked) : null
    if (!root || root.type !== 'page') throw new Error(`There is no page with id ${JSON.stringify(asked)}.`)
    return root.id
  }
  const pages = pagesOf(doc)
  const found = pages.find((p) => leavesAcross(doc, p.id).some((node) => node.type === 'wall')) ?? pages.find((p) => childrenOf(doc, p.id).length > 0) ?? pages[0]
  if (!found) throw new Error('The drawing has no page.')
  return found.id
}

/** The trades a trade's plan shows whole, faded, or not at all; what is no trade's is always shown. */
function seen(trade: Trade, owner: string | null): true | 'faded' | false {
  if (owner === null || owner === trade.id || trade.shows?.includes(owner)) return true
  return trade.fades?.includes(owner) ? 'faded' : false
}

/** How each layer that holds something on the plans is shown in the trade's views: as what it holds that is seen best. */
function layerStates(doc: Document, trade: Trade, plans: string[]): Record<string, true | false | 'faded'> {
  const states: Record<string, true | false | 'faded'> = {}
  const rank = { false: 0, faded: 1, true: 2 } as const
  for (const node of plans.flatMap((plan) => leavesAcross(doc, plan))) {
    if (node.layer === undefined || !doc.layers[node.layer]) continue
    const state = seen(trade, ownerOf(node))
    const before = states[node.layer]
    if (before === undefined || rank[String(state) as keyof typeof rank] > rank[String(before) as keyof typeof rank]) states[node.layer] = state
  }
  return states
}

/** Layers shown whole that also hold what the trade's plan should not show: the person kept them shared. */
function sharedLayers(doc: Document, trade: Trade, plans: string[], states: Record<string, true | false | 'faded'>): string[] {
  const names = new Set<string>()
  for (const node of plans.flatMap((plan) => leavesAcross(doc, plan))) {
    if (node.layer === undefined || states[node.layer] !== true) continue
    if (seen(trade, ownerOf(node)) !== true) names.add(doc.layers[node.layer]?.name ?? node.layer)
  }
  return [...names]
}

/**
 * What puts things on their trade's layer: the trade's own objects, and those of trades its plan does
 * not show whole that lie on a layer holding what it shows (the sofa on the layer of the walls), each
 * onto its trade's layer, found by name or made.
 */
function tidyOps(doc: Document, trade: Trade, plans: string[], names: Record<string, string> = {}): { ops: Op[]; tidied: { layer: string; count: number }[] } {
  // A node of no layer (or of one the drawing lost) is on none, '' here, which every view shows.
  const nodes = plans.flatMap((plan) => leavesAcross(doc, plan))
  const layerOfNode = (node: Node) => (node.layer !== undefined && doc.layers[node.layer] ? node.layer : '')
  // What each layer holds that the plan shows whole.
  const shows = new Set<string>([''])
  for (const node of nodes) if (seen(trade, ownerOf(node)) === true && ownerOf(node) !== trade.id) shows.add(layerOfNode(node))
  const ops: Op[] = []
  const layerOf = new Map<string, { id: string; name: string }>()
  const target = (owner: string) => {
    const known = layerOf.get(owner)
    if (known) return known
    const of = TRADES.find((t) => t.id === owner)!
    const name = names[owner] ?? of.layer
    const existing = layersOf(doc).find((l) => plain(l.name) === plain(name))
    const made = existing ? { id: existing.id, name: existing.name } : { id: newId('layer'), name }
    if (!existing) ops.push({ op: 'add_layer', layer: { id: made.id, name } })
    layerOf.set(owner, made)
    return made
  }
  const counts = new Map<string, number>()
  const moves: Op[] = []
  for (const node of nodes) {
    const owner = ownerOf(node)
    if (owner === null) continue
    const mine = owner === trade.id
    // Its own go on its layer; others only off a layer the plan shows, when the plan should not show them whole.
    if (!mine && (seen(trade, owner) === true || !shows.has(layerOfNode(node)))) continue
    const to = target(owner)
    if (node.layer === to.id) continue
    moves.push({ op: 'update_node', id: node.id, patch: { layer: to.id } })
    counts.set(to.name, (counts.get(to.name) ?? 0) + 1)
  }
  if (moves.length === 0) return { ops: [], tidied: [] }
  return { ops: [...ops, ...moves], tidied: [...counts].map(([layer, count]) => ({ layer, count })) }
}

/** The part of a plan a trade's view shows, with room round it: the building, or the trade's own objects with what is round them. */
function planBox(doc: Document, registry: Registry, plan: string, trade: Trade): Bounds | null {
  if (trade.view === 'objects') {
    const footprint = footprintsFor(registry)
    let box: Bounds | null = null
    for (const node of leavesAcross(doc, plan)) {
      if (node.type !== 'parametric' || !listed(trade.kinds, node.kind)) continue
      const own = footprint(node)
      if (!own) continue
      // The room it stands in, whole, with its walls; else the object and what is round it.
      const room = roomAt(doc, plan, { x: (own.minX + own.maxX) / 2, y: (own.minY + own.maxY) / 2 })
      const around = room ? boundsOfPoints(room.outline) : null
      box = unionBounds(box, around ? grown(around, PLAN_MARGIN) : grown(own, OBJECTS_MARGIN))
    }
    return box
  }
  let box: Bounds | null = null
  for (const item of buildScene(doc, plan, registry)) if (!NOT_THE_PLAN.has(item.node.type) && item.bounds) box = unionBounds(box, item.bounds)
  return box && grown(box, PLAN_MARGIN)
}

const grown = (box: Bounds, by: number): Bounds => ({ minX: box.minX - by, minY: box.minY - by, maxX: box.maxX + by, maxY: box.maxY + by })

/** The tables of a trade's sheet, as nodes without their place, size or id: those that have something to show. */
function tableNodes(doc: Document, registry: Registry, trade: Trade, source: string, words: TradeSheetWords & typeof TRADE_SHEET_WORDS): SheetTable[] {
  const common = { type: 'table' as const, source, ...(words.language ? { language: words.language } : {}) }
  // The words of each table: those given, a field of its schedule's own ("walls.area") over the plain one.
  const labelled = (node: Partial<NodeOf<'table'>>): Partial<NodeOf<'table'>> => {
    if (!words.labels) return node
    const plainOnes = Object.entries(words.labels).filter(([field]) => !field.includes('.'))
    const own = Object.entries(words.labels).flatMap(([field, word]) => (field.startsWith(`${node.schedule}.`) ? [[field.slice(node.schedule!.length + 1), word]] : []))
    return { ...node, labels: Object.fromEntries([...plainOnes, ...own]) }
  }
  const probe = (node: Partial<NodeOf<'table'>>) => tableItems({ ...node, id: 'probe', parent: source, x: 0, y: 0 } as NodeOf<'table'>, doc, registry)
  // The trade's objects, by the keys of the rows a table of objects shows them under.
  const own = probe({ ...common, schedule: 'objects' })
    .map((item) => item.key)
    .filter((key) => key.startsWith('parametric:') && listed(trade.kinds, key.slice('parametric:'.length).split(' ')[0]))
  const out: Partial<NodeOf<'table'>>[] = []
  for (const table of trade.tables) {
    if (table === 'legend' && own.length > 0) out.push({ ...common, schedule: 'objects', title: words.legend, columns: ['symbol', 'name', 'count'], only: own })
    if (table === 'byRoom' && own.length > 0) out.push({ ...common, schedule: 'objects', by: 'room', title: words.byRoom, columns: ['name', 'count'], only: own })
    if (table === 'controls' && probe({ ...common, schedule: 'controls' }).length > 0) out.push({ ...common, schedule: 'controls', title: words.controls })
    // The consumer unit, once the drawing has circuits: the whole drawing's, whatever page.
    if (table === 'circuits' && probe({ ...common, schedule: 'circuits' }).length > 0) out.push({ ...common, schedule: 'circuits', title: words.circuits })
    if (table === 'diagram' && probe({ ...common, schedule: 'circuits' }).length > 0) out.push({ ...common, schedule: 'diagram', title: words.diagram })
    if (table === 'rooms' && probe({ ...common, schedule: 'rooms' }).length > 0) out.push({ ...common, schedule: 'rooms', title: words.rooms })
    if (table === 'floors' && probe({ ...common, schedule: 'floors' }).length > 0) out.push({ ...common, schedule: 'floors', title: words.floors })
    if (table === 'walls' && probe({ ...common, schedule: 'walls' }).length > 0) out.push({ ...common, schedule: 'walls', title: words.walls })
    if (table === 'openings' && probe({ ...common, schedule: 'openings' }).length > 0) out.push({ ...common, schedule: 'openings', title: words.openings })
  }
  // With what they show, to be measured as they will be drawn.
  return out.map(labelled).map((node) => ({ node, content: tableContent({ ...node, id: 'probe', parent: source, x: 0, y: 0 } as NodeOf<'table'>, doc, registry) }))
}

/** A table of a sheet, not yet placed, with what it shows. */
interface SheetTable {
  node: Partial<NodeOf<'table'>>
  content: ReturnType<typeof tableContent>
}

/** The mounting heights of the trade's objects fixed on walls, one line for each kind: "Socket: 0.30 m". */
function mountingHeights(doc: Document, registry: Registry, trade: Trade, plans: string[], language?: string): string {
  const translations = language ? registry.translations[language] : undefined
  const heights = new Map<string, Set<string>>()
  for (const node of plans.flatMap((plan) => leavesAcross(doc, plan))) {
    if (node.type !== 'parametric' || !listed(trade.kinds, node.kind) || !fixedOnWall(node, registry)) continue
    const z = heightAboveFloor(node, registry)
    if (z === null) continue
    const label = registry.parametric.get(node.kind)?.label ?? node.kind
    const name = translations?.[label] ?? label
    if (!heights.has(name)) heights.set(name, new Set())
    heights.get(name)!.add(`${heightText(z, settingsOf(doc)).replace(/^h /, '')}${settingsOf(doc).system === 'metric' ? ' m' : ''}`)
  }
  return [...heights]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, values]) => `${name}: ${[...values].join(', ')}`)
    .join('\n')
}

interface SheetLayout {
  scale: number
  fits: boolean
  /** Top left corner of each view, in mm of paper. */
  views: { x: number; y: number }[]
  tables: { node: Partial<NodeOf<'table'>>; x: number; y: number; text: number }[]
  remarks?: { text: string; x: number; y: number }
}

/**
 * Where everything goes on a sheet, in mm of paper: the tables and the remarks in columns from its
 * right edge leftward, above the title block, and the views in rows in what is left, at the first
 * scale they all fit at, centred there.
 */
function layoutSheet(paper: { width: number; height: number }, strip: boolean, nodes: SheetTable[], remarks: string, heading: string, views: { width: number; height: number }[], scales: readonly number[]): SheetLayout {
  const [left, top] = [BORDER + PAD, BORDER + PAD]
  const right = paper.width - BORDER - PAD - (strip ? STRIP_WIDTH : 0)
  const bottom = paper.height - BORDER - PAD - 4
  const columnBottom = strip ? bottom : paper.height - BORDER - BLOCK_HEIGHT - GAP
  // The widest a column of tables may be: a table wider is set in smaller letters, down to what still reads.
  const widest = Math.max(80, (right - left) * (views.length === 0 ? 1 : 0.45))

  type Piece = { width: number; height: number; table?: { node: Partial<NodeOf<'table'>>; text: number }; remarks?: string }
  const pieces: Piece[] = nodes.map(({ node, content }) => {
    const at = tableLayout(content, TEXT)
    const text = at.width > widest ? Math.max(SMALLEST_TEXT, (TEXT * widest) / at.width) : TEXT
    const sized = text === TEXT ? at : tableLayout(content, text)
    return { width: sized.width, height: sized.height, table: { node, text } }
  })
  if (remarks.trim()) {
    const text = `${heading}\n${remarks.trim()}`
    const lines = text.split('\n')
    pieces.push({ width: Math.max(...lines.map((line) => line.length * TEXT * 0.56)), height: lines.length * TEXT * 1.45, remarks: text })
  }

  // Columns from the right edge leftward, each as wide as its widest piece.
  const placed: SheetLayout['tables'] = []
  let remarksAt: SheetLayout['remarks']
  let edge = right
  let column: Piece[] = []
  const flush = () => {
    if (column.length === 0) return
    const width = Math.max(...column.map((p) => p.width))
    let y = top
    for (const piece of column) {
      const x = edge - width
      if (piece.table) placed.push({ node: piece.table.node, x, y, text: piece.table.text })
      // A text's y is the baseline of its first line.
      else if (piece.remarks) remarksAt = { text: piece.remarks, x, y: y + TEXT }
      y += piece.height + GAP
    }
    edge -= width + GAP
    column = []
  }
  let used = 0
  for (const piece of pieces) {
    if (column.length > 0 && top + used + piece.height > (views.length === 0 ? bottom : columnBottom)) {
      flush()
      used = 0
    }
    column.push(piece)
    used += piece.height + GAP
  }
  flush()

  // A sheet of tables only (the programme) lays them from its left edge.
  if (views.length === 0) {
    const shift = edge + GAP - left
    return { scale: scales[0], fits: true, views: [], tables: placed.map((p) => ({ ...p, x: p.x - shift })), remarks: remarksAt && { ...remarksAt, x: remarksAt.x - shift } }
  }

  // The views in rows, a view going to the next row when the one it is in is full; a view with a
  // label over it (several on the sheet) has room left for it.
  const zone = { width: Math.max(0, edge - left), height: bottom - top }
  const label = views.length > 1 ? TEXT * 1.2 + 2 : 0
  const rows = (s: number) => {
    const list: { items: { i: number; width: number; height: number }[]; width: number; height: number }[] = []
    views.forEach((view, i) => {
      const item = { i, width: view.width / s, height: view.height / s + label }
      const row = list[list.length - 1]
      if (row && row.width + GAP + item.width <= zone.width) {
        row.items.push(item)
        row.width += GAP + item.width
        row.height = Math.max(row.height, item.height)
      } else list.push({ items: [item], width: item.width, height: item.height })
    })
    const height = list.reduce((sum, row) => sum + row.height, 0) + GAP * (list.length - 1)
    return { list, height, fits: list.every((row) => row.width <= zone.width) && height <= zone.height }
  }
  let chosen = scales.map((s) => ({ s, at: rows(s) })).find((option) => option.at.fits)
  const fits = chosen !== undefined
  chosen ??= { s: scales[scales.length - 1], at: rows(scales[scales.length - 1]) }
  const places: { x: number; y: number }[] = []
  let y = top + Math.max(0, (zone.height - chosen.at.height) / 2)
  for (const row of chosen.at.list) {
    let x = left + Math.max(0, (zone.width - row.width) / 2)
    for (const item of row.items) {
      places[item.i] = { x, y: y + label }
      x += item.width + GAP
    }
    y += row.height + GAP
  }
  return { scale: chosen.s, fits, views: places, tables: placed, remarks: remarksAt }
}
