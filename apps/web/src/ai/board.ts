import { create } from 'zustand'
import type { SpeakerId } from './experts'
import type { Need, PlanNote, Report } from './team'

/*
 * What the experts leave in the conversation open besides what they say and propose: the needs
 * they send one another, the features they offer to report, the notes they pin on the plan, and
 * whom the person writes to (the "To" chip of the composer). Kept with the conversation
 * (`chat.ts`); the notes and the cursor are of the screen only, never in the drawing.
 */

export const useBoard = create(() => ({
  needs: {} as Record<string, Need>,
  reports: {} as Record<string, Report>,
  notes: [] as PlanNote[],
  /** Whom the next message goes to. */
  to: 'assistant' as SpeakerId,
  /** The note under the pointer, whose objects are lit on the plan. */
  hoveredNote: null as string | null,
  /** Whether the picker of experts is open over the composer ("To" chip, `/experts`, `assistant.chooseExpert`). */
  picking: false,
  /** The speaker whose words and cards alone the conversation shows, from its pill at the head of the panel; null for all. */
  filter: null as SpeakerId | null,
}))

/** Changes a need. */
export function setNeed(id: string, patch: Partial<Need>): void {
  const need = useBoard.getState().needs[id]
  if (need) useBoard.setState((s) => ({ needs: { ...s.needs, [id]: { ...need, ...patch } } }))
}

/** Changes a report. */
export function setReport(id: string, patch: Partial<Report>): void {
  const report = useBoard.getState().reports[id]
  if (report) useBoard.setState((s) => ({ reports: { ...s.reports, [id]: { ...report, ...patch } } }))
}

/** Most notes kept in a conversation: the oldest go. */
const NOTES_KEPT = 200

/** Pins a note: one of the same speaker about the same room replaces it (the old one stays readable in the conversation). */
export function addNote(note: PlanNote): void {
  useBoard.setState((s) => ({ notes: [...s.notes.filter((n) => !(n.speaker === note.speaker && note.room !== undefined && n.room === note.room)), note].slice(-NOTES_KEPT) }))
}

/** Whom the next message goes to. */
export const writeTo = (to: SpeakerId) => useBoard.setState({ to })
