import { useMemo } from 'react'
import { showPanel } from '../dock'
import { useBoard } from '../ai/board'
import { speakerOf, type SpeakerId } from '../ai/experts'
import { speakerOfProposal, useReview } from '../ai/review'
import type { PlanNote } from '../ai/team'
import { t } from '../i18n'
import { usePrefs } from '../prefs'
import { useStore } from '../store'
import { SpeakerIconOf, useWho } from '../panels/speakers'

/*
 * The notes the experts pin on the plan as they go room by room (spec §8.3): a small bubble in the
 * colour of who wrote it, by the room it is about. Over the canvas, in pixels of the screen, never
 * in the drawing. They show while their expert has a proposal waiting, or always with
 * View › Experts' notes; zoomed far out, the notes of a place fold to a dot. Pointed at, a note
 * lights its room; a click finds its expert's card in the panel.
 */

/** Below this zoom (pixels a millimetre), the notes of a place fold to a dot of their colour: there is no room to read them. */
const FOLDED_BELOW = 0.025
/** Notes closer than this, in pixels, are stacked under one another. */
const NEAR = 28
/** Most notes shown at once: the latest. */
const SHOWN = 80

/** The card a note goes with: the latest of its expert still waiting. */
function cardOf(speaker: SpeakerId): string | null {
  const waiting = Object.values(useReview.getState().proposals)
    .filter((p) => p.status === 'proposed' && speakerOfProposal(p) === speaker)
    .sort((a, b) => b.made - a.made)
  return waiting[0]?.id ?? null
}

/** Lights on the plan what a note is about: what its expert's card changes in its room, else the room. */
function light(note: PlanNote): void {
  const card = cardOf(note.speaker)
  const proposal = card ? useReview.getState().proposals[card] : undefined
  const name = note.room ? useStore.getState().doc.nodes[note.room]?.name : undefined
  const ids = proposal?.rooms?.find((r) => r.name === name)?.ids ?? (note.room ? [note.room] : [])
  useBoard.setState({ hoveredNote: note.id })
  useReview.setState({ lit: ids, ...(useReview.getState().previewing ? {} : { hovered: card }) })
}

function unlight(note: PlanNote): void {
  if (useBoard.getState().hoveredNote !== note.id) return
  useBoard.setState({ hoveredNote: null })
  useReview.setState({ lit: null, ...(useReview.getState().previewing ? {} : { hovered: null }) })
}

/** Shows a note's card in the panel. */
function findCard(note: PlanNote): void {
  const id = cardOf(note.speaker)
  if (!id) return
  showPanel('assistant')
  requestAnimationFrame(() => {
    const card = document.querySelector<HTMLElement>(`[data-proposal="${CSS.escape(id)}"]`)
    card?.scrollIntoView({ block: 'nearest' })
    card?.focus({ preventScroll: true })
  })
}

export function NotesLayer() {
  const notes = useBoard((s) => s.notes)
  const page = useStore((s) => s.page)
  const view = useStore((s) => s.view)
  const viewport = useStore((s) => s.viewport)
  const always = usePrefs((p) => p.expertNotes)
  // Who has a card waiting, as one string so that the layer is drawn again only when that changes.
  const pending = useReview((s) =>
    [...new Set(Object.values(s.proposals).flatMap((p) => (p.status === 'proposed' ? [speakerOfProposal(p)] : [])))].sort().join(' '),
  )
  const stacks = useMemo(() => {
    const waiting = new Set(pending.split(' '))
    const shown = notes.filter((n) => n.page === page && (always || waiting.has(n.speaker))).slice(-SHOWN)
    const out: { x: number; y: number; notes: PlanNote[] }[] = []
    for (const note of shown) {
      const x = note.at.x * view.zoom + view.x
      const y = note.at.y * view.zoom + view.y
      if (x < -200 || y < -100 || x > viewport.width + 50 || y > viewport.height + 50) continue
      const near = out.find((s) => Math.abs(s.x - x) < NEAR && Math.abs(s.y - y) < NEAR)
      if (near) near.notes.push(note)
      else out.push({ x, y, notes: [note] })
    }
    return out
  }, [notes, page, view, viewport, always, pending])
  if (stacks.length === 0) return null
  const folded = view.zoom < FOLDED_BELOW
  return (
    <div className="notes-layer">
      {stacks.map((stack) => (
        <div key={stack.notes[0].id} className={`note-stack${folded ? ' folded' : ''}`} style={{ left: stack.x, top: stack.y }}>
          {folded ? <NoteDot notes={stack.notes} /> : stack.notes.map((note) => <NoteBubble key={note.id} note={note} />)}
        </div>
      ))}
    </div>
  )
}

function NoteBubble({ note }: { note: PlanNote }) {
  const style = useWho(note.speaker)
  return (
    <button
      type="button"
      className={`note-bubble ${note.tone}`}
      style={style}
      title={`${t(speakerOf(note.speaker).name)} · ${note.text}`}
      onMouseEnter={() => light(note)}
      onMouseLeave={() => unlight(note)}
      onClick={() => findCard(note)}
    >
      <SpeakerIconOf id={note.speaker} size={11} />
      <span>{note.text}</span>
    </button>
  )
}

function NoteDot({ notes }: { notes: PlanNote[] }) {
  const style = useWho(notes[0].speaker)
  return (
    <button type="button" className="note-dot" style={style} title={notes.map((n) => `${t(speakerOf(n.speaker).name)} · ${n.text}`).join('\n')} onClick={() => findCard(notes[0])}>
      {notes.length > 1 ? notes.length : ''}
    </button>
  )
}
