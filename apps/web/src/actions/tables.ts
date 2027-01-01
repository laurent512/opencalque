import { SCHEDULE_COLUMNS, SCHEDULE_FIELDS, TABLE_WORDS, tableColumnsOf, type Document, type NodeOf, type Schedule } from '@opencalque/core'
import { language, msg, t } from '../i18n'
import { registry } from '../extensions'
import { useStore } from '../store'

/*
 * Tables of quantities, as the editor makes them: in the words of the language in use, their numbers
 * written as the drawing writes them (its settings). Once made, a table
 * keeps those words, as the names of layers do, so that the drawing reads the same wherever it is
 * opened.
 */

/** What each kind of table is called, as its title and in the object library. */
export const SCHEDULE_NAMES: Record<Schedule, string> = {
  objects: msg('Objects placed'),
  floors: msg('Floor areas by material'),
  rooms: msg('Rooms'),
  walls: msg('Walls by material'),
  openings: msg('Doors and windows'),
  breakthroughs: msg('Openings'),
  areas: msg('Areas added and taken away'),
  controls: msg('What controls what'),
  circuits: msg('Circuits and power balance'),
  diagram: msg('Single-line diagram'),
}

/** What each kind of table counts, said under its name in the object library. */
export const SCHEDULE_ABOUT: Record<Schedule, string> = {
  objects: msg('How many of each component and object'),
  floors: msg('The floor area of each material'),
  rooms: msg('Each room and its floor area'),
  walls: msg('Length, faces and volume of the walls of each material and thickness'),
  openings: msg('Doors and windows by kind and size'),
  breakthroughs: msg('Each opening through a wall, a ceiling or a floor, and each slot, by number'),
  areas: msg('The shapes and rooms you mark in Properties as added or taken away, with their total'),
  controls: msg('Each switch, with the lights and sockets it controls'),
  circuits: msg('Each circuit of the consumer unit: breaker, cable, points, power, and what NF C 15-100 finds wrong'),
  diagram: msg('The consumer unit drawn: its RCDs and the breakers of the circuits under each'),
}

/** The words of a table, as the core says them in English, to be translated. Kept apart so that each one is found by the translation test. */
const WORDS: Record<keyof typeof TABLE_WORDS, string> = {
  symbol: msg('Symbol'),
  name: msg('Name'),
  count: msg('Count'),
  material: msg('Material'),
  rooms: msg('Rooms'),
  area: msg('Area ({unit})'),
  perimeter: msg('Perimeter ({unit})'),
  thickness: msg('Thickness ({unit})'),
  length: msg('Length ({unit})'),
  volume: msg('Volume ({unit})'),
  kind: msg('Kind'),
  mark: msg('Mark'),
  width: msg('Width ({unit})'),
  height: msg('Height ({unit})'),
  'walls.area': msg('Face area ({unit})'),
  'breakthroughs.mark': msg('No.'),
  type: msg('Type'),
  'breakthroughs.height': msg('Length or height ({unit})'),
  depth: msg('Depth ({unit})'),
  underside: msg('Underside ({unit})'),
  level: msg('Level'),
  calculation: msg('Calculation'),
  controls: msg('Controls'),
  circuit: msg('Circuit'),
  use: msg('Use'),
  rcd: msg('Protected by'),
  rating: msg('Breaker (A)'),
  cable: msg('Cable (mm²)'),
  points: msg('Points'),
  power: msg('Power (W)'),
  remarks: msg('Remarks'),
  'use:lighting': msg('Lighting'),
  'use:sockets': msg('Sockets'),
  'use:kitchen': msg('Kitchen sockets'),
  'use:cooking': msg('Cooking'),
  'use:oven': msg('Oven'),
  'use:dishwasher': msg('Dishwasher'),
  'use:washer': msg('Washing machine'),
  'use:dryer': msg('Tumble dryer'),
  'use:freezer': msg('Freezer'),
  'use:waterheater': msg('Water heater'),
  'use:heating': msg('Heating'),
  'use:shutters': msg('Roller shutters'),
  'use:ventilation': msg('Ventilation'),
  'use:ev': msg('Car charging'),
  'use:other': msg('Other'),
  'problem:points': msg('More than {max} points'),
  'problem:cable': msg('Breaker too large for {cable} mm²'),
  'problem:dedicated': msg('One appliance only'),
  'problem:appliance': msg('An appliance needs a circuit of its own'),
  'problem:light': msg('A light on a socket circuit'),
  'problem:socket': msg('A socket on a lighting circuit'),
  'problem:power': msg('More than {max} W'),
  'problem:noRcd': msg('Not under an RCD'),
  'problem:rcdType': msg('Needs a type {type} RCD'),
  'problem:circuits': msg('More than {max} circuits'),
  'diagram:main': msg('Main switch'),
  'diagram:rcd': msg('RCD {number}'),
  total: msg('Total'),
  none: '—',
  outside: msg('Outside rooms'),
}

/**
 * The words of a table of `schedule` in the language in use, by field, saying "{unit}" where the
 * unit goes: the table fills it in with the drawing's (`withUnit`), so they follow its settings.
 */
export function tableLabels(schedule?: Schedule): Record<string, string> {
  const translated = allTableLabels()
  // The words of the circuits (their uses, problems, the parts of the diagram) only in a table of them.
  const own = (field: string) => !field.includes(':') || schedule === 'circuits' || schedule === 'diagram'
  return Object.fromEntries(Object.keys(WORDS).filter((field) => !field.includes('.') && own(field)).map((field) => [field, (schedule ? translated[`${schedule}.${field}`] : undefined) ?? translated[field]]))
}

/**
 * Every word of a table in the language in use, those a schedule has of its own under
 * "<schedule>.<field>": for tables of several kinds made at once (a trade's sheet). What a word
 * fills in itself ({max}, {number}) stays to be filled in by the table.
 */
export function allTableLabels(): Record<string, string> {
  const kept = { unit: '{unit}', max: '{max}', cable: '{cable}', type: '{type}', number: '{number}' }
  return Object.fromEntries(Object.entries(WORDS).map(([field, word]) => [field, word === '—' ? word : t(word, kept)]))
}

/** A new table of one kind, to be placed: titled and worded as the user reads, its numbers written as the drawing writes them. */
export function newTable(schedule: Schedule): Omit<NodeOf<'table'>, 'id' | 'parent' | 'order' | 'x' | 'y'> {
  // As large on paper as a room's name, at the scale papers are drawn at.
  const size = Math.round(2 * useStore.getState().paperScale)
  // A table of the objects placed draws each beside its name: a legend of the plan that keeps up with it.
  // One of the doors and windows lists their marks first, once some have one.
  const marked = schedule === 'openings' && Object.values(useStore.getState().doc.nodes).some((node) => node.type === 'parametric' && !!registry.parametric.get(node.kind)?.opening && node.name?.trim())
  const columns = schedule === 'objects' ? { columns: ['symbol', 'name', 'count'] } : marked ? { columns: ['mark', ...SCHEDULE_COLUMNS.openings] } : {}
  return { type: 'table', schedule, title: t(SCHEDULE_NAMES[schedule]), labels: tableLabels(schedule), language: language(), size, ...columns }
}

/** The fields a table of a kind can show, in the order offered. */
export const scheduleFields = (schedule: string): string[] => Object.keys(SCHEDULE_FIELDS[schedule as Schedule] ?? {})

/** The fields a table shows. */
export const tableColumns = (doc: Document, node: NodeOf<'table'>): string[] => tableColumnsOf(doc, node)
