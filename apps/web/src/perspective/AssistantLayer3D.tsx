import { useEffect, useMemo, useRef } from 'react'
import { applyOps, footprint, heightOf, levelsShown, lookedAt, objectHeights, rootOf, span, storeysOf, type Camera, type Document, type Node, type Registry, type Vec2 } from '@opencalque/core'
import { useBoard } from '../ai/board'
import { colorOf, speakerOf, type SpeakerId } from '../ai/experts'
import { nodesOf, type Proposal } from '../ai/proposals'
import { speakerOfProposal, useReview } from '../ai/review'
import { advance, moving, useWork, type WorkFrame } from '../ai/work'
import { assistantColours, paintWork, type Colours, type LabelBox } from '../canvas/assistantPaint'
import { registry } from '../extensions'
import { t } from '../i18n'
import { usePrefs } from '../prefs'
import { useStore } from '../store'
import type { View } from '../view'
import { levelsLeftOut } from './storeys'

/*
 * The Assistant in the 3D (§15 of the spec, phase 4), as the plan has its layer
 * (`canvas/AssistantLayer.tsx`). The proposal previewed is raised with the building, as it would be
 * once approved, what it puts lit in its speaker's colour (`usePreviewed`, which `Stage3D` raises in
 * place of the drawing): walls in front of it hide it, as they would. Over the picture, a canvas no
 * click reaches paints what it removes as dashed outlines, the cursors of the speakers at work and
 * the notes they pin, each where the 3D shows that point of the plan (`project`); nothing of it is in
 * the drawing. Painted at every frame while it has something to show, so that it follows the eye.
 */

type Project = (x: number, y: number, h: number) => { u: number; v: number } | null

/** How high over its floor a cursor and a note stand in the 3D, in mm: about the eyes of someone there. */
const CURSOR_HEIGHT = 1200
const NOTE_HEIGHT = 2300
/** Most objects a proposal removes outlined, and most notes shown. */
const MOST_GHOSTS = 300
const MOST_NOTES = 60

/** A thing a proposal removes, raised: its outline on the plan, from its underside to its top, above the floor it stands on. */
interface Ghost {
  outline: Vec2[]
  bottom: number
  top: number
}

/** How high each level's floor stands in the 3D, as it raises them (`storeysOf`), by the level's id (the page's, without levels). */
function floorsOf(doc: Document, camera: Camera): Map<string, number> {
  const root = rootOf(doc, lookedAt(doc, camera))
  if (!root) return new Map()
  return new Map(storeysOf(doc, root.id, levelsLeftOut(doc, camera), levelsShown(camera).spread).map(({ id, base }) => [id, base]))
}

/** The floor a node stands on: that of the level it is on, else of its page. */
function floorOf(doc: Document, node: Node, floors: Map<string, number>): number {
  let at: Node | undefined = node
  for (let depth = 0; at && depth < 64; depth++) {
    const base = floors.get(at.id)
    if (base !== undefined) return base
    at = at.parent ? doc.nodes[at.parent] : undefined
  }
  return 0
}

/** The outlines of `nodes` raised as they are in `doc`: objects from their underside to their top, walls their whole height. */
function ghostsOf(doc: Document, nodes: Node[], floors: Map<string, number>, kinds: Registry): Ghost[] {
  const out: Ghost[] = []
  for (const node of nodes.slice(0, MOST_GHOSTS)) {
    let heights: [number, number] | null = null
    if (node.type === 'parametric' || node.type === 'instance') heights = objectHeights(doc, node, kinds)
    else if (node.type === 'wall') heights = [0, heightOf(doc, node)]
    if (!heights) continue
    let outline: Vec2[]
    try {
      outline = footprint(doc, node, kinds)
    } catch {
      continue
    }
    if (outline.length < 3) continue
    const base = floorOf(doc, node, floors)
    out.push({ outline, bottom: base + heights[0], top: base + Math.max(heights[1], heights[0] + 20) })
  }
  return out
}

/** What a proposal removes, raised as it is: the 3D of the drawing with it applied no longer shows it. */
const removedGhosts = (proposal: Proposal, doc: Document, floors: Map<string, number>): Ghost[] => ghostsOf(doc, nodesOf(proposal).removed, floors, registry)

/** The drawing as the 3D raises it while a card is previewed: with it applied (and the one seen with it, when they go together), and what they put or change, to light. */
export interface Previewed {
  doc: Document
  lit: string[]
  /** The colour of the card's speaker; none for the Assistant's, lit as a selection is. */
  color?: string
}

/**
 * The drawing with the card previewed applied, for the 3D to raise in place of the drawing; null
 * when none is, or it no longer applies. Only a card previewed, not one hovered: raising the building
 * again as the pointer goes over the cards would be slow, and flicker.
 */
export function usePreviewed(doc: Document): Previewed | null {
  const proposal = useReview((s) => (s.previewing ? s.proposals[s.previewing] : undefined))
  const other = useReview((s) => (s.previewing && s.previewingWith ? s.proposals[s.previewingWith] : undefined))
  const chosen = usePrefs((p) => p.ai.colors)
  return useMemo(() => {
    if (proposal?.status !== 'proposed' || !proposal.ops) return null
    return span('assistant: proposal raised in 3D', () => {
      let after: Document
      try {
        after = applyOps(doc, proposal.ops!)
      } catch {
        return null
      }
      const lit = (p: Proposal) => {
        const { added, changed } = nodesOf(p)
        return [...added.map((n) => n.id), ...changed.map((c) => c.after.id)]
      }
      const ids = lit(proposal)
      // The one seen with it, when both go together; else the first alone.
      if (other?.status === 'proposed' && other.ops) {
        try {
          after = applyOps(after, other.ops)
          ids.push(...lit(other))
        } catch {
          // In each other's way to the point of not applying together: the first is shown.
        }
      }
      const speaker = speakerOfProposal(proposal)
      return { doc: after, lit: ids.filter((id) => after.nodes[id]), ...(speaker === 'assistant' ? {} : { color: colorOf(speaker, chosen) }) }
    })
  }, [doc, proposal, other, chosen])
}

/** Paints what a proposal removes: its sides and top dashed in the speaker's colour for removals. */
function paintGhost(ctx: CanvasRenderingContext2D, ghost: Ghost, at: (p: Vec2, h: number) => Vec2 | null, colours: Colours): void {
  const bottom = ghost.outline.map((p) => at(p, ghost.bottom))
  const top = ghost.outline.map((p) => at(p, ghost.top))
  if (bottom.some((p) => !p) || top.some((p) => !p)) return
  const b = bottom as Vec2[]
  const h = top as Vec2[]
  const face = (points: Vec2[]) => {
    ctx.beginPath()
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    ctx.closePath()
  }
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.lineWidth = 1.25
  ctx.strokeStyle = colours.removed
  ctx.setLineDash([5, 3])
  ctx.globalAlpha = 0.9
  for (let i = 0; i < b.length; i++) {
    face([b[i], b[(i + 1) % b.length], h[(i + 1) % b.length], h[i]])
    ctx.stroke()
  }
  face(h)
  ctx.fillStyle = colours.removed
  ctx.globalAlpha = 0.12
  ctx.fill()
  ctx.restore()
}

/** The colour a speaker is painted in: none for the Assistant, which keeps its grey. */
const paintColor = (id: SpeakerId) => colorOf(id, usePrefs.getState().ai.colors)

/** A note on the 3D: a small bubble of its speaker's colour, its words, over the point it is pinned to. */
function paintNote(ctx: CanvasRenderingContext2D, at: Vec2, text: string, colours: Colours, taken: LabelBox[]): void {
  ctx.font = '500 11px system-ui, -apple-system, "Segoe UI", sans-serif'
  const width = Math.min(260, ctx.measureText(text).width + 14)
  const box = { x: at.x - width / 2, y: at.y - 22, w: width, h: 20 }
  for (let tries = 0; tries < 8 && taken.some((o) => box.x < o.x + o.w && o.x < box.x + box.w && box.y < o.y + o.h && o.y < box.y + box.h); tries++) box.y -= box.h + 3
  taken.push(box)
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(box.x, box.y, box.w, box.h, 6)
  ctx.fillStyle = colours.fill
  ctx.globalAlpha = 0.95
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.lineWidth = 1
  ctx.strokeStyle = colours.ink
  ctx.stroke()
  ctx.fillStyle = colours.ink
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.save()
  ctx.beginPath()
  ctx.rect(box.x + 6, box.y, box.w - 12, box.h)
  ctx.clip()
  ctx.fillText(text, box.x + 7, box.y + box.h / 2 + 0.5)
  ctx.restore()
  ctx.restore()
}

/** Whether the person asked their system for less motion: then the cursors jump, with no trail. */
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function AssistantLayer3D({ project, width, height, camera }: { project: Project; width: number; height: number; camera: Camera }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const doc = useStore((s) => s.doc)
  const proposal = useReview((s) => (s.previewing ? s.proposals[s.previewing] : undefined))
  const withId = useReview((s) => (s.previewing ? s.previewingWith : null))
  const other = useReview((s) => (withId ? s.proposals[withId] : undefined))
  const cursors = useWork((s) => s.cursors)
  const showWork = usePrefs((p) => p.assistantWork)
  const notes = useBoard((s) => s.notes)
  const always = usePrefs((p) => p.expertNotes)
  const pending = useReview((s) => [...new Set(Object.values(s.proposals).flatMap((p) => (p.status === 'proposed' ? [speakerOfProposal(p)] : [])))].sort().join(' '))
  const floors = useMemo(() => floorsOf(doc, camera), [doc, camera])
  const ghosts = useMemo(() => span('assistant: 3D ghosts', () => [proposal, other].flatMap((p) => (p?.status === 'proposed' ? [{ speaker: speakerOfProposal(p), removed: removedGhosts(p, doc, floors) }] : []))), [proposal, other, doc, floors])
  // The notes of the levels shown: those whose expert still has a card waiting, or all with View › Experts' notes.
  const shownNotes = useMemo(() => {
    const waiting = new Set(pending.split(' '))
    return notes.filter((n) => floors.has(n.page) && (always || waiting.has(n.speaker))).slice(-MOST_NOTES)
  }, [notes, floors, always, pending])
  const latest = useRef({ project, width, height, ghosts, shownNotes, floors, showWork })
  latest.current = { project, width, height, ghosts, shownNotes, floors, showWork }
  const frame = useRef(0)
  const working = Object.keys(cursors).length > 0
  // Only there while it has something to show: the 3D's own canvas is otherwise the only one in it.
  const shown = ghosts.some((g) => g.removed.length > 0) || shownNotes.length > 0 || (showWork && working)

  useEffect(() => {
    const paint = () => {
      const el = canvas.current
      if (!el) return
      const { project, width, height, ghosts, shownNotes, floors, showWork } = latest.current
      const dpr = window.devicePixelRatio || 1
      if (el.width !== Math.round(width * dpr) || el.height !== Math.round(height * dpr)) {
        el.width = Math.round(width * dpr)
        el.height = Math.round(height * dpr)
      }
      const ctx = el.getContext('2d')
      if (!ctx) return
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, el.width, el.height)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const at = (p: Vec2, h: number): Vec2 | null => {
        const q = project(p.x, p.y, h)
        return q ? { x: q.u * width, y: q.v * height } : null
      }
      for (const { speaker, removed } of ghosts) {
        const colours = assistantColours(false, '#ffffff', paintColor(speaker))
        for (const ghost of removed) paintGhost(ctx, ghost, at, colours)
      }
      const taken: LabelBox[] = []
      for (const note of shownNotes) {
        const p = at(note.at, (floors.get(note.page) ?? 0) + NOTE_HEIGHT)
        if (p && p.x > -100 && p.y > -40 && p.x < width + 100 && p.y < height + 40) paintNote(ctx, p, `${t(speakerOf(note.speaker).name)} · ${note.text}`, assistantColours(false, '#ffffff', paintColor(note.speaker)), taken)
      }
      const now = performance.now()
      // The plan's layer is not there in 3D: here the cursors are moved on.
      const frames: WorkFrame[] = showWork ? span('assistant: cursors', () => advance(now, reducedMotion())) : []
      const labels: LabelBox[] = []
      for (const work of frames) {
        const base = floors.get(work.page)
        if (base === undefined) continue
        const pos = at(work.pos, base + CURSOR_HEIGHT)
        if (!pos) continue
        const trail = work.trail.flatMap(({ p, t: time }) => {
          const q = at(p, base + CURSOR_HEIGHT)
          return q ? [{ p: q, t: time }] : []
        })
        // In pixels already: painted as on a plan seen at a zoom of one, with no draft to show.
        paintWork(ctx, { ...work, pos, trail }, null, { x: 0, y: 0, zoom: 1 } as View, dpr, assistantColours(false, '#ffffff', paintColor(work.speaker)), `${t(speakerOf(work.speaker).name)} · ${work.label}`, now, labels)
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      }
      // Every frame while there is something to show: the eye may turn at any moment.
      if (ghosts.some((g) => g.removed.length > 0) || shownNotes.length > 0 || (frames.length > 0 && moving(now)) || (showWork && Object.keys(useWork.getState().cursors).length > 0)) frame.current = requestAnimationFrame(paint)
    }
    cancelAnimationFrame(frame.current)
    paint()
    return () => cancelAnimationFrame(frame.current)
  }, [ghosts, shownNotes, working, showWork, width, height, shown])

  return shown ? <canvas ref={canvas} className="assistant-layer assistant-layer-3d" aria-hidden /> : null
}
