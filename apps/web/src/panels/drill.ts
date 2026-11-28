import { create } from 'zustand'
import { showPanel } from '../dock'

/*
 * Which material the Materials panel shows the settings of in place of its list. A click on a row opens it there, the arrow at the top goes back to the
 * list. What is opened is no part of the drawing, so it lives apart from the editor's store.
 */

interface Drill {
  /** A material of the drawing shown in the Materials panel. */
  material: string | null
  /** Whether the list of materials is searched, and for what: kept while a material is shown and the list comes back. */
  materialSearching: boolean
  materialSearch: string
  /** The families of materials folded in the list. */
  folded: string[]
}

export const useDrill = create<Drill>(() => ({ material: null, materialSearching: false, materialSearch: '', folded: [] }))

export { searchable } from '../search'

/** Shows a material's settings in the Materials panel, opening the panel. */
export function openMaterial(id: string): void {
  useDrill.setState({ material: id })
  showPanel('materials')
}
