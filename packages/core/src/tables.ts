import { childrenOf, isPlan, isVisible, leavesAcross, levelsOn, pageOf, rootOf, settingsOf } from './document'
import { footprintsFor } from './derive/footprint'
import { roomAt } from './rooms'
import { listedAsModel, variantKey } from './variants'
import { fixedOnWall, heightAboveFloor } from './walls/mount'
import { unionBounds, type Bounds, type Vec2 } from './geometry'
import { primitiveBounds, transformPrimitive, type Primitive } from './primitives'
import { objectLabel, quantities, quantitiesIn, type Quantities } from './quantities'
import type { Registry } from './registry'
import { controlsOn } from './networks/electrical'
import { panelOf, type CircuitProblem } from './networks/circuits'
import type { Document, Node, NodeOf } from './schema'

/*
 * Tables of quantities placed on the drawing (`table` nodes): what a page holds, counted and
 * measured as `quantities` does, worked out again each time the table is drawn, so that it never
 * goes stale. A table says what it counts (its schedule), which fields it shows and with what
 * words: those are written in the language of whoever made it, as the names of layers are, since
 * the drawing must look the same wherever it is opened.
 */

/** What a table can count. */
export const SCHEDULES = ['objects', 'floors', 'rooms', 'walls', 'openings', 'breakthroughs', 'areas', 'controls', 'circuits', 'diagram'] as const
export type Schedule = (typeof SCHEDULES)[number]

/**
 * Every row a table could show, whether it shows it or not, by its key, with what it is called:
 * what a table chooses its rows among (`only`).
 */
export function tableItems(node: NodeOf<'table'>, doc: Document, registry: Registry): { key: string; label: string }[] {
  if (!isSchedule(node.schedule)) return []
  const source = tableSource(doc, node)
  if (!source) return []
  const system = node.system ?? settingsOf(doc).system
  const translations = node.language ? registry.translations[node.language] : undefined
  const none = node.labels?.none ?? tableWord('none', system)
  const metric = measured(doc, source, registry)
  const name = (label: string) => translations?.[label] ?? label
  const rows = ownRows(node, doc, registry, source, system, name, none, (field) => node.labels?.[field] ?? tableWord(field, system)) ?? rowsOf(node.schedule, metric, quantitiesIn(metric, system), name, none)
  const label = (row: Row) =>
    node.schedule === 'walls'
      ? `${row.material} ${row.thickness}`
      : node.schedule === 'openings'
        ? `${row.mark === none ? '' : `${row.mark} `}${row.kind} ${row.width} × ${row.height ?? '—'}`
        : node.schedule === 'breakthroughs'
          ? `${row.mark === none ? '' : `${row.mark} `}${row.type} ${row.width} × ${row.height}`
          : node.schedule === 'circuits'
            ? `${row.circuit} ${row.name}`
            : String(row.name ?? row.material ?? row.kind ?? row.key)
  // A room placed several times is one row to choose; two rooms of one name are told apart by their area.
  const items = new Map<string, { key: string; label: string; area?: unknown }>()
  for (const row of rows) if (!items.has(row.key)) items.set(row.key, { key: row.key, label: label(row), area: row.area })
  const list = [...items.values()]
  const named = new Map<string, number>()
  for (const item of list) named.set(item.label, (named.get(item.label) ?? 0) + 1)
  const area = UNITS[system].area
  return list.slice(0, MAX_ROWS).map(({ key, label: text, area: value }) => ({
    key,
    label: node.schedule === 'rooms' && (named.get(text) ?? 0) > 1 && typeof value === 'number' ? `${text} (${value.toFixed(2)} ${area})` : text,
  }))
}

/** How a field is written: a name, a number of things, a measure in the unit of the table, or the drawing of what is counted. */
type Unit = 'text' | 'count' | 'length' | 'area' | 'volume' | 'thickness' | 'symbol'

/** The fields of each schedule, in the order offered, with how each is written and whether the last row adds it up. */
export const SCHEDULE_FIELDS: Record<Schedule, Record<string, { unit: Unit; total?: boolean }>> = {
  objects: { symbol: { unit: 'symbol' }, name: { unit: 'text' }, count: { unit: 'count', total: true } },
  floors: { material: { unit: 'text' }, rooms: { unit: 'count', total: true }, area: { unit: 'area', total: true } },
  rooms: { name: { unit: 'text' }, material: { unit: 'text' }, area: { unit: 'area', total: true }, perimeter: { unit: 'length', total: true } },
  walls: { material: { unit: 'text' }, thickness: { unit: 'thickness' }, count: { unit: 'count', total: true }, length: { unit: 'length', total: true }, area: { unit: 'area', total: true }, volume: { unit: 'volume', total: true } },
  openings: { mark: { unit: 'text' }, kind: { unit: 'text' }, width: { unit: 'length' }, height: { unit: 'length' }, count: { unit: 'count', total: true } },
  breakthroughs: { mark: { unit: 'text' }, type: { unit: 'text' }, width: { unit: 'length' }, height: { unit: 'length' }, depth: { unit: 'length' }, underside: { unit: 'length' }, level: { unit: 'text' } },
  areas: { name: { unit: 'text' }, calculation: { unit: 'text' }, area: { unit: 'area', total: true } },
  controls: { symbol: { unit: 'symbol' }, name: { unit: 'text' }, controls: { unit: 'text' } },
  circuits: { circuit: { unit: 'text' }, name: { unit: 'text' }, use: { unit: 'text' }, rcd: { unit: 'text' }, rating: { unit: 'count' }, cable: { unit: 'text' }, points: { unit: 'text' }, power: { unit: 'count', total: true }, remarks: { unit: 'text' } },
  // Drawn, not listed: it has no columns.
  diagram: {},
}

/** The fields a table of each schedule shows when it does not say. */
export const SCHEDULE_COLUMNS: Record<Schedule, string[]> = {
  objects: ['name', 'count'],
  floors: ['material', 'area'],
  rooms: ['name', 'area'],
  walls: ['material', 'thickness', 'length', 'area'],
  openings: ['kind', 'width', 'height', 'count'],
  breakthroughs: ['mark', 'type', 'width', 'height', 'depth', 'underside', 'level'],
  areas: ['name', 'calculation', 'area'],
  controls: ['symbol', 'name', 'controls'],
  circuits: ['circuit', 'name', 'rcd', 'rating', 'cable', 'points', 'power', 'remarks'],
  diagram: [],
}

export const TABLE_TEXT_SIZE = 200
/** A table lists at most this many rows: a drawing cannot ask for more. */
const MAX_ROWS = 500

const isSchedule = (value: string): value is Schedule => (SCHEDULES as readonly string[]).includes(value)

/** The unit each kind of measure is written in, by system. */
const UNITS: Record<'metric' | 'imperial', Record<'length' | 'area' | 'volume' | 'thickness', string>> = {
  metric: { length: 'm', area: 'm²', volume: 'm³', thickness: 'mm' },
  imperial: { length: 'ft', area: 'ft²', volume: 'ft³', thickness: 'in' },
}

/**
 * The words of the circuits and of their diagram that are not headings: what each use is called,
 * what each problem says ({max}, {cable}, {type} filled in), and the parts of the diagram. Their
 * keys have a colon, never a dot, which would make them a schedule's own word for a field.
 */
export const CIRCUIT_WORDS: Record<string, string> = {
  'use:lighting': 'Lighting',
  'use:sockets': 'Sockets',
  'use:kitchen': 'Kitchen sockets',
  'use:cooking': 'Cooking',
  'use:oven': 'Oven',
  'use:dishwasher': 'Dishwasher',
  'use:washer': 'Washing machine',
  'use:dryer': 'Tumble dryer',
  'use:freezer': 'Freezer',
  'use:waterheater': 'Water heater',
  'use:heating': 'Heating',
  'use:shutters': 'Roller shutters',
  'use:ventilation': 'Ventilation',
  'use:ev': 'Car charging',
  'use:other': 'Other',
  'problem:points': 'More than {max} points',
  'problem:cable': 'Breaker too large for {cable} mm²',
  'problem:dedicated': 'One appliance only',
  'problem:appliance': 'An appliance needs a circuit of its own',
  'problem:light': 'A light on a socket circuit',
  'problem:socket': 'A socket on a lighting circuit',
  'problem:power': 'More than {max} W',
  'problem:noRcd': 'Not under an RCD',
  'problem:rcdType': 'Needs a type {type} RCD',
  'problem:circuits': 'More than {max} circuits',
  'diagram:main': 'Main switch',
  'diagram:rcd': 'RCD {number}',
}

/**
 * The English words of a table: the heading of a field, with its unit, or 'total' and 'none'.
 * `units` gives the words a translation is to put the unit in, as "Area ({unit})". A field one
 * schedule means otherwise has its own words there, as "walls.area": the area of a wall is that of
 * its face, upright, never to be read as one of a floor.
 */
export const TABLE_WORDS: Record<string, string> = {
  symbol: 'Symbol',
  name: 'Name',
  count: 'Count',
  material: 'Material',
  rooms: 'Rooms',
  area: 'Area ({unit})',
  perimeter: 'Perimeter ({unit})',
  thickness: 'Thickness ({unit})',
  length: 'Length ({unit})',
  volume: 'Volume ({unit})',
  kind: 'Kind',
  mark: 'Mark',
  width: 'Width ({unit})',
  height: 'Height ({unit})',
  'walls.area': 'Face area ({unit})',
  'breakthroughs.mark': 'No.',
  type: 'Type',
  'breakthroughs.height': 'Length or height ({unit})',
  depth: 'Depth ({unit})',
  underside: 'Underside ({unit})',
  level: 'Level',
  calculation: 'Calculation',
  controls: 'Controls',
  circuit: 'Circuit',
  use: 'Use',
  rcd: 'Protected by',
  rating: 'Breaker (A)',
  cable: 'Cable (mm²)',
  points: 'Points',
  power: 'Power (W)',
  remarks: 'Remarks',
  ...CIRCUIT_WORDS,
  total: 'Total',
  none: '—',
  outside: 'Outside rooms',
}

/** What a problem of a circuit or an RCD says, in a table's words. */
export function problemText(problem: CircuitProblem, word: (key: string) => string, decimal = '.'): string {
  const values: Record<string, string> = {}
  for (const [key, value] of Object.entries(problem)) if (key !== 'code') values[key] = typeof value === 'number' ? String(value).replace('.', decimal) : String(value)
  return word(`problem:${problem.code}`).replace(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all)
}

/** The unit a field is measured in, as written in a system ("m²"), or undefined for a field of words, counts or symbols. */
function unitOf(field: string, system: 'metric' | 'imperial'): string | undefined {
  const unit = Object.values(SCHEDULE_FIELDS).find((fields) => fields[field])?.[field]?.unit
  return unit && unit !== 'text' && unit !== 'count' && unit !== 'symbol' ? UNITS[system][unit] : undefined
}

/** The words of a field with the unit it is measured in put in place of "{unit}". */
export function withUnit(text: string, field: string, system: 'metric' | 'imperial'): string {
  const unit = unitOf(field, system)
  return unit ? text.replace('{unit}', unit) : text
}

/**
 * Words given to a field with the unit of `system` written in them ("Surface (m²)") made to say
 * "{unit}" there instead, so that they follow the drawing when it changes system. The unit is taken
 * where it stands alone, not inside a word, and the last time it does.
 */
export function unitless(text: string, field: string, system: 'metric' | 'imperial'): string {
  const unit = unitOf(field, system)
  if (!unit || text.includes('{unit}')) return text
  const alone = new RegExp(String.raw`(?<![\p{L}\p{N}])${unit}(?![\p{L}\p{N}²³])`, 'gu')
  const last = [...text.matchAll(alone)].pop()
  return last?.index === undefined ? text : `${text.slice(0, last.index)}{unit}${text.slice(last.index + unit.length)}`
}

/** The English words of a field, in a table of `schedule` when given, with the unit it is measured in filled in. */
export function tableWord(field: string, system: 'metric' | 'imperial' = 'metric', words: Record<string, string> = TABLE_WORDS, schedule?: string): string {
  return withUnit((schedule ? words[`${schedule}.${field}`] : undefined) ?? words[field] ?? field, field, system)
}

/** What a column of symbols draws in a row: a component, or a kind of parametric object with its parameters. */
export interface TableSymbol {
  kind: 'component' | 'parametric'
  /** The component's id, or the parametric kind. */
  id: string
  props?: Record<string, unknown>
}

/** A row of a table: its cells by field, and its `key`, by which a table chooses the rows it shows (`only`). */
type Row = Record<string, string | number | null> & { key: string }

/** How an area is worked out, as written in a permit's table of areas: "5.80 × 0.75", "π × 1.20²"; null for one no such product gives. */
function calculationOf({ from }: Quantities['areas'][number], decimal: string): string | null {
  if (!from) return null
  const [a, b] = [from.a, from.b].map((side) => side.toFixed(2).replace('.', decimal))
  return from.shape === 'rect' ? `${a} × ${b}` : from.a === from.b ? `π × ${a}²` : `π × ${a} × ${b}`
}

/**
 * The rows a schedule lists for what a page holds, before they are written out: their numbers from
 * `q`, in the unit system of the table, and their keys from `metric`, the same quantities measured
 * in metres, so that a table keeps the rows chosen whatever its units. A key holds ids where it can
 * (of a room, of a material), so that renaming one keeps it chosen.
 */
function rowsOf(schedule: Schedule, metric: Quantities, q: Quantities, name: (label: string) => string, none: string, decimal = '.'): Row[] {
  switch (schedule) {
    // What controls what is read from the links, the circuits from the networks, not from the quantities (`ownRows`).
    case 'controls':
    case 'breakthroughs':
    case 'circuits':
    case 'diagram':
      return []
    case 'objects':
      return q.objects.map((o) => ({ key: `${o.kind}:${o.id}`, symbol: '', name: o.kind === 'parametric' ? objectLabel(o, name) : o.name || none, count: o.count }))
    case 'floors':
      return q.floors.map((f) => ({ key: `material:${f.id}`, material: f.material || none, rooms: f.rooms, area: f.area }))
    case 'rooms':
      return q.rooms.map((r) => ({ key: `room:${r.id}`, name: r.name || none, material: r.material || none, area: r.area, perimeter: r.perimeter }))
    case 'openings':
      return q.openings.map((o, i) => {
        const m = metric.openings[i]
        // A row of no mark keeps the key it had before marks, so that a table keeps the rows chosen.
        return { key: `${m.kind} ${m.width} ${m.height ?? ''}`.trim() + (m.mark === undefined ? '' : ` mark:${m.mark}`), mark: o.mark ?? none, kind: name(o.label), width: o.width, height: o.height, count: o.count }
      })
    case 'areas':
      return q.areas.map((one) => ({ key: `area:${one.id}`, name: one.name || none, calculation: calculationOf(one, decimal) ?? none, area: one.area }))
    case 'walls': {
      // One row per material and thickness: an insulation of 100 mm apart from one of 160.
      const groups = new Map<string, Row>()
      for (const [i, w] of q.walls.entries()) {
        const m = metric.walls[i]
        const key = `material:${m.materialId} ${m.thickness}`
        const row = groups.get(key) ?? { key, material: w.material || none, thickness: w.thickness, count: 0, length: 0, area: 0, volume: 0 }
        row.count = (row.count as number) + 1
        row.length = (row.length as number) + w.length
        row.area = row.area === null || w.net === null ? null : (row.area as number) + w.net
        row.volume = row.volume === null || w.volume === null ? null : (row.volume as number) + w.volume
        groups.set(key, row)
      }
      return [...groups.values()]
    }
  }
}

/**
 * The rows of a table of what controls what: each switch, dimmer, push button, detector or
 * thermostat of the page, with what it controls, as its links say (`controlsOn`). Each is called by
 * its own name, or else by its kind's, numbered in the drawing's order when several share it; what
 * it controls is said the same way, those of one name counted ("Ceiling light ×2, Socket").
 */
function controlRows(doc: Document, registry: Registry, page: string, name: (label: string) => string, none: string): Row[] {
  const { controllers } = controlsOn(doc, registry, page)
  const called = (device: { id: string; kind: string; name?: string }) => device.name ?? name(registry.parametric.get(device.kind)?.label ?? device.kind)
  const shared = new Map<string, number>()
  for (const device of controllers) shared.set(called(device), (shared.get(called(device)) ?? 0) + 1)
  const seen = new Map<string, number>()
  return controllers.map((device) => {
    const own = called(device)
    const n = (seen.get(own) ?? 0) + 1
    seen.set(own, n)
    const counts = new Map<string, number>()
    for (const controlled of device.controls) counts.set(called(controlled), (counts.get(called(controlled)) ?? 0) + 1)
    const controls = [...counts].map(([label, count]) => (count > 1 ? `${label} ×${count}` : label)).join(', ')
    return { key: `control:${device.id}`, symbol: '', name: (shared.get(own) ?? 0) > 1 ? `${own} ${n}` : own, controls: controls || none }
  })
}

/** The rows of a schedule that reads something else than the quantities, or null for one that reads them. */
function ownRows(node: NodeOf<'table'>, doc: Document, registry: Registry, source: string, system: 'metric' | 'imperial', name: (label: string) => string, none: string, word: (key: string) => string): Row[] | null {
  switch (node.schedule) {
    case 'controls':
      return controlRows(doc, registry, source, name, none)
    case 'breakthroughs':
      return breakthroughRows(doc, registry, source, system, name, none)
    case 'circuits':
      return circuitRows(doc, registry, word, node.decimal ?? settingsOf(doc).decimal ?? '.', none)
    case 'diagram':
      return []
    default:
      return null
  }
}

/**
 * The rows of a table of circuits, the power balance of the consumer unit: each circuit of the
 * drawing (`panelOf`), the whole drawing's whatever page the table counts, since a house has one
 * panel. Its name is its own, else its use; its points are those the rules count, over the most it
 * may have; its remarks what NF C 15-100 finds wrong with it, or with its RCD.
 */
function circuitRows(doc: Document, registry: Registry, word: (key: string) => string, decimal: string, none: string): Row[] {
  const panel = panelOf(doc, registry)
  const rcds = new Map(panel.rcds.map((r) => [r.id, r]))
  return panel.circuits.map((c) => {
    const rcd = c.rcd ? rcds.get(c.rcd) : undefined
    const problems = [...c.problems, ...(rcd?.problems ?? [])]
    return {
      key: `circuit:${c.id}`,
      circuit: c.label,
      name: c.name ?? word(`use:${c.use}`),
      use: word(`use:${c.use}`),
      rcd: rcd ? word('diagram:rcd').replace('{number}', String(rcd.number)) : none,
      rating: c.rating,
      cable: String(c.cable).replace('.', decimal),
      points: c.points === null ? '' : c.max === null ? String(c.points) : `${c.points} / ${c.max}`,
      power: c.power,
      remarks: problems.map((p) => problemText(p, word, decimal)).join('; '),
    }
  })
}

/** How many mm a length is written in, in a table, by system: metres, or feet. */
const PER_LENGTH = { metric: 1000, imperial: 304.8 }

/**
 * The rows of a table of openings and slots (`breakthroughs`): each opening or slot of the page
 * through a wall, a ceiling or a floor (the objects whose kind writes beside itself, `caption`),
 * one by one, by their numbers (2 before 10), those of none last. Each with its type (its code and
 * name), its sizes, how high its underside is above the floor when it is in a wall, and the level it is on.
 */
function breakthroughRows(doc: Document, registry: Registry, page: string, system: 'metric' | 'imperial', name: (label: string) => string, none: string): Row[] {
  const length = (mm: number | null | undefined) => (typeof mm === 'number' && Number.isFinite(mm) ? Math.round((mm / PER_LENGTH[system]) * 1000) / 1000 : null)
  const rows: (Row & { number: string })[] = []
  for (const node of leavesAcross(doc, page)) {
    if (node.type !== 'parametric' || !isVisible(doc, node)) continue
    const kind = registry.parametric.get(node.kind)
    if (!kind?.caption) continue
    let listed: ReturnType<typeof kind.caption.listed>
    let props: Record<string, any>
    try {
      props = registry.resolveProps(kind, node.props)
      listed = kind.caption.listed(props)
    } catch {
      continue
    }
    // In a wall, how high its underside is: a window's sill, or the height of what is fixed on its face.
    const underside = kind.sill ? Number(props[kind.sill]) : fixedOnWall(node, registry) ? heightAboveFloor(node, registry) : null
    const level = rootOf(doc, node.parent)
    const number = node.name?.trim() ?? ''
    rows.push({
      key: `breakthrough:${node.id}`,
      number,
      mark: number || none,
      type: `${listed.code} ${name(listed.type)}`,
      width: length(listed.width),
      height: length(listed.height),
      depth: length(listed.depth),
      underside: length(underside),
      level: level?.type === 'level' ? (level.name ?? '') : '',
    })
  }
  rows.sort((a, b) => Number(a.number === '') - Number(b.number === '') || a.number.localeCompare(b.number, 'en', { numeric: true }))
  return rows.map(({ number: _, ...row }) => row)
}

/** What the symbol column of a table draws in each of its rows: a component, or a kind of object with its parameters. */
function symbolsOf(schedule: Schedule, rows: Row[], doc: Document, q: Quantities): TableSymbol[] {
  if (schedule === 'controls') {
    return rows.flatMap((row): TableSymbol[] => {
      const node = doc.nodes[row.key.slice('control:'.length)]
      return node?.type === 'parametric' ? [{ kind: 'parametric', id: node.kind, props: node.props }] : []
    })
  }
  return rows.flatMap((row): TableSymbol[] => {
    const o = q.objects.find((one) => `${one.kind}:${one.id}` === row.key)
    return o ? [o.kind === 'parametric' ? { kind: 'parametric', id: o.of!, props: o.props } : { kind: 'component', id: o.id }] : []
  })
}

/** The number a cell writes, with as many decimals as its kind of measure takes. */
function written(value: string | number | null, unit: Unit, system: 'metric' | 'imperial', decimal: string): string {
  if (value === null || unit === 'symbol') return ''
  if (typeof value === 'string') return value
  const decimals = unit === 'count' ? 0 : unit === 'thickness' ? (system === 'metric' ? 0 : 1) : 2
  return value.toFixed(decimals).replace('.', decimal)
}

/** What a table shows: its title, the headings of its columns, its rows of cells, and how each column is set (numbers to the right). */
export interface TableContent {
  title: string
  headings: string[]
  rows: string[][]
  numeric: boolean[]
  /** Whether the last row is the total. */
  total: boolean
  /** The column that draws what each row counts, and what each row counts (its component or kind of object), when the table has one. */
  symbols?: { column: number; objects: TableSymbol[] }
  /** What a single-line diagram draws, in place of rows. */
  diagram?: DiagramContent
}

/**
 * A single-line diagram of the consumer unit, as words to draw: the main switch, then each RCD with
 * the lines of its label and the circuits under it, each with the lines written under its breaker;
 * the circuits under no RCD in a group of no label, last.
 */
export interface DiagramContent {
  main: string
  groups: { label: string[]; circuits: string[][] }[]
}

/** How many letters a line under a breaker holds before going to the next. */
const DIAGRAM_LINE = 14

/** Words in lines of about `width` letters, a longer word on a line of its own. */
function wrapped(text: string, width: number): string[] {
  const lines: string[] = []
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1]
    if (last !== undefined && last.length + 1 + word.length <= width) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
  }
  return lines.slice(0, 3)
}

/** What the single-line diagram of the drawing's consumer unit says (`panelOf`). */
function diagramContent(doc: Document, registry: Registry, word: (key: string) => string, decimal: string): DiagramContent {
  const panel = panelOf(doc, registry)
  const lines = (c: (typeof panel.circuits)[number]) => [c.label, `${c.rating} A`, `${String(c.cable).replace('.', decimal)} mm²`, ...wrapped(c.name ?? word(`use:${c.use}`), DIAGRAM_LINE), `${c.power} W`]
  const groups = panel.rcds.map((rcd) => ({
    label: [word('diagram:rcd').replace('{number}', String(rcd.number)), ...(rcd.name ? [rcd.name] : []), `${rcd.rating} A ${rcd.sensitivity} mA`, `${word('type')} ${rcd.type}`],
    circuits: panel.circuits.filter((c) => c.rcd === rcd.id).map(lines),
  }))
  const loose = panel.circuits.filter((c) => !c.rcd).map(lines)
  if (loose.length > 0) groups.push({ label: [], circuits: loose })
  return { main: word('diagram:main'), groups }
}

const counted = new WeakMap<Document['nodes'], { version: number; layers: Document['layers']; materials: Document['materials']; byPage: Map<string, Quantities> }>()

/** What a page holds, measured once for each state of the drawing however many tables count it. */
function measured(doc: Document, pageId: string, registry: Registry): Quantities {
  let entry = counted.get(doc.nodes)
  if (!entry || entry.version !== registry.version || entry.layers !== doc.layers || entry.materials !== doc.materials) {
    counted.set(doc.nodes, (entry = { version: registry.version, layers: doc.layers, materials: doc.materials, byPage: new Map() }))
  }
  let q = entry.byPage.get(pageId)
  if (!q) entry.byPage.set(pageId, (q = quantities(doc, pageId, registry)))
  return q
}

/**
 * The fields a table shows: those it says, or else the usual ones of what it counts; a table of
 * openings and slots of a building of one floor says no level unless asked.
 */
export function tableColumnsOf(doc: Document, node: NodeOf<'table'>): string[] {
  if (!isSchedule(node.schedule)) return []
  const fields = SCHEDULE_FIELDS[node.schedule]
  if (node.columns) return node.columns.filter((field) => fields[field])
  const source = tableSource(doc, node)
  const page = source ? pageOf(doc, source) : null
  const single = node.schedule === 'breakthroughs' && !(page?.type === 'page' && levelsOn(doc, page.id).length > 0)
  return SCHEDULE_COLUMNS[node.schedule].filter((field) => !(single && field === 'level'))
}

/** The page a table counts: the one it names, or the page (or component) it is on. */
export function tableSource(doc: Document, node: NodeOf<'table'>): string | null {
  if (node.source && isPlan(doc.nodes[node.source])) return node.source
  return rootOf(doc, node.parent)?.id ?? null
}

/** What a table shows, worked out from the page it counts. */
export function tableContent(node: NodeOf<'table'>, doc: Document, registry: Registry): TableContent {
  const system = node.system ?? settingsOf(doc).system
  // Its own words say "{unit}" where the unit goes, so that they follow the drawing's system.
  const words = (field: string) => (node.labels?.[field] !== undefined ? withUnit(node.labels[field], field, system) : tableWord(field, system, TABLE_WORDS, node.schedule))
  const title = node.title ?? ''
  if (!isSchedule(node.schedule)) return { title, headings: [], rows: [], numeric: [], total: false }
  const fields = SCHEDULE_FIELDS[node.schedule]
  const source = tableSource(doc, node)
  const columns = tableColumnsOf(doc, node)
  const metric = source ? measured(doc, source, registry) : null
  const q = metric ? quantitiesIn(metric, system) : null
  const translations = node.language ? registry.translations[node.language] : undefined
  const name = (label: string) => translations?.[label] ?? label
  if (node.schedule === 'diagram') return { title, headings: [], rows: [], numeric: [], total: false, diagram: diagramContent(doc, registry, words, node.decimal ?? settingsOf(doc).decimal ?? '.') }
  const decimal = node.decimal ?? settingsOf(doc).decimal
  const listed = !metric || !q ? [] : (ownRows(node, doc, registry, source!, system, name, words('none'), words) ?? rowsOf(node.schedule, metric, q, name, words('none'), decimal))
  const rows = (node.only ? listed.filter((row) => node.only!.includes(row.key)) : listed).slice(0, MAX_ROWS)
  if (node.schedule === 'objects' && node.by === 'room' && source && q) return byRoomContent(node, doc, registry, source, rows, columns, words, system, decimal, q)
  const cells = rows.map((row) => columns.map((field) => written(row[field] ?? null, fields[field].unit, system, decimal)))
  const total = node.totals !== false && rows.length > 0 && columns.some((field) => fields[field].total)
  if (total) {
    cells.push(
      columns.map((field, i) => {
        if (fields[field].total) {
          const values = rows.map((row) => row[field])
          return values.some((value) => typeof value !== 'number') ? '' : written(values.reduce<number>((sum, value) => sum + (value as number), 0), fields[field].unit, system, decimal)
        }
        // The word goes in the first column of words, not in one of drawings.
        return i === columns.findIndex((one) => fields[one].unit !== 'symbol') ? words('total') : ''
      }),
    )
  }
  const symbol = (node.schedule === 'objects' || node.schedule === 'controls') && q ? columns.indexOf('symbol') : -1
  return {
    title,
    headings: columns.map(words),
    rows: cells,
    numeric: columns.map((field) => fields[field].unit !== 'text' && fields[field].unit !== 'symbol'),
    total,
    ...(symbol >= 0 ? { symbols: { column: symbol, objects: symbolsOf(node.schedule, rows, doc, q!) } } : {}),
  }
}

/** Most rooms a table counted by room has a column for: the rest are counted with what is outside them. */
const MOST_ROOM_COLUMNS = 40

/**
 * A table of objects counted room by room (`by: 'room'`, the quantities an installer is handed):
 * its rows the objects as a table of objects lists them, its count split into a column for each
 * named room of the page (the spaces the walls leave, `roomAt`, named by the room in them, by name),
 * one for what stands in none when some does, and the total. An object is in the room its middle is
 * in (`footprintsFor`; a component placed, at its point), and what a component holds in the room of
 * the component.
 */
function byRoomContent(
  node: NodeOf<'table'>,
  doc: Document,
  registry: Registry,
  source: string,
  rows: Row[],
  columns: string[],
  words: (field: string) => string,
  system: 'metric' | 'imperial',
  decimal: string,
  q: Quantities,
): TableContent {
  const fields = SCHEDULE_FIELDS.objects
  const { rooms, counts } = countsByRoom(doc, source, registry)
  const outside = rows.some((row) => {
    const c = counts.get(row.key)
    return (row.count as number) - (c ? c.reduce((a, b) => a + b, 0) : 0) > 0
  })
  const before = columns.filter((field) => field !== 'count')
  const perRow = rows.map((row) => {
    const inRooms = counts.get(row.key) ?? rooms.map(() => 0)
    const total = row.count as number
    return [...inRooms, ...(outside ? [Math.max(0, total - inRooms.reduce((a, b) => a + b, 0))] : []), total]
  })
  const count = (n: number) => (n === 0 ? '' : written(n, 'count', system, decimal))
  const cells = rows.map((row, i) => [...before.map((field) => written(row[field] ?? null, fields[field].unit, system, decimal)), ...perRow[i].map(count)])
  const total = node.totals !== false && rows.length > 0
  if (total) {
    const sums = perRow[0]?.map((_, j) => perRow.reduce((sum, r) => sum + r[j], 0)) ?? []
    cells.push([...before.map((field, i) => (i === before.findIndex((one) => fields[one].unit !== 'symbol') ? words('total') : '')), ...sums.map(count)])
  }
  const symbol = before.indexOf('symbol')
  return {
    title: node.title ?? '',
    headings: [...before.map(words), ...rooms.map((r) => r.name || words('none')), ...(outside ? [words('outside')] : []), words('total')],
    rows: cells,
    numeric: [...before.map((field) => fields[field].unit !== 'text' && fields[field].unit !== 'symbol'), ...rooms.map(() => true), ...(outside ? [true] : []), true],
    total,
    ...(symbol >= 0 ? { symbols: { column: symbol, objects: symbolsOf('objects', rows, doc, q) } } : {}),
  }
}

/**
 * The named rooms of a page, by name, and how many of each row of a table of objects stand in each
 * (by the row's key), the rest left for "outside rooms".
 */
function countsByRoom(doc: Document, source: string, registry: Registry): { rooms: { id: string; name: string }[]; counts: Map<string, number[]> } {
  // A building counts the rooms of each of its levels, each found among the walls of its own floor.
  const levels = doc.nodes[source]?.type === 'page' ? levelsOn(doc, source) : []
  const plans = levels.length > 0 ? levels.map((level) => level.id) : [source]
  const named = plans
    .flatMap((plan) =>
      childrenOf(doc, plan)
        .filter((n): n is NodeOf<'room'> => n.type === 'room' && isVisible(doc, n))
        .map((room) => ({ id: room.id, name: room.name ?? '', region: roomAt(doc, plan, { x: room.x, y: room.y }) })),
    )
    .filter((r) => r.region !== null)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  // One column for each space: two room points in one space count it once.
  const rooms: typeof named = []
  for (const r of named) if (rooms.length < MOST_ROOM_COLUMNS && !rooms.some((o) => o.region === r.region)) rooms.push(r)
  const counts = new Map<string, number[]>()
  const footprint = footprintsFor(registry)
  const roomOf = (plan: string, p: Vec2): number => {
    const region = roomAt(doc, plan, p)
    return region ? rooms.findIndex((r) => r.region === region) : -1
  }
  const add = (key: string, room: number) => {
    if (room < 0) return
    let row = counts.get(key)
    if (!row) counts.set(key, (row = rooms.map(() => 0)))
    row[room]++
  }
  const visit = (plan: string, list: Node[], room: number | null, depth: number) => {
    for (const n of list) {
      if (!isVisible(doc, n)) continue
      if (n.type === 'group') {
        if (depth < MAX_NESTING) visit(plan, childrenOf(doc, n.id), room, depth + 1)
        continue
      }
      const here = room ?? roomOf(plan, middleOf(n, footprint))
      if (n.type === 'parametric' && listedAsModel(n.kind, registry)) add(`parametric:${variantKey(n, registry)}`, here)
      if (n.type !== 'instance' || n.of !== undefined) continue
      const component = doc.nodes[n.component]
      if (component?.type !== 'component') continue
      add(`component:${component.id}`, here)
      if (depth < MAX_NESTING) visit(plan, childrenOf(doc, component.id), here, depth + 1)
    }
  }
  for (const plan of plans) visit(plan, childrenOf(doc, plan), null, 1)
  return { rooms: rooms.map(({ id, name }) => ({ id, name })), counts }
}

/** How deep groups and components are opened to count what they hold. */
const MAX_NESTING = 8

/** Where an object stands, to know its room: the middle of what its numbers place, else its point. */
function middleOf(n: Node, footprint: (node: Node) => Bounds | null): Vec2 {
  const box = footprint(n)
  if (box) return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 }
  return 'x' in n && 'y' in n && typeof n.x === 'number' && typeof n.y === 'number' ? { x: n.x, y: n.y } : { x: 0, y: 0 }
}

/** How wide a text is drawn, roughly: the renderers have the fonts, not the core. */
const textWidth = (text: string, size: number, bold = false) => text.length * size * (bold ? 0.6 : 0.56)

/** How tall a row is that draws what it counts, and how wide that drawing's column is, as parts of the size of the text. */
const SYMBOL_ROW = 3
const SYMBOL_WIDTH = 4

/** The space between two blocks of a table, as a part of the size of its text. */
const BLOCK_GAP = 1.5

/**
 * The box a table fills, from its top-left corner, given what it shows: its columns, and its rows
 * in blocks side by side of at most `perBlock` each (all in one when it is not given), each block
 * with its headings, the total at the end of the last.
 */
export function tableLayout(content: TableContent, size: number, perBlock?: number) {
  const pad = size * 0.5
  if (content.diagram) {
    const titleHeight = content.title ? size * 2.2 : 0
    const drawn = diagramGeometry(content.diagram, size)
    return { pad, rowHeight: 0, widths: [] as number[], titleHeight, width: Math.max(drawn.width, textWidth(content.title, size * 1.3, true)), height: titleHeight + drawn.height, blocks: [[]] as number[][], gap: 0 }
  }
  // Rows are taller where they draw what they count, for the drawing to be read.
  const rowHeight = size * (content.symbols ? SYMBOL_ROW : 1.7)
  const widths = content.headings.map((heading, i) =>
    i === content.symbols?.column
      ? Math.max(size * SYMBOL_WIDTH, textWidth(heading, size, true) + 2 * pad)
      : Math.max(textWidth(heading, size, true), ...content.rows.map((row) => textWidth(row[i], size, content.total && row === content.rows[content.rows.length - 1]))) + 2 * pad,
  )
  const titleHeight = content.title ? size * 2.2 : 0
  const body = content.rows.length - (content.total ? 1 : 0)
  const per = perBlock !== undefined && perBlock >= 1 ? Math.floor(perBlock) : Math.max(1, body)
  const blocks: number[][] = []
  for (let start = 0; start < body; start += per) blocks.push(Array.from({ length: Math.min(per, body - start) }, (_, k) => start + k))
  if (blocks.length === 0) blocks.push([])
  if (content.total) blocks[blocks.length - 1].push(content.rows.length - 1)
  const gap = size * BLOCK_GAP
  const block = widths.reduce((sum, w) => sum + w, 0)
  const width = Math.max(blocks.length * block + (blocks.length - 1) * gap, textWidth(content.title, size * 1.3, true))
  return { pad, rowHeight, widths, titleHeight, width, height: titleHeight + rowHeight * (1 + Math.max(...blocks.map((rows) => rows.length))), blocks, gap }
}

/**
 * What a table draws: its title, a frame with a row of headings and a row per thing counted, and
 * the total. A column of symbols draws each thing counted as `symbol` draws it on its own (its
 * component, or its kind of object with the parameters it starts with), fitted in its cell, in
 * its own colours: the table is then a legend of the plan that keeps up with it.
 */
export function tablePrimitives(node: NodeOf<'table'>, doc: Document, registry: Registry, symbol?: (object: TableSymbol) => Primitive[]): Primitive[] {
  const size = node.size ?? TABLE_TEXT_SIZE
  const content = tableContent(node, doc, registry)
  const { pad, rowHeight, widths, titleHeight, blocks, gap } = tableLayout(content, size, node.rowsPerBlock)
  const out: Primitive[] = []
  const { x, y } = node
  if (content.title) out.push({ kind: 'text', x, y: y + size * 1.3, text: content.title, size: size * 1.3, bold: true })
  if (content.diagram) return [...out, ...diagramPrimitives(content.diagram, x, y + titleHeight, size)]
  if (widths.length === 0) return out
  const top = y + titleHeight
  const width = widths.reduce((sum, w) => sum + w, 0)
  const line = (x0: number, y0: number, x1: number, y1: number, weight: number): Primitive => ({ kind: 'path', points: [{ x: x0, y: y0 }, { x: x1, y: y1 }], strokeWidth: weight, over: true })
  const isTotal = (row: number) => content.total && row === content.rows.length - 1
  blocks.forEach((indices, b) => {
    const start = x + b * (width + gap)
    const bottom = top + rowHeight * (1 + indices.length)
    // On white, so that it reads over what is drawn under it.
    out.push({ kind: 'path', closed: true, fill: '#ffffff', points: [{ x: start, y: top }, { x: start + width, y: top }, { x: start + width, y: bottom }, { x: start, y: bottom }] })
    // The headings stand apart from the rows, and so does the total.
    indices.forEach((row, k) => out.push(line(start, top + rowHeight * (k + 1), start + width, top + rowHeight * (k + 1), k === 0 || isTotal(row) ? 1 : 0.5)))
    let left = start
    for (let i = 0; i < widths.length; i++) {
      if (i > 0) out.push(line(left, top, left, bottom, 0.5))
      const cell = (text: string, row: number, bold: boolean) => {
        if (!text) return
        const baseline = top + rowHeight * row + rowHeight / 2 + size * 0.35
        const right = content.numeric[i]
        out.push({ kind: 'text', x: right ? left + widths[i] - pad : left + pad, y: baseline, text, size, ...(right ? { align: 'right' as const } : {}), ...(bold ? { bold: true } : {}) })
      }
      cell(content.headings[i], 0, true)
      indices.forEach((row, k) => cell(content.rows[row][i], k + 1, isTotal(row)))
      if (symbol && i === content.symbols?.column) {
        indices.forEach((row, k) => {
          const object = content.symbols!.objects[row]
          if (object) out.push(...fitted(symbol(object), left + pad, top + rowHeight * (k + 1) + pad * 0.6, widths[i] - 2 * pad, rowHeight - 1.2 * pad))
        })
      }
      left += widths[i]
    }
  })
  return out
}

/** Primitives scaled to fit a box, from its top-left corner, and centred in it; kept in their own look, whatever the table's. */
function fitted(prims: Primitive[], x: number, y: number, width: number, height: number): Primitive[] {
  const box = prims.map(primitiveBounds).reduce<Bounds | null>(unionBounds, null)
  if (!box || width <= 0 || height <= 0) return []
  const w = box.maxX - box.minX
  const h = box.maxY - box.minY
  const scale = Math.min(w > 0 ? width / w : Infinity, h > 0 ? height / h : Infinity)
  if (!Number.isFinite(scale) || scale <= 0) return []
  const at = { x: x + width / 2 - ((box.minX + box.maxX) / 2) * scale, y: y + height / 2 - ((box.minY + box.maxY) / 2) * scale, scale }
  return prims.map((p) => ({ ...transformPrimitive(p, at), own: true }))
}

/**
 * Where the parts of a single-line diagram go, from its top-left corner, as parts of the size of its
 * text: the main switch, the bus under it, each group's RCD hanging from the bus and its circuits
 * from the RCD's own bus, each a breaker with its lines under it, in a column as wide as the
 * widest line of any.
 */
function diagramGeometry(d: DiagramContent, size: number) {
  const pad = size * 0.5
  const line = size * 1.35
  const circuitLines = d.groups.flatMap((g) => g.circuits)
  const column = Math.max(size * 5, ...circuitLines.flatMap((lines) => lines.map((text, i) => textWidth(text, size, i === 0) + 2 * pad)))
  const gap = size * 1.5
  const labelLines = Math.max(0, ...d.groups.map((g) => g.label.length))
  const widths = d.groups.map((g) => Math.max(g.circuits.length * column, column, ...g.label.map((text, i) => textWidth(text, size, i === 0) + 3 * pad)))
  const main = { width: textWidth(d.main, size, true) + 3 * pad, height: size * 2.2 }
  const bus = main.height + size * 1.4
  const rcdTop = bus + size * 1.2
  const rcdHeight = labelLines > 0 ? labelLines * line + pad : 0
  const subBus = rcdTop + rcdHeight + size * 1.2
  const contact = subBus + size * 0.9
  const end = contact + size * 2.4
  const textTop = end + size * 1.2
  const lines = Math.max(0, ...circuitLines.map((l) => l.length))
  const groupsWidth = widths.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, widths.length - 1)
  const width = Math.max(main.width, groupsWidth)
  const height = d.groups.length === 0 ? main.height : textTop + (lines - 1) * line + pad
  return { pad, line, column, gap, widths, main, bus, rcdTop, rcdHeight, subBus, contact, end, textTop, width, height }
}

/** What a single-line diagram draws, from its top-left corner (`x`, `y`), on white. */
function diagramPrimitives(d: DiagramContent, x: number, y: number, size: number): Primitive[] {
  const g = diagramGeometry(d, size)
  const out: Primitive[] = []
  const seg = (x0: number, y0: number, x1: number, y1: number, weight = 1): Primitive => ({ kind: 'path', points: [{ x: x0, y: y0 }, { x: x1, y: y1 }], strokeWidth: weight, over: true })
  const box = (x0: number, y0: number, w: number, h: number): Primitive => ({ kind: 'path', closed: true, points: [{ x: x0, y: y0 }, { x: x0 + w, y: y0 }, { x: x0 + w, y: y0 + h }, { x: x0, y: y0 + h }], strokeWidth: 1, over: true })
  const text = (t: string, cx: number, baseline: number, bold = false): Primitive => ({ kind: 'text', x: cx, y: baseline, text: t, size, align: 'center', ...(bold ? { bold: true } : {}) })
  out.push({ kind: 'path', closed: true, fill: '#ffffff', points: [{ x, y }, { x: x + g.width, y }, { x: x + g.width, y: y + g.height }, { x, y: y + g.height }] })
  // The main switch, at the head of the bus.
  const mainX = x + Math.max(0, (Math.min(g.width, g.widths[0] ?? g.width) - g.main.width) / 2)
  out.push(box(mainX, y, g.main.width, g.main.height), text(d.main, mainX + g.main.width / 2, y + g.main.height / 2 + size * 0.35, true))
  if (d.groups.length === 0) return out
  const mainMiddle = mainX + g.main.width / 2
  out.push(seg(mainMiddle, y + g.main.height, mainMiddle, y + g.bus))
  let left = x
  const middles: number[] = []
  d.groups.forEach((group, i) => {
    const width = g.widths[i]
    const middle = left + width / 2
    middles.push(middle)
    const first = left + (width - group.circuits.length * g.column) / 2 + g.column / 2
    const last = first + (group.circuits.length - 1) * g.column
    if (group.label.length > 0) {
      // The RCD, hanging from the bus, its circuits from its own bus under it.
      const boxWidth = Math.min(width - g.pad, Math.max(...group.label.map((t, k) => textWidth(t, size, k === 0))) + 2 * g.pad)
      out.push(seg(middle, y + g.bus, middle, y + g.rcdTop), box(middle - boxWidth / 2, y + g.rcdTop, boxWidth, g.rcdHeight))
      group.label.forEach((t, k) => out.push(text(t, middle, y + g.rcdTop + g.pad / 2 + g.line * k + size, k === 0)))
      out.push(seg(middle, y + g.rcdTop + g.rcdHeight, middle, y + g.subBus))
    } else out.push(seg(middle, y + g.bus, middle, y + g.subBus))
    if (group.circuits.length > 0) out.push(seg(Math.min(first, middle), y + g.subBus, Math.max(last, middle), y + g.subBus, 1.5))
    group.circuits.forEach((lines, k) => {
      const cx = first + k * g.column
      const contact = y + g.contact
      const blade = contact + size * 1.4
      const arm = size * 0.3
      // A breaker: a cross on its fixed contact, its blade open, then the line to what it feeds.
      out.push(seg(cx, y + g.subBus, cx, contact), seg(cx - arm, contact - arm, cx + arm, contact + arm), seg(cx - arm, contact + arm, cx + arm, contact - arm))
      out.push(seg(cx, blade, cx - size * 0.75, contact + size * 0.15), seg(cx, blade, cx, y + g.end))
      out.push({ kind: 'path', closed: true, fill: '#000000', points: [{ x: cx - size * 0.25, y: y + g.end - size * 0.4 }, { x: cx + size * 0.25, y: y + g.end - size * 0.4 }, { x: cx, y: y + g.end }], strokeWidth: 0.5, over: true })
      lines.forEach((t, n) => out.push(text(t, cx, y + g.textTop + n * g.line, n === 0)))
    })
    left += width + g.gap
  })
  // The bus the RCDs hang from, from the main switch across them all.
  out.push(seg(Math.min(mainMiddle, middles[0]), y + g.bus, Math.max(mainMiddle, middles[middles.length - 1]), y + g.bus, 1.5))
  return out
}
