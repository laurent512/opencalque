import { describe, expect, it } from 'vitest'
import { applyEdit, applyOps, createDocument, Registry, type Document, type Op } from '@opencalque/core'
import { architecture } from '@opencalque/ext-architecture'
import type { AgentHost } from './agent'
import type { Draft } from './draft'
import { briefOf, countryOf, ownersOf, scopeRefusal, tradeBrief, type SpeakerId } from './experts'
import { runTeam, type Need, type PlanNote, type TeamEvents, type TeamSetup, type TeamState } from './team'
import type { ChatSession, TurnInput, TurnOutput } from './types'

const registry = new Registry().use(architecture)
const edit = (doc: Document, ops: Op[]) => applyEdit(doc, ops, registry)

const unitAt = (id: string, kind: string, x: number): Op => ({ op: 'add_node', node: { id, type: 'parametric', kind, parent: 'page_1', layer: 'layer_1', x, y: 0, props: {} } })
const wall: Op = { op: 'add_node', node: { id: 'w1', type: 'wall', parent: 'page_1', layer: 'layer_1', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 200 } }

function scripted(steps: TurnOutput[], reply = 'ok') {
  const received: TurnInput[] = []
  const session: ChatSession = {
    send: async (input, out) => {
      received.push(input)
      const step = steps[received.length - 1] ?? { calls: [], stop: 'done' }
      if (step.stop === 'done') out.text(reply)
      return step
    },
    snapshot: () => null,
  }
  return { session, received }
}
const call = (name: string, input: unknown, id = name): TurnOutput => ({ calls: [{ id, name, input }], stop: 'tools' })

function team(sessions: Partial<Record<SpeakerId, ChatSession>>, experts = true) {
  const doc = applyOps(createDocument(), [wall])
  const editor: AgentHost = { registry, state: () => ({ doc, scope: 'page_1', selection: [], activeLayer: 'layer_1' }), apply: () => {} }
  const made: { speaker: SpeakerId; slice: Draft; title?: string; within?: string; reply: string; after?: string[] }[] = []
  let n = 0
  const setup: TeamSetup = {
    editor,
    edit,
    experts,
    session: async (speaker) => sessions[speaker] ?? scripted([]).session,
    opening: () => '',
    start: () => undefined,
    layer: (speaker) => (speaker === 'kitchen' ? 'Kitchen' : speaker === 'heating' ? 'Heating' : undefined),
    propose: (speaker, slice, meta, within) => {
      made.push({ speaker, slice, title: meta.title, within, reply: meta.reply, after: meta.after })
      return { id: `p${made.length}`, title: meta.title ?? meta.reply, status: 'proposed' }
    },
    carried: () => undefined,
    newId: (kind) => `${kind}${++n}`,
    pin: (_doc, _room, at) => at ?? null,
    page: 'page_1',
  }
  const said: { speaker: SpeakerId; within?: string; text: string }[] = []
  const needs: Need[] = []
  const notes: PlanNote[] = []
  const errors: string[] = []
  const consults: string[] = []
  const events: TeamEvents = {
    text: (speaker, within, text) => said.push({ speaker, within, text }),
    thinking: () => {},
    activity: (_s, _w, kind, text) => kind === 'error' && errors.push(text),
    consultStart: (c) => consults.push(c.expert),
    consultEnd: () => {},
    need: (need) => needs.push(need),
    needsDone: () => {},
    report: () => {},
    plan: () => {},
    note: (note) => notes.push(note),
    programme: () => {},
  }
  const state: TeamState = { needs: {} }
  return { setup, events, state, made, said, needs, notes, errors, consults, doc }
}

describe('the experts', () => {
  it('each may change only its trade: a kitchen unit is the kitchen designer’s, a wall the Assistant’s and the architect’s', () => {
    const doc = applyOps(createDocument(), [wall, unitAt('r1', 'arch.radiator', 1000)])
    expect(ownersOf(doc.nodes.w1)).toEqual(['assistant', 'architect'])
    expect(scopeRefusal('kitchen', doc, [unitAt('u1', 'arch.baseunit', 0)])).toBeNull()
    expect(scopeRefusal('kitchen', doc, [{ op: 'update_node', id: 'r1', patch: { x: 2000 } }])).toContain('heating engineer')
    expect(scopeRefusal('interior', doc, [{ op: 'update_node', id: 'w1', patch: { material: 'mat_1' } }])).toBeNull()
    expect(scopeRefusal('interior', doc, [{ op: 'update_node', id: 'w1', patch: { thickness: 100 } }])).toContain('cannot change wall')
    // What no trade holds is the Assistant's.
    expect(scopeRefusal('assistant', doc, [{ op: 'remove_node', id: 'w1' }])).toBeNull()
    expect(scopeRefusal('assistant', doc, [unitAt('u2', 'arch.baseunit', 0)])).toContain('kitchen designer')
  })

  it('go by the rules of the country the building is in', () => {
    const paris = { ...createDocument(), settings: { site: { latitude: 48.85, longitude: 2.35, timeZone: 'Europe/Paris' } } }
    expect(countryOf(paris, 'en')).toEqual({ code: 'FR', assumed: false })
    expect(countryOf(createDocument(), 'fr')).toEqual({ code: 'FR', assumed: true })
    expect(countryOf(createDocument(), 'en')).toBeNull()
    expect(briefOf('electrician', { doc: paris, language: 'en', experts: true })).toContain('NF C 15-100')
    expect(briefOf('electrician', { doc: createDocument(), language: 'en', experts: true })).toContain('general good practice')
  })

  it('are told of their trade in the person’s words where the person rewrote it, the rest as it ships', () => {
    const own = briefOf('electrician', { doc: createDocument(), language: 'en', experts: true, briefs: { electrician: 'Toujours des prises Odace.' } })
    expect(own).toContain('Toujours des prises Odace.')
    expect(own).not.toContain(tradeBrief('electrician'))
    expect(own).toContain('submit_proposal')
    expect(briefOf('assistant', { doc: createDocument(), language: 'en', experts: true, briefs: { assistant: 'Consult the kitchen designer first.' } })).toContain('Consult the kitchen designer first.')
  })
})

describe('the team', () => {
  it('the Assistant consults an expert, whose changes become its own card on its layer; a change out of its trade is refused, to the model only', async () => {
    const kitchen = scripted([
      call('apply_operations', { operations: [unitAt('r9', 'arch.radiator', 3000)] }),
      call('relay_need', { to: 'heating', what: 'Move the radiator off the north wall' }),
      call('apply_operations', { operations: [unitAt('u1', 'arch.baseunit', 0), unitAt('u2', 'arch.baseunit', 600)] }),
      call('submit_proposal', { title: 'Units along the north wall' }),
    ])
    const assistant = scripted([call('consult_expert', { expert: 'kitchen', question: 'Lay out the kitchen' })], 'The kitchen designer proposes two units.')
    const t = team({ assistant: assistant.session, kitchen: kitchen.session })
    await runTeam(t.setup, t.state, 'assistant', 'redo the kitchen', t.events, new AbortController().signal)
    expect(t.consults).toEqual(['kitchen'])
    expect(t.made).toHaveLength(1)
    expect(t.made[0]).toMatchObject({ speaker: 'kitchen', title: 'Units along the north wall', within: 'consult1' })
    const units = Object.values(t.made[0].slice.doc.nodes).filter((n) => n.type === 'parametric')
    expect(units.map((u) => u.id).sort()).toEqual(['u1', 'u2'])
    // On the layer of the trade, made for it.
    const layer = Object.values(t.made[0].slice.doc.layers).find((l) => l.name === 'Kitchen')
    expect(layer).toBeDefined()
    expect(units.every((u) => u.layer === layer!.id)).toBe(true)
    // The refusal went to the model, not to the person.
    expect((kitchen.received[1] as { results: { content: string; isError?: boolean }[] }).results[0]).toMatchObject({ isError: true })
    expect(t.errors).toEqual([])
    expect(t.needs).toMatchObject([{ from: 'kitchen', to: 'heating', status: 'waiting' }])
    // The Assistant is handed back the expert's reply, proposals and needs.
    const result = JSON.parse((assistant.received[1] as { results: { content: string }[] }).results[0].content)
    expect(result.proposals).toEqual([{ id: 'p1', title: 'Units along the north wall', status: 'proposed' }])
    expect(result.needs[0]).toMatchObject({ to: 'heating' })
  })

  it('a need passed on to the expert it is for is done once that expert proposes', async () => {
    const heating = scripted([call('apply_operations', { operations: [unitAt('r2', 'arch.radiator', 3000)] })])
    const assistant = scripted([call('relay_need', { to: 'heating', what: 'A radiator under the window' }), call('consult_expert', { expert: 'heating', question: 'Place it', needs: ['need1'] })])
    const t = team({ assistant: assistant.session, heating: heating.session })
    await runTeam(t.setup, t.state, 'assistant', 'heat the room', t.events, new AbortController().signal)
    expect(t.state.needs.need1.status).toBe('done')
    // Its handoff named the need.
    expect((heating.received[0] as { text: string }).text).toContain('need1, from the Assistant: A radiator under the window')
  })

  it('caps what a model drives: experts per request, and only the Assistant consults', async () => {
    const consult = (expert: string, i: number) => call('consult_expert', { expert, question: 'help' }, `c${i}`)
    const assistant = scripted([consult('kitchen', 1), consult('lighting', 2), consult('heating', 3), consult('plumber', 4)])
    const kitchen = scripted([call('consult_expert', { expert: 'electrician', question: 'sockets' })])
    const t = team({ assistant: assistant.session, kitchen: kitchen.session })
    await runTeam(t.setup, t.state, 'assistant', 'everything', t.events, new AbortController().signal)
    expect(t.consults).toEqual(['kitchen', 'lighting', 'heating'])
    expect((assistant.received[4] as { results: { content: string; isError?: boolean }[] }).results[0].isError).toBe(true)
    expect((kitchen.received[1] as { results: { content: string }[] }).results[0].content).toContain('Only the Assistant consults')
  })

  it('an expert the person left out of the team is not consulted, nor listed to the Assistant', async () => {
    const assistant = scripted([call('consult_expert', { expert: 'kitchen', question: 'x' })])
    const t = team({ assistant: assistant.session })
    t.setup.off = ['kitchen']
    await runTeam(t.setup, t.state, 'assistant', 'a kitchen', t.events, new AbortController().signal)
    expect(t.consults).toEqual([])
    expect((assistant.received[1] as { results: { content: string }[] }).results[0].content).toContain('left the kitchen designer out')
    const brief = briefOf('assistant', { doc: createDocument(), language: 'en', experts: true, off: ['kitchen'] })
    expect(brief).not.toContain('- kitchen:')
    expect(brief).toContain('- electrician:')
  })

  it('without experts, the Assistant works as it did, on anything, and is refused consultations', async () => {
    const assistant = scripted([call('apply_operations', { operations: [unitAt('u1', 'arch.baseunit', 0)] }), call('consult_expert', { expert: 'kitchen', question: 'x' })])
    const t = team({ assistant: assistant.session }, false)
    await runTeam(t.setup, t.state, 'assistant', 'a unit', t.events, new AbortController().signal)
    expect(t.made).toHaveLength(1)
    expect(t.consults).toEqual([])
  })

  it('an expert spoken to directly cuts its work into cards, and pins its notes', async () => {
    const kitchen = scripted([
      call('apply_operations', { operations: [unitAt('u1', 'arch.baseunit', 0)] }),
      call('submit_proposal', { title: 'Run' }),
      call('submit_proposal', { title: 'Empty' }),
      call('apply_operations', { operations: [unitAt('u2', 'arch.baseunit', 600)] }),
      call('note', { at: { x: 100, y: 200 }, text: 'Kitchen: 2 units, 60 cm deep, and a very long sentence that goes on and on, far past what fits' }),
    ])
    const t = team({ kitchen: kitchen.session })
    await runTeam(t.setup, t.state, 'kitchen', 'two units', t.events, new AbortController().signal)
    expect(t.made.map((m) => m.title)).toEqual(['Run', undefined])
    // The second card holds only what came after the first.
    expect(t.made[1].slice.ops.some((op) => op.op === 'add_node' && op.node.id === 'u1')).toBe(false)
    expect((kitchen.received[3] as { results: { isError?: boolean }[] }).results[0].isError).toBe(true)
    expect(t.notes[0].text).toHaveLength(80)
    expect(t.notes[0].at).toEqual({ x: 100, y: 200 })
  })

  it('experts consulted in one step work side by side, the second once the first has begun, their results in the order asked', async () => {
    const order: string[] = []
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    // The kitchen designer is slow to finish; the heating engineer starts once it has answered its first step.
    const slow: ChatSession = {
      send: async (input, out) => {
        order.push('kitchen starts')
        if ('text' in input) {
          out.text('Units placed.')
          await held
          order.push('kitchen ends')
        }
        return { calls: [], stop: 'done' }
      },
      snapshot: () => null,
    }
    const quick: ChatSession = {
      send: async (_input, out) => {
        order.push('heating starts')
        out.text('Radiator kept.')
        release()
        return { calls: [], stop: 'done' }
      },
      snapshot: () => null,
    }
    const both: TurnOutput = {
      calls: [
        { id: 'a', name: 'consult_expert', input: { expert: 'kitchen', question: 'units' } },
        { id: 'b', name: 'consult_expert', input: { expert: 'heating', question: 'radiator' } },
      ],
      stop: 'tools',
    }
    const assistant = scripted([both])
    const t = team({ assistant: assistant.session, kitchen: slow, heating: quick })
    t.setup.parallel = true
    await runTeam(t.setup, t.state, 'assistant', 'kitchen and heating', t.events, new AbortController().signal)
    expect(t.consults).toEqual(['kitchen', 'heating'])
    // Side by side: the heating engineer started and finished before the kitchen designer ended.
    expect(order).toEqual(['kitchen starts', 'heating starts', 'kitchen ends'])
    const results = (assistant.received[1] as { results: { id: string; content: string }[] }).results
    expect(results.map((r) => r.id)).toEqual(['a', 'b'])
    expect(results[0].content).toContain('Units placed.')
  })

  it('without parallel work (the Claude CLI, Ollama), experts consulted together take turns', async () => {
    const order: string[] = []
    const expert = (name: string): ChatSession => ({
      send: async (_input, out) => {
        order.push(`${name} starts`)
        await Promise.resolve()
        out.text('done')
        order.push(`${name} ends`)
        return { calls: [], stop: 'done' }
      },
      snapshot: () => null,
    })
    const both: TurnOutput = {
      calls: [
        { id: 'a', name: 'consult_expert', input: { expert: 'kitchen', question: 'units' } },
        { id: 'b', name: 'consult_expert', input: { expert: 'heating', question: 'radiator' } },
      ],
      stop: 'tools',
    }
    const t = team({ assistant: scripted([both]).session, kitchen: expert('kitchen'), heating: expert('heating') })
    await runTeam(t.setup, t.state, 'assistant', 'kitchen and heating', t.events, new AbortController().signal)
    expect(order).toEqual(['kitchen starts', 'kitchen ends', 'heating starts', 'heating ends'])
  })

  it('an expert works on what the Assistant drew before consulting it, whose card goes first; the Assistant then reads what the expert did', async () => {
    const north: Op = { op: 'add_node', node: { id: 'w2', type: 'wall', parent: 'page_1', layer: 'layer_1', a: { x: 0, y: 3000 }, b: { x: 4000, y: 3000 }, thickness: 200 } }
    const steps: (TurnOutput & { text?: string })[] = [
      { ...call('apply_operations', { operations: [north] }), text: 'I draw it all myself, without the experts.' },
      { ...call('consult_expert', { expert: 'kitchen', question: 'Units along w2' }), text: 'The walls are up. I bring in the kitchen designer.' },
      { ...call('apply_operations', { operations: [{ op: 'update_node', id: 'w2', patch: { thickness: 250 } }] }), text: '' },
      { calls: [], stop: 'done', text: 'The flat is drawn, its kitchen along the north wall.' },
    ]
    let step = 0
    let seen: string[] = []
    const assistant: ChatSession = {
      send: async (_input, out) => {
        const now = steps[step++] ?? { calls: [], stop: 'done' }
        if (now.text) out.text(now.text)
        return { calls: now.calls, stop: now.stop }
      },
      snapshot: () => null,
    }
    const kitchen = scripted([call('apply_operations', { operations: [unitAt('u1', 'arch.baseunit', 0)] })], 'One unit along w2.')
    const t = team({ assistant, kitchen: kitchen.session })
    t.setup.applied = (speaker, _ops, draft) => {
      if (speaker === 'assistant') seen = Object.keys(draft.doc.nodes)
    }
    await runTeam(t.setup, t.state, 'assistant', 'draw a flat with a kitchen', t.events, new AbortController().signal)
    expect(t.made.map((m) => m.speaker)).toEqual(['assistant', 'kitchen', 'assistant'])
    // The Assistant's walls are a card before the consultation, titled from what it holds: what it says then is work under way.
    expect(Object.keys(t.made[0].slice.doc.nodes)).toContain('w2')
    expect(t.made[0].reply).toBe('')
    // The kitchen designer drew over them, its card going on from the Assistant's.
    expect(t.made[1].slice.base.nodes.w2).toBeDefined()
    expect(t.made[1].after).toEqual(['p1'])
    // The Assistant read the unit afterwards, yet its last card holds only its own change, titled from its summary.
    expect(seen).toContain('u1')
    expect(t.made[2].slice.base.nodes.u1).toBeDefined()
    expect(t.made[2].slice.ops).toHaveLength(1)
    expect(t.made[2].reply).toBe('The flat is drawn, its kitchen along the north wall.')
  })
})
