import { create } from 'zustand'
import { tradeSheetWords } from '../actions/sheets'
import { language, t } from '../i18n'
import { platform } from '../platform'
import { CLAUDE_MODELS, setAiPrefs, usePrefs, type AiProvider, type Prefs } from '../prefs'
import { registry } from '../extensions'
import { svgToCanvas } from '../actions/file'
import { applyOps, boundsOf, nodePrimitives, type Document, type Vec2 } from '@opencalque/core'
import { applyOrThrow, editedWith, layerHere, useStore } from '../store'
import { visibleArea } from '../view'
import { drawingHost, systemPrompt, toolsFor, type AgentHost, type RequestContext } from './agent'
import type { Draft } from './draft'
import { briefOf, speakerOf, type SpeakerId } from './experts'
import { appliedAtOnce } from './applyMode'
import { clip, endTurn, startTurn, trace, traced, writeTraceTo } from './trace'
import { nodesOf, proposalOf, sheetOf, slimmed, titleFrom, type Proposal } from './proposals'
import { hasPictureRefs, internalizePictures, withPictureRef } from './pictureHistory'
import { getPicture, prunePictures } from './pictureStore'
import { addProposal, approve, collapseTurn, conflictsOf, preview, setProposal, setProposals, speakerOfProposal, turnMark, useReview, waiting } from './review'
import { addNote, setNeed, useBoard } from './board'
import { runTeam, TEAM_TOOLS, type Need, type PlanNote, type PlanStep, type Report, type TeamEvents, type TeamSetup } from './team'
import { showPanel } from '../dock'
import { kindOf } from '../ui'
import { endWork, workApplied, workAs, workCalls, working } from './work'
import { anthropicProvider } from './anthropic'
import { claudeCliProvider } from './claudecli'
import Anthropic from '@anthropic-ai/sdk'
import { compatibleProvider, HttpError, type Http } from './compatible'
import type { ChatSession, Picture, Provider, TurnInput, TurnStream, Usage } from './types'

export interface ChatEntry {
  /**
   * 'activity' and 'error' are one-line notes about what the assistant did to the drawing;
   * 'thinking' is what the model thought before a reply or a tool call, when its service gives it;
   * 'proposal' is the card of what it changed, whose id is `text` (`useReview`); 'consult' an expert
   * brought in by the Assistant, the question in `text`; 'need' and 'report' a need or a report of
   * `useBoard` by its id in `text`; 'plan' the rooms an expert goes through (`steps`).
   */
  role: 'user' | 'assistant' | 'thinking' | 'activity' | 'error' | 'proposal' | 'consult' | 'need' | 'report' | 'plan'
  text: string
  /** Small previews, as data URLs, of the pictures sent with a message. */
  pictures?: string[]
  /** Who says it: an expert, or the Assistant when absent; on what the person wrote, whom they wrote to. */
  speaker?: SpeakerId
  /** The consultation it belongs to, by the id of its 'consult' entry. */
  within?: string
  /** The id of a consultation or of a plan. */
  id?: string
  /** A consultation over. */
  done?: boolean
  /** The rooms of a plan, and how far it is. */
  steps?: PlanStep[]
  /** A message a button of the panel sent for the person (Ask on a need, Arbitrate, Update): drawn in the turn it acts on, not as theirs. */
  quiet?: boolean
  /** When it began, and was last written to (thinking: how long it thought), in ms since 1970. */
  at?: number
  until?: number
  /** On a message of the person: how long the turn it started worked, in seconds, once over, and whether it was stopped or failed. */
  worked?: number
  ended?: 'stopped' | 'failed'
}

/** A picture ready to send: what the model gets, and a small preview to show in the conversation. */
export interface Attachment {
  picture: Picture
  preview: string
}

type ProviderKind = Prefs['ai']['provider']

/** A conversation as it is kept between sessions of the app. */
export interface Conversation {
  id: string
  title: string
  /** When it was last added to, in milliseconds since 1970. */
  updated: number
  entries: ChatEntry[]
  /** The provider that holds `history`, which only that provider can continue from. */
  provider?: ProviderKind
  history?: unknown
  /** The sessions of the experts spoken to, each with the provider that holds it. */
  experts?: Partial<Record<SpeakerId, { provider: ProviderKind; history: unknown }>>
  /** Who was given its brief already, and with the team or without (`assistant:team`). */
  briefed?: string[]
  /** What was proposed in it, by id, each shown where its entry is. */
  proposals?: Record<string, Proposal>
  needs?: Record<string, Need>
  reports?: Record<string, Report>
  notes?: PlanNote[]
}

const STORAGE_KEY = 'opencalque.chats'
/** Longest thinking kept with a stored conversation: it can run to pages, and is only read folded away. */
const THINKING_KEPT = 4000
/** Conversations kept; older ones are forgotten. */
const KEPT = 30

function loadConversations(): Conversation[] {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((c) => c && typeof c.id === 'string' && Array.isArray(c.entries)) : []
  } catch {
    return []
  }
}

function storeConversations(conversations: Conversation[]): void {
  let kept = conversations
  for (let drop = 0; drop <= kept.length; drop++) {
    try {
      return localStorage.setItem(STORAGE_KEY, JSON.stringify(kept))
    } catch {
      // Storage is full (or unavailable): give up what the models remember of the oldest
      // conversations, and what their proposals would apply, one more each time. What was said,
      // and what each card says, stays readable.
      kept = kept.map((c, i) => (i >= kept.length - 1 - drop ? { ...c, history: undefined, experts: undefined, proposals: slimmedAll(c.proposals) } : c))
    }
  }
}

const newId = () => `chat_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const shortId = (kind: string) => `${kind}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const newProposalId = () => shortId('prop')

/** The proposals of a conversation, each decided one given up what it would apply (`slimmed`). */
const slimmedAll = (proposals: Record<string, Proposal> | undefined) => (proposals ? Object.fromEntries(Object.entries(proposals).map(([id, p]) => [id, slimmed(p)])) : undefined)

/** What the models took for the last request, speaker by speaker, and for the conversation (§13.1 of the spec): tokens only, the price being the person's contract. */
export interface Meter {
  request: Partial<Record<SpeakerId, Usage & { steps: number }>>
  total: Usage & { steps: number }
}

const emptyMeter = (): Meter => ({ request: {}, total: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, steps: 0 } })

export const useChat = create(() => ({
  /** Earlier conversations, most recent first. The current one joins them with its first message. */
  conversations: loadConversations(),
  current: newId(),
  entries: [] as ChatEntry[],
  busy: false,
  meter: emptyMeter(),
}))

/** Adds what a step took to the meter. */
function count(speaker: SpeakerId, usage: Usage): void {
  const add = <T extends Usage & { steps: number }>(to: T | undefined): Usage & { steps: number } => ({
    input: (to?.input ?? 0) + usage.input,
    output: (to?.output ?? 0) + usage.output,
    cacheRead: (to?.cacheRead ?? 0) + (usage.cacheRead ?? 0),
    cacheWrite: (to?.cacheWrite ?? 0) + (usage.cacheWrite ?? 0),
    steps: (to?.steps ?? 0) + 1,
  })
  useChat.setState((s) => ({ meter: { request: { ...s.meter.request, [speaker]: add(s.meter.request[speaker]) }, total: add(s.meter.total) } }))
}

// The Assistant's log goes to the desktop app's logs folder too, in a development build (`ai/trace.ts`).
if (platform.log) writeTraceTo((text) => platform.log?.('assistant', text))

const host: AgentHost = {
  registry,
  state: () => {
    const state = useStore.getState()
    const { doc, scope, selection, corner, view, viewport } = state
    const visible = visibleArea(view, viewport)
    return { doc, scope, selection, corner, activeLayer: layerHere(state).layer, visible }
  },
  // Throws on a failed operation, which the agent reports back to the model.
  apply: applyOrThrow,
  sheetWords: tradeSheetWords,
  // PNG, not JPEG: a plan is thin lines on white.
  picture: async (svg, pixels) => {
    const canvas = await svgToCanvas(svg, pixels)
    return { mime: 'image/png', data: canvas.toDataURL('image/png').split(',')[1], width: canvas.width, height: canvas.height }
  },
}

/** The drawing open in the editor, for the tools. */
export const openDrawing = drawingHost(host)

/** The model session of a speaker in the current conversation, with the settings it was made with. */
interface Live {
  provider: Provider
  session: ChatSession
  kind: ProviderKind
  settings: string
}
let lives: Partial<Record<SpeakerId, Live>> = {}
/** Who was given its brief in the current conversation. */
let briefed = new Set<string>()
/** What was said earlier that a speaker's model has not seen, to send along with its next message. */
let carry: Partial<Record<SpeakerId, string>> = {}
let abort: AbortController | null = null

/** Whether the chosen provider has what it needs to be called. */
export function isConfigured(ai: Prefs['ai'] = usePrefs.getState().ai): boolean {
  switch (ai.provider) {
    case 'anthropic':
      return ai.anthropic.apiKey !== ''
    case 'claude-cli':
      return platform.claudeCli !== undefined
    case 'ollama':
      return ai.ollama.model !== ''
    case 'compatible':
      return ai.compatible.model !== '' && ai.compatible.baseUrl !== ''
    case 'test':
      return import.meta.env.DEV
  }
}


/**
 * The pretend model the dev server answers for (`apps/web/devModel.ts`, `DEV_MODEL_PATH`), at the
 * page's own address: reached like any service, through the desktop app's bridge there.
 */
const devModel = (ai: Prefs['ai']) => ({ apiKey: '', model: ai.test.model, baseUrl: `${location.origin}/__dev-model/v1` })

/** Numbers the streamed requests sent through `platform.request`, so that the window can stop one it no longer waits for. */
let streamed = 0

/** The desktop app makes the request itself, so a local model server need not allow this app's origin. */
const http: Http = async (url, init, signal, onChunk) => {
  if (platform.request) {
    if (!onChunk) return platform.request(url, init)
    // An AbortSignal cannot be handed over the bridge (its methods do not survive the trip), so the
    // window stops the request itself, by its number, when `signal` aborts.
    const id = ++streamed
    const stop = () => platform.cancelRequest?.(id)
    signal.addEventListener('abort', stop)
    try {
      return await platform.request(url, init, { onChunk, id })
    } catch (error) {
      // Stopping aborts the fetch in the main process, whose failure comes back as a plain error:
      // it is a stop, not a service that cannot be reached.
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError')
      throw error
    } finally {
      signal.removeEventListener('abort', stop)
    }
  }
  const response = await fetch(url, { method: init.method, headers: init.headers, body: init.body || undefined, signal })
  if (!onChunk || !response.ok || !response.body) return { status: response.status, body: await response.text() }
  let body = ''
  const decoder = new TextDecoder()
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    const text = decoder.decode(value, { stream: !done })
    if (text) {
      body += text
      onChunk(text)
    }
    if (done) return { status: response.status, body }
  }
}

function createProvider(ai: Prefs['ai']): Provider {
  switch (ai.provider) {
    case 'anthropic':
      return anthropicProvider(ai.anthropic)
    case 'claude-cli':
      return claudeCliProvider(ai.claudeCli, platform.claudeCli!, (error) =>
        error instanceof DOMException ? '' : t('The Claude CLI could not answer: {reason}', { reason: error instanceof Error ? error.message : String(error) }),
      )
    case 'ollama':
      return compatibleProvider({ ...ai.ollama, apiKey: '', reasoningEffort: ai.reasoningEffort }, http)
    case 'compatible':
      return compatibleProvider({ ...ai.compatible, reasoningEffort: ai.reasoningEffort }, http)
    case 'test':
      return compatibleProvider({ ...devModel(ai), reasoningEffort: ai.reasoningEffort }, http)
  }
}

/** What was said so far as plain text, for a model that cannot be handed the conversation itself. */
function transcript(entries: ChatEntry[]): string {
  const { proposals } = useReview.getState()
  const lines = entries.flatMap((e) => {
    if (e.role === 'user') return [`Person${e.speaker && e.speaker !== 'assistant' ? ` (to the ${speakerOf(e.speaker).english})` : ''}: ${e.text}`]
    if (e.role === 'assistant') return [`${speakerOf(e.speaker).english}: ${e.text}`]
    const proposal = e.role === 'proposal' ? proposals[e.text] : undefined
    return proposal ? [`(The ${speakerOf(proposal.speaker).english} proposed “${proposal.title}”: ${proposal.status}.)`] : []
  })
  return lines.join('\n\n').slice(-12_000)
}

/** A short fingerprint of a text, to know whether a brief was already given. */
function hashOf(text: string): string {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/** The smaller model the Assistant routes and sums up with when the person chose an economical coordinator: Claude's, through the API or the CLI. */
export const THRIFTY_MODELS: Partial<Record<ProviderKind, string>> = { anthropic: 'claude-haiku-5-5', 'claude-cli': 'haiku' }

/** The settings a speaker's session is made with: the Assistant's model is the smaller one when the coordinator is economical, the experts keep the one chosen. */
export function settingsFor(speaker: SpeakerId, ai: Prefs['ai']): Prefs['ai'] {
  const small = THRIFTY_MODELS[ai.provider]
  if (speaker !== 'assistant' || !ai.team || !ai.thrifty || !small) return ai
  return ai.provider === 'anthropic' ? { ...ai, anthropic: { ...ai.anthropic, model: small } } : { ...ai, claudeCli: { model: small } }
}

/**
 * The settings a session is made with: a change of any of them makes the session anew. Only what
 * the session is given — the provider, its model and address, the effort, the tools, how changes
 * land, the brief of the speaker — counts: the proxy, the colours or which experts are left out do
 * not make it anew (what they change is said or read on each message).
 */
export function settingsOf(ai: Prefs['ai'], speaker: SpeakerId = 'assistant'): string {
  const own = settingsFor(speaker, ai)
  const { provider } = own
  // What names the session's service: its model and address, and the key it is called with.
  const service =
    provider === 'anthropic'
      ? { model: own.anthropic.model, key: own.anthropic.apiKey }
      : provider === 'claude-cli'
        ? { model: own.claudeCli.model, installed: platform.claudeCli !== undefined }
        : provider === 'ollama'
          ? { model: own.ollama.model, baseUrl: own.ollama.baseUrl }
          : provider === 'compatible'
            ? { model: own.compatible.model, baseUrl: own.compatible.baseUrl, key: own.compatible.apiKey }
            : { model: own.test.model }
  return JSON.stringify({
    provider,
    ...service,
    reasoningEffort: own.reasoningEffort,
    // The system prompt tells the person's choices of how changes land and who is in the team.
    apply: own.apply,
    team: own.team,
    thrifty: own.thrifty,
    // A brief is given again by `opening` when it changed; which expert is left out, what the tool
    // refuses. Neither needs a new session, so they are not here.
  })
}

/** The tools a session is given: the drawing's, and the team's when the experts are in use, the same for every speaker so that they share one prompt cache. */
const toolsOf = (ai: Prefs['ai'], pictures: boolean) => (ai.team ? [...toolsFor(pictures), ...TEAM_TOOLS] : toolsFor(pictures))

/** Restores the pictures of a stored history (their base64 kept in `pictureStore`), one missing becoming a note. */
async function withPictures(history: unknown): Promise<unknown> {
  return hasPictureRefs(history) ? internalizePictures(history, (id) => getPicture(id)) : history
}

/**
 * The session to send a speaker's next message through. A conversation outlives its sessions:
 * when the model or provider changed, or the conversation was reopened, a new session is made and
 * given what came before, in the provider's own format when it has it and as a transcript otherwise.
 * Made again in the same run of the app, the session is given the history with its pictures; one
 * reopened or after a restart, the stored history with the pictures read back from storage.
 */
async function sessionFor(speaker: SpeakerId): Promise<Live> {
  const { ai } = usePrefs.getState()
  const settings = settingsOf(ai, speaker)
  const live = lives[speaker]
  if (live?.settings === settings) return live
  const { conversations, current, entries } = useChat.getState()
  const stored = conversations.find((c) => c.id === current)
  const kept = speaker === 'assistant' ? (stored?.provider === ai.provider ? stored.history : undefined) : stored?.experts?.[speaker]?.provider === ai.provider ? stored.experts[speaker]!.history : undefined
  // In the same run, the live session still holds the pictures (and the reasoning) it was sent: the
  // stored snapshot leaves them out, so it would lose them on a rebuild.
  const history = live ? (live.kind === ai.provider ? live.session.snapshot({ full: true }) : undefined) : await withPictures(kept)
  if (history === undefined && entries.length > 0) carry[speaker] = transcript(entries)
  const provider = createProvider(settingsFor(speaker, ai))
  // Every change is a proposal (`team.ts`); the model is told it waits for the person only when it does.
  const proposals = ai.apply === 'approve'
  const session = provider.createSession({ system: systemPrompt(registry, provider.pictures, proposals), tools: toolsOf(ai, provider.pictures), history })
  const made: Live = { provider, session: traced(speaker, session), kind: ai.provider, settings }
  trace('session', { speaker, provider: ai.provider, resumed: history !== undefined, carried: carry[speaker] !== undefined })
  lives[speaker] = made
  return made
}

const add = (entry: ChatEntry) => useChat.setState((s) => ({ entries: [...s.entries, { at: Date.now(), ...entry }] }))

/** Changes the entry of a consultation or a plan, by its id. */
const changeEntry = (id: string, change: (entry: ChatEntry) => ChatEntry) => useChat.setState((s) => ({ entries: s.entries.map((e) => (e.id === id ? change(e) : e)) }))

/** Adds a note to the conversation that is for the person only; the model never sees it. */
export const note = (text: string, role: 'activity' | 'error' = 'activity') => add({ role, text })

/** Who an entry is of, as stored: nothing for the Assistant. */
const by = (speaker: SpeakerId, within?: string) => ({ ...(speaker !== 'assistant' ? { speaker } : {}), ...(within ? { within } : {}) })

/**
 * Appends streamed text to the reply (or the thinking) a speaker is writing, starting a new one after
 * anything else of the same consultation. Experts consulted together write at the same time: each
 * carries on its own last entry, wherever the others' fall between.
 */
/** The speakers (and consultations) whose model began a step since they last wrote: what they write next is an entry of its own. */
const stepped = new Set<string>()
const stepKey = (speaker: SpeakerId, within: string | undefined) => `${speaker} ${within ?? ''}`

const write = (role: 'assistant' | 'thinking', speaker: SpeakerId, within: string | undefined) => (delta: string) => {
  const who = speaker === 'assistant' ? undefined : speaker
  const fresh = stepped.delete(stepKey(speaker, within))
  useChat.setState((s) => {
    let at = s.entries.length - 1
    // The last entry of this consultation (of none, for what was written to the person).
    while (at >= 0 && s.entries[at].within !== within && s.entries[at].id !== within) at--
    const last = at >= 0 ? s.entries[at] : undefined
    if (fresh || !last || last.role !== role || last.speaker !== who || last.within !== within) return { entries: [...s.entries, { role, text: delta, at: Date.now(), ...by(speaker, within) }] }
    const entries = s.entries.slice()
    entries[at] = { ...last, text: last.text + delta, until: Date.now() }
    return { entries }
  })
}

/** The conversation as it is stored: long thinking cut short. */
const kept = (entries: ChatEntry[]): ChatEntry[] =>
  entries.map((e) => (e.role === 'thinking' && e.text.length > THINKING_KEPT ? { ...e, text: `${e.text.slice(0, THINKING_KEPT)}…` } : e))

/** The snapshot of a stored conversation: the pictures are kept in `pictureStore` (by the
 * conversation and the picture's content) and a reference stands in their place, so the small
 * localStorage quota is not filled by base64 and the pictures can be read back when the
 * conversation is reopened or the app restarts. */
function rememberSnapshot(owner: string, session: ChatSession): unknown {
  return session.snapshot({ picture: (picture, part) => withPictureRef(owner, picture, part) })
}

/** Puts the current conversation, as it stands, at the top of the kept ones. */
function remember(): void {
  const { conversations, current, entries } = useChat.getState()
  const first = entries.find((e) => e.role === 'user')
  if (!first) return
  const title = first.text.split('\n')[0].slice(0, 60) || t('Picture')
  const { proposals } = useReview.getState()
  const { needs, reports, notes } = useBoard.getState()
  const stored = conversations.find((c) => c.id === current)
  const experts = { ...stored?.experts }
  for (const [speaker, live] of Object.entries(lives)) if (speaker !== 'assistant' && live) experts[speaker as SpeakerId] = { provider: live.kind, history: rememberSnapshot(current, live.session) }
  const assistant = lives.assistant
  const record: Conversation = {
    id: current,
    title,
    updated: Date.now(),
    entries: kept(entries),
    provider: assistant?.kind ?? stored?.provider,
    history: assistant ? rememberSnapshot(current, assistant.session) : stored?.history,
    ...(Object.keys(experts).length > 0 ? { experts } : {}),
    briefed: [...briefed],
    proposals,
    needs,
    reports,
    notes,
  }
  // The others keep only what their cards say of what was decided; the open one, all of it.
  const next = [record, ...conversations.filter((c) => c.id !== current).map((c) => ({ ...c, proposals: slimmedAll(c.proposals) }))].slice(0, KEPT)
  useChat.setState({ conversations: next })
  storeConversations(next)
  prunePictures(new Set(next.map((c) => c.id)))
}

/** What the app tells a speaker of one of its proposals, in the state it is in; null when there is nothing to tell. */
function newsOf(proposal: Proposal, title: string, why: string): string | null {
  // Applied at once in full access: the speaker knows; only that the person undid it is news.
  if (proposal.auto !== undefined && proposal.status === 'applied') return null
  if (proposal.auto !== undefined && proposal.status === 'undone') return `The person undid your changes ${title}: none of it is in the drawing now.`
  switch (proposal.status) {
    case 'applied':
      return `The person approved your ${proposal.programme ? 'programme' : 'proposal'} ${title}${proposal.programme ? '' : ': it is in the drawing now'}.`
    case 'declined':
      return `The person declined your proposal ${title}: none of it is in the drawing.${why}`
    case 'undone':
      return `The person approved your proposal ${title}, then undid it: none of it is in the drawing.`
    case 'stale':
    case 'failed':
      return `Your proposal ${title} no longer fits the drawing, which changed since; it was not applied.`
    case 'proposed':
      return proposal.told === 'applied' ? `The person approved your proposal ${title}, then undid it: none of it is in the drawing, and it waits for their decision again.` : null
    default:
      return null
  }
}

/**
 * What the app tells a speaker of its proposals with its next message: what the person decided
 * about those it was not yet told of (and why, when they said), and the one its draft carries on.
 * Marks what it told.
 */
function proposalsNews(speaker: SpeakerId, carried: string | undefined): string[] {
  const lines: string[] = []
  for (const proposal of Object.values(useReview.getState().proposals).sort((a, b) => a.made - b.made)) {
    if (speakerOfProposal(proposal) !== speaker || proposal.id === carried || proposal.told === proposal.status) continue
    const title = `“${proposal.title}”`
    const why = proposal.declineReason ? ` They said why: “${proposal.declineReason}”.` : ''
    const line = newsOf(proposal, title, why)
    if (line) lines.push(line)
    if (proposal.status !== 'proposed' || proposal.told) setProposal(proposal.id, { told: proposal.status })
  }
  const holds = carried ? useReview.getState().proposals[carried] : undefined
  if (holds && holds.status === 'proposed') lines.push(`The drawing you are given holds your proposal “${holds.title}”, which the person has not decided on yet: what you change now is added to it, and they approve or decline the whole.`)
  return lines
}

/** The programme the person approved, the latest one, if any: its needs. */
function programmeNow(): string[] | null {
  const approved = Object.values(useReview.getState().proposals).filter((p) => p.programme && p.status === 'applied')
  return approved.sort((a, b) => (b.approved ?? 0) - (a.approved ?? 0))[0]?.programme ?? null
}

/**
 * The session, telling the cursor of the work what the model does: thinking, writing, or asking
 * for tools.
 */
function watched(speaker: SpeakerId, session: ChatSession): ChatSession {
  return {
    snapshot: (options) => session.snapshot(options),
    async send(input: TurnInput, out: TurnStream, signal: AbortSignal) {
      const told = { text: false, thinking: false }
      const stream: TurnStream = {
        text: (delta) => {
          if (!told.text) working('writing', speaker)
          told.text = true
          out.text(delta)
        },
        thinking: out.thinking
          ? (delta) => {
              if (!told.thinking) working('thinking', speaker)
              told.thinking = true
              out.thinking!(delta)
            }
          : undefined,
      }
      const output = await session.send(input, stream, signal)
      workCalls(output.calls, speaker)
      return output
    },
  }
}

/** Where the cursor starts: the middle of what is selected, else of the view. */
function startPoint(): { x: number; y: number } {
  const { doc, selection, view, viewport } = useStore.getState()
  const ids = selection.filter((id) => doc.nodes[id])
  const box = ids.length > 0 ? boundsOf(ids.flatMap((id) => nodePrimitives(doc.nodes[id], { doc, registry, depth: 0 }))) : null
  const area = box ?? visibleArea(view, viewport)
  return area ? { x: (area.minX + area.maxX) / 2, y: (area.minY + area.maxY) / 2 } : { x: 0, y: 0 }
}

/** The draft a speaker starts from: its proposal still waiting carried on, applied again to the drawing as it is (or to `base`), or a new one. */
function startOf(proposal: Proposal | null, base: Document = useStore.getState().doc): Draft | undefined {
  if (!proposal?.ops) return undefined
  try {
    return { base, doc: applyOps(base, proposal.ops), ops: proposal.ops }
  } catch {
    return undefined
  }
}

/** A card's title from what it adds and changes, by kind, the most first: "Wall ×6, Door ×2, Room ×2". */
function whatItHolds(proposal: Proposal, doc: Document): string {
  const made = nodesOf(proposal)
  const counts = new Map<string, number>()
  for (const node of [...made.added, ...made.changed.map((c) => c.after)]) {
    const kind = kindOf(doc, node, proposal.after.nodes)
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  const kinds = [...counts].sort((a, b) => b[1] - a[1])
  const said = kinds.slice(0, 4).map(([kind, n]) => (n > 1 ? `${kind} ×${n}` : kind))
  return said.length === 0 ? t('Changes to the drawing') : `${said.join(', ')}${kinds.length > 4 ? '…' : ''}`
}

/** Where a note is pinned: the point of the room it names, or the point given. */
function pin(doc: Document, room: string | undefined, at: Vec2 | undefined): Vec2 | null {
  const node = room ? doc.nodes[room] : undefined
  if (node?.type === 'room') return { x: node.x, y: node.y }
  return at ?? null
}

/** The proposals a new one goes on from: those still waiting that added what it changes. */
function dependenciesOf(proposal: Proposal): string[] {
  const touched = Object.entries(proposal.before.nodes ?? {})
    .filter(([, before]) => before !== null)
    .map(([id]) => id)
  if (touched.length === 0) return []
  return Object.values(useReview.getState().proposals)
    .filter((p) => (p.status === 'proposed' || p.status === 'stale') && p.id !== proposal.id && nodesOf(p).added.some((n) => touched.includes(n.id)))
    .map((p) => p.id)
}

/** A plan's step done: the room a note is about, matched by its name; the next one under way. */
function stepDone(steps: PlanStep[], room: string, words: string): PlanStep[] | null {
  const name = room.toLowerCase()
  const text = words.toLowerCase()
  const at = steps.findIndex((s) => s.state !== 'done' && ((name !== '' && s.room.toLowerCase() === name) || text.startsWith(s.room.toLowerCase())))
  if (at < 0) return null
  const next = steps.map((s, i): PlanStep => (i === at ? { ...s, state: 'done', note: words } : s.state === 'doing' ? { ...s, state: 'todo' } : s))
  const following = next.findIndex((s) => s.state === 'todo')
  if (following >= 0) next[following] = { ...next[following], state: 'doing' }
  return next
}

/**
 * Sends a message and carries out what it asks, through the team: to `to` (the Assistant, or an
 * expert when the experts are in use; the composer's "To" otherwise), who may bring others in.
 * `replaces` is a proposal out of date that the proposal it makes replaces (Update on its card).
 */
export async function sendMessage(text: string, attachments: Attachment[] = [], context: RequestContext & { quiet?: boolean } = { selection: true }, replaces?: string, to?: SpeakerId): Promise<void> {
  if (useChat.getState().busy || (text.trim() === '' && attachments.length === 0)) return
  const { ai, assistantWork } = usePrefs.getState()
  const asked = ai.team ? (to ?? useBoard.getState().to) : 'assistant'
  // An expert the person has since left out of the team: the Assistant answers.
  const target: SpeakerId = ai.expertsOff.includes(asked) ? 'assistant' : asked
  const top = await sessionFor(target)
  // The message starts the turn: how long it worked is written on it at its end.
  const opened = useChat.getState().entries.length
  add({ role: 'user', text, pictures: attachments.length > 0 ? attachments.map((a) => a.preview) : undefined, ...by(target), ...(context.quiet ? { quiet: true } : {}) })
  const seen = top.provider.pictures ? attachments.map((a) => a.picture) : []
  if (attachments.length > seen.length) note(t('This provider cannot be shown pictures, so they were left out.'), 'error')
  // What a speaker carries on and is told of its proposals: in full access, which of its changes the person undid.
  const proposing = true
  // What each speaker carries on: its proposal still waiting, or the stale one Update replaces.
  const carried: Partial<Record<SpeakerId, { draft?: Draft; id?: string }>> = {}
  const carriedOf = (speaker: SpeakerId) => {
    const known = carried[speaker]
    if (known) return known
    const replacing = replaces ? useReview.getState().proposals[replaces] : undefined
    const replaced = replacing && speakerOfProposal(replacing) === speaker ? replaces : undefined
    const waitingNow = proposing && !replaced ? waiting(speaker) : null
    const draft = startOf(waitingNow)
    const made = { draft, id: replaced ?? (draft ? waitingNow!.id : undefined) }
    carried[speaker] = made
    return made
  }
  const words = text.trim() || '(See the attached picture.)'
  const page = useStore.getState().page
  const doc = useStore.getState().doc
  const opening = (speaker: SpeakerId): string => {
    const parts: string[] = []
    // Given again when it changed (the person rewrote it in the preferences, or left an expert out).
    const brief = briefOf(speaker, { doc, language: language(), experts: ai.team, briefs: ai.briefs, off: ai.expertsOff })
    const key = `${speaker}:${ai.team ? 'team' : 'alone'}:${hashOf(brief)}`
    if (!briefed.has(key)) {
      if (brief) parts.push(`<brief>\n${brief}\n</brief>`)
      briefed.add(key)
    }
    const programme = ai.team ? programmeNow() : null
    if (programme) parts.push(`<programme>\n${programme.map((n) => `- ${n}`).join('\n')}\n</programme>`)
    if (ai.team) {
      const open = Object.values(useReview.getState().proposals).filter((p) => p.status === 'proposed' && !p.programme)
      // With the conflicts the app found among them, for the Assistant to arbitrate when asked.
      const conflictText = (id: string) => {
        const found = conflictsOf(id)
        const what = { same: 'changes the same objects as', place: 'puts objects where', problems: 'makes a problem together with' } as const
        return found.length > 0 ? ` — in conflict: ${found.map((c) => `${what[c.kind]} ${c.with}${c.ids.length > 0 ? ` (objects ${c.ids.slice(0, 12).join(', ')})` : ''}${c.problems?.[0] ? `: ${c.problems[0].message}` : ''}`).join('; ')}` : ''
      }
      if (open.length > 0) parts.push(`<open_proposals>\n${open.map((p) => `- ${p.id} (the ${speakerOf(p.speaker).english}): ${p.title}${conflictText(p.id)}`).join('\n')}\n</open_proposals>`)
      const needs = Object.values(useBoard.getState().needs).filter((n) => n.to === speaker && n.status === 'waiting')
      if (needs.length > 0) parts.push(`<needs>\nNeeds addressed to you, still waiting (list their ids in submit_proposal answers when your proposal answers them):\n${needs.map((n) => `- ${n.id}, from the ${speakerOf(n.from).english}: ${n.what}`).join('\n')}\n</needs>`)
    }
    const news = proposing ? proposalsNews(speaker, carriedOf(speaker).id) : []
    if (news.length > 0) parts.push(`<proposals>\n${news.join('\n')}\n</proposals>`)
    const earlier = carry[speaker]
    if (earlier) {
      parts.push(`<earlier_conversation>\n${earlier}\n</earlier_conversation>`)
      delete carry[speaker]
    }
    return parts.length > 0 ? `${parts.join('\n\n')}\n\n` : ''
  }

  const setup: TeamSetup = {
    editor: host,
    edit: editedWith,
    experts: ai.team,
    off: ai.expertsOff,
    // The Claude CLI and Ollama run one model at a time: there, experts take turns.
    parallel: ai.provider === 'anthropic' || ai.provider === 'compatible' || ai.provider === 'test',
    session: async (speaker) => (await sessionFor(speaker)).session,
    opening,
    start: (speaker, over) => {
      const carrying = carriedOf(speaker)
      const proposal = over && carrying.draft && carrying.id ? useReview.getState().proposals[carrying.id] : undefined
      return proposal ? (startOf(proposal, over) ?? carrying.draft) : carrying.draft
    },
    carried: (speaker) => carriedOf(speaker).id,
    layer: (speaker) => {
      const layer = ai.team && speaker !== 'assistant' ? speakerOf(speaker).layer : undefined
      return layer ? t(layer) : undefined
    },
    propose: (speaker, slice, meta, within) => {
      const proposal = proposalOf(slice, { id: newProposalId(), title: meta.title || titleFrom(meta.reply, ''), page, registry, made: Date.now() })
      if (!proposal) return null
      if (!proposal.title) proposal.title = whatItHolds(proposal, slice.doc)
      // Those it was drawn over (the Assistant's, for an expert it consults) and those that added what it changes.
      const over = (meta.after ?? []).filter((id) => useReview.getState().proposals[id]?.status === 'proposed')
      const dependsOn = [...new Set([...over, ...dependenciesOf(proposal)])]
      Object.assign(proposal, {
        ...by(speaker, within),
        ...(meta.summary ? { summary: meta.summary } : {}),
        ...(meta.rationale ? { rationale: meta.rationale } : {}),
        ...(meta.answers.length > 0 ? { answers: meta.answers } : {}),
        ...(dependsOn.length > 0 ? { dependsOn } : {}),
      })
      addProposal(proposal)
      add({ role: 'proposal', text: proposal.id, ...by(speaker, within) })
      if (meta.replaces && meta.replaces !== proposal.id) setProposal(meta.replaces, { status: 'replaced', replacedBy: proposal.id })
      // Applied as it comes in full access (the composer's shield), undone from the foot of its turn;
      // else shown on the plan as soon as it is made (the owner's choice), the eye on its card hiding it.
      const mode = usePrefs.getState().ai.apply
      if (dependsOn.length === 0 && appliedAtOnce(mode) && approve(proposal.id)) setProposal(proposal.id, { auto: 'now' })
      // A sheet is on a page of its own, seen small on its card: there is nothing of it to show on the plan.
      else if (!sheetOf(proposal)) preview(proposal.id)
      const made = nodesOf(proposal)
      const now = useReview.getState().proposals[proposal.id]
      trace('card', { speaker, id: proposal.id, title: clip(proposal.title, 120), ops: slice.ops.length, added: made.added.length, changed: made.changed.length, removed: made.removed.length, problems: proposal.problems.map((p) => p.kind), status: now?.status, ...(now?.reason ? { reason: now.reason } : {}), ...(dependsOn.length > 0 ? { dependsOn } : {}) })
      return { id: proposal.id, title: proposal.title, status: useReview.getState().proposals[proposal.id]?.status ?? 'proposed' }
    },
    newId: (kind) => shortId(kind),
    pin,
    page,
    ...(assistantWork
      ? {
          watch: (speaker: SpeakerId, session: ChatSession) => watched(speaker, session),
          applied: (speaker: SpeakerId, ops, draft) => workApplied(ops, draft.doc, speaker),
          // A cursor for each speaker at work: experts consulted together each have theirs.
          working: (speaker: SpeakerId, draft: Draft | null) => {
            if (draft) workAs(speaker, page, draft.base, draft.doc, startPoint())
            else endWork(speaker)
          },
        }
      : {}),
  }

  const events: TeamEvents = {
    text: (speaker, within, delta) => write('assistant', speaker, within)(delta),
    // Each step of a model is an entry of its own: what it says before acting is drawn as a step of the work (`assistantThread.tsx`).
    step: (speaker, within) => void stepped.add(stepKey(speaker, within)),
    thinking: (speaker, within, delta) => write('thinking', speaker, within)(delta),
    activity: (speaker, within, kind, words, note) => {
      trace(kind === 'done' ? 'activity' : 'activity error', { speaker, words: clip(words, 300), ...(note ? { note } : {}) })
      // What it changed too, in its place among its steps: the line of the cursor said it late, then went (the owner saw the thread out of order).
      add({ role: kind === 'done' ? 'activity' : 'error', text: words, ...by(speaker, within) })
    },
    consultStart: (consult) => {
      trace('consult', { expert: consult.expert, id: consult.id, question: clip(consult.question, 300), needs: consult.needs.length })
      add({ role: 'consult', id: consult.id, text: consult.question, speaker: consult.expert })
    },
    consultEnd: (id, reply) => {
      trace('consult done', { id, reply: clip(reply, 200) })
      changeEntry(id, (e) => ({ ...e, done: true }))
    },
    need: (need, within) => {
      trace('need', { from: need.from, to: need.to, what: clip(need.what, 200) })
      useBoard.setState((s) => ({ needs: { ...s.needs, [need.id]: need } }))
      add({ role: 'need', text: need.id, ...by(need.from, within) })
    },
    needsDone: (ids) => ids.forEach((id) => setNeed(id, { status: 'done' })),
    report: (report, within) => {
      useBoard.setState((s) => ({ reports: { ...s.reports, [report.id]: report } }))
      add({ role: 'report', text: report.id, ...by(report.speaker, within) })
    },
    plan: (speaker, within, steps) => add({ role: 'plan', id: shortId('plan'), text: '', steps, ...by(speaker, within) }),
    note: (pinned, within) => {
      addNote(pinned)
      // The step of the speaker's latest plan that the note finishes.
      const who = pinned.speaker === 'assistant' ? undefined : pinned.speaker
      const plan = [...useChat.getState().entries].reverse().find((e) => e.role === 'plan' && e.speaker === who && e.within === within)
      const named = pinned.room ? useStore.getState().doc.nodes[pinned.room]?.name : undefined
      const next = plan?.steps ? stepDone(plan.steps, named ?? '', pinned.text) : null
      if (plan?.id && next) changeEntry(plan.id, (e) => ({ ...e, steps: next }))
    },
    usage: count,
    programme: (speaker, within, title, needs) => {
      const id = newProposalId()
      addProposal({ id, title: title || t('Programme'), status: 'proposed', page, problems: [], made: Date.now(), before: {}, after: {}, programme: needs, ...by(speaker, within) })
      add({ role: 'proposal', text: id, ...by(speaker, within) })
    },
  }

  useChat.setState((s) => ({ busy: true, meter: { ...s.meter, request: {} } }))
  // What the turn applies, its cards approved as they came, is one step of the undo history at its end.
  const mark = turnMark()
  abort = new AbortController()
  startTurn({ to: target, provider: ai.provider, model: (ai as unknown as Record<string, { model?: string } | undefined>)[ai.provider]?.model || undefined, apply: ai.apply, team: ai.team, words: clip(words, 400), ...(context.quiet ? { quiet: true } : {}) })
  let failed: string | undefined
  try {
    await runTeam(setup, { needs: { ...useBoard.getState().needs } }, target, words, events, abort.signal, seen, context)
  } catch (error) {
    failed = top.provider.describeError(error) || 'stopped'
    add({ role: 'error', text: top.provider.describeError(error) || t('Stopped.') })
  } finally {
    const ended = abort?.signal.aborted ? 'stopped' : failed ? 'failed' : undefined
    useChat.setState((s) => ({
      entries: s.entries.map((e, i) => (i === opened && e.role === 'user' ? { ...e, worked: Math.max(1, Math.round((Date.now() - (e.at ?? Date.now())) / 1000)), ...(ended ? { ended } : {}) } : e)),
    }))
    collapseTurn(mark)
    endTurn({ ...(failed ? { error: clip(failed, 300) } : {}), tokens: useChat.getState().meter.request })
    endWork()
    useChat.setState({ busy: false })
    abort = null
    remember()
  }
}

export function stop(): void {
  abort?.abort()
  platform.cancelClaudeCli?.()
}

/** Forgets the sessions and what the experts left, for another conversation. */
function leave(conversation?: Conversation): void {
  lives = {}
  carry = {}
  briefed = new Set(conversation?.briefed ?? [])
  useBoard.setState({ needs: conversation?.needs ?? {}, reports: conversation?.reports ?? {}, notes: conversation?.notes ?? [], to: 'assistant', hoveredNote: null, filter: null })
}

/** Starts an empty conversation. The one left stays among the earlier ones. */
export function newConversation(): void {
  if (useChat.getState().busy) return
  leave()
  useChat.setState({ current: newId(), entries: [], meter: emptyMeter() })
  setProposals({})
}

/** Goes back to an earlier conversation, to read it or carry it on. */
export function openConversation(id: string): void {
  const { conversations, busy, current } = useChat.getState()
  const conversation = conversations.find((c) => c.id === id)
  if (busy || !conversation || id === current) return
  leave(conversation)
  useChat.setState({ current: id, entries: conversation.entries, meter: emptyMeter() })
  // Its cards are checked against the drawing as it is now: many will be stale.
  setProposals(conversation.proposals ?? {})
}

/** Who made something and when, as approving a proposal writes it (`origin` on a node). */
export interface OriginMark {
  by: string
  at: string
  title?: string
}

/** The conversation and the card a mark of `origin` was written from, if they are still kept. */
export function proposalFrom(mark: OriginMark): { conversation: string; proposal: string } | null {
  const at = Date.parse(mark.at)
  if (!Number.isFinite(at)) return null
  const fits = (p: Proposal) => p.approved === at && p.title === mark.title
  const { current, conversations } = useChat.getState()
  const here = Object.values(useReview.getState().proposals).find(fits)
  if (here) return { conversation: current, proposal: here.id }
  for (const c of conversations) {
    const found = Object.values(c.proposals ?? {}).find(fits)
    if (found) return { conversation: c.id, proposal: found.id }
  }
  return null
}

/** Opens the conversation and shows the card a mark of `origin` was written from. */
export function showProposalFrom(mark: OriginMark): void {
  const found = proposalFrom(mark)
  if (!found) return
  if (found.conversation !== useChat.getState().current) openConversation(found.conversation)
  showPanel('assistant')
  // Once the panel has drawn the conversation.
  requestAnimationFrame(() => showCard(found.proposal))
}

/** Shows a card of the conversation open, scrolled to and given the focus. */
export function showCard(id: string): void {
  const card = document.querySelector<HTMLElement>(`[data-proposal="${CSS.escape(id)}"]`)
  card?.scrollIntoView({ block: 'nearest' })
  card?.focus({ preventScroll: true })
}

// A card approved, declined or undone, a need or a report changed, is kept with its conversation at once.
useReview.subscribe((s, before) => {
  if (s.proposals !== before.proposals && !useChat.getState().busy) remember()
})
useBoard.subscribe((s, before) => {
  if ((s.needs !== before.needs || s.reports !== before.reports) && !useChat.getState().busy) remember()
})

/** Forgets the current conversation for good. */
export function deleteConversation(): void {
  const { conversations, current, busy } = useChat.getState()
  if (busy) return
  const next = conversations.filter((c) => c.id !== current)
  useChat.setState({ conversations: next })
  storeConversations(next)
  prunePictures(new Set(next.map((c) => c.id)))
  newConversation()
}

/** The model the chosen provider is set to use; '' means the provider's own default. */
export function currentModel(ai: Prefs['ai']): string {
  return ai.provider === 'anthropic' ? ai.anthropic.model : ai.provider === 'claude-cli' ? ai.claudeCli.model : ai.provider === 'ollama' ? ai.ollama.model : ai.provider === 'test' ? ai.test.model : ai.compatible.model
}

/** Changes the model of the chosen provider. A conversation in progress carries on with the new one. */
export function setModel(model: string): void {
  const { ai } = usePrefs.getState()
  if (ai.provider === 'anthropic') setAiPrefs({ anthropic: { ...ai.anthropic, model } })
  else if (ai.provider === 'claude-cli') setAiPrefs({ claudeCli: { model } })
  else if (ai.provider === 'ollama') setAiPrefs({ ollama: { ...ai.ollama, model } })
  else if (ai.provider === 'test') setAiPrefs({ test: { model } })
  else setAiPrefs({ compatible: { ...ai.compatible, model } })
}

/** A model of another provider, chosen from the composer's picker: the provider becomes the one in use. */
export function chooseModel(provider: Prefs['ai']['provider'], model: string): void {
  makeCurrent(provider)
  setModel(model)
}

/** Whether a service is switched on (Preferences › AI): the one in use always is. */
export const isOn = (id: AiProvider, ai: Prefs['ai'] = usePrefs.getState().ai): boolean => id === ai.provider || ai.on.includes(id)

/**
 * Whether a service has what it needs to be asked for its models: Claude its key, the CLI the
 * desktop app, a service its address, the pretend model the dev server. Its model is chosen in the
 * composer's picker.
 */
export function reachable(id: AiProvider, ai: Prefs['ai'] = usePrefs.getState().ai): boolean {
  switch (id) {
    case 'anthropic':
      return ai.anthropic.apiKey !== ''
    case 'claude-cli':
      return platform.claudeCli !== undefined
    case 'ollama':
      return ai.ollama.baseUrl !== ''
    case 'compatible':
      // Its address alone is the default one, OpenAI's, which answers nothing without a key: set up once given a key or a model.
      return ai.compatible.baseUrl !== '' && (ai.compatible.apiKey !== '' || ai.compatible.model !== '')
    case 'test':
      return import.meta.env.DEV
  }
}

/** Puts a service in use, the one it replaces staying on if it was set up. */
function makeCurrent(id: AiProvider): void {
  const ai = usePrefs.getState().ai
  if (ai.provider === id) return
  const keep = isConfigured(ai) ? [ai.provider] : []
  setAiPrefs({ provider: id, on: [...ai.on.filter((other) => other !== id), ...keep] })
}

/**
 * Switches a service on or off (Preferences › AI). Switched on, it is put in use when the one in
 * use cannot answer (a first start, Claude with no key); switched off while in use, another one on
 * takes its place, one set up first. The last one on stays on: there is nothing to put in its place.
 */
export function switchService(id: AiProvider, on: boolean): void {
  const ai = usePrefs.getState().ai
  if (on) {
    if (isOn(id, ai)) return
    if (!isConfigured(ai)) setAiPrefs({ provider: id })
    else setAiPrefs({ on: [...ai.on, id] })
    return
  }
  if (id !== ai.provider) return setAiPrefs({ on: ai.on.filter((other) => other !== id) })
  const next = ai.on.find((other) => isConfigured({ ...ai, provider: other })) ?? ai.on[0]
  if (next) setAiPrefs({ provider: next, on: ai.on.filter((other) => other !== next) })
}

export type ModelChoice = [id: string, label: string]

/** The models that can be picked for the chosen provider. Services that can list theirs are asked. */
export async function listModels(ai: Prefs['ai']): Promise<ModelChoice[]> {
  const current = currentModel(ai)
  const withCurrent = (choices: ModelChoice[]) => (choices.some(([id]) => id === current) ? choices : [...choices, [current, current] as ModelChoice])
  if (ai.provider === 'anthropic') return withCurrent(CLAUDE_MODELS.map(([id, label]): ModelChoice => [id, t(label)]))
  if (ai.provider === 'claude-cli') {
    return withCurrent([
      ['', t('The CLI’s default model')],
      ['opus', 'Claude Opus'],
      ['sonnet', 'Claude Sonnet'],
      ['haiku', 'Claude Haiku'],
    ])
  }
  const ids = (await serviceModels(ai.provider === 'ollama' ? { ...ai.ollama, apiKey: '' } : ai.provider === 'test' ? devModel(ai) : ai.compatible)) ?? []
  return current === '' && ids.length > 0 ? ids.map((id): ModelChoice => [id, id]) : withCurrent(ids.map((id): ModelChoice => [id, id]))
}

/**
 * The models a service of the chat-completions protocol says it has (its `/models`), sorted, or
 * null when it cannot be reached or does not list them.
 */
export async function serviceModels(config: { baseUrl: string; apiKey: string }): Promise<string[] | null> {
  try {
    const headers: Record<string, string> = config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}
    const response = await http(`${config.baseUrl.replace(/\/+$/, '')}/models`, { method: 'GET', headers, body: '' }, new AbortController().signal)
    if (response.status < 200 || response.status >= 300) return null
    const listed = JSON.parse(response.body).data
    // Capped: the list comes from the service.
    return Array.isArray(listed) && listed.length > 0 ? listed.slice(0, 2000).map((m) => String(m?.id ?? m)).sort() : null
  } catch {
    return null
  }
}

/** How long a test of the connection waits for the model to answer. */
const TEST_WAIT = 60_000

/** A tool offered with the test, so that a model that cannot call tools, which the assistant needs, fails it. */
const TEST_TOOL = { name: 'check', description: 'Does nothing. Not needed to answer.', schema: { type: 'object', properties: {} } }

/**
 * Sends one short message to the model of the chosen provider, with one tool, and says whether it
 * answered: the address, the key, the model and its support of tools are all checked at once. It
 * costs a few tokens. The answer is a sentence for the person, never thrown.
 */
export async function testConnection(ai: Prefs['ai']): Promise<{ ok: boolean; message: string }> {
  if (!isConfigured(ai)) return { ok: false, message: t('Fill in the settings above first.') }
  const provider = createProvider(ai)
  const abort = new AbortController()
  const late = new Error('late')
  let timer: ReturnType<typeof setTimeout> | undefined
  const waited = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(late)
      abort.abort()
    }, TEST_WAIT)
  })
  const noAnswer = () => ({ ok: false, message: t('No answer after {seconds} seconds.', { seconds: String(TEST_WAIT / 1000) }) })
  try {
    const session = provider.createSession({ system: 'This is a test of the connection. Answer in one word.', tools: [TEST_TOOL] })
    await Promise.race([session.send({ text: 'Say OK.' }, { text: () => {} }, abort.signal), waited])
    const model = currentModel(ai)
    return { ok: true, message: model ? t('Connected: {model} answered.', { model }) : t('Connected: the model answered.') }
  } catch (error) {
    if (error === late) return noAnswer()
    // Said in Preferences, where sending the person to Preferences would make no sense.
    if (error instanceof Anthropic.AuthenticationError || (error instanceof HttpError && (error.status === 401 || error.status === 403))) return { ok: false, message: t('The API key was rejected.') }
    const message = provider.describeError(error)
    return message ? { ok: false, message } : noAnswer()
  } finally {
    clearTimeout(timer)
  }
}
