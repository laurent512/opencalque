import { describe, expect, it } from 'vitest'
import { createDocument, type Op } from '@opencalque/core'
import { apply, isDirty, loadDocument, undo, useStore } from './store'
import { dropParkedTab, dropShownTab, openInTab, stepTab, switchTab, useTabs } from './tabs'

/* The drawings open in the window, a tab each (#132). */

const line = (id: string): Op => ({ op: 'add_node', node: { type: 'line', id, parent: 'page_1', layer: 'layer_1', a: { x: 0, y: 0 }, b: { x: 1000, y: 0 } } } as Op)
const nodes = () => Object.keys(useStore.getState().doc.nodes).sort()

describe('tabs', () => {
  it('keeps each drawing aside with its history and where it was, and takes an untouched one’s place', () => {
    loadDocument(createDocument('First'), null)
    const first = useTabs.getState().active
    // Nothing done to it: a drawing opened takes its tab.
    openInTab(createDocument('First'), null)
    expect(useTabs.getState().order).toEqual([first])

    apply([line('a')])
    useStore.setState({ view: { x: 1, y: 2, zoom: 3 } })
    openInTab(createDocument('Second'), null)
    const { order } = useTabs.getState()
    expect(order).toHaveLength(2)
    expect(useStore.getState().doc.name).toBe('Second')
    expect(useStore.getState().past).toHaveLength(0)
    apply([line('b')])

    switchTab(first)
    expect(useStore.getState().doc.name).toBe('First')
    expect(nodes()).toContain('a')
    expect(useStore.getState().view).toEqual({ x: 1, y: 2, zoom: 3 })
    expect(isDirty()).toBe(true)
    undo()
    expect(nodes()).not.toContain('a')

    stepTab(1)
    expect(useStore.getState().doc.name).toBe('Second')
    expect(nodes()).toContain('b')
    // Round from the last to the first.
    stepTab(1)
    expect(useStore.getState().doc.name).toBe('First')
    expect(useStore.getState().future).toHaveLength(1)

    // Closing the one shown shows its neighbour; the last tab of all starts a new drawing.
    dropShownTab(() => createDocument('Blank'))
    expect(useTabs.getState().order).toEqual([order[1]])
    expect(useStore.getState().doc.name).toBe('Second')
    dropShownTab(() => createDocument('Blank'))
    expect(useTabs.getState().order).toEqual([order[1]])
    expect(useStore.getState().doc.name).toBe('Blank')
  })

  it('gives a new drawing a tab of its own when asked, even beside an untouched one', () => {
    loadDocument(createDocument('Empty'), null)
    const before = useTabs.getState().order.length
    openInTab(createDocument('New'), null, true)
    expect(useTabs.getState().order).toHaveLength(before + 1)
    dropShownTab(() => createDocument('Blank'))
    expect(useStore.getState().doc.name).toBe('Empty')
  })

  it('closes a tab not shown without showing it', () => {
    loadDocument(createDocument('Shown'), null)
    apply([line('a')])
    openInTab(createDocument('Other'), null)
    const [hidden, shown] = useTabs.getState().order.slice(-2)
    switchTab(hidden)
    dropParkedTab(shown)
    expect(useTabs.getState().order).not.toContain(shown)
    expect(useStore.getState().doc.name).toBe('Shown')
  })
})
