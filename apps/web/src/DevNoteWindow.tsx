import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ChevronDown, ChevronUp, GripVertical, X } from 'lucide-react'
import { stepsOf, useDevNote, watchDevNote } from './devNote'
import { Markdown } from './feedback/MyReports'
import { t } from './i18n'
import './DevNoteWindow.css'

/** Where the window was last put, on this computer (the dev server's port is its own origin). */
const PLACE_KEY = 'opencalque.devNote.place'
const WIDTH = 340
/** How much of the window stays on screen when it is dragged off an edge. */
const KEEP = 60

interface Place {
  x: number
  y: number
}

const kept = (place: Place): Place => ({
  x: Math.min(Math.max(place.x, KEEP - WIDTH), window.innerWidth - KEEP),
  y: Math.min(Math.max(place.y, 0), window.innerHeight - 40),
})

function firstPlace(): Place {
  try {
    const saved = JSON.parse(localStorage.getItem(PLACE_KEY) ?? 'null')
    if (typeof saved?.x === 'number' && typeof saved?.y === 'number') return kept(saved)
  } catch {
    // Unreadable: the place it starts at.
  }
  // Over the drawing, near its upper right, clear of the panels.
  return kept({ x: window.innerWidth - WIDTH - 330, y: 90 })
}

/**
 * What to try in the editor being served, from the note the dev server was given (`devNote.ts`): a
 * card floating over the editor, which stays usable under it, dragged by its head wherever it is
 * in the way least, its steps numbered one under the other, scrolled when they are many, folded to
 * its head, closed with its cross and opened again from View › What to try. The dev server's only.
 */
export function DevNoteWindow() {
  const { open, given, text } = useDevNote()
  const [place, setPlace] = useState(firstPlace)
  const [folded, setFolded] = useState(false)
  const drag = useRef<{ dx: number; dy: number; to?: Place } | null>(null)
  useEffect(() => void watchDevNote(), [])
  useEffect(() => {
    const fit = () => setPlace((p) => kept(p))
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])
  if (!open) return null
  const note = stepsOf(text ?? '')
  const press = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as Element).closest('button')) return
    drag.current = { dx: e.clientX - place.x, dy: e.clientY - place.y }
    e.currentTarget.setPointerCapture(e.pointerId)
    e.preventDefault()
  }
  const move = (e: ReactPointerEvent<HTMLElement>) => {
    if (!drag.current) return
    drag.current.to = kept({ x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy })
    setPlace(drag.current.to)
  }
  const release = () => {
    const to = drag.current?.to
    drag.current = null
    if (!to) return
    try {
      localStorage.setItem(PLACE_KEY, JSON.stringify(to))
    } catch {
      // Storage unavailable: the place lasts for this session.
    }
  }

  return (
    <div className="dev-note" role="dialog" aria-label={t('What to try')} style={{ left: place.x, top: place.y, width: WIDTH }}>
      <header onPointerDown={press} onPointerMove={move} onPointerUp={release} onPointerCancel={release}>
        <GripVertical size={14} className="dev-note-grip" />
        <strong title={note.title ?? undefined}>{note.title ?? t('What to try')}</strong>
        <button className="icon-button" title={folded ? t('Unfold') : t('Fold')} aria-label={folded ? t('Unfold') : t('Fold')} onClick={() => setFolded(!folded)}>
          {folded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
        <button className="icon-button" title={t('Close')} aria-label={t('Close')} onClick={() => useDevNote.setState({ open: false })}>
          <X size={14} />
        </button>
      </header>
      {!folded && (
        <div className="dev-note-body">
          {!given ? (
            <p className="hint">{t('This dev server was given no note: start it with --note and a Markdown file.')}</p>
          ) : !text?.trim() ? (
            <p className="hint">{t('Nothing to try yet: the note is not written.')}</p>
          ) : (
            <>
              {note.intro.length > 0 && (
                <div className="dev-note-intro">
                  <Markdown text={note.intro.join('\n\n')} />
                </div>
              )}
              {note.steps.length > 0 && (
                <ol className="dev-note-steps">
                  {note.steps.map((step, i) => (
                    <li key={i}>
                      <span className="dev-note-number">{i + 1}</span>
                      <Markdown text={step} />
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
