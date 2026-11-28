import { create } from 'zustand'
import { FAMILY_STARTS, newId, patternOps, type PatFilePattern, type PatternFamily } from '@opencalque/core'
import { showPanel } from '../dock'
import { t } from '../i18n'
import { apply, useStore } from '../store'

/*
 * Which pattern the Patterns panel, and which material the Materials panel, show the settings of
 * in place of their list. A click on a row opens it there, the arrow at the top goes back to the
 * list. What is opened is no part of the drawing, so it lives apart from the editor's store.
 */

/** A .pat file read for a pattern: its patterns, the one taken, and the unit its numbers are in. */
export interface PatFile {
  patterns: PatFilePattern[]
  picked: number
  unit: 'mm' | 'inch'
}

interface Drill {
  /** A pattern of the drawing, or the name of one that ships, shown in the Patterns panel. */
  pattern: string | null
  /** The .pat file the pattern shown was taken from, while it is shown: another of its patterns may be taken instead. */
  file: PatFile | null
  /** A material of the drawing shown in the Materials panel. */
  material: string | null
  /** Whether the list of patterns is searched, and for what: kept while a pattern is shown and the list comes back. */
  patternSearching: boolean
  patternSearch: string
  /** The same for the list of materials. */
  materialSearching: boolean
  materialSearch: string
}

export const useDrill = create<Drill>(() => ({ pattern: null, file: null, material: null, patternSearching: false, patternSearch: '', materialSearching: false, materialSearch: '' }))

/** A name as it is searched: in lower case and without its accents, so that "beton" finds "Béton". */
export const searchable = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/** Shows a pattern's settings in the Patterns panel, opening the panel. */
export function openPattern(id: string, file: PatFile | null = null): void {
  useDrill.setState({ pattern: id, file })
  showPanel('patterns')
}

/** Shows a material's settings in the Materials panel, opening the panel. */
export function openMaterial(id: string): void {
  useDrill.setState({ material: id })
  showPanel('materials')
}

/** Adds a pattern to the drawing, of a family (bricks when not said), and returns its id. */
export function addPattern(family: PatternFamily = FAMILY_STARTS.bond, name?: string): string {
  const doc = useStore.getState().doc
  const id = newId('pattern')
  apply(patternOps(doc, name ?? t('Pattern {n}', { n: Object.keys(doc.patterns ?? {}).length + 1 }), family, id))
  return id
}
