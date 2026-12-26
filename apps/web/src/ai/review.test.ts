import { beforeEach, describe, expect, it } from 'vitest'
import { applyOps, createDocument, type Op } from '@opencalque/core'
import { apply, loadDocument, redo, undo, useStore } from '../store'
import { changeBetween, type Proposal } from './proposals'
import { addProposal, approve, collapseTurn, setProposal, setProposals, turnMark, undoTogether, useReview } from './review'

/*
 * What a turn applies, in full access (the owner's choice, as an assistant of code works): one step
 * of the undo history at its end, undone together from under it or from a message on, Ctrl+Z
 * putting it back; each card following.
 */

const wallAt = (id: string, y: number): Op => ({ op: 'add_node', node: { id, type: 'wall', parent: 'page_1', a: { x: 0, y }, b: { x: 4000, y }, thickness: 200 } })

/** A card of what `ops` do to the drawing as it is, applied as it comes. */
function card(id: string, ops: Op[], made: number): Proposal {
  const { doc } = useStore.getState()
  const proposal: Proposal = { id, title: id, status: 'proposed', page: 'page_1', problems: [], made, ops, ...changeBetween(doc, applyOps(doc, ops)) }
  addProposal(proposal)
  expect(approve(id)).toBe(true)
  setProposal(id, { auto: 'now' })
  return proposal
}

const status = (id: string) => useReview.getState().proposals[id]?.status
const walls = () => Object.keys(useStore.getState().doc.nodes).filter((id) => id.startsWith('w'))

beforeEach(() => {
  loadDocument(applyOps(createDocument(), [wallAt('w1', 0)]), null)
  setProposals({})
})

describe('what a turn of the Assistant applies', () => {
  it('is one step of the undo history: Ctrl+Z undoes the whole request, Ctrl+Y puts it back', () => {
    const mark = turnMark()
    card('kitchen', [wallAt('w2', 3000)], 1)
    card('sockets', [wallAt('w3', 6000)], 2)
    collapseTurn(mark)
    expect(useStore.getState().past).toHaveLength(1)
    // Ctrl+Z undoes the whole request, and the cards say so; Ctrl+Y puts it back.
    undo()
    expect(walls()).toEqual(['w1'])
    expect([status('kitchen'), status('sockets')]).toEqual(['undone', 'undone'])
    redo()
    expect(walls().sort()).toEqual(['w1', 'w2', 'w3'])
    expect([status('kitchen'), status('sockets')]).toEqual(['applied', 'applied'])
  })

  it('is undone together, in one step that Ctrl+Z takes back', () => {
    const mark = turnMark()
    card('kitchen', [wallAt('w2', 3000)], 1)
    card('sockets', [wallAt('w3', 6000)], 2)
    collapseTurn(mark)
    expect(undoTogether(['kitchen', 'sockets'])).toBe(true)
    expect(walls()).toEqual(['w1'])
    expect([status('kitchen'), status('sockets')]).toEqual(['undone', 'undone'])
    undo()
    expect(walls().sort()).toEqual(['w1', 'w2', 'w3'])
    expect([status('kitchen'), status('sockets')]).toEqual(['applied', 'applied'])
  })

  it('stays a step of its own when the person changed the drawing meanwhile, and is not undone over what was changed since', () => {
    const mark = turnMark()
    card('kitchen', [wallAt('w2', 3000)], 1)
    apply([{ op: 'update_node', id: 'w1', patch: { thickness: 300 } }])
    card('sockets', [wallAt('w3', 6000)], 2)
    collapseTurn(mark)
    expect(useStore.getState().past).toHaveLength(3)
    // A later request changed what it made: putting it back would undo that too.
    apply([{ op: 'update_node', id: 'w2', patch: { thickness: 50 } }])
    expect(undoTogether(['kitchen'])).toBe(false)
    expect(status('kitchen')).toBe('applied')
    // A card whose changes nothing touched since still goes.
    expect(undoTogether(['sockets'])).toBe(true)
    expect(walls().sort()).toEqual(['w1', 'w2'])
  })
})
