import type { ReactNode } from 'react'
import { create } from 'zustand'

/**
 * The windows laid over the editor, and the message shown at its foot. They are no part of the
 * drawing or of what is being done to it, so they live apart from the editor's store; opening a
 * drawing closes them all (`loadDocument`).
 */
interface Windows {
  welcomeOpen: boolean
  preferencesOpen: boolean
  /** The page Preferences opens on next, when something asked for one; otherwise the one it was left on. */
  preferencesPage: string | null
  exportOpen: boolean
  /** Whether the export window was opened for what is selected (Export the selection…): its papers as a PDF, or the objects alone. */
  exportSelection: boolean
  /** Whether File › Drawing settings is open. */
  drawingSettingsOpen: boolean
  aboutOpen: boolean
  /** Whether the Feedback window is open (`Feedback.tsx`): a new report, and those sent from here with their answers. */
  feedbackOpen: boolean
  /** The report sent from here that it shows, with its answers; null for a new report. */
  feedbackReport: number | null
  /** What a new report starts with, written by an expert that met a limit of the app (`ReportCard`); taken by the window as it opens. */
  feedbackDraft: { kind: 'bug' | 'idea'; title: string; description: string } | null
  /** Whether the object library is open. */
  warehouse: 'components' | null
  /** What is asked before it is done (`ask`), while its window is open. */
  question: Question | null
  /** Whether the window that sends the selection to another page is open (`SendToPageWindow`). */
  sendToPage: boolean
  toast: string | null
  /** The placements of an entry of the Components panel (a component, or a model of parametric objects: `entries.ts`) being gone through one by one (`InstanceBar`), and the one shown. */
  browsing: { entry: string; current: string } | null
}

/** Something to be done once the user says yes: what the window says, and the button that does it. */
export interface Question {
  title: string
  message: string
  /** The words on the button that does it, such as "Delete". */
  action: string
  /** A choice to make before it is done, under the message (what is made of a material deleted is made of after). */
  body?: ReactNode
  run: () => void
  /** How the button that does it looks: red for what takes something away (the default), blue for what keeps it (Save). */
  tone?: 'danger' | 'accent'
  /** A second way to go on, between Cancel and the action: Don't save, beside Save. */
  other?: { action: string; run: () => void }
  /** Called when nothing is done: Cancel, Escape, a press beside the window, or the window closed by something else. */
  cancel?: () => void
}

const CLOSED: Windows = { welcomeOpen: false, preferencesOpen: false, preferencesPage: null, exportOpen: false, exportSelection: false, drawingSettingsOpen: false, aboutOpen: false, feedbackOpen: false, feedbackReport: null, feedbackDraft: null, warehouse: null, question: null, sendToPage: false, toast: null, browsing: null }

export const useWindows = create<Windows>(() => CLOSED)

/** Closes every window and lets the message go. */
export function closeWindows(): void {
  useWindows.setState(CLOSED)
}

/** Asks before doing something that takes more away than it seems (`QuestionWindow`): it is done only on yes. */
export function ask(question: Question): void {
  useWindows.setState({ question })
}

/** Shows a message at the foot of the editor for a few seconds. */
export function toast(message: string): void {
  useWindows.setState({ toast: message })
  setTimeout(() => useWindows.getState().toast === message && useWindows.setState({ toast: null }), 4000)
}
