import { applyOps, boundsOf, nodePrimitives, paintOrder, rootOf, span, type Bounds, type Document, type Node, type Primitive, type Registry, type Vec2 } from '@opencalque/core'
import { nodesOf, type Proposal } from '../ai/proposals'
import { FLASH, TRAIL, type WorkFrame } from '../ai/work'
import { inkOf } from '../ai/experts'
import type { View } from '../view'

/*
 * What the assistant's layer over the canvas paints (`AssistantLayer.tsx`): a proposal previewed on
 * the plan, what it adds filled and outlined in the assistant's colour, what it changes as it was
 * dashed under it as it will be, what it removes hatched red, the rest of the plan faded. Never in
 * the drawing, the store or the history: a proposal stays private until it is approved.
 */

/** The assistant's colours on the plan: its pastel for fills, its ink for lines. */
export interface Colours {
  fill: string
  ink: string
  /** What was there before a change, and the rest of the plan faded. */
  was: string
  /** What a proposal removes. */
  removed: string
  /** The canvas behind the drawing, laid over it to fade it. */
  surface: string
}

/** Mixes a colour of `#rrggbb` with black, by `k` from 0 (the colour) to 1 (black): a pastel made fit for a dark canvas. */
const darkened = (hex: string, k: number) =>
  /^#[0-9a-f]{6}$/i.test(hex) ? `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - k)).toString(16).padStart(2, '0')).join('')}` : hex

/** The colours of a speaker on the plan: the Assistant's grey, or an expert's pastel (`color`) with its ink worked out against the canvas. */
export const assistantColours = (dark: boolean, surface: string, color?: string): Colours => {
  const base = dark ? { fill: '#5b616b', ink: '#e3e6ea', was: '#9aa0a8', removed: '#ff6369', surface } : { fill: '#d5d8dd', ink: '#3f444b', was: '#8a8f96', removed: '#e5484d', surface }
  if (!color) return base
  const fill = dark ? darkened(color, 0.45) : color
  return { ...base, fill, ink: inkOf(color, /^#[0-9a-f]{6}$/i.test(surface) ? surface : dark ? '#1e1e1e' : '#ffffff') }
}

/** The shapes of a proposal on one page, each in its part. */
export interface PreviewShapes {
  added: Primitive[]
  before: Primitive[]
  after: Primitive[]
  removed: Primitive[]
  /** Round all of it, to frame the view on it. */
  bounds: Bounds | null
}

/** The page a node is on (a level's page for what is on a level), or its component. */
function pageOf(doc: Document, node: Node): string | null {
  const root = node.parent === null ? node : rootOf(doc, node.parent)
  if (!root) return null
  return root.type === 'level' && root.parent ? root.parent : root.id
}

/** What is drawn of a node, without the lines of its hatches and its pictures, which the preview leaves out. */
function shapesOf(node: Node, doc: Document, registry: Registry): Primitive[] {
  if (node.type === 'page' || node.type === 'component' || node.type === 'level' || node.type === 'group') return []
  return nodePrimitives(node, { doc, registry, depth: 0 }).filter((p) => p.pitch === undefined && !p.hatch && !p.picture && !p.texture)
}

/**
 * The shapes of a proposal on `page`, from the drawing as it is (`doc`): it is applied to it to know
 * what it makes, which the card's being up to date (`stillFits`) makes what was seen.
 */
export function previewShapes(proposal: Proposal, doc: Document, page: string, registry: Registry): PreviewShapes | null {
  if (!proposal.ops) return null
  return span('assistant: proposal preview', () => {
    let after: Document
    try {
      after = applyOps(doc, proposal.ops!)
    } catch {
      return null
    }
    const { added, changed, removed } = nodesOf(proposal)
    const here = (node: Node | undefined, from: Document): node is Node => node !== undefined && pageOf(from, node) === page
    const shapes: PreviewShapes = {
      added: added.flatMap((n) => (here(after.nodes[n.id], after) ? shapesOf(after.nodes[n.id], after, registry) : [])),
      before: changed.flatMap(({ before }) => (here(doc.nodes[before.id], doc) ? shapesOf(doc.nodes[before.id], doc, registry) : [])),
      after: changed.flatMap(({ after: node }) => (here(after.nodes[node.id], after) ? shapesOf(after.nodes[node.id], after, registry) : [])),
      removed: removed.flatMap((n) => (here(doc.nodes[n.id], doc) ? shapesOf(doc.nodes[n.id], doc, registry) : [])),
      bounds: null,
    }
    shapes.bounds = boundsOf([...shapes.added, ...shapes.after, ...shapes.removed, ...shapes.before])
    // The elevations and sections on the page show it too: what they draw with it that they did not, and what they no longer draw.
    span('assistant: proposal preview in elevations', () => {
      for (const view of viewsOn(doc, page)) {
        const was = new Map(shapesOf(view, doc, registry).map((p) => [JSON.stringify(p), p]))
        const now = after.nodes[view.id] ? shapesOf(after.nodes[view.id], after, registry) : []
        const kept = new Set<string>()
        for (const p of now) {
          const key = JSON.stringify(p)
          if (was.has(key)) kept.add(key)
          else shapes.added.push(p)
        }
        for (const [key, p] of was) if (!kept.has(key)) shapes.removed.push(p)
      }
    })
    return shapes
  })
}

/** Most elevations and sections of a page the preview draws a proposal in. */
const MOST_VIEWS = 6

/** The elevations and sections on a page, which draw what the plan holds as seen from their line. */
function viewsOn(doc: Document, page: string): Node[] {
  const out: Node[] = []
  for (const node of Object.values(doc.nodes)) {
    if (node.type !== 'elevation' || pageOf(doc, node) !== page) continue
    out.push(node)
    if (out.length >= MOST_VIEWS) break
  }
  return out
}

/** Traces a primitive's outline on the canvas, in the drawing's millimetres. */
function trace(ctx: CanvasRenderingContext2D, p: Primitive): boolean {
  ctx.beginPath()
  if (p.kind === 'path') {
    if (p.points.length < 2) return false
    ctx.moveTo(p.points[0].x, p.points[0].y)
    for (const q of p.points.slice(1)) ctx.lineTo(q.x, q.y)
    if (p.closed) ctx.closePath()
    return true
  }
  if (p.kind === 'ellipse') {
    ctx.ellipse(p.cx, p.cy, Math.abs(p.rx), Math.abs(p.ry), ((p.rotation ?? 0) * Math.PI) / 180, 0, Math.PI * 2)
    return true
  }
  if (p.kind === 'image') {
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(((p.rotation ?? 0) * Math.PI) / 180)
    ctx.rect(0, 0, p.width, p.height)
    ctx.restore()
    return true
  }
  return false
}

/** Writes a text primitive in one colour. */
function write(ctx: CanvasRenderingContext2D, p: Extract<Primitive, { kind: 'text' }>, colour: string): void {
  ctx.save()
  ctx.translate(p.x, p.y)
  if (p.rotation) ctx.rotate((p.rotation * Math.PI) / 180)
  ctx.font = `${p.bold ? 'bold ' : ''}${p.size}px ${p.font ?? 'system-ui, sans-serif'}`
  ctx.textAlign = p.align ?? 'left'
  ctx.fillStyle = colour
  ctx.fillText(p.text, 0, 0)
  ctx.restore()
}

/** A pattern of red lines a few pixels apart on the screen, whatever the zoom, for what is removed. */
function hatchOf(ctx: CanvasRenderingContext2D, colour: string, scale: number): CanvasPattern | string {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 8
  const t = tile.getContext('2d')
  if (!t) return colour
  t.strokeStyle = colour
  t.lineWidth = 1.5
  t.beginPath()
  t.moveTo(-2, 10)
  t.lineTo(10, -2)
  t.moveTo(6, 10)
  t.lineTo(10, 6)
  t.moveTo(-2, 2)
  t.lineTo(2, -2)
  t.stroke()
  const pattern = ctx.createPattern(tile, 'repeat')
  if (!pattern) return colour
  pattern.setTransform(new DOMMatrix().scale(1 / scale))
  return pattern
}

/** How each part of a preview is painted. */
interface Look {
  stroke: string
  fill?: string | CanvasPattern
  /** How see-through the fill is, 1 for not at all. */
  fillAlpha?: number
  /** Line width, in pixels of the screen. */
  width: number
  dash?: number[]
}

/**
 * Paints primitives in one look, in the order and the way the plan paints them (`paintOrder`): walls
 * filled as one shape and drawn with the outline of the whole, so that a preview shows no line where
 * two walls meet, nor the mitre of a corner, that approving it would not draw.
 */
function paintAll(ctx: CanvasRenderingContext2D, prims: Primitive[], look: Look, pixel: number): void {
  ctx.lineWidth = look.width * pixel
  ctx.setLineDash(look.dash ? look.dash.map((d) => d * pixel) : [])
  ctx.strokeStyle = look.stroke
  const fillWith = (path: Path2D | undefined, rule: CanvasFillRule) => {
    if (!look.fill || !path) return
    ctx.fillStyle = look.fill
    ctx.globalAlpha = look.fillAlpha ?? 1
    ctx.fill(path, rule)
    ctx.globalAlpha = 1
  }
  // The pieces of the walls of one key, filled as one shape: filled one by one, see-through, the
  // edges where they meet were painted twice, a darker line at each mitre.
  let mass: Path2D | undefined
  let key: string | undefined
  for (const { prim: p, stroke, fill } of paintOrder(prims)) {
    const massed = p.kind === 'path' && p.union !== undefined && fill && !stroke && p.closed && p.fill !== 'none'
    if (massed && p.union === key) {
      mass!.addPath(traced(p))
      continue
    }
    fillWith(mass, 'nonzero')
    mass = undefined
    key = undefined
    if (massed) {
      mass = traced(p)
      key = p.union
      continue
    }
    if (p.kind === 'text') {
      write(ctx, p, look.stroke)
      continue
    }
    if (!trace(ctx, p)) continue
    const shut = (p.kind === 'path' && p.closed) || p.kind === 'ellipse' || p.kind === 'image'
    if (fill && look.fill && shut && p.fill !== 'none' && (p.fill !== undefined || p.kind !== 'path')) {
      ctx.fillStyle = look.fill
      ctx.globalAlpha = look.fillAlpha ?? 1
      ctx.fill('evenodd')
      ctx.globalAlpha = 1
    }
    if (stroke && p.stroke !== 'none') ctx.stroke()
  }
  fillWith(mass, 'nonzero')
  ctx.setLineDash([])
}

/** A closed path as a `Path2D`, to be filled with others. */
function traced(p: Extract<Primitive, { kind: 'path' }>): Path2D {
  const path = new Path2D()
  if (p.points.length < 2) return path
  path.moveTo(p.points[0].x, p.points[0].y)
  for (const q of p.points.slice(1)) path.lineTo(q.x, q.y)
  path.closePath()
  return path
}

/**
 * Paints a proposal on the layer, its context set to the drawing's millimetres: the plan faded
 * (unless only its outline is shown, while a card is pointed at), then what goes, what was, and
 * what comes.
 */
export function paintPreview(ctx: CanvasRenderingContext2D, shapes: PreviewShapes, view: View, dpr: number, colours: Colours, outline = false): void {
  const scale = view.zoom * dpr
  const pixel = 1 / view.zoom
  if (!outline) {
    // The rest of the plan faded, as the drawing round a group opened is.
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 0.45
    ctx.fillStyle = colours.surface
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.restore()
  }
  if (outline) {
    paintAll(ctx, [...shapes.added, ...shapes.after, ...shapes.removed], { stroke: colours.ink, width: 2 }, pixel)
    return
  }
  paintAll(ctx, shapes.removed, { stroke: colours.removed, fill: hatchOf(ctx, colours.removed, scale), width: 1.5, dash: [5, 3] }, pixel)
  paintAll(ctx, shapes.before, { stroke: colours.was, width: 1.25, dash: [4, 3] }, pixel)
  paintAll(ctx, [...shapes.after, ...shapes.added], { stroke: colours.ink, fill: colours.fill, fillAlpha: 0.85, width: 1.75 }, pixel)
}

/** What is drawn of the nodes a line of a card or a note is about, as the proposal would make them (`doc` with it applied, else as they are). */
export function litShapes(ids: readonly string[], doc: Document, registry: Registry, proposal?: Proposal): Primitive[] {
  let after = doc
  if (proposal?.ops) {
    try {
      after = applyOps(doc, proposal.ops)
    } catch {
      after = doc
    }
  }
  return ids.flatMap((id) => {
    const node = after.nodes[id] ?? doc.nodes[id] ?? proposal?.after.nodes?.[id] ?? undefined
    return node ? shapesOf(node, after.nodes[id] ? after : doc, registry) : []
  })
}

/** Paints what is lit: a thick line of the speaker's ink round it, over the preview. */
export function paintLit(ctx: CanvasRenderingContext2D, prims: Primitive[], view: View, colours: Colours): void {
  const pixel = 1 / view.zoom
  ctx.save()
  ctx.globalAlpha = 0.35
  paintAll(ctx, prims, { stroke: colours.ink, width: 7 }, pixel)
  ctx.globalAlpha = 1
  paintAll(ctx, prims, { stroke: colours.ink, width: 2 }, pixel)
  ctx.restore()
}

/** The floor of the room the cursor is in, tinted in the speaker's colour while it works there (spec §8.3). */
export function paintHalo(ctx: CanvasRenderingContext2D, outline: Vec2[], view: View, colours: Colours, fade: number): void {
  if (outline.length < 3) return
  ctx.save()
  ctx.beginPath()
  outline.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
  ctx.closePath()
  ctx.globalAlpha = 0.22 * fade
  ctx.fillStyle = colours.fill
  ctx.fill()
  ctx.globalAlpha = 0.6 * fade
  ctx.lineWidth = 2 / view.zoom
  ctx.strokeStyle = colours.ink
  ctx.stroke()
  ctx.restore()
}

/** The area the model looked at, outlined for a moment as the view it was given (`view_drawing`). */
export function paintFlash(ctx: CanvasRenderingContext2D, frame: WorkFrame, view: View, colours: Colours, now: number): void {
  if (!frame.flash) return
  const k = (now - frame.flash.at) / FLASH
  if (k < 0 || k >= 1) return
  const { area } = frame.flash
  ctx.save()
  ctx.globalAlpha = (1 - k) * 0.8 * frame.fade
  ctx.lineWidth = 2 / view.zoom
  ctx.setLineDash([6 / view.zoom, 4 / view.zoom])
  ctx.strokeStyle = colours.ink
  ctx.strokeRect(area.minX, area.minY, area.maxX - area.minX, area.maxY - area.minY)
  ctx.restore()
}

/** The shapes of the draft each cursor has reached, made again only when it reaches more, or the draft changes. */
const drafted = new Map<string, { draft: Document; count: number; page: string; shapes: PreviewShapes }>()

/** What of the draft has appeared, as the preview paints a proposal: added, changed (with what was), removed. */
export function draftShapes(frame: WorkFrame, page: string, registry: Registry): PreviewShapes | null {
  const { draft, base, revealed } = frame
  if (!draft || !base || revealed.size === 0) return null
  const known = drafted.get(frame.speaker)
  if (known && known.draft === draft && known.count === revealed.size && known.page === page) return known.shapes
  const shapes: PreviewShapes = { added: [], before: [], after: [], removed: [], bounds: null }
  for (const id of revealed) {
    const now = draft.nodes[id]
    const was = base.nodes[id]
    if (now && pageOf(draft, now) !== page) continue
    if (now && was) {
      if (now === was) continue
      shapes.before.push(...shapesOf(was, base, registry))
      shapes.after.push(...shapesOf(now, draft, registry))
    } else if (now) shapes.added.push(...shapesOf(now, draft, registry))
    else if (was && pageOf(base, was) === page) shapes.removed.push(...shapesOf(was, base, registry))
  }
  drafted.set(frame.speaker, { draft, count: revealed.size, page, shapes })
  return shapes
}

/** Where a cursor's label is painted, in pixels of the screen: the next one keeps clear of it. */
export interface LabelBox {
  x: number
  y: number
  w: number
  h: number
}

/** The width of the spinner in a cursor's label, in pixels. */
const SPINNER = 13

/** What the cursor's label and its outline are drawn in. */
const CURSOR_FONT = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif'

/**
 * Paints the assistant at work, over whatever else the layer shows: what of its draft the cursor
 * reached, its trail, a ring as it measures or checks, the arrow and its label. The context is
 * set to the drawing's millimetres; the cursor is drawn in pixels of the screen, whatever the zoom.
 */
export function paintWork(ctx: CanvasRenderingContext2D, frame: WorkFrame, shapes: PreviewShapes | null, view: View, dpr: number, colours: Colours, words: string, now: number, taken: LabelBox[] = [], spinning = false): void {
  const pixel = 1 / view.zoom
  ctx.globalAlpha = frame.fade
  if (shapes) {
    paintAll(ctx, shapes.removed, { stroke: colours.removed, fill: hatchOf(ctx, colours.removed, view.zoom * dpr), width: 1.5, dash: [5, 3] }, pixel)
    paintAll(ctx, shapes.before, { stroke: colours.was, width: 1.25, dash: [4, 3] }, pixel)
    paintAll(ctx, [...shapes.after, ...shapes.added], { stroke: colours.ink, fill: colours.fill, fillAlpha: 0.6 * frame.fade, width: 1.5 }, pixel)
  }
  // From here in pixels of the screen.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const screen = (p: Vec2) => ({ x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y })
  const trail = frame.trail.map(({ p, t }) => ({ ...screen(p), age: (now - t) / TRAIL }))
  ctx.lineCap = 'round'
  ctx.lineWidth = 3
  ctx.strokeStyle = colours.was
  for (let i = 1; i < trail.length; i++) {
    ctx.globalAlpha = frame.fade * Math.max(0, 1 - trail[i].age) * 0.7
    ctx.beginPath()
    ctx.moveTo(trail[i - 1].x, trail[i - 1].y)
    ctx.lineTo(trail[i].x, trail[i].y)
    ctx.stroke()
  }
  const at = screen(frame.pos)
  const ring = (now - frame.pulse) / 700
  if (frame.pulse > 0 && ring >= 0 && ring < 1) {
    ctx.globalAlpha = frame.fade * (1 - ring) * 0.8
    ctx.lineWidth = 2
    ctx.strokeStyle = colours.ink
    ctx.beginPath()
    ctx.arc(at.x, at.y, 6 + ring * 22, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.globalAlpha = frame.fade
  // The arrow: its point on the place, filled with the assistant's colour, its ink round it, white round that to stand out on anything.
  const arrow = [
    [0, 0],
    [0, 17],
    [4.5, 13],
    [7.5, 19.5],
    [10.5, 18],
    [7.5, 11.8],
    [13, 11.8],
  ]
  // Thinking, still: it breathes.
  const k = frame.still ? 1 + 0.08 * Math.sin((now / 1400) * Math.PI * 2) : 1
  ctx.beginPath()
  arrow.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(at.x + x * k, at.y + y * k) : ctx.lineTo(at.x + x * k, at.y + y * k)))
  ctx.closePath()
  ctx.lineJoin = 'round'
  ctx.lineWidth = 4
  ctx.strokeStyle = '#ffffff'
  ctx.stroke()
  ctx.fillStyle = colours.fill
  ctx.fill()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = colours.ink
  ctx.stroke()
  // The label, hung on the arrow.
  ctx.font = CURSOR_FONT
  const text = ctx.measureText(words).width
  const width = text + 16
  const box = { x: at.x + 14, y: at.y + 18, w: width, h: 20 }
  // Below the labels of the cursors painted before it, where they would cover one another.
  for (let tries = 0; tries < 12 && taken.some((o) => box.x < o.x + o.w && o.x < box.x + box.w && box.y < o.y + o.h + 3 && o.y < box.y + box.h + 3); tries++) box.y += box.h + 4
  taken.push(box)
  ctx.beginPath()
  ctx.roundRect(box.x, box.y, box.w, box.h, 6)
  ctx.fillStyle = colours.fill
  ctx.fill()
  ctx.lineWidth = 1
  ctx.strokeStyle = colours.ink
  ctx.stroke()
  ctx.fillStyle = colours.ink
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillText(words, box.x + 8, box.y + box.h / 2 + 0.5)
  // While it thinks or writes, a spinner turns beside the arrow, white round it to stand out on anything.
  if (spinning) {
    const centre = { x: at.x + 22, y: at.y + 7 }
    const radius = SPINNER / 2
    const turn = ((now / 800) % 1) * Math.PI * 2
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.arc(centre.x, centre.y, radius, 0, Math.PI * 2)
    ctx.lineWidth = 5
    ctx.strokeStyle = '#ffffff'
    ctx.globalAlpha = frame.fade * 0.9
    ctx.stroke()
    ctx.lineWidth = 2.5
    ctx.strokeStyle = colours.ink
    ctx.globalAlpha = frame.fade * 0.25
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(centre.x, centre.y, radius, turn, turn + Math.PI * 0.6)
    ctx.globalAlpha = frame.fade
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}
