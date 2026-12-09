import { describe, expect, it } from 'vitest'
import { applyOps, createDocument, layersOf, type Document, type Op } from '@opencalque/core'
import { apply, cancel, commit, loadDocument, preview, undo, useStore } from './store'
import { useWindows } from './windows'

/*
 * Something drawn on the layer new objects go on while it is hidden would not be seen, nor its
 * preview (#95): the layer is shown again, in the same step.
 */

const line = (id: string, layer: string): Op => ({ op: 'add_node', node: { type: 'line', id, parent: 'page_1', layer, a: { x: 0, y: 0 }, b: { x: 1000, y: 0 } } } as Op)

/** A drawing of two layers, the first hidden and the one new objects go on. */
function hidden(): { doc: Document; first: string; second: string } {
  const start = applyOps(createDocument('Plan'), [{ op: 'add_layer', layer: { name: 'Second' } }])
  const [first, second] = layersOf(start).map((layer) => layer.id)
  const doc = applyOps(start, [{ op: 'update_layer', id: first, patch: { visible: false } }])
  loadDocument(doc, null)
  useStore.setState({ activeLayer: first })
  useWindows.setState({ toast: null })
  return { doc, first, second }
}

const visible = (id: string) => useStore.getState().doc.layers[id].visible !== false

describe('drawing on a hidden layer', () => {
  it('shows it again from the preview on, in the same step as what is drawn, and says so once kept', () => {
    const { first } = hidden()
    preview([line('a', first)])
    expect(visible(first)).toBe(true)
    expect(useWindows.getState().toast).toBeNull()
    commit()
    expect(visible(first)).toBe(true)
    expect(useWindows.getState().toast).toContain('was hidden')
    undo()
    expect(visible(first)).toBe(false)
    expect(useStore.getState().doc.nodes.a).toBeUndefined()
  })

  it('leaves it hidden when the drawing is given up', () => {
    const { first } = hidden()
    preview([line('a', first)])
    cancel()
    expect(visible(first)).toBe(false)
  })

  it('leaves alone a hidden layer that is not the one new objects go on, and edits that add nothing to it', () => {
    const { first, second } = hidden()
    useStore.setState({ activeLayer: second })
    apply([line('a', first)])
    expect(visible(first)).toBe(false)
    useStore.setState({ activeLayer: first })
    apply([{ op: 'update_node', id: 'a', patch: { b: { x: 2000, y: 0 } } }])
    expect(visible(first)).toBe(false)
    expect(useWindows.getState().toast).toBeNull()
  })
})
