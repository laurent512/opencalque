import { describe, expect, it } from 'vitest'
import { applyEdit, applyOps, childrenOf, createDocument, Registry, type Document, type Op } from '@opencalque/core'
import { architecture } from '@opencalque/ext-architecture'
import { runRequest, type AgentHost } from './agent'
import { draftHost, withIds } from './draft'
import { changeBetween, clearOriginOps, mergeChanges, nodesOf, originOps, proposalOf, slimmed, stillFits, titleFrom, undoOps } from './proposals'
import type { ChatSession, TurnInput, TurnOutput } from './types'

const registry = new Registry().use(architecture)
const edit = (doc: Document, ops: Op[]) => applyEdit(doc, ops, registry)

const wallAt = (id: string, y: number): Op => ({ op: 'add_node', node: { id, type: 'wall', parent: 'page_1', a: { x: 0, y }, b: { x: 4000, y }, thickness: 200 } })

/** A drawing of two walls, w1 and w2, as the person has it. */
const start = () => applyOps(createDocument(), [wallAt('w1', 0), wallAt('w2', 3000)])

function editor(initial: Document) {
  let doc = initial
  const host: AgentHost = {
    registry,
    state: () => ({ doc, scope: 'page_1', selection: [], activeLayer: 'layer_1' }),
    apply: (ops) => {
      doc = applyOps(doc, ops)
    },
  }
  return { host, doc: () => doc, set: (next: Document) => (doc = next) }
}

function scripted(steps: TurnOutput[]) {
  const received: TurnInput[] = []
  const session: ChatSession = {
    send: async (input, out) => {
      received.push(input)
      out.text('ok')
      return steps[received.length - 1] ?? { calls: [], stop: 'done' }
    },
    snapshot: () => null,
  }
  return { session, received }
}
const call = (name: string, input: unknown): TurnOutput => ({ calls: [{ id: `c${name}`, name, input }], stop: 'tools' })
const quiet = { onText: () => {}, onActivity: () => {} }

describe('the draft', () => {
  it('takes what the assistant changes without touching the drawing, and shows it its own changes', async () => {
    const { host, doc } = editor(start())
    const drafting = draftHost(host, edit)
    const { session, received } = scripted([call('apply_operations', { operations: [wallAt('w3', 6000)] }), call('read_document', { ids: ['w3'] })])
    await runRequest(session, drafting.host, 'add a wall', quiet, new AbortController().signal)
    expect(doc().nodes.w3).toBeUndefined()
    expect(drafting.draft().doc.nodes.w3?.type).toBe('wall')
    // What it reads is its draft.
    const read = (received[2] as { results: { content: string }[] }).results[0].content
    expect(read).toContain('"w3"')
  })

  it('gives each new thing an id, so that approving makes the same things, and drops any origin it writes', () => {
    const ops = withIds([
      { op: 'add_node', node: { type: 'wall', parent: 'page_1', a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, thickness: 100, origin: { added: { by: 'me', at: 'now' } } } },
      { op: 'add_layer', layer: { name: 'Furniture' } },
      { op: 'update_node', id: 'w1', patch: { thickness: 300, origin: { added: { by: 'me', at: 'now' } } } },
    ] as Op[])
    const node = (ops[0] as { node: Record<string, unknown> }).node
    expect(typeof node.id).toBe('string')
    expect(node.origin).toBeUndefined()
    expect(typeof (ops[1] as { layer: { id?: string } }).layer.id).toBe('string')
    expect((ops[2] as { patch: Record<string, unknown> }).patch).toEqual({ thickness: 300 })
  })

  it('carries on a draft made before', () => {
    const { host } = editor(start())
    const first = draftHost(host, edit)
    first.host.apply([wallAt('w3', 6000)])
    const again = draftHost(host, edit, first.draft())
    again.host.apply([{ op: 'update_node', id: 'w3', patch: { thickness: 300 } }])
    expect(again.draft().ops).toHaveLength(2)
    expect(again.draft().doc.nodes.w3).toMatchObject({ thickness: 300 })
  })
})

/** A proposal of what `ops` do to the drawing of two walls. */
function proposalFor(ops: Op[], base = start()) {
  const { host } = editor(base)
  const drafting = draftHost(host, edit)
  drafting.host.apply(ops)
  return proposalOf(drafting.draft(), { id: 'p1', title: 'A wall', page: 'page_1', registry, made: 1 })!
}

describe('a proposal', () => {
  it('counts what it adds, changes and removes from the drawing itself', () => {
    const proposal = proposalFor([wallAt('w3', 6000), { op: 'update_node', id: 'w1', patch: { thickness: 300 } }, { op: 'remove_node', id: 'w2' }])
    const { added, changed, removed } = nodesOf(proposal)
    expect(added.map((n) => n.id)).toEqual(['w3'])
    expect(changed.map((c) => c.after.id)).toEqual(['w1'])
    expect(removed.map((n) => n.id)).toEqual(['w2'])
    expect(proposal.page).toBe('page_1')
  })

  it('is none when nothing changed', () => {
    const { host } = editor(start())
    expect(proposalOf(draftHost(host, edit).draft(), { id: 'p', title: '', page: 'page_1', registry, made: 1 })).toBeNull()
  })

  it('goes out of date when what it changes is changed, and not when anything else is', () => {
    const proposal = proposalFor([{ op: 'update_node', id: 'w1', patch: { thickness: 300 } }])
    const elsewhere = applyOps(start(), [wallAt('w9', 9000)])
    expect(stillFits(proposal, elsewhere)).toBe(true)
    const moved = applyOps(start(), [{ op: 'update_node', id: 'w1', patch: { thickness: 250 } }])
    expect(stillFits(proposal, moved)).toBe(false)
    // The same values again, made anew: it fits again.
    expect(stillFits(proposal, applyOps(moved, [{ op: 'update_node', id: 'w1', patch: { thickness: 200 } }]))).toBe(true)
  })

  it('writes who proposed what on what it added and changed, kept as the node changes', () => {
    const base = start()
    const proposal = proposalFor([wallAt('w3', 6000), { op: 'update_node', id: 'w1', patch: { thickness: 300 } }], base)
    const after = applyOps(base, proposal.ops!)
    const mark = { by: 'assistant', at: '2026-12-23T14:02:00.000Z', title: 'A wall' }
    const marked = applyOps(after, originOps(changeBetween(base, after), mark))
    expect(marked.nodes.w3.origin).toEqual({ added: mark })
    expect(marked.nodes.w1.origin).toEqual({ changed: mark })
    expect(marked.nodes.w2.origin).toBeUndefined()
    // Cleared at once, for a file handed over without it.
    const cleared = applyOps(marked, clearOriginOps(marked))
    expect(Object.values(cleared.nodes).some((n) => n.origin)).toBe(false)
  })

  it('is taken back out by a step of its own while what it made is as it made it', () => {
    const base = start()
    const proposal = proposalFor([wallAt('w3', 6000), { op: 'update_node', id: 'w1', patch: { thickness: 300 } }, { op: 'remove_node', id: 'w2' }], base)
    const after = applyOps(base, proposal.ops!)
    const change = changeBetween(base, after)
    const back = applyOps(after, undoOps(change, after)!)
    expect(Object.keys(back.nodes).sort()).toEqual(Object.keys(base.nodes).sort())
    expect(back.nodes.w1).toEqual(base.nodes.w1)
    expect(back.nodes.w2).toEqual(base.nodes.w2)
    // Changed again since: putting it back would undo that too.
    expect(undoOps(change, applyOps(after, [{ op: 'update_node', id: 'w3', patch: { thickness: 50 } }]))).toBeNull()
  })

  it('takes the changes of a turn back out in one step, as one change', () => {
    const base = start()
    const first = applyOps(base, [wallAt('w3', 6000), { op: 'update_node', id: 'w1', patch: { thickness: 300 } }])
    const second = applyOps(first, [{ op: 'update_node', id: 'w3', patch: { thickness: 50 } }, { op: 'update_node', id: 'w1', patch: { thickness: 200 } }, wallAt('w4', 8000), { op: 'remove_node', id: 'w4' }])
    const merged = mergeChanges([changeBetween(base, first), changeBetween(first, second)])
    // w1 went back as it was, w4 came and went: neither is in it; w3 is added as the last left it.
    expect(Object.keys(merged.after.nodes ?? {})).toEqual(['w3'])
    expect(merged.before.nodes?.w3).toBeNull()
    const back = applyOps(second, undoOps(merged, second)!)
    expect(Object.keys(back.nodes).sort()).toEqual(Object.keys(base.nodes).sort())
  })

  it('keeps only what its card says once decided, to save room', () => {
    const proposal = { ...proposalFor([wallAt('w3', 6000)]), status: 'declined' as const }
    const slim = slimmed(proposal)
    expect(slim.ops).toBeUndefined()
    expect(nodesOf(slim).added.map((n) => [n.id, n.type])).toEqual([['w3', 'wall']])
    expect(JSON.stringify(slim).length).toBeLessThan(JSON.stringify(proposal).length)
  })

  it('takes its title from the first sentence of the reply, without its Markdown', () => {
    expect(titleFrom('I drew **a room** of 4 × 3 m. It has four walls.', 'x')).toBe('I drew a room of 4 × 3 m.')
    expect(titleFrom('', 'Changes')).toBe('Changes')
    expect(titleFrom('a'.repeat(200), 'x')).toHaveLength(90)
  })

  it('the walls of a proposal are added in the draft as the editor adds them', () => {
    const proposal = proposalFor([wallAt('w3', 6000)])
    expect(childrenOf(applyOps(start(), proposal.ops!), 'page_1').map((n) => n.id)).toContain('w3')
  })
})
