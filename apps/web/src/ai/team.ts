import type { Document, Op, ToolSpec, Vec2 } from '@opencalque/core'
import { runRequest, type AgentEvents, type AgentHost, type RequestContext } from './agent'
import { draftHost, type Draft, type Edit } from './draft'
import { EXPERTS, isExpert, speakerOf, type ExpertId, type SpeakerId } from './experts'
import type { ChatSession, Picture, ToolCall, ToolResult, Usage } from './types'

/*
 * The team: the Assistant (the coordinator) and the experts it brings in, each a `runRequest` of
 * its own on a draft of its own (`draft.ts`), with the tools of the drawing and those of the
 * conversation below, which only make sense in the panel and so are not in `DRAWING_TOOLS`
 * (ARCHITECTURE, "The assistant"). No store and no DOM, as `agent.ts`: the editor hands it how to
 * make sessions, drafts and proposals (`TeamSetup`) and is told what happens (`TeamEvents`).
 */

/** Most experts brought in for one request, most consultations, most cards one speaker makes in one turn: values a model drives, capped. */
export const MAX_EXPERTS_PER_REQUEST = 3
export const MAX_CONSULTS_PER_REQUEST = 6
export const MAX_PROPOSALS_PER_TURN = 5
export const MAX_REPORTS_PER_SPEAKER = 1
export const MAX_NEEDS_PER_REQUEST = 12
export const MAX_PLAN_STEPS = 40
export const MAX_NOTES_PER_REQUEST = 60
export const NOTE_LENGTH = 80
/** Longest reply of an expert handed back to the coordinator. */
const REPLY_KEPT = 4000
/**
 * How long an expert consulted with others waits at most for the one before it to start answering:
 * a prompt cache is read only once the first request that writes it has begun, and every speaker
 * shares one (§13.1 of the spec).
 */
export const HEAD_START = 4000

/** What one speaker needs of another trade: "a 32 A socket left of the sink". */
export interface Need {
  id: string
  from: SpeakerId
  to: SpeakerId
  what: string
  ids: string[]
  /** 'waiting' until the one it is addressed to makes a proposal in a consultation that passed it on. */
  status: 'waiting' | 'done'
  made: number
}

/** Something an expert could not do because the app cannot yet, offered to the person to report. */
export interface Report {
  id: string
  speaker: SpeakerId
  title: string
  what: string
  why: string
  tried?: string
  /** 'open' until the person sends it (with the number of its issue) or puts it off. */
  status: 'open' | 'later' | 'sent'
  issue?: number
}

/** A room an expert says it goes through, and how far it is. */
export interface PlanStep {
  room: string
  focus?: string
  state: 'todo' | 'doing' | 'done'
  note?: string
}

/** A short note an expert leaves on the plan: counts and dimensions, by a room or at a point. */
export interface PlanNote {
  id: string
  speaker: SpeakerId
  /** The room it is about, by its id, when it names one. */
  room?: string
  /** Where it is pinned: the room's point, or the point given. */
  at: Vec2
  text: string
  tone: 'count' | 'warn' | 'ask'
  page: string
  made: number
}

/** A consultation: the coordinator asking an expert. */
export interface Consult {
  id: string
  expert: ExpertId
  question: string
  ids: string[]
  needs: string[]
}

/** What the coordinator is handed back of a proposal. */
export interface ProposalRef {
  id: string
  title: string
  status: string
}

const object = (properties: Record<string, unknown>, required: string[]) => ({ type: 'object', properties, required, additionalProperties: false })
const ids = { type: 'array', items: { type: 'string' }, maxItems: 200, description: 'Ids of the objects concerned.' }
const speakers = ['assistant', ...EXPERTS.map((e) => e.id)]

/** The tools of the conversation the experts work in: every speaker is given all of them, so that they share one prompt cache, and the app refuses one a speaker may not use. */
export const TEAM_TOOLS: ToolSpec[] = [
  {
    name: 'consult_expert',
    description:
      'The Assistant only: brings in an expert of the team on the request, with a precise question. The expert works on a draft of its own and makes proposals, applied to the drawing or left for the person to decide on, as the person chose. Returns what it replied, its proposals and the needs it sends to other trades.',
    schema: object(
      {
        expert: { type: 'string', enum: EXPERTS.map((e) => e.id), description: 'Which expert.' },
        question: { type: 'string', maxLength: 2000, description: 'What you ask of it, in English, precisely: the room, what to do, constraints.' },
        ids,
        needs: { type: 'array', items: { type: 'string' }, maxItems: 20, description: 'Ids of needs addressed to it that you pass on.' },
      },
      ['expert', 'question'],
    ),
  },
  {
    name: 'relay_need',
    description: 'Says that another trade must do something for your work ("a 32 A socket left of the sink"); the Assistant passes it on. Use it instead of changing what is not yours.',
    schema: object(
      {
        to: { type: 'string', enum: speakers, description: 'Whom it is for: an expert, or "assistant".' },
        what: { type: 'string', maxLength: 300, description: 'What is needed, in a sentence, with dimensions.' },
        ids,
      },
      ['to', 'what'],
    ),
  },
  {
    name: 'submit_proposal',
    description: 'Closes the part of your draft written since the last submission and makes it one proposal card the person previews, approves or declines.',
    schema: object(
      {
        title: { type: 'string', maxLength: 90, description: 'What it does, in a few words, in the person’s language.' },
        summary: { type: 'string', maxLength: 300, description: 'At most two lines, with the key dimensions, in the person’s language.' },
        rationale: { type: 'string', maxLength: 1200, description: 'Why: the reasoning and the rule of the trade, in the person’s language.' },
        answers: { type: 'array', items: { type: 'string' }, maxItems: 20, description: 'Ids of the needs it answers.' },
      },
      ['title'],
    ),
  },
  {
    name: 'work_plan',
    description: 'Before equipping several rooms: the rooms you go through, in order. The person follows your progress.',
    schema: object(
      {
        steps: {
          type: 'array',
          maxItems: MAX_PLAN_STEPS,
          items: object({ room: { type: 'string', maxLength: 80, description: 'The room’s name, as the person reads it.' }, focus: { type: 'string', maxLength: 80 } }, ['room']),
        },
      },
      ['steps'],
    ),
  },
  {
    name: 'note',
    description: `A short note on the plan, as you finish a room: counts and dimensions, at most ${NOTE_LENGTH} characters ("Kitchen: 6 sockets, 4 above the worktop"). Pinned to a room (its id) or a point.`,
    schema: object(
      {
        room: { type: 'string', description: 'The id of the room node it is about.' },
        at: object({ x: { type: 'number' }, y: { type: 'number' } }, ['x', 'y']),
        text: { type: 'string', maxLength: 200 },
        tone: { type: 'string', enum: ['count', 'warn', 'ask'], description: '"count" (the default), "warn" for a problem, "ask" for a question to the person.' },
      },
      ['text'],
    ),
  },
  {
    name: 'report_missing_feature',
    description: 'When what should be done does not exist in the app (circuits, a computation of light levels): offers the person to send the developers a request. Once per request.',
    schema: object(
      {
        title: { type: 'string', maxLength: 120, description: 'The feature, in the person’s language.' },
        what: { type: 'string', maxLength: 1000, description: 'What it would do, in the person’s language.' },
        why: { type: 'string', maxLength: 1000, description: 'What it would let them do, in the person’s language.' },
        tried: { type: 'string', maxLength: 600 },
      },
      ['title', 'what', 'why'],
    ),
  },
  {
    name: 'propose_programme',
    description: 'The client’s adviser only: proposes the programme (the needs of the project) for the person to approve; once approved, every expert is given it.',
    schema: object(
      {
        title: { type: 'string', maxLength: 90 },
        needs: { type: 'array', items: { type: 'string', maxLength: 200 }, maxItems: 40, description: 'Each need in a line, in the person’s language: "Bedroom 2: 10 m² at least".' },
      },
      ['needs'],
    ),
  },
]

/** What the editor gives the team. */
export interface TeamSetup {
  /** The editor as the speakers read it. */
  editor: AgentHost
  /** How an edit is made (the store's `applied`). */
  edit: Edit
  /** Whether the experts are in use: without them, the Assistant works alone, as before they existed. */
  experts: boolean
  /** The experts the person left out of the team: consulting one is refused. */
  off?: readonly string[]
  /** Whether experts consulted in one step work at the same time: not with a provider that runs one model at once (the Claude CLI, Ollama). */
  parallel?: boolean
  /** The session of a speaker in this conversation, made the first time (asynchronous: its pictures may be read back from storage). */
  session(speaker: SpeakerId): Promise<ChatSession>
  /** What goes before a speaker's words: its brief the first time, the programme, its open proposals, what was decided of its earlier ones. */
  opening(speaker: SpeakerId): string
  /** The draft a speaker carries on: its proposal still waiting, if one, applied to the drawing or to `over` (the Assistant's draft, for an expert it consults). */
  start(speaker: SpeakerId, over?: Document): Draft | undefined
  /** The name of the layer of a speaker's trade, in the person's language. */
  layer(speaker: SpeakerId): string | undefined
  /**
   * Makes a proposal of a slice of a speaker's draft: a card where the speaker is in the
   * conversation. `replaces` is the proposal its draft carried on. Null when it changes nothing.
   */
  propose(speaker: SpeakerId, slice: Draft, meta: { title?: string; summary?: string; rationale?: string; answers: string[]; reply: string; replaces?: string; after?: string[] }, within?: string): ProposalRef | null
  /** The proposal a speaker's draft carries on, if one. */
  carried(speaker: SpeakerId): string | undefined
  /** Ids for the things of the conversation. */
  newId(kind: 'need' | 'report' | 'note' | 'consult'): string
  /** Where a note is pinned: a room's point (its id), or the point given; null when neither is in the draft. */
  pin(doc: Document, room: string | undefined, at: Vec2 | undefined): Vec2 | null
  /** The page the speakers work on. */
  page: string
  /** Wraps a speaker's session to follow what its model does (the cursor), and is told of each change of its draft. */
  watch?(speaker: SpeakerId, session: ChatSession): ChatSession
  applied?(speaker: SpeakerId, ops: Op[], draft: Draft): void
  /** Starts and ends the cursor of a speaker's work. */
  working?(speaker: SpeakerId, draft: Draft | null): void
}

/** What the team tells the editor, each event saying who and in which consultation (`within`, absent for the one the person wrote to). */
export interface TeamEvents {
  text(speaker: SpeakerId, within: string | undefined, delta: string): void
  thinking(speaker: SpeakerId, within: string | undefined, delta: string): void
  activity(speaker: SpeakerId, within: string | undefined, kind: 'done' | 'error', text: string, note?: string): void
  consultStart(consult: Consult): void
  consultEnd(id: string, reply: string): void
  need(need: Need, within: string | undefined): void
  /** Needs passed on in a consultation where the expert made a proposal: done. */
  needsDone(ids: string[]): void
  report(report: Report, within: string | undefined): void
  plan(speaker: SpeakerId, within: string | undefined, steps: PlanStep[]): void
  note(note: PlanNote, within: string | undefined): void
  programme(speaker: SpeakerId, within: string | undefined, title: string, needs: string[]): void
  /** A step of a speaker's model begins: what it writes now is a step of its own in the thread. */
  step?(speaker: SpeakerId, within: string | undefined): void
  /** The tokens a step of a speaker's model took, when its service says. */
  usage?(speaker: SpeakerId, usage: Usage): void
}

/** The needs known to the team, to say them in a handoff and mark them done. */
export interface TeamState {
  needs: Record<string, Need>
}

const ok = (content: unknown): Omit<ToolResult, 'id'> => ({ content: typeof content === 'string' ? content : JSON.stringify(content) })
const refuse = (content: string): Omit<ToolResult, 'id'> => ({ content, isError: true })
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const idsIn = (value: unknown, max = 200) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').slice(0, max) : [])

/**
 * Carries out one message of the person, written to `to` (the Assistant or an expert): runs that
 * speaker, and the experts the Assistant consults, each on its own draft, and makes proposals of
 * what they change. Ends when they all have.
 */
export async function runTeam(
  setup: TeamSetup,
  state: TeamState,
  to: SpeakerId,
  words: string,
  events: TeamEvents,
  signal: AbortSignal,
  images: Picture[] = [],
  context: RequestContext = { selection: true },
): Promise<void> {
  const consulted = new Set<ExpertId>()
  let consults = 0
  let needs = 0
  let notes = 0
  const reports: Partial<Record<SpeakerId, number>> = {}
  /** Resolved once the latest consultation has begun to be answered: the next one waits for it, so that it reads the prompt cache the first wrote. */
  let begun: Promise<void> = Promise.resolve()

  /**
   * Runs one speaker on `message`, in a consultation or not; what it changed is proposed at the end.
   * `over` is the Assistant's draft an expert it consults works on, and the proposals of it still
   * waiting, which the expert's go on from.
   */
  async function run(speaker: SpeakerId, message: string, within: string | undefined, sendImages: Picture[], handoff?: Consult, started?: () => void, over?: { doc: Document; after: string[] }): Promise<{ reply: string; proposals: ProposalRef[]; needs: Need[]; ops: Op[] }> {
    const proposals: ProposalRef[] = []
    const sent: Need[] = []
    let reply = ''
    /** What the speaker wrote in its latest step: what a card made now is titled from, its first words being often what it meant to do. */
    let lately = ''
    let made = 0
    let replaces = setup.carried(speaker)
    const start = setup.start(speaker, over?.doc) ?? (over ? { base: over.doc, doc: over.doc, ops: [] } : undefined)
    const drafting = draftHost(setup.editor, setup.edit, start, (ops, draft) => setup.applied?.(speaker, ops, draft), {
      speaker: setup.experts ? speaker : undefined,
      layer: setup.layer(speaker),
    })
    setup.working?.(speaker, drafting.draft())

    /** `words` are what the card is titled from, when the model gives it no title: what it wrote in its latest step, unless said. */
    const propose = (meta: { title?: string; summary?: string; rationale?: string; answers: string[] }, words = lately.trim() ? lately : reply): ProposalRef | null => {
      const slice = drafting.cut()
      if (slice.ops.length === 0) return null
      const ref = setup.propose(speaker, slice, { ...meta, reply: words, replaces, ...(over && over.after.length > 0 ? { after: over.after } : {}) }, within)
      replaces = undefined
      if (ref) proposals.push(ref)
      return ref
    }

    const tools = async (call: ToolCall): Promise<Omit<ToolResult, 'id'> | null> => {
      const input = (call.input ?? {}) as Record<string, unknown>
      switch (call.name) {
        case 'consult_expert': {
          if (!setup.experts) return refuse('There are no experts in this conversation: do the work yourself.')
          if (speaker !== 'assistant') return refuse('Only the Assistant consults experts. Say what you need with relay_need.')
          const expert = String(input.expert ?? '')
          if (!isExpert(expert)) return refuse(`No expert "${expert}". The experts: ${EXPERTS.map((e) => e.id).join(', ')}.`)
          if (setup.off?.includes(expert)) return refuse(`The person left the ${speakerOf(expert).english} out of the team, in the preferences: do without, and say so if the request needed one.`)
          if (consults >= MAX_CONSULTS_PER_REQUEST) return refuse(`At most ${MAX_CONSULTS_PER_REQUEST} consultations for one request: sum up what was proposed and say what is still waiting.`)
          if (!consulted.has(expert) && consulted.size >= MAX_EXPERTS_PER_REQUEST) return refuse(`At most ${MAX_EXPERTS_PER_REQUEST} experts for one request: say whom else the person could ask.`)
          consults++
          consulted.add(expert)
          const consult: Consult = { id: setup.newId('consult'), expert, question: text(input.question, 2000), ids: idsIn(input.ids), needs: idsIn(input.needs, 20).filter((id) => state.needs[id]) }
          events.consultStart(consult)
          const before = begun
          let started = () => {}
          begun = new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, HEAD_START)
            started = () => {
              clearTimeout(timer)
              resolve()
            }
          })
          // What the Assistant drew so far is a card of its own, and what the expert works on: it sees the walls it is asked to fit.
          // Titled from what it holds: what the model wrote in that step is work under way ("No problem found. I bring in…").
          propose({ answers: [] }, '')
          const over = { doc: drafting.draft().doc, after: proposals.map((p) => p.id) }
          await before
          const result = await run(expert, handoffOf(consult, state), consult.id, [], consult, started, over)
          events.consultEnd(consult.id, result.reply)
          // And the Assistant reads what the expert did, without proposing it again.
          drafting.absorb(result.ops)
          setup.working?.(speaker, drafting.draft())
          if (result.proposals.length > 0 && consult.needs.length > 0) {
            for (const id of consult.needs) state.needs[id] = { ...state.needs[id], status: 'done' }
            events.needsDone(consult.needs)
          }
          return ok({ reply: result.reply.slice(0, REPLY_KEPT), proposals: result.proposals, needs: result.needs.map(({ id, to, what, ids }) => ({ id, to, what, ids })) })
        }
        case 'relay_need': {
          const target = String(input.to ?? '')
          if (target !== 'assistant' && !isExpert(target)) return refuse(`No one called "${target}".`)
          if (target === speaker) return refuse('That is your own trade: do it yourself.')
          if (needs >= MAX_NEEDS_PER_REQUEST) return refuse('Enough needs for one request.')
          const what = text(input.what, 300)
          if (!what) return refuse('Say what is needed.')
          needs++
          const need: Need = { id: setup.newId('need'), from: speaker, to: target as SpeakerId, what, ids: idsIn(input.ids), status: 'waiting', made: Date.now() }
          state.needs[need.id] = need
          sent.push(need)
          events.need(need, within)
          return ok(speaker === 'assistant' ? `Recorded as need ${need.id}. Consult the ${speakerOf(target).english} with it (needs: ["${need.id}"]) or tell the person it waits.` : `Recorded as need ${need.id}: the Assistant passes it on.`)
        }
        case 'submit_proposal': {
          if (made >= MAX_PROPOSALS_PER_TURN) return refuse(`At most ${MAX_PROPOSALS_PER_TURN} proposals in one turn: put the rest in the last one.`)
          const answers = idsIn(input.answers, 20).filter((id) => state.needs[id])
          const ref = propose({ title: text(input.title, 90), summary: text(input.summary, 300), rationale: text(input.rationale, 1200), answers })
          if (!ref) return refuse('Nothing changed in your draft since your last proposal: change the drawing first, then submit.')
          made++
          if (answers.length > 0) {
            for (const id of answers) state.needs[id] = { ...state.needs[id], status: 'done' }
            events.needsDone(answers)
          }
          return ok({ proposal: ref, note: 'The person decides on it; carry on with the next part, or finish.' })
        }
        case 'work_plan': {
          const steps = (Array.isArray(input.steps) ? input.steps : []).slice(0, MAX_PLAN_STEPS).flatMap((s): PlanStep[] => {
            const room = text((s as Record<string, unknown>)?.room, 80)
            return room ? [{ room, focus: text((s as Record<string, unknown>)?.focus, 80) || undefined, state: 'todo' }] : []
          })
          if (steps.length === 0) return refuse('Give the rooms you go through.')
          steps[0].state = 'doing'
          events.plan(speaker, within, steps)
          return ok('The person sees your route. Leave a note as you finish each room.')
        }
        case 'note': {
          if (notes >= MAX_NOTES_PER_REQUEST) return refuse('Enough notes for one request.')
          const words = text(input.text, NOTE_LENGTH)
          if (!words) return refuse('A note needs a text.')
          const room = typeof input.room === 'string' ? input.room : undefined
          const point = input.at as { x?: unknown; y?: unknown } | undefined
          const at = point && typeof point.x === 'number' && typeof point.y === 'number' ? { x: point.x, y: point.y } : undefined
          const pinned = setup.pin(drafting.draft().doc, room, at)
          if (!pinned) return refuse('Pin the note to a room (the id of a room node) or a point.')
          notes++
          const tone = input.tone === 'warn' || input.tone === 'ask' ? input.tone : 'count'
          events.note({ id: setup.newId('note'), speaker, room, at: pinned, text: words, tone, page: setup.page, made: Date.now() }, within)
          return ok(`Noted${String(input.text ?? '').length > NOTE_LENGTH ? `, cut to ${NOTE_LENGTH} characters` : ''}.`)
        }
        case 'report_missing_feature': {
          if ((reports[speaker] ?? 0) >= MAX_REPORTS_PER_SPEAKER) return refuse('You already offered a report in this request.')
          const title = text(input.title, 120)
          const what = text(input.what, 1000)
          const why = text(input.why, 1000)
          if (!title || !what) return refuse('Give a title and what it would do.')
          reports[speaker] = (reports[speaker] ?? 0) + 1
          events.report({ id: setup.newId('report'), speaker, title, what, why, tried: text(input.tried, 600) || undefined, status: 'open' }, within)
          return ok('The person is offered to send it; nothing is sent unless they do. Carry on with what exists.')
        }
        case 'propose_programme': {
          if (speaker !== 'client') return refuse('Only the client’s adviser proposes the programme: ask for it with relay_need (to: "client").')
          const items = (Array.isArray(input.needs) ? input.needs : []).slice(0, 40).map((n) => text(n, 200)).filter(Boolean)
          if (items.length === 0) return refuse('Give the needs of the programme.')
          events.programme(speaker, within, text(input.title, 90), items)
          return ok('The person sees the programme and approves it or not.')
        }
      }
      return null
    }

    const host: AgentHost = { ...drafting.host, extraTool: tools, concurrent: (call) => !!setup.parallel && speaker === 'assistant' && call.name === 'consult_expert' }
    const said = (delta: string) => {
      started?.()
      reply += delta
      lately += delta
      events.text(speaker, within, delta)
    }
    const agentEvents: AgentEvents = {
      onText: said,
      onThinking: (delta) => {
        started?.()
        events.thinking(speaker, within, delta)
      },
      onActivity: (kind, words, note) => {
        // A change refused for being another trade's is for the model, which corrects it.
        if (note === 'invalid-operations' && drafting.refused()) return
        events.activity(speaker, within, kind, words, note)
      },
    }
    const own = await setup.session(speaker)
    const watched = setup.watch ? setup.watch(speaker, own) : own
    // What each step took is counted, and its first step answered (or begun to be), the next expert consulted may start.
    const session: ChatSession = {
      snapshot: (options) => watched.snapshot(options),
      send: async (input, out, abort) => {
        lately = ''
        events.step?.(speaker, within)
        try {
          const output = await watched.send(input, out, abort)
          if (output.usage) events.usage?.(speaker, output.usage)
          return output
        } finally {
          started?.()
        }
      },
    }
    try {
      await runRequest(session, host, `${setup.opening(speaker)}${message}`, agentEvents, signal, sendImages, handoff ? { selection: false } : context)
    } finally {
      // Stopped or not, what is left of the draft is proposed, titled from the reply.
      propose({ answers: [] })
      if (handoff && proposals.length > 0 && handoff.needs.length > 0) {
        for (const id of handoff.needs) if (state.needs[id]) state.needs[id] = { ...state.needs[id], status: 'done' }
      }
      setup.working?.(speaker, null)
      started?.()
    }
    return { reply, proposals, needs: sent, ops: drafting.draft().ops }
  }

  await run(to, words, undefined, images)
}

/** What an expert is told of the Assistant's question, in a <handoff> block before it. */
export function handoffOf(consult: Consult, state: TeamState): string {
  const lines = [`<handoff>`, `The Assistant brings you in on the person's request and asks: ${consult.question}`]
  if (consult.ids.length > 0) lines.push(`Objects concerned: ${consult.ids.join(', ')}.`)
  const needs = consult.needs.map((id) => state.needs[id]).filter(Boolean)
  if (needs.length > 0) {
    lines.push('Needs addressed to you, which your proposal should answer (list their ids in submit_proposal answers):')
    for (const need of needs) lines.push(`- ${need.id}, from the ${speakerOf(need.from).english}: ${need.what}${need.ids.length > 0 ? ` (objects ${need.ids.join(', ')})` : ''}`)
  }
  lines.push('</handoff>', '', 'Do the work, then reply to the Assistant in two or three sentences.')
  return lines.join('\n')
}
