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
  total: msg('Total'),
  none: '—',
  outside: msg('Outside rooms'),
}

/**
 * The words of a table of `schedule` in the language in use, by field, saying "{unit}" where the
 * unit goes: the table fills it in with the drawing's (`withUnit`), so they follow its settings.
 */
export function tableLabels(schedule?: Schedule): Record<string, string> {
  const translated = Object.fromEntries(Object.entries(WORDS).map(([field, word]) => [field, word === '—' ? word : t(word, { unit: '{unit}' })]))
  return Object.fromEntries(Object.keys(WORDS).filter((field) => !field.includes('.')).map((field) => [field, (schedule ? translated[`${schedule}.${field}`] : undefined) ?? translated[field]]))
}

/** Every word of a table in the language in use, those a schedule has of its own under "<schedule>.<field>": for tables of several kinds made at once (a trade's sheet). */
export function allTableLabels(): Record<string, string> {
  return Object.fromEntries(Object.entries(WORDS).map(([field, word]) => [field, word === '—' ? word : t(word, { unit: '{unit}' })]))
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
