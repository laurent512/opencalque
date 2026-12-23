import { create } from 'zustand'

/**
 * The note of what to try that the dev server was given (`apps/web/devNote.ts`, `--note <file>`),
 * for the What to try window (`DevNoteWindow.tsx`). Followed under the dev server only, never in a
 * build. `given` says whether the server was given a note; `text` is null while its file does not
 * exist; `open` whether the window is shown (View › What to try).
 */
export const useDevNote = create(() => ({ given: false, text: null as string | null, open: false }))

interface Note {
  given: boolean
  text: string | null
}

const take = (note: Note) => ({ given: note.given === true, text: typeof note.text === 'string' ? note.text : null })

let asked: Promise<Note | null> | null = null
/** The note as the dev server has it at start, asked once. Null from a server without the plugin (an old one still running). */
const first = () =>
  (asked ??= fetch(`${location.origin}/__dev-note`, { cache: 'no-store' })
    .then(async (response) => take(await response.json()))
    .catch(() => null))

/** Whether the dev server was given a note: the editor is then being tried, and starts without its welcome window (`startUp`). */
export const noteGiven = async (): Promise<boolean> => (await first())?.given === true

let watching = false

/** Asks the dev server for its note, shows the window when there is one, and follows the file as it changes. */
export async function watchDevNote(): Promise<void> {
  if (watching) return
  watching = true
  import.meta.hot?.on('opencalque:note', (note: Note) => useDevNote.setState(take(note)))
  const note = await first()
  if (note) useDevNote.setState({ ...note, open: note.given })
}

/** A note as the window shows it: its first heading as its title, its list as the steps, the rest said before them. */
export function stepsOf(text: string): { title: string | null; intro: string[]; steps: string[] } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let title: string | null = null
  const intro: string[] = []
  const steps: string[] = []
  let paragraph: string[] = []
  const endParagraph = () => {
    if (paragraph.length) intro.push(paragraph.join('\n'))
    paragraph = []
  }
  for (const line of lines) {
    const heading = line.match(/^ {0,3}#{1,6} +(.*?) *#* *$/)
    const item = line.match(/^ {0,3}(?:[-*+]|\d{1,9}[.)]) +(.*)$/)
    if (heading && title === null && steps.length === 0) {
      endParagraph()
      title = heading[1]
    } else if (item) {
      endParagraph()
      steps.push(item[1])
    } else if (!line.trim()) {
      endParagraph()
    } else if (steps.length) {
      // A step written on several lines, or said after the steps: part of the last one.
      steps[steps.length - 1] += `\n${line.trim()}`
    } else {
      paragraph.push(line)
    }
  }
  endParagraph()
  return { title, intro, steps }
}
