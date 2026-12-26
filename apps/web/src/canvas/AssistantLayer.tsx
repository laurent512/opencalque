import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { ArrowRight, Check, Eye, X } from 'lucide-react'
import { registry } from '../extensions'
import { t } from '../i18n'
import { approve, closePreview, decline, useReview } from '../ai/review'
import { showPage } from '../navigation'
import { useStore } from '../store'
import { useTheme } from '../theme'
import { visibleArea, type View } from '../view'
import { bringIntoView } from '../actions/view'
import { DARK_AROUND_CANVAS, DARK_CANVAS, LIGHT_CANVAS } from './draw'
import { assistantColours, draftShapes, litShapes, paintFlash, paintHalo, paintLit, paintPreview, paintWork, previewShapes, type LabelBox } from './assistantPaint'
import { advance, moving, useWork, workPosition } from '../ai/work'
import { usePrefs } from '../prefs'
import { roomAt, span, type Document, type Vec2 } from '@opencalque/core'
import { colorOf, speakerOf, type SpeakerId } from '../ai/experts'
import { speakerOfProposal } from '../ai/review'
import { SpeakerIconOf, useWho } from '../panels/speakers'
import { NotesLayer } from './NotesLayer'

/** The colour a speaker is painted in on the plan: none for the Assistant, which keeps its grey. */
const paintColor = (id: SpeakerId) => colorOf(id, usePrefs.getState().ai.colors)

/** The room each cursor is in, found again only when it has moved some way or the draft changed: `roomAt` is not free. */
const haloOf = new Map<SpeakerId, { doc: Document; page: string; at: Vec2; outline: Vec2[] | null }>()
const HALO_STEP = 150
function roomOutline(speaker: SpeakerId, doc: Document, page: string, at: Vec2): Vec2[] | null {
  const known = haloOf.get(speaker)
  if (known && known.doc === doc && known.page === page && Math.hypot(known.at.x - at.x, known.at.y - at.y) < HALO_STEP) return known.outline
  let outline: Vec2[] | null = null
  try {
    outline = roomAt(doc, page, at)?.outline ?? null
  } catch {
    outline = null
  }
  haloOf.set(speaker, { doc, page, at, outline })
  return outline
}

/*
 * The assistant's layer over the plan: a canvas of its own laid over the drawing's, which no click
 * reaches (`pointer-events: none`), and the banner of the proposal previewed, from which it is
 * approved or declined without going back to the panel. Painted only when what it shows changes:
 * the drawing's own canvas is never painted again for it.
 */

/** The view the preview moved away from to frame a proposal, given back when it closes if nobody moved it since. */
let framedFrom: { view: View; framed: View } | null = null

/** Whether the person asked their system for less motion: then the cursor jumps, with no trail. */
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** How far in from the edge of the canvas the marker of a cursor off the screen stands, in pixels. */
const EDGE = 14

/** Puts the marker of the cursor at the edge of the canvas, its arrow towards it, when it is off the screen; hides it otherwise. */
function placeMarker(el: HTMLButtonElement | null, at: Vec2 | null, view: View, viewport: { width: number; height: number }): void {
  if (!el) return
  const x = at ? at.x * view.zoom + view.x : 0
  const y = at ? at.y * view.zoom + view.y : 0
  const off = at !== null && (x < 0 || y < 0 || x > viewport.width || y > viewport.height)
  el.style.display = off ? 'flex' : 'none'
  if (!off) return
  const w = el.offsetWidth || 90
  const h = el.offsetHeight || 22
  const left = Math.max(EDGE, Math.min(viewport.width - w - EDGE, x - w / 2))
  const top = Math.max(EDGE, Math.min(viewport.height - h - EDGE, y - h / 2))
  el.style.left = `${left}px`
  el.style.top = `${top}px`
  el.style.setProperty('--towards', `${Math.atan2(y - (top + h / 2), x - (left + w / 2))}rad`)
}

/**
 * The view following the cursor, from a click on its marker until the person moves the view
 * (§8.2 of the spec: the cursor never moves the view by itself). `view` is the last one set here.
 */
const follow = { on: false, view: null as View | null, speaker: 'assistant' as SpeakerId }

/** How far in from the edge of the canvas the cursor followed is kept, in pixels. */
const KEPT_IN = 120

/** Keeps the cursor followed in view, panning only; stops once the view is not the one set here. */
function followed(at: Vec2 | null, view: View, viewport: { width: number; height: number }): void {
  if (!follow.on) return
  if (!at || (follow.view && follow.view !== view)) {
    follow.on = false
    return
  }
  const x = at.x * view.zoom + view.x
  const y = at.y * view.zoom + view.y
  const margin = Math.min(KEPT_IN, viewport.width / 4, viewport.height / 4)
  if (x >= margin && y >= margin && x <= viewport.width - margin && y <= viewport.height - margin) return
  follow.view = { ...view, x: viewport.width / 2 - at.x * view.zoom, y: viewport.height / 2 - at.y * view.zoom }
  // After this frame: the layer is painting.
  const next = follow.view
  queueMicrotask(() => useStore.setState({ view: next }))
}

/** Brings where a speaker works into view, and follows it there. */
export function followWork(speaker: SpeakerId): void {
  const at = workPosition(speaker)
  if (!at) return
  follow.on = true
  follow.view = null
  follow.speaker = speaker
  const { view, viewport } = useStore.getState()
  followed(at, view, viewport)
}

export function AssistantLayer() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const previewing = useReview((s) => s.previewing)
  const hovered = useReview((s) => s.hovered)
  const shown = previewing ?? hovered
  const proposal = useReview((s) => (shown ? s.proposals[shown] : undefined))
  const doc = useStore((s) => s.doc)
  const page = useStore((s) => s.page)
  const view = useStore((s) => s.view)
  const viewport = useStore((s) => s.viewport)
  const palette = useTheme((s) => (s.darkCanvas ? DARK_CANVAS : s.dark ? DARK_AROUND_CANVAS : LIGHT_CANVAS))
  const dark = useTheme((s) => s.darkCanvas)
  const shapes = useMemo(() => (proposal?.status === 'proposed' ? previewShapes(proposal, doc, page, registry) : null), [proposal, doc, page])
  // A second card shown with it, to see two in conflict together, in its own speaker's colour.
  const withId = useReview((s) => (s.previewing ? s.previewingWith : null))
  const other = useReview((s) => (withId ? s.proposals[withId] : undefined))
  const otherShapes = useMemo(() => (other?.status === 'proposed' ? previewShapes(other, doc, page, registry) : null), [other, doc, page])
  const otherProposer = other ? speakerOfProposal(other) : 'assistant'
  const chosen = usePrefs((p) => p.ai.colors)
  const proposer = proposal ? speakerOfProposal(proposal) : 'assistant'
  const proposerStyle = useWho(proposer)
  // What a line of a card, or a note pointed at, is about.
  const lit = useReview((s) => s.lit)
  const lights = useMemo(() => (lit ? litShapes(lit, doc, registry, proposal) : null), [lit, doc, proposal])

  // Previewed, the proposal is shown on its page, framed when it is not in view.
  useEffect(() => {
    if (!previewing) {
      const { view: now } = useStore.getState()
      if (framedFrom && now === framedFrom.framed) useStore.setState({ view: framedFrom.view })
      framedFrom = null
      return
    }
    const target = useReview.getState().proposals[previewing]
    if (!target) return
    const s = useStore.getState()
    if (target.page !== s.page && s.doc.nodes[target.page]?.type === 'page') showPage(target.page, { keepView: true })
  }, [previewing])
  useEffect(() => {
    if (!previewing || !shapes?.bounds) return
    const { view: now, viewport: size } = useStore.getState()
    const area = visibleArea(now, size)
    const b = shapes.bounds
    if (area && b.minX >= area.minX && b.maxX <= area.maxX && b.minY >= area.minY && b.maxY <= area.maxY) return
    const from = framedFrom?.view ?? now
    bringIntoView(b)
    framedFrom = { view: from, framed: useStore.getState().view }
    // Framed once, when the preview opens: not again as the drawing changes under it.
  }, [previewing, shapes !== null])

  const cursors = useWork((s) => s.cursors)
  const workers = Object.keys(cursors) as SpeakerId[]
  const showWork = usePrefs((p) => p.assistantWork)
  const markers = useRef(new Map<SpeakerId, HTMLButtonElement>())
  // What the painting reads, kept current for the frames painted between renders.
  const latest = useRef({ shapes, otherShapes, otherProposer, view, viewport, palette, dark, previewing, page, showWork, proposer, lights, doc })
  latest.current = { shapes, otherShapes, otherProposer, view, viewport, palette, dark, previewing, page, showWork, proposer, lights, doc }
  const frameRequest = useRef(0)

  const paint = () => {
    const el = canvas.current
    if (!el) return
    const { shapes, otherShapes, otherProposer, view, viewport, palette, dark, previewing, page, showWork, proposer, lights, doc } = latest.current
    const dpr = window.devicePixelRatio || 1
    const width = Math.round(viewport.width * dpr)
    const height = Math.round(viewport.height * dpr)
    if (el.width !== width || el.height !== height) {
      el.width = width
      el.height = height
    }
    const ctx = el.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, el.width, el.height)
    const colours = assistantColours(dark, palette.surface, paintColor(proposer))
    const toDrawing = () => ctx.setTransform(view.zoom * dpr, 0, 0, view.zoom * dpr, view.x * dpr, view.y * dpr)
    if (otherShapes) {
      toDrawing()
      paintPreview(ctx, otherShapes, view, dpr, assistantColours(dark, palette.surface, paintColor(otherProposer)))
    }
    if (shapes) {
      toDrawing()
      paintPreview(ctx, shapes, view, dpr, colours, !previewing)
    }
    if (lights && lights.length > 0) {
      toDrawing()
      paintLit(ctx, lights, view, colours)
    }
    const now = performance.now()
    const frames = showWork ? span('assistant: cursors', () => advance(now, reducedMotion())) : []
    // One cursor for each speaker at work, each label kept clear of those painted before it.
    const taken: LabelBox[] = []
    for (const frame of frames) {
      if (frame.page !== page) continue
      const own = assistantColours(dark, palette.surface, paintColor(frame.speaker))
      toDrawing()
      // The room it works in, then what it looked at, under the cursor and its draft.
      const outline = frame.speaker !== 'assistant' ? roomOutline(frame.speaker, frame.draft ?? doc, page, frame.pos) : null
      if (outline) paintHalo(ctx, outline, view, own, frame.fade)
      paintFlash(ctx, frame, view, own, now)
      // Thinking or writing, its name and a spinner: the words only said it waits (the owner's choice); without motion, the words.
      const spins = (frame.label === t('Thinking…') || frame.label === t('Writing…')) && !reducedMotion()
      const name = t(speakerOf(frame.speaker).name)
      paintWork(ctx, frame, draftShapes(frame, page, registry), view, dpr, own, spins ? name : `${name} · ${frame.label}`, now, taken, spins)
    }
    const at = (speaker: SpeakerId) => {
      const frame = frames.find((f) => f.speaker === speaker && f.page === page)
      return frame?.fade ? frame.pos : null
    }
    followed(at(follow.speaker), view, viewport)
    for (const [speaker, el] of markers.current) placeMarker(el, at(speaker), view, viewport)
    if (frames.length > 0 && moving(now)) frameRequest.current = requestAnimationFrame(paint)
  }

  useLayoutEffect(() => {
    cancelAnimationFrame(frameRequest.current)
    paint()
    return () => cancelAnimationFrame(frameRequest.current)
  }, [shapes, otherShapes, view, viewport, palette, dark, previewing, cursors, page, showWork, proposer, lights, chosen])

  const banner = previewing && proposal?.status === 'proposed' ? proposal : null
  return (
    <>
      <canvas ref={canvas} className="assistant-layer" aria-hidden />
      <NotesLayer />
      {/* Where each speaker works when it is off the screen: a click brings it into view. */}
      {workers.map((id) => (
        <WorkMarker
          key={id}
          id={id}
          bind={(el) => {
            if (el) markers.current.set(id, el)
            else markers.current.delete(id)
          }}
        />
      ))}
      {banner && (
        <div className="assistant-banner" style={proposerStyle} role="region" aria-label={t('Preview the proposal on the plan')}>
          <span className="assistant-banner-who">
            <SpeakerIconOf id={proposer} />
            <Eye size={12} aria-hidden />
            {t('Preview')}
          </span>
          {other ? (
            // Two cards in conflict, seen together: which to keep is decided on the cards.
            <span className="assistant-banner-title" title={`${banner.title} ↔ ${other.title}`}>
              <b>{t(speakerOf(proposer).name)}</b> · {banner.title} <span className="faint">↔</span> <b>{t(speakerOf(otherProposer).name)}</b> · {other.title}
            </span>
          ) : (
            <>
              <span className="assistant-banner-title" title={banner.title}>
                <b>{t(speakerOf(proposer).name)}</b> · {banner.title}
              </span>
              <button type="button" className="pill" onClick={() => decline(banner.id)}>
                {t('Decline')}
              </button>
              <button type="button" className="pill active" onClick={() => approve(banner.id)}>
                <Check size={12} aria-hidden />
                {t('Approve')}
              </button>
            </>
          )}
          <button type="button" className="assistant-banner-close" title={t('Close the preview of the proposal')} aria-label={t('Close the preview of the proposal')} onClick={closePreview}>
            <X size={14} />
          </button>
        </div>
      )}
    </>
  )
}

/** The marker of a speaker's cursor off the screen, placed by the painting (`placeMarker`). */
function WorkMarker({ id, bind }: { id: SpeakerId; bind: (el: HTMLButtonElement | null) => void }) {
  const style = useWho(id)
  return (
    <button ref={bind} type="button" className="assistant-marker" data-speaker={id} style={{ display: 'none', ...style }} title={t('Show where the assistant works')} onClick={() => followWork(id)}>
      <SpeakerIconOf id={id} size={11} />
      {t(speakerOf(id).name)}
      <ArrowRight size={11} className="assistant-marker-arrow" aria-hidden />
    </button>
  )
}
