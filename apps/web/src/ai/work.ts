import { create } from 'zustand'
import { boundsOf, nodePrimitives, type Bounds, type Document, type Op, type Vec2 } from '@opencalque/core'
import { registry } from '../extensions'
import { t, tn } from '../i18n'
import type { ToolCall } from './types'
import type { SpeakerId } from './experts'

/*
 * The assistant seen at work: a cursor on the plan that goes where it reads, looks and changes, with
 * a label the app writes from the tool in use (never the model's words, so that it cannot say it
 * does something else), and what it drafts appearing as the cursor reaches it. Screen only: nothing
 * of it is in the drawing, the store or the history. `chat.ts` reports what happens; the layer over
 * the canvas (`canvas/AssistantLayer.tsx`) moves and paints it (`advance`).
 */

/** Where the cursor goes next, and what of the draft appears once it is there. */
interface Step {
  at: Vec2
  ids: string[]
  /** What the label says while the cursor goes there, when it is not what the model does now. */
  label?: string
}

/** The longest and shortest a move of the cursor takes, in ms; faster when steps wait, so that it is never a second late. */
const LONGEST = 1000
const SHORTEST = 150
/** How long the trail behind the cursor is, in ms. */
export const TRAIL = 600
/** The most steps waiting: past that, the oldest are taken at once. */
const MOST_WAITING = 400

/** What changes slowly, for React, of each cursor at work: on which page, what its label says, and whether its speaker still works. */
export interface CursorShown {
  page: string
  label: string
  active: boolean
}

/** The cursors shown, one for each speaker at work (the Assistant and the experts it consults, side by side), in the order they started. */
export const useWork = create(() => ({ cursors: {} as Partial<Record<SpeakerId, CursorShown>> }))

/** What changes at every frame of one cursor, kept out of React. */
interface Cursor {
  speaker: SpeakerId
  page: string
  /** The draft as it is now, and the drawing it started from. */
  draft: Document | null
  base: Document | null
  queue: Step[]
  revealed: Set<string>
  pos: Vec2 | null
  leg: { from: Vec2; to: Step; start: number; duration: number } | null
  trail: { p: Vec2; t: number }[]
  /** A ring opening under the cursor as it measures or checks, from that moment. */
  pulse: number
  /** The area it last looked at (`view_drawing`), outlined for a moment, and when. */
  flash: { area: Bounds; at: number } | null
  /** What the label says the model does now, shown again once the cursor has caught up with its edits. */
  said: string
  /** Its speaker is done, but the cursor has not yet been everywhere it edited. */
  closing: boolean
  /** When the cursor was done: it fades out after. */
  ended: number
  active: boolean
}

const cursors = new Map<SpeakerId, Cursor>()

/** How long the cursor takes to fade out once it is done, in ms. */
const FADE = 800

/** What the layer paints of one cursor at a moment. */
export interface WorkFrame {
  speaker: SpeakerId
  page: string
  label: string
  pos: Vec2
  trail: { p: Vec2; t: number }[]
  pulse: number
  /** How visible the cursor is, 1 while at work, down to 0 once it is over. */
  fade: number
  draft: Document | null
  base: Document | null
  revealed: ReadonlySet<string>
  /** At work and going nowhere: the model is thinking. */
  still: boolean
  flash: { area: Bounds; at: number } | null
}

/** How long the area looked at stays outlined, in ms. */
export const FLASH = 900

const centre = (b: Bounds): Vec2 => ({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 })

/** Where a node is drawn, its middle; null for one that draws nothing. */
function middleOf(doc: Document, id: string): Vec2 | null {
  const node = doc.nodes[id]
  if (!node) return null
  try {
    const b = boundsOf(nodePrimitives(node, { doc, registry, depth: 0 }))
    return b ? centre(b) : null
  } catch {
    return null
  }
}

/** Tells React what a cursor's label says and where it is. */
function show(cursor: Cursor, label?: string): void {
  const was = useWork.getState().cursors[cursor.speaker]
  const next = { page: cursor.page, label: label ?? was?.label ?? cursor.said, active: cursor.active }
  if (was && was.page === next.page && was.label === next.label && was.active === next.active) return
  useWork.setState((s) => ({ cursors: { ...s.cursors, [cursor.speaker]: next } }))
}

/**
 * The cursor of a speaker goes on, on that speaker's draft: started when it was not at work, from
 * where the Assistant's cursor is when there is one (an expert it consults comes out of it), else
 * from `at`.
 */
export function workAs(speaker: SpeakerId, page: string, base: Document, draft: Document, at: Vec2): void {
  const cursor = cursors.get(speaker)
  if (!cursor || !(cursor.active || cursor.closing)) return startWork(page, base, draft, cursors.get('assistant')?.pos ?? at, [], speaker)
  const said = t('Thinking…')
  Object.assign(cursor, { draft, base, page, closing: false, active: true, said })
  show(cursor, behind(cursor) ? undefined : said)
}

/** Starts the cursor of a speaker's work, from `at` (the middle of what is selected, or of the view), on `page`. */
export function startWork(page: string, base: Document, draft: Document, at: Vec2, shown: string[] = [], speaker: SpeakerId = 'assistant'): void {
  const said = t('Thinking…')
  const cursor: Cursor = { speaker, page, draft, base, queue: [], revealed: new Set<string>(shown), pos: at, leg: null, trail: [], pulse: 0, flash: null, said, closing: false, ended: 0, active: true }
  cursors.delete(speaker)
  cursors.set(speaker, cursor)
  show(cursor, said)
}

/**
 * Ends a speaker's work, or everyone's: the cursor finishes going where the edits were, then fades
 * away; what it drafted is left to the proposal's card.
 */
export function endWork(speaker?: SpeakerId): void {
  for (const cursor of cursors.values()) {
    if ((speaker && cursor.speaker !== speaker) || !cursor.active) continue
    cursor.active = false
    cursor.closing = true
    show(cursor)
  }
}

/** Whether the cursor still has somewhere to go. */
const behind = (cursor: Cursor) => cursor.leg !== null || cursor.queue.length > 0

const live = (speaker: SpeakerId): Cursor | undefined => {
  const cursor = cursors.get(speaker)
  return cursor?.active ? cursor : undefined
}

/** Says what the model does now; shown at once unless the cursor is still on its way to an edit. */
function label(cursor: Cursor, text: string): void {
  cursor.said = text
  if (!behind(cursor)) show(cursor, text)
}

/** The model of a speaker is thinking, or writing to the person. */
export function working(how: 'thinking' | 'writing', speaker: SpeakerId = 'assistant'): void {
  const cursor = live(speaker)
  if (cursor) label(cursor, how === 'thinking' ? t('Thinking…') : t('Writing…'))
}

/** What the label says of an edit: what most of its operations do. */
function editLabel(ops: unknown[]): string {
  const count = (op: string) => ops.filter((o) => (o as { op?: unknown })?.op === op).length
  const adds = count('add_node')
  const removes = count('remove_node')
  const changes = ops.length - adds - removes
  if (adds >= changes && adds >= removes && adds > 0) return tn(adds, 'adds {n} object', 'adds {n} objects')
  if (removes > changes) return tn(removes, 'removes {n} object', 'removes {n} objects')
  const changed = Math.max(changes, 1)
  return tn(changed, 'changes {n} object', 'changes {n} objects')
}

/** The model of a speaker asked for tools: the label says what, and the cursor goes to what they read or look at. */
export function workCalls(calls: ToolCall[], speaker: SpeakerId = 'assistant'): void {
  const cursor = live(speaker)
  if (!cursor || !cursor.draft) return
  const call = calls[0]
  if (!call) return
  const input = (call.input ?? {}) as Record<string, unknown>
  const say = (text: string) => label(cursor, text)
  switch (call.name) {
    case 'apply_operations':
      say(editLabel(Array.isArray(input.operations) ? input.operations : []))
      return
    case 'view_drawing': {
      say(t('looks at the plan'))
      const area = input.area as { x?: number; y?: number; width?: number; height?: number } | undefined
      // A sweep across what it looks at.
      if (area && [area.x, area.y, area.width, area.height].every((n) => typeof n === 'number')) {
        queue(cursor, { at: { x: area.x!, y: area.y! }, ids: [] }, { at: { x: area.x! + area.width!, y: area.y! + area.height! }, ids: [] })
        cursor.flash = { area: { minX: area.x!, minY: area.y!, maxX: area.x! + area.width!, maxY: area.y! + area.height! }, at: performance.now() }
      }
      return
    }
    case 'measure_drawing':
      say(t('measures'))
      cursor.pulse = performance.now()
      return
    case 'check_drawing':
      say(t('checks the drawing'))
      cursor.pulse = performance.now()
      return
    case 'view_image':
      say(t('looks at the picture'))
      return
    case 'consult_expert':
      say(calls.filter((c) => c.name === 'consult_expert').length > 1 ? t('brings in experts') : t('brings in an expert'))
      return
    case 'relay_need':
      say(t('passes on a need'))
      return
    case 'submit_proposal':
      say(t('proposes'))
      return
    case 'work_plan':
      say(t('plans its route'))
      return
    case 'note':
      say(t('writes a note'))
      cursor.pulse = performance.now()
      return
    case 'report_missing_feature':
      say(t('notes what the app lacks'))
      return
    case 'propose_programme':
      say(t('writes the programme'))
      return
    case 'make_trade_sheet':
      say(t('prepares a sheet'))
      return
    default: {
      say(t('reads the drawing'))
      const ids = Array.isArray(input.ids) ? input.ids.filter((id): id is string => typeof id === 'string').slice(0, 40) : []
      const draft = cursor.draft
      queue(cursor, ...ids.flatMap((id) => (middleOf(draft, id) ? [{ at: middleOf(draft, id)!, ids: [] }] : [])))
    }
  }
}

/** A speaker's draft took operations: its cursor goes to each thing they made, changed or removed, which appears as it gets there. */
export function workApplied(ops: Op[], draft: Document, speaker: SpeakerId = 'assistant'): void {
  const cursor = live(speaker)
  if (!cursor) return
  const before = cursor.draft
  cursor.draft = draft
  const ids = new Set<string>()
  for (const op of ops) {
    if (op.op === 'add_node' && typeof op.node.id === 'string') ids.add(op.node.id)
    else if (op.op === 'update_node' || op.op === 'remove_node') ids.add(op.id)
  }
  const steps: Step[] = []
  const said = editLabel(ops)
  for (const id of ids) {
    const at = middleOf(draft, id) ?? (before ? middleOf(before, id) : null) ?? (cursor.base ? middleOf(cursor.base, id) : null)
    if (at) steps.push({ at, ids: [id], label: said })
  }
  queue(cursor, ...steps)
}

function queue(cursor: Cursor, ...steps: Step[]): void {
  cursor.queue.push(...steps)
  // Values from the model drive this: capped.
  while (cursor.queue.length > MOST_WAITING) for (const id of cursor.queue.shift()!.ids) cursor.revealed.add(id)
}

/** Where a speaker's cursor is (the first shown when none is named), if it is shown. */
export const workPosition = (speaker?: SpeakerId): Vec2 | null => (speaker ? cursors.get(speaker)?.pos : [...cursors.values()][0]?.pos) ?? null

const fadeOf = (cursor: Cursor, now: number) => (cursor.active || cursor.closing ? 1 : Math.max(0, 1 - (now - cursor.ended) / FADE))

/** Whether a cursor still moves or fades, so that the layer keeps painting. */
export const moving = (now: number): boolean =>
  [...cursors.values()].some((c) => c.active || c.closing || (c.ended > 0 && now - c.ended < FADE) || c.trail.some((p) => now - p.t < TRAIL))

/** Moves one cursor to where it is at `now`; null once it has faded out. */
function step(cursor: Cursor, now: number, jump: boolean): WorkFrame | null {
  if (!cursor.pos) return null
  if (cursor.closing && !behind(cursor)) {
    cursor.closing = false
    cursor.ended = now
  }
  const fade = fadeOf(cursor, now)
  if (fade <= 0) return null
  if (jump) {
    while (cursor.queue.length > 0) {
      const next = cursor.queue.shift()!
      cursor.pos = next.at
      for (const id of next.ids) cursor.revealed.add(id)
    }
    cursor.leg = null
  } else {
    if (cursor.leg && now >= cursor.leg.start + cursor.leg.duration) {
      cursor.pos = cursor.leg.to.at
      for (const id of cursor.leg.to.ids) cursor.revealed.add(id)
      cursor.leg = null
    }
    if (!cursor.leg && cursor.queue.length > 0) {
      const to = cursor.queue.shift()!
      const distance = Math.hypot(to.at.x - cursor.pos.x, to.at.y - cursor.pos.y)
      // Faster when steps wait: never more than a second behind what it does.
      const duration = Math.max(SHORTEST / Math.max(1, cursor.queue.length / 4), Math.min(LONGEST / (1 + cursor.queue.length), SHORTEST + Math.sqrt(distance) * 4))
      cursor.leg = { from: cursor.pos, to, start: now, duration }
      if (to.label) show(cursor, to.label)
    }
    // Caught up: the label says again what the model does.
    if (!cursor.leg && cursor.active) show(cursor, cursor.said)
    if (cursor.leg) {
      const k = Math.min(1, (now - cursor.leg.start) / cursor.leg.duration)
      // Eased in and out.
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2
      cursor.pos = { x: cursor.leg.from.x + (cursor.leg.to.at.x - cursor.leg.from.x) * e, y: cursor.leg.from.y + (cursor.leg.to.at.y - cursor.leg.from.y) * e }
    }
    cursor.trail.push({ p: cursor.pos, t: now })
    while (cursor.trail.length > 0 && now - cursor.trail[0].t > TRAIL) cursor.trail.shift()
  }
  const still = !jump && cursor.active && !behind(cursor)
  const shown = useWork.getState().cursors[cursor.speaker]
  return {
    speaker: cursor.speaker,
    page: cursor.page,
    label: shown?.label ?? cursor.said,
    pos: cursor.pos,
    trail: jump ? [] : cursor.trail,
    pulse: cursor.pulse,
    fade,
    draft: cursor.draft,
    base: cursor.base,
    revealed: cursor.revealed,
    still,
    flash: cursor.flash,
  }
}

/**
 * Moves every cursor to where it is at `now` and says what to paint of each, in the order they
 * started. With `jump` (reduced motion), they go from step to step at once, with no trail. A cursor
 * faded out is forgotten.
 */
export function advance(now: number, jump: boolean): WorkFrame[] {
  const frames: WorkFrame[] = []
  const gone: SpeakerId[] = []
  for (const cursor of cursors.values()) {
    const frame = step(cursor, now, jump)
    if (frame) frames.push(frame)
    else if (!cursor.active && !cursor.closing) gone.push(cursor.speaker)
  }
  if (gone.length > 0) {
    for (const speaker of gone) cursors.delete(speaker)
    useWork.setState((s) => {
      const left = { ...s.cursors }
      for (const speaker of gone) delete left[speaker]
      return { cursors: left }
    })
  }
  return frames
}
