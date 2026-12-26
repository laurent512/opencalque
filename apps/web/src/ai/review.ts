import { create } from 'zustand'
import type { Op } from '@opencalque/core'
import { t } from '../i18n'
import { apply, applyOrThrow, collapseHistory, editedWith, useStore, type Step } from '../store'
import type { SpeakerId } from './experts'
import { changeBetween, mergeChanges, originOps, stillFits, undoOps, type Proposal, type ProposalStatus } from './proposals'
import { conflictsAmong, type Conflict } from './conflicts'
import { registry } from '../extensions'
import { trace } from './trace'

/*
 * The proposals of the conversation open in the Assistant panel, on the editor's side: approving one
 * (one step of the undo history, with who proposed what written on what it added and changed),
 * declining it, undoing it from its card, and keeping each card's state true to the drawing: a card
 * goes stale when what it changes was changed since, and follows Ctrl+Z and Ctrl+Y. What a turn
 * applied is one step at its end (`collapseTurn`), undone together from under it or from a message
 * on (`undoTogether`, the owner's choice, as an assistant of code is). Which card is
 * previewed on the plan is here too; the canvas draws it (`canvas/proposalLayer.ts`).
 */

export const useReview = create(() => ({
  /** The proposals of the conversation open, by id. */
  proposals: {} as Record<string, Proposal>,
  /** The proposal shown on the plan, if one is. */
  previewing: null as string | null,
  /** A second proposal shown with it, to see two in conflict together ("See both"). */
  previewingWith: null as string | null,
  /** The conflicts among the proposals waiting, on each card (`conflicts.ts`), found again when a card comes or is decided. */
  conflicts: {} as Record<string, Conflict[]>,
  /** The card under the pointer, whose proposal is outlined on the plan. */
  hovered: null as string | null,
  /** The things a line of a card is about, under the pointer: lit on the plan over the preview. */
  lit: null as string[] | null,
}))

/** For each proposal approved in this session, the operations of its step: how Ctrl+Z is followed. */
const stepOf = new Map<string, Op[]>()
/** For each proposal undone with others (`undoTogether`), the operations of that step. */
const undoneBy = new Map<string, Op[]>()
const get = () => useReview.getState()

/** Changes one proposal. */
export function setProposal(id: string, patch: Partial<Proposal>): void {
  const proposal = get().proposals[id]
  if (proposal) useReview.setState({ proposals: { ...get().proposals, [id]: { ...proposal, ...patch } } })
}

/** Puts in the proposals of another conversation (or none), forgetting what was shown. */
export function setProposals(proposals: Record<string, Proposal>): void {
  stepOf.clear()
  undoneBy.clear()
  useReview.setState({ proposals, previewing: null, previewingWith: null })
  checkProposals()
  checkConflicts()
}

/** Adds a proposal just made. */
export function addProposal(proposal: Proposal): void {
  useReview.setState({ proposals: { ...get().proposals, [proposal.id]: proposal } })
  checkConflicts()
}

/** Finds again the conflicts among the proposals waiting, against the drawing as it is. */
export function checkConflicts(): void {
  const found = conflictsAmong(Object.values(get().proposals), useStore.getState().doc, registry)
  useReview.setState({ conflicts: found })
}

/** The conflicts of a proposal with others waiting. */
export const conflictsOf = (id: string): Conflict[] => get().conflicts[id] ?? []

/**
 * The proposals waiting, in the order to approve them: each after those it goes on from, else in
 * the order they were made (the order the Assistant brought the experts in). Programmes are left
 * out: they change nothing in the drawing.
 */
export function approvalOrder(): Proposal[] {
  const waitingNow = Object.values(get().proposals)
    .filter((p) => p.status === 'proposed' && p.ops && !p.programme)
    .sort((a, b) => a.made - b.made)
  const ids = new Set(waitingNow.map((p) => p.id))
  const out: Proposal[] = []
  const done = new Set<string>()
  const visit = (p: Proposal, depth = 0) => {
    if (done.has(p.id) || depth > waitingNow.length) return
    for (const id of p.dependsOn ?? []) if (ids.has(id)) visit(get().proposals[id], depth + 1)
    done.add(p.id)
    out.push(p)
  }
  for (const p of waitingNow) visit(p)
  return out
}

/**
 * Approves every proposal waiting, in the order to approve them (`approvalOrder`), stopping at the
 * first one in conflict or that cannot be approved: those are the person's to look at. Says how
 * many were approved and which one it stopped at.
 */
export function approveAll(): { approved: number; stoppedAt: string | null } {
  let approved = 0
  for (const proposal of approvalOrder()) {
    const now = get().proposals[proposal.id]
    if (now?.status !== 'proposed') continue
    if (conflictsOf(proposal.id).length > 0 || !approve(proposal.id)) return { approved, stoppedAt: proposal.id }
    approved++
  }
  return { approved, stoppedAt: null }
}

/** Who made a proposal: the Assistant when it does not say. */
export const speakerOfProposal = (proposal: Proposal): SpeakerId => proposal.speaker ?? 'assistant'

/** The latest proposal of a speaker still waiting for the person and fitting the drawing: what its next message carries on. */
export function waiting(speaker: SpeakerId = 'assistant'): Proposal | null {
  const { proposals } = get()
  return (
    Object.values(proposals)
      .filter((p) => p.status === 'proposed' && p.ops && speakerOfProposal(p) === speaker && !waitsOn(p) && !p.programme)
      .sort((a, b) => b.made - a.made)[0] ?? null
  )
}

/** The proposals a proposal goes on from that are not applied yet: it waits for them. */
export function waitsOn(proposal: Proposal): Proposal[] {
  const { proposals } = get()
  return (proposal.dependsOn ?? []).map((id) => proposals[id]).filter((p): p is Proposal => !!p && p.status !== 'applied')
}

/** What approving a proposal writes as who made it, and when. */
const markOf = (proposal: Proposal, at: number) => ({ by: speakerOfProposal(proposal) === 'assistant' ? 'assistant' : `expert:${proposal.speaker}`, at: new Date(at).toISOString(), title: proposal.title })

/**
 * Applies a proposal to the drawing as one step of the undo history, with who proposed what written
 * on what it added and changed (`origin`). A proposal whose things were changed since goes stale
 * rather than undo those changes; one the drawing refuses fails, saying why.
 */
export function approve(id: string): boolean {
  const proposal = get().proposals[id]
  if (!proposal || proposal.status !== 'proposed') return false
  // A programme changes nothing in the drawing: approved, it is given to every expert.
  if (proposal.programme) {
    setProposal(id, { status: 'applied', approved: Date.now() })
    return true
  }
  if (!proposal.ops || waitsOn(proposal).length > 0) return false
  const { doc } = useStore.getState()
  if (!stillFits(proposal, doc)) {
    setProposal(id, { status: 'stale' })
    return false
  }
  const at = Date.now()
  // Taken before it is applied: the drawing changed, the conflicts are worked out again without it.
  const overruled = conflictsOf(id).map((conflict) => conflict.with)
  try {
    // What it makes, the rooms and the doors that follow included, to know what to write `origin` on.
    const made = changeBetween(doc, editedWith(doc, proposal.ops).doc)
    applyOrThrow([...proposal.ops, ...originOps(made, markOf(proposal, at))])
  } catch (error) {
    setProposal(id, { status: 'failed', reason: (error as Error).message.split('\n')[0].slice(0, 300) })
    trace('card refused', { card: id, reason: (error as Error).message.split('\n')[0].slice(0, 300) })
    return false
  }
  const after = useStore.getState()
  const step = after.past.at(-1)
  if (step) stepOf.set(id, step.ops)
  // Approved anyway, over the cards it was in conflict with: those are out of date while it is applied.
  for (const other of overruled) if (get().proposals[other]?.status === 'proposed') setProposal(other, { status: 'stale', overruledBy: id })
  setProposal(id, { status: 'applied', approved: at, applied: changeBetween(doc, after.doc), reason: undefined })
  if (get().previewing === id || get().previewingWith === id) closePreview()
  checkProposals()
  checkConflicts()
  return true
}

/** Where the undo history is as a turn starts: its last step, found again however the history grew. */
export const turnMark = (): Step | undefined => useStore.getState().past.at(-1)

/**
 * Makes what a turn applied one step of the undo history, so that one Ctrl+Z undoes the request:
 * every step since `mark` merged, when each is one of the turn's cards approved as it came (a change
 * the person made meanwhile stays a step of its own, and the turn's steps with it).
 */
export function collapseTurn(mark: Step | undefined): void {
  const { past } = useStore.getState()
  const at = mark ? past.lastIndexOf(mark) + 1 : 0
  // The step it started from fell out of the history: what came after cannot be told apart.
  if (mark && at === 0) return
  const since = past.slice(at)
  const approvals = [...stepOf.entries()].filter(([, ops]) => since.some((step) => step.ops === ops))
  if (since.length < 2 || approvals.length < since.length) return
  const merged = collapseHistory(at)
  if (!merged) return
  trace('one undo step', { steps: since.length, ops: merged.ops.length })
  for (const [id] of approvals) stepOf.set(id, merged.ops)
  checkProposals()
}

/**
 * Undoes applied proposals together, as one step of the undo history (Ctrl+Z puts them back): a
 * turn's, from under it, or those of every turn from a message on (↺). False when the drawing no
 * longer holds what they made, changed since by the person or a later request: putting things back
 * would undo that too.
 */
export function undoTogether(ids: readonly string[]): boolean {
  const applied = ids
    .map((id) => get().proposals[id])
    .filter((p): p is Proposal => p?.status === 'applied' && !!p.applied && !p.programme)
    .sort((a, b) => (a.approved ?? 0) - (b.approved ?? 0))
  if (applied.length === 0) return false
  const ops = undoOps(mergeChanges(applied.map((p) => p.applied!)), useStore.getState().doc)
  if (!ops || ops.length === 0 || !apply(ops)) return false
  const step = useStore.getState().past.at(-1)
  trace('undone together', { cards: applied.map((p) => p.id), ops: ops.length })
  for (const proposal of applied) {
    if (step) undoneBy.set(proposal.id, step.ops)
    setProposal(proposal.id, { status: 'undone' })
  }
  checkProposals()
  checkConflicts()
  return true
}

/** Declines a proposal: it stays in the conversation, folded to a line, and can be opened again. Those that go on from it are declined with it. */
export function decline(id: string): void {
  const proposal = get().proposals[id]
  if (!proposal || (proposal.status !== 'proposed' && proposal.status !== 'stale' && proposal.status !== 'failed')) return
  trace('declined', { card: id })
  setProposal(id, { status: 'declined' })
  if (get().previewing === id || get().previewingWith === id) closePreview()
  for (const other of Object.values(get().proposals)) if (other.dependsOn?.includes(id)) decline(other.id)
  checkConflicts()
}

/** Why the person declined a proposal, said on its card after declining; told to its speaker with the next message. */
export function setDeclineReason(id: string, reason: string): void {
  const proposal = get().proposals[id]
  if (proposal?.status === 'declined') setProposal(id, { declineReason: reason.trim().slice(0, 500) || undefined, told: undefined })
}

/** A proposal declined or undone, waiting again for the person; stale at once when the drawing changed since. */
export function reopen(id: string): void {
  const proposal = get().proposals[id]
  if (!proposal?.ops || (proposal.status !== 'declined' && proposal.status !== 'undone')) return
  setProposal(id, { status: stillFits(proposal, useStore.getState().doc) ? 'proposed' : 'stale', overruledBy: undefined })
  checkConflicts()
}

/** The proposal shown on the plan, or another one, or none (`id` null); `also` a second one shown with it. */
export function preview(id: string | null, also: string | null = null): void {
  useReview.setState({ previewing: id, previewingWith: id ? also : null })
}

/** Shows two proposals in conflict on the plan together, each in its speaker's colour. */
export const previewBoth = (id: string, other: string) => preview(id, other)

export const closePreview = () => preview(null)

export function togglePreview(id: string): void {
  preview(get().previewing === id && !get().previewingWith ? null : id)
}

/** What a card says of a proposal that could not be applied. */
export const failedReason = (proposal: Proposal) => proposal.reason ?? t('The drawing refused it.')

/**
 * Brings each card in line with the drawing and its history: a proposal waiting goes stale when
 * what it changes was changed, and back when that is undone; an applied one follows Ctrl+Z and
 * Ctrl+Y. Run after every change of the drawing: it looks only at what each proposal touches.
 */
export function checkProposals(): void {
  const { doc, past, future } = useStore.getState()
  const changed: Record<string, ProposalStatus> = {}
  // Those applied first: whether a card overruled by one of them is back depends on it. Ctrl+Z on
  // an approval puts the card back among those to decide on (its step kept, for Ctrl+Y); on one
  // applied as it came, undoes it, as Undo under its turn does. Ctrl+Z on that Undo puts it back.
  const settled: ProposalStatus[] = ['applied', 'undone', 'proposed', 'stale']
  for (const proposal of Object.values(get().proposals)) {
    const step = stepOf.get(proposal.id)
    if (!step || !settled.includes(proposal.status)) continue
    const undone = undoneBy.get(proposal.id)
    let status = proposal.status
    if (future.some((s) => s.ops === step)) status = proposal.auto ? 'undone' : status === 'stale' ? 'stale' : 'proposed'
    else if (past.some((s) => s.ops === step)) status = undone && past.some((s) => s.ops === undone) ? 'undone' : 'applied'
    if (status !== proposal.status) changed[proposal.id] = status
  }
  const statusOf = (id: string) => changed[id] ?? get().proposals[id]?.status
  for (const proposal of Object.values(get().proposals)) {
    let status = changed[proposal.id] ?? proposal.status
    if (status !== 'proposed' && status !== 'stale') continue
    // Out of date while the card approved over it is applied; back when that one is undone.
    const overruled = proposal.overruledBy && statusOf(proposal.overruledBy) === 'applied'
    if (overruled) status = 'stale'
    // One that goes on from others not yet applied waits for them, rather than going stale.
    else if (proposal.ops && waitsOn(proposal).length === 0) status = stillFits(proposal, doc) ? 'proposed' : 'stale'
    if (status !== proposal.status) changed[proposal.id] = status
  }
  if (Object.keys(changed).length === 0) return
  const proposals = { ...get().proposals }
  // `overruledBy` stays: the card goes out of date again if the one approved over it is redone.
  for (const [id, status] of Object.entries(changed)) proposals[id] = { ...proposals[id], status }
  const { previewing, previewingWith } = get()
  const open = (id: string | null) => (id && proposals[id]?.status === 'proposed' ? id : null)
  useReview.setState({ proposals, previewing: open(previewing), previewingWith: open(previewing) ? open(previewingWith) : null })
  checkConflicts()
}

// Every change of the drawing or of its history may change what a card can do.
useStore.subscribe((s, before) => {
  // Not at each step of a gesture: once it is over.
  if (s.base) return
  if (s.doc !== before.doc || s.past !== before.past || s.future !== before.future) checkProposals()
})
