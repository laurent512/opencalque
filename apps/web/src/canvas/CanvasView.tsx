import { useMosaicDrop } from '../actions/mosaic'
import { keepScene, keptScene } from '../scenes'
import { span, type Vec2 } from '@opencalque/core'
import { useWindows } from '../windows'
import { stopBrowsing } from '../actions/instances'
import { zoomToViewPicture } from '../actions/view'
import { useEffect, useMemo, useRef, useState } from 'react'
import { shows3d } from '../actions/stage3d'
import { assetUrl, pageOf, framedInCell, planLookedAt, planViewNotes, isLocked, laidOutAmong, openMosaics, pictureExtent, type NodeOf, type Primitive, type SceneItem, boundsContainPoint, depthOf, dist, elevationItemAt, elevationItemIn, viewInside, elevationSides, elevationSplits, lookedAt, viewScale, rootOf, seenArea, shownInElevations, gridlineBubbles, wallEndState, boundsFrame, buildScene, connectedWalls, roomBounds, frameContains, frameGrips, hitTest, kindOf, modifierKind, modifierParams, newId, placedScene, resizeFrame, sceneAfterViewpoints, rotate, sceneBounds, turnedBox, wallEdgeLines, wallLength, wallMiddle } from '@opencalque/core'
import { t } from '../i18n'
import { finishTextEdit, zoomToFit } from '../actions'
import { commandFor, executeById, onCommand } from '../commands'
import { registry, useExtensions } from '../extensions'
import { comeOutOfView, editComponent, forgetTrail, goIntoViewAt } from '../navigation'
import { keysPassedOn } from '../ui'
import { usePrefs } from '../prefs'
import { ofOtherLevel, surroundings } from '../surroundings'
import { faintLevels, lookOf, type FaintLevel } from '../plans'
import { apply, commit, preview, select, selectInView, selectionHere, setTool, useStore } from '../store'
import { useTheme } from '../theme'
import { formatLength, formatNumber, unitSuffix } from '../units'
import { toWorld } from '../view'
import { trackedLines, trackedPoints } from './aim'
import { closePreview, useReview } from '../ai/review'
import { DARK_AROUND_CANVAS, DARK_CANVAS, drawScene, LIGHT_CANVAS, MAX_LINKED_WALLS, onPictureReady, onRepaint, type Overlay, type SizeLabel, type WallLinks } from './draw'
import { framesOf } from '../perspective/seen'
import { drawing } from './drawing'
import { TURNING, type Gesture, type PointerAt } from './gesture'
import { DRAW_PRESS, MOVES, PRESSES, RELEASES } from './gestures'
import { aim, finishArc, finishPoly, finishShape, polyPoint } from './gestures/drawTools'
import { enteredJustNow } from './gestures/select'
import { finishOffset } from './gestures/offset'
import { finishMove } from './gestures/move'
import { finishTurn } from './gestures/turn'
import { shownClearances, useClearances, type ScreenBox } from './clearances'
import { circuitMarks } from './circuitMarks'
import { useDock } from '../dock'
import { flipArrows } from './flips'
import { knobbedView, lockedAmong, pointedAt, throughMosaic, titleAt } from './picking'
import { edgeGripsOf } from './gestures/edge'
import { touchHandling, type TouchHandling } from './touch'
import { get, local, reset, syncStep, type Canvas, type Move, type Release, type Shown } from './runtime'
import { wheelMove, type WheelStream } from './wheel'
import { connectStart } from './gestures/connect'
import { carrying, carryingTo } from '../pageCarry'
import { carriesModifier } from '../modifierDrop'
import { canDropModifier, dropModifier } from '../actions/modifiers'
import { boxLabels, paperLabel, polyline, roomsOnly, sizes, snapName, wallOps } from './shapes'

/**
 * The drawing area. It works out what to show from the store, paints it (`draw.ts`), and hands
 * the pointer to the gesture of the tool in use (`gestures/`), through the `Canvas` they share.
 */
/**
 * What is drawn of a node whose words are being typed: all but its text, which the box shows; of a
 * grid line, all but the label of the bubble being typed in (its labels are drawn bubble by bubble).
 */
function withoutTyped(prims: Primitive[], bubble: number | undefined): Primitive[] {
  let label = -1
  return prims.filter((p) => p.kind !== 'text' || (bubble !== undefined && ++label !== bubble))
}

/**
 * The cursor of the eyedropper: a pipette, its tip on the point taken (bottom left), drawn in black
 * over white so that it shows on any colour.
 */
const PIPETTE = '<path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/>'
const EYEDROPPER_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="white" stroke-width="4">${PIPETTE}</g><g stroke="black" stroke-width="1.6">${PIPETTE}</g></svg>`)}") 2 22, crosshair`

export function CanvasView() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const doc = useStore((s) => s.doc)
  const scope = useStore((s) => s.scope)
  // What is selected; and as the plan's grips and sizes take it (`selectionHere`): inside a view, only what it holds.
  const chosen = useStore((s) => s.selection)
  const selection = useMemo(() => selectionHere({ doc, scope, selection: chosen }), [doc, scope, chosen])
  const view = useStore((s) => s.view)
  const viewport = useStore((s) => s.viewport)
  const tool = useStore((s) => s.tool)
  const placing = useStore((s) => s.placing)
  const [overlay, setOverlay] = useState<Overlay>({})
  /** The pointer shown over a grip, so it says what dragging there does. */
  const [gripCursor, setGripCursor] = useState<string | null>(null)
  const showGrid = usePrefs((p) => p.showGrid)
  const grid = useStore((s) => s.doc.settings?.grid)
  const palette = useTheme((s) => (s.darkCanvas ? DARK_CANVAS : s.dark ? DARK_AROUND_CANVAS : LIGHT_CANVAS))
  const editingId = useStore((s) => s.editingText?.id)
  const editingBubble = useStore((s) => s.editingText?.bubble)
  const corner = useStore((s) => s.corner)
  // The line of a wall pointed at in the properties panel, shown on the drawing so it is known which one it is.
  const edgeHover = useStore((s) => s.edgeHover)
  const edgeLines = useMemo(() => {
    const wall = edgeHover && doc.nodes[edgeHover.wall]
    return wall?.type === 'wall' ? wallEdgeLines(wall, doc, registry, edgeHover!.edge) : undefined
  }, [edgeHover, doc])
  // Bumped when an imported picture finishes decoding, to paint it.
  const [pictures, setPictures] = useState(0)
  useEffect(() => {
    onPictureReady(() => setPictures((n) => n + 1))
    // Once the view stops moving, the drawing stretched meanwhile is painted sharp.
    onRepaint(() => setPictures((n) => n + 1))
  }, [])

  const extensionsVersion = useExtensions((s) => s.version)
  // While a gesture is under way, what may wait (a table of quantities) is drawn as it was when it began, and again once it ends.
  const settlingNow = useStore((s) => s.base !== null)
  // Built anew for each drawing, but for one where only viewpoints changed: dragging the view of one changes it at every step.
  const built = useRef<{ doc: typeof doc; scope: string; version: number; scene: ReturnType<typeof buildScene> } | null>(null)
  const builtScene = useMemo(() => {
    const last = built.current
    // Kept already when something else on screen needed it first (`scenes.ts`); kept for them otherwise.
    const kept = keptScene(doc, scope) ?? (last && last.scope === scope && last.version === extensionsVersion ? sceneAfterViewpoints(last.doc, last.scene, doc, scope, registry) : null)
    // What did not change since the last scene is taken from it (`keepsItem`): a drag redraws what it moves.
    const made = kept ?? buildScene(doc, scope, registry, last && last.scope === scope && last.version === extensionsVersion ? { doc: last.doc, scene: last.scene } : undefined, { settling: settlingNow, live: true })
    keepScene(doc, scope, made)
    built.current = { doc, scope, version: extensionsVersion, scene: made }
    return made
  }, [doc, scope, extensionsVersion, settlingNow])
  // Each picture and view of a mosaic picked, selected and moved as a thing of its own; its board takes the mosaic.
  // In a plan view gone into, its own notes and dimensions over the plan, where they are picked and changed.
  const openPlanId = useStore((s) => s.openPlan?.id ?? null)
  const scene = useMemo(() => {
    const opened = openMosaics(doc, builtScene, registry)
    return openPlanId ? [...opened, ...planViewNotes(doc, openPlanId, registry)] : opened
  }, [doc, builtScene, openPlanId])
  // A component being edited is drawn as it is where it is placed, its unfilled shapes backed with white.
  const shown = useMemo(() => placedScene(doc, scope, scene), [doc, scope, scene])
  // Inside a group or a component, the rest of the drawing faded around it, as the preferences say.
  const page = useStore((s) => s.page)
  const through = useStore((s) => s.through)
  const editGroups = usePrefs((p) => p.editGroups)
  const editComponents = usePrefs((p) => p.editComponents)
  // The levels drawn faint under the level shown, as the 2D settings say (`faintLevels`).
  const faintKey = useStore((s) => JSON.stringify(faintLevels(s.doc, s.page, lookOf(s.doc, s.looks, pageOf(s.doc, s.page)?.id))))
  const around = useMemo(
    () => surroundings(doc, page, scope, through, registry, { groups: editGroups, components: editComponents }, extensionsVersion, JSON.parse(faintKey) as FaintLevel[]),
    [doc, page, scope, through, editGroups, editComponents, extensionsVersion, faintKey],
  )
  // The levels drawn faint are held to as what is on the level shown, unless snapping says not.
  const snapLevels = usePrefs((p) => p.snapToOtherLevels)
  const snappable = useMemo(() => {
    const near = snapLevels ? around : around.filter((item) => !ofOtherLevel.has(item))
    return near.length > 0 ? [...scene, ...near] : scene
  }, [scene, around, snapLevels])

  const handles = useMemo(() => {
    const node = selection.length === 1 ? doc.nodes[selection[0]] : undefined
    // A view's handles are on the plan it looks at, wherever the view is shown: there only.
    const here = rootOf(doc, scope)?.id
    const elsewhere = node?.type === 'planview' ? planLookedAt(doc, node) !== here : (node?.type === 'elevation' || node?.type === 'camera') && lookedAt(doc, node) !== here
    return node && !elsewhere && !lockedAmong(doc, selection) ? (kindOf(node).handles?.(node, registry, doc) ?? []) : []
  }, [doc, selection, scope])

  // The grips in the middle of the edges of the one selected polyline, with the select tool.
  const edgeGrips = useMemo(() => (tool === 'select' ? edgeGripsOf(doc, selection, view.zoom) : []), [doc, selection, view.zoom, tool])

  // The flip controls of the one selected door or window, clicked by the select tool (`flipArrowAt`).
  const flips = useMemo(() => {
    if (tool !== 'select' || selection.length !== 1 || lockedAmong(doc, selection)) return []
    return flipArrows(doc, doc.nodes[selection[0]], registry, (p) => ({ x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y }))
  }, [doc, selection, tool, view, extensionsVersion])

  /**
   * What the ends of the selected walls are joined to, shown on them: a corner is a place where
   * wall ends meet, not a thing, and nothing else tells which ends hold together, which were set
   * loose, and which only nearly meet another. The walls joined to them are lit up faintly.
   */
  const wallLinks = useMemo((): WallLinks | null => {
    if (tool !== 'select') return null
    const walls = selection.flatMap((id) => (doc.nodes[id]?.type === 'wall' ? [doc.nodes[id] as NodeOf<'wall'>] : []))
    if (walls.length === 0 || walls.length > MAX_LINKED_WALLS) return null
    const ends: WallLinks['ends'] = []
    const joined = new Set<string>()
    for (const wall of walls) {
      for (const end of ['a', 'b'] as const) {
        const state = wallEndState(doc, wall, end)
        for (const other of state.joined) if (!selection.includes(other.id)) joined.add(other.id)
        const kind = state.joined.length > 0 ? 'joined' : state.touching.length > 0 ? 'apart' : state.near ? 'near' : 'free'
        ends.push({ at: wall[end], kind, ...(state.near && kind === 'near' ? { near: state.near.at } : {}) })
      }
    }
    return { ends, joined: [...joined] }
  }, [doc, selection, tool])

  /**
   * The frame a single box-shaped object (a rectangle, an ellipse) is resized by, turning with it:
   * its eight grips on the drawing and where its knob is. It takes the place of the selection box.
   */
  const frame = useMemo(() => {
    const node = tool === 'select' && selection.length === 1 && doc.nodes[selection[0]]?.type !== 'planview' ? doc.nodes[selection[0]] : undefined
    const box = node && !lockedAmong(doc, selection) && !laidOutAmong(doc, selection) ? resizeFrame(node, registry, doc) : null
    if (!node || !box) return null
    const grips = frameGrips(box)
    // The knob stands off the middle of the top side, away from the box, at the same distance on screen at any zoom.
    const up = rotate({ x: 0, y: -1 }, box.rotation)
    return { node, box, grips, corners: grips.slice(0, 4), centre: { x: (grips[0].x + grips[2].x) / 2, y: (grips[0].y + grips[2].y) / 2 }, up }
  }, [doc, selection, tool])

  /**
   * The box around one selected object that turns but has no frame to be resized by (a text, a
   * picture, a compass): the box it fills unturned, turned with it. It keeps its shape as the
   * object turns, its knob stays under the pointer, and the object turns about its own middle.
   */
  const ownBox = useMemo(() => {
    const node = selection.length === 1 ? doc.nodes[selection[0]] : undefined
    return node && TURNING.includes(node.type) ? turnedBox(doc, node, registry) : null
  }, [doc, selection, extensionsVersion])

  // The sizes of the one selected shape, shown beside it while nothing is being drawn.
  // What is selected, where an elevation shows it too.
  // Inside an elevation gone into, it as drawn there, in its own coordinates (`viewInside`).
  const openElevation = useMemo(() => {
    const node = doc.nodes[scope]
    return node?.type === 'elevation' ? viewInside(node) : null
  }, [doc, scope])
  // On the page, in every view that shows it; inside a view, in that one, where it is drawn there.
  const shownInViews = useMemo(() => shownInElevations(doc, registry, chosen, openElevation ? [openElevation] : undefined), [doc, chosen, openElevation, extensionsVersion])
  const inViews = useMemo(() => shownInViews.map(({ box }) => box), [shownInViews])
  // While the Circuits panel is open, each object in the colour of its circuit, or marked when on none.
  const circuitsOpen = useDock((s) => s.open.includes('circuits'))
  // Where the view gone into shows the one object selected, with the sides of its box there that
  // can be dragged: a grip in the middle of each. On the page, a view is only moved and sized.
  const inViewGrips = useMemo(() => {
    const node = tool === 'select' && chosen.length === 1 ? doc.nodes[chosen[0]] : undefined
    if ((node?.type !== 'parametric' && node?.type !== 'instance') || lockedAmong(doc, chosen)) return []
    if (!openElevation || isLocked(doc, doc.nodes[scope])) return []
    const item = elevationItemIn(openElevation, doc, registry, node.id)
    if (!item) return []
    const view = openElevation
    return [{ view, item, sides: elevationSides(view, doc, registry, item), splits: elevationSplits(view, doc, registry, item) }].filter(({ sides, splits }) => sides.length > 0 || splits.length > 0)
  }, [doc, chosen, tool, openElevation, scope, extensionsVersion])
  // The lines of the views selected, when on the plan of this page: what they see, up to their
  // depth, and where their start and end are on the view, if it is on this page, over its top at
  // its left and right. The one the pointer is on, not selected, shows what it sees faintly.
  const viewHover = overlay.viewHover
  const viewLines = useMemo(() => {
    const here = rootOf(doc, scope)?.id
    const lineFor = (id: string) => {
      const node = doc.nodes[id]
      return node?.type === 'elevation' && lookedAt(doc, node) === here ? node : null
    }
    const views = selection.flatMap((id) => lineFor(id) ?? [])
    const pointed = viewHover ? lineFor(viewHover) : null
    const faint = pointed && !views.includes(pointed) ? [{ a: pointed.a, b: pointed.b, area: seenArea(pointed), faint: true }] : []
    return [...faint, ...views.map((view) => {
      const item = scene.find((one) => one.id === view.id)
      const box = item ? sceneBounds([item]) : null
      return {
        a: view.a,
        b: view.b,
        area: seenArea(view),
        back: t('Back · {depth}', { depth: formatLength(depthOf(view)) }),
        marks: box ? [{ start: { x: view.x, y: box.minY }, end: { x: view.x + dist(view.a, view.b) * viewScale(view), y: box.minY } }] : [],
      }
    })]
  }, [doc, selection, scene, scope, viewHover])
  // A view's line ends are dragged by their arrows, and the edges of what it sees anywhere along them: only its corners are drawn as points.
  // A selected spline shows the points that pull it joined in turn (`controls`).
  const controls = useMemo(
    () => selection.flatMap((id) => {
      const node = doc.nodes[id]
      return node?.type === 'polyline' && node.smooth === 'spline' ? [{ points: node.points, closed: !!node.closed }] : []
    }),
    [selection, doc],
  )
  // A plan view's area is moved by its outline, not by a point (`planViewHandles`): only its corners and sides are drawn.
  const drawnHandles = useMemo(() => {
    const type = selection.length === 1 ? doc.nodes[selection[0]]?.type : undefined
    return type === 'elevation' && handles.length === 10 ? handles.slice(3, 7) : type === 'planview' ? handles.slice(0, 8) : handles
  }, [handles, selection, doc])
  const selectionLabels = useMemo((): SizeLabel[] => {
    const node = tool === 'select' && selection.length === 1 ? doc.nodes[selection[0]] : undefined
    if (node?.type === 'paper') return paperLabel(node)
    if (node?.type === 'rect' && !node.rotation) return boxLabels(node)
    // An object resized as a box, a stair, has its sizes written beside it like a rectangle.
    if ((node?.type === 'parametric' || node?.type === 'instance') && frame && !frame.box.rotation) return boxLabels({ ...frame.box.origin, width: frame.box.width, height: frame.box.height })
    if (node?.type === 'ellipse') return boxLabels({ x: node.cx - node.rx, y: node.cy - node.ry, width: node.rx * 2, height: node.ry * 2 })
    // A curved wall is as long as its curve, which is written at the top of it.
    if (node?.type === 'wall' && node.bulge) return [{ at: wallMiddle(node), dx: 0, dy: -18, text: formatLength(wallLength(node)) }]
    if (node?.type === 'line' || node?.type === 'wall') return sizes('line', node.a, node.b).labels
    // A door or a window: the width its two ends stretch.
    if (node?.type === 'parametric' && handles.length === 2) return sizes('line', handles[0], handles[1]).labels
    return []
  }, [doc, selection, tool, handles, frame])

  // How far the one object selected stands from the walls around it, with each length where it is written.
  // Those worth showing, each length where it covers neither the object nor its sizes.
  const measured = useClearances()
  const clearanceLines = useMemo(() => {
    if (!measured) return undefined
    // A slanting wall's box would take in the very places its lengths go: only an object's is kept clear.
    const bounds = measured.node.type === 'wall' ? null : scene.find((item) => item.id === measured.node.id)?.bounds
    const own: ScreenBox[] = bounds ? [{ x: bounds.minX * view.zoom + view.x, y: bounds.minY * view.zoom + view.y, width: (bounds.maxX - bounds.minX) * view.zoom, height: (bounds.maxY - bounds.minY) * view.zoom }] : []
    const sizes = selectionLabels.map((label): ScreenBox => {
      // As the canvas writes them: 11 px text in a box 18 high, upright for a height.
      const [width, height] = [label.text.length * 6.5 + 12, 18]
      const [w, h] = Math.abs(Math.abs(label.rotation ?? 0) - 90) < 1 ? [height, width] : [width, height]
      const x = label.at.x * view.zoom + view.x + label.dx
      const y = label.at.y * view.zoom + view.y + label.dy
      return { x: x - w / 2, y: y - h / 2, width: w, height: h }
    })
    return shownClearances(measured.node, measured.list, view, [...own, ...sizes])
  }, [measured, view, scene, selectionLabels])

  // The name of each paper, written above its corner. It is a label of the editor, not part of the drawing.
  const titles = useMemo(
    () => scene.flatMap((item) => (item.node.type === 'paper' ? [{ id: item.id, at: { x: item.node.x, y: item.node.y }, text: item.node.name ?? '', selected: selection.includes(item.id) }] : [])),
    [scene, selection],
  )

  // The outlines of the modifiers of the one selected object, to show and, for a plain crop, to drag by the corners.
  // The one picture of a mosaic selected, framed in its cell: the whole of it, shown faded past its cell, with a corner to drag at each of its corners.
  const framing = useMemo(() => {
    const node = tool === 'select' && selection.length === 1 ? doc.nodes[selection[0]] : undefined
    const asset = framedInCell(doc, node) && !isLocked(doc, node) ? doc.assets?.[node.asset] : undefined
    if (!asset || !framedInCell(doc, node)) return null
    const whole = pictureExtent(node)
    const corners = (b: { x: number; y: number; width: number; height: number }) => [{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y }, { x: b.x + b.width, y: b.y + b.height }, { x: b.x, y: b.y + b.height }]
    const href = assetUrl(asset)
    const prims: Primitive[] = [
      { kind: 'image', ...whole, href, opacity: 0.35, screen: true },
      { kind: 'image', ...whole, href, clip: [corners(node)], screen: true },
    ]
    return { id: node.id, outline: corners(whole), item: { id: `${node.id}:framing`, node, prims, bounds: { minX: whole.x, minY: whole.y, maxX: whole.x + whole.width, maxY: whole.y + whole.height }, locked: true } as SceneItem }
  }, [doc, selection, tool])
  const frames = useMemo(() => {
    const node = tool === 'select' && selection.length === 1 ? doc.nodes[selection[0]] : undefined
    if (framing) return [{ index: -1, outline: framing.outline, handles: true }]
    return (node?.modifiers ?? []).flatMap((modifier, index) => {
      const kind = modifierKind(registry, modifier.type)
      if (!kind?.outline || modifier.enabled === false) return []
      const frame = modifier.frame ?? { x: 0, y: 0 }
      // Dragging corners keeps the rectangle upright, so it is offered only for one that is.
      const handles = modifier.type === 'crop' && !frame.rotation && !frame.flipX && (frame.scale ?? 1) === 1 && !lockedAmong(doc, selection)
      return [{ index, outline: kind.outline(modifierParams(kind, modifier.params), frame), handles }]
    })
  }, [doc, selection, tool, extensionsVersion, framing])

  // What the gestures work with, for the life of the canvas; what this render worked out is put in it.
  const runtime = useRef<Canvas | null>(null)
  runtime.current ??= {
    gesture: { kind: 'idle' },
    pan: null,
    lastPointer: null,
    pointerIn: false,
    lastWorld: { world: { x: 0, y: 0 }, altKey: false, shiftKey: false },
    space: false,
    spaceTap: null,
    ended: null,
    lastClick: null,
    endedLine: null,
    placed: newId(),
    tracked: { tool: 'select', points: [], lines: [], resting: null },
    scene: [],
    snappable: [],
    titles: [],
    frames: [],
    handles: [],
    frame: null,
    ownBox: null,
    clearanceLabels: [],
    gripCursor: null,
    inViewGrips: [],
    element: () => canvasRef.current!,
    setOverlay,
    setGripCursor,
  }
  const c = runtime.current
  Object.assign(c, { scene, snappable, titles, frames, handles, frame, ownBox, gripCursor, inViewGrips, clearanceLabels: clearanceLines?.map(({ label, index, at }) => ({ ...label, index, at })) ?? [] })

  // Switching tool or container abandons whatever was in progress; not the page a drag carries what it drags to (`pageCarry.ts`).
  useEffect(() => {
    if (carryingTo(scope)) return
    // A polyline in progress is kept as far as it got; anything else half-done is dropped.
    if (c.gesture.kind === 'poly') finishPoly(c, c.gesture, false)
    else reset(c)
    c.placed = newId()
    if (tool === 'connect') connectStart(c)
  }, [tool, placing, scope])

  useEffect(() => {
    const canvas = canvasRef.current!
    const observer = new ResizeObserver(() => {
      useStore.setState({ viewport: { width: canvas.clientWidth, height: canvas.clientHeight } })
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])

  // Frame the drawing whenever a different document is shown, once the canvas has a size.
  const sized = viewport.width > 0
  useEffect(() => {
    if (sized) zoomToFit()
  }, [doc.id, sized])

  // What is painted: while a text is typed in place, without that text. Kept from one paint to the
  // next, so that the painter can keep the drawing it painted from it (`drawScene`). Each viewpoint
  // of the page paints the picture of its view in its frame, where it is in the stacking order, a
  // white sheet under it: what is stacked over it in Structure shows over it (`viewPictures`).
  // Each viewpoint's frame as last painted, kept while it and its place are the same, so that the
  // painter sees nothing changed there and paints again only what an edit changed (`changedRect`).
  const framed = useRef(new Map<string, { item: SceneItem; at: string; drawn: SceneItem }>())
  const paintedScene = useMemo(() => {
    const typed = editingId ? shown.map((item) => (item.id === editingId ? { ...item, prims: withoutTyped(item.prims, editingBubble) } : item)) : shown
    const cameras = typed.filter((item) => item.node.type === 'camera' && !item.foreign)
    if (cameras.length === 0) return typed
    const frames = framesOf(doc, cameras.map((item) => item.node as NodeOf<'camera'>))
    return typed.map((item) => {
      const frame = item.node.type === 'camera' && !item.foreign ? frames.get(item.id) : undefined
      if (!frame) return item
      const at = `${frame.x},${frame.y},${frame.width},${frame.height}`
      const kept = framed.current.get(item.id)
      if (kept && kept.item === item && kept.at === at) return kept.drawn
      const sheet: Primitive = { kind: 'path', points: [{ x: frame.x, y: frame.y }, { x: frame.x + frame.width, y: frame.y }, { x: frame.x + frame.width, y: frame.y + frame.height }, { x: frame.x, y: frame.y + frame.height }], closed: true, fill: '#ffffff', stroke: 'none', screen: true }
      const picture: Primitive = { kind: 'image', x: frame.x, y: frame.y, width: frame.width, height: frame.height, href: `view:${item.id}`, screen: true }
      // What it keeps for printing (its picture, `picture`) is not shown: the view is drawn live; its eye is.
      const drawn = { ...item, prims: [sheet, picture, ...item.prims.filter((p) => p.screen)] }
      framed.current.set(item.id, { item, at, drawn })
      return drawn
    })
  }, [shown, editingId, editingBubble, doc])
  // A picture of a mosaic being framed, its whole shown over the rest, faded past its cell.
  const framedScene = useMemo(() => (framing ? [...paintedScene, framing.item] : paintedScene), [paintedScene, framing])
  // In a 3D view gone into, the rest of the drawing faded around it, as around a group or an
  // elevation gone into (ARCHITECTURE §10, "Views: one way to work in them").
  const openView = useStore((s) => s.openView)
  const [drawnScene, drawnAround] = useMemo((): [SceneItem[], SceneItem[]] => {
    const own = openView ? framedScene.filter((item) => item.id === openView) : []
    return own.length === 0 ? [framedScene, around] : [own, [...around, ...framedScene.filter((item) => item.id !== openView)]]
  }, [framedScene, around, openView])
  const circuits = useMemo(() => (circuitsOpen ? circuitMarks(doc, drawnScene) : undefined), [circuitsOpen, doc, drawnScene])

  // While pictures or views are dragged over a mosaic or out of one: the cells they would take, and the boxes of those in a mosaic, where they are taken.
  const mosaicDrop = useMosaicDrop((s) => s.shown)

  // Seen in 3D, the plan under it is not painted: painted again when it is shown.
  const in3d = useStore(shows3d)
  useEffect(() => {
    if (in3d) return
    const canvas = canvasRef.current!
    const dpr = window.devicePixelRatio || 1
    if (canvas.width !== viewport.width * dpr || canvas.height !== viewport.height * dpr) {
      canvas.width = viewport.width * dpr
      canvas.height = viewport.height * dpr
    }
    // The words being typed are shown by their editor instead; the rest of the object stays drawn.
    // Its box is the editor's, outlined: the selection's box, grips and sizes would be a second one.
    const typing = editingId !== undefined
    const picked = typing ? [] : selection
    span('paint canvas', () => drawScene(canvas.getContext('2d')!, { ...viewport, dpr }, view, drawnScene, picked, typing ? [] : drawnHandles, { ...overlay, inViews, circuits, inViewGrips: inViewGrips.flatMap(({ item, sides }) => sides.map((side) => ({ box: item.box, side }))), inViewSplits: inViewGrips.flatMap(({ item, splits }) => splits.map((y) => ({ box: item.box, y }))), viewLines, viewWords: { start: t('Left'), end: t('Right'), front: t('Front') }, labels: overlay.labels ?? (typing ? [] : selectionLabels), titles, frames, corner, grips: !typing && tool === 'select' && !roomsOnly(doc, selection) && !lockedAmong(doc, selection) && !laidOutAmong(doc, selection), boxless: roomsOnly(doc, selection), frame: !typing && frame ? { grips: frame.grips, up: frame.up } : null, box: overlay.box ?? (typing ? null : ownBox), edgeHover: edgeLines, edgeGrips: typing ? [] : edgeGrips, wallLinks, clearances: clearanceLines, flips, controls, mosaicDrop, viewKnob: typing ? null : knobbedView(doc, selection, handles, tool) }, showGrid, palette, drawnAround, grid))
  }, [drawnScene, drawnAround, view, viewport, selection, handles, frame, ownBox, selectionLabels, titles, frames, corner, overlay, showGrid, grid, palette, pictures, tool, edgeLines, wallLinks, clearanceLines, flips, inViews, circuits, inViewGrips, viewLines, drawnHandles, editingId, edgeGrips, mosaicDrop, in3d])

  // Lets the quick bar finish the shape in progress with the sizes typed there.
  useEffect(() => {
    drawing.commit = () => {
      const g = c.gesture
      const { world, ...keys } = c.lastWorld
      if (g.kind === 'draw') finishShape(c, g, aim(c, g, world, keys).p, true)
      else if (g.kind === 'arc') finishArc(c, g, world, keys)
      else if (g.kind === 'parallel') finishOffset(c, g, world, keys)
      else if (g.kind === 'turn' && g.from) finishTurn(c, g, world, keys)
      else if (g.kind === 'displace') finishMove(c, g, world, keys)
      else if (g.kind === 'poly') {
        g.points.push(polyPoint(c, g, world, keys).p)
        g.since = performance.now()
        useStore.setState({ drawLocks: {}, axisLock: null })
        preview([{ op: 'add_node', node: polyline(g.id, g.points, false, !!g.slab) }])
      }
      syncStep(c)
    }
    drawing.refresh = () => c.lastPointer && moveTo(c.lastPointer)
    // Worked out from where it is on the screen and the view as it is now, which keys may have moved since.
    drawing.pointer = () => (c.lastPointer && c.pointerIn ? toWorld(local(c, c.lastPointer), get().view) : null)
    return () => {
      drawing.commit = null
      drawing.refresh = null
      drawing.pointer = null
    }
  }, [])

  /** The menu for what is at a point of the screen, as the right button opens it: what is there is selected first, unless it is the selection. */
  const rightClick = (e: { clientX: number; clientY: number }) => {
    const s = get()
    const at = local(c, e)
    const world = toWorld(at, s.view)
    const under = throughMosaic(c, titleAt(c, at) ?? hitTest(c.scene, world, 5 / s.view.zoom))
    // Anywhere in the box around the selection is a click on the selection, not beside it. Rooms have none: their floor is not clickable.
    const bounds = roomsOnly(s.doc, s.selection) ? null : sceneBounds(c.scene.filter((item) => s.selection.includes(item.id)))
    const box = bounds && (c.ownBox ?? boundsFrame(bounds))
    const onSelection = !under && box !== null && frameContains(box, world, 6 / s.view.zoom)
    // Inside a view, what it shows of the plan under the pointer is what the menu is for, as a click there picks it.
    const inView = !under && openElevation && !isLocked(s.doc, s.doc.nodes[s.scope]) ? elevationItemAt(openElevation, s.doc, registry, world, 3 / s.view.zoom) : null
    if (inView && !isLocked(s.doc, inView.node)) {
      if (!s.selection.includes(inView.node.id)) selectInView([inView.node.id], s.scope)
    } else if (!onSelection && (under ? !s.selection.includes(under.id) : s.selection.length > 0)) select(under ? [under.id] : [])
    useStore.setState({ contextMenu: { x: e.clientX, y: e.clientY }, menuPoint: world })
  }

  // Two fingers move and zoom the view, a finger held still opens the menu, a stylus's hand is left out (`touch.ts`).
  const touch = useRef<TouchHandling | null>(null)
  touch.current ??= touchHandling(c, (e) => rightClick(e))

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (touch.current!.down(e)) return
    const s = get()
    const at = local(c, e)
    const world = toWorld(at, s.view)
    // A pointer the browser no longer tracks (a touch already cancelled) cannot be captured.
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Nothing to hold on to: the press still counts.
    }
    if (e.button === 1 || (e.button === 0 && (s.tool === 'hand' || c.space))) {
      if (c.space && c.spaceTap) c.spaceTap.used = true
      c.pan = { at: { x: e.clientX, y: e.clientY }, view: s.view }
      return
    }
    // A press on the plan lets go of the 3D view gone into: it is worked in only while it has the pointer.
    if (s.openView) comeOutOfView(false)
    if (e.button === 2) {
      // While drawing, the right button stops; otherwise it opens the menu for what is under it.
      if (s.tool !== 'select' || c.gesture.kind !== 'idle') return reset(c)
      return rightClick(e)
    }
    if (e.button !== 0) return
    // A click while a text is being typed ends the typing and does nothing else.
    if (s.editingText) return finishTextEdit()
    ;(PRESSES[s.tool] ?? DRAW_PRESS)(c, e, at, world)
  }

  /** Everything that follows the pointer. Also called without it having moved, to redraw after a size is typed. */
  const moveTo = (e: PointerAt) => {
    c.lastPointer = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey }
    const s = get()
    const at = local(c, e)
    const world = toWorld(at, s.view)
    if (c.pan) {
      const { view, at: from } = c.pan
      useStore.setState({ view: { ...view, x: view.x + e.clientX - from.x, y: view.y + e.clientY - from.y } })
      return
    }
    const g = c.gesture
    c.lastWorld = { world, altKey: e.altKey, shiftKey: e.shiftKey }
    const out: Shown = { marker: null, live: null, status: `${formatNumber(world.x)}, ${formatNumber(world.y)} ${unitSuffix()}`.trim(), previewed: true }
    // What the gesture works out for the pointer (snapping, lining up, the preview it asks for), timed by its kind.
    span(`pointer: ${g.kind}`, () => (MOVES[g.kind] as Move<Gesture['kind']>)(c, g, e, at, world, out))
    // A finished measurement stays on screen until the next one starts.
    const { marker } = out
    const tracked = trackedPoints(c)
    const lines = trackedLines(c)
    setOverlay((o) => ({ tracked: tracked.length > 0 ? tracked : undefined, trackedLines: lines.length > 0 ? lines : undefined, cut: out.cut, trim: out.trim, lit: out.lit, ends: out.ends, note: out.note, blocked: out.blocked, hovered: out.hovered, loose: out.loose, face: out.face, box: out.turning, marker: marker && { ...marker, label: snapName(marker.kind) }, smart: out.smart ?? (marker?.guides ? { lines: marker.guides, gaps: [], dashed: marker.kind === 'extension' || marker.kind === 'parallel' } : undefined), link: out.link, labels: out.labels, angle: out.angle, axis: out.axis, guide: out.guide, ghosts: out.ghosts, marquee: out.marquee, clearanceHover: out.clearanceHover, viewHover: out.viewHover, measure: out.measure ?? o.measure, angleReading: out.angleReading ?? o.angleReading }))
    // A failed preview has put its reason in the status bar; keep it there.
    if (out.previewed) useStore.setState({ status: out.status, drawLive: out.live })
  }

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (c.pan) {
      c.pan = null
      return
    }
    const s = get()
    const at = local(c, e)
    const world = toWorld(at, s.view)
    // Dragged here from the object library: it is put down where it is let go, once, and selected.
    if (s.tool === 'place' && s.placing?.carried && s.base) {
      const id = c.placed
      commit()
      setTool('select')
      select([id])
      return
    }
    const g = c.gesture
    ;(RELEASES[g.kind] as Release<Gesture['kind']> | undefined)?.(c, g, e, at, world)
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    const s = get()
    const line = c.endedLine
    const drawn = line && s.doc.nodes[line.id]
    if ((s.tool === 'line' || s.tool === 'curve') && line && drawn?.type === 'polyline' && performance.now() - line.time < 1500 && c.gesture.kind === 'idle') {
      // The line ended by the second click of this double-click: close it into a shape.
      c.endedLine = null
      apply([{ op: 'update_node', id: line.id, patch: { closed: true } }])
      return
    }
    const run = c.ended
    if ((s.tool === 'wall' || s.tool === 'railing') && run && performance.now() - run.time < 1500 && c.gesture.kind === 'idle') {
      // The run of walls (or railings) ended by the second click of this double-click: close it back to where it started.
      c.ended = null
      apply(wallOps(newId(), run.start, run.origin, s.tool === 'railing'))
      return
    }
    // The second click of this double-click went into a view, and picked what it shows there.
    if (s.tool !== 'select' || enteredJustNow()) return
    const hit = hitTest(c.scene, toWorld(local(c, e), s.view), 5 / s.view.zoom)
    // On an elevation's marker or line, however deep in groups, to its drawing, where it is shown:
    // never to what the marker is printed over (the walls round a room, from its name).
    const pointed = hit && pointedAt(c, local(c, e), toWorld(local(c, e), s.view))?.thing
    if (pointed?.node.type === 'elevation' && pointed.bounds && !boundsContainPoint(pointed.bounds, toWorld(local(c, e), s.view))) {
      useStore.setState({ selection: [pointed.id], corner: null, viewPart: null })
      return zoomToViewPicture()
    }
    // A double-click goes inside what was clicked (a component, a group, the words of a text), or,
    // on a wall, takes in the walls joined to it end to end: its run, then, once that is selected,
    // every wall that holds together with it; on a room's name, takes the walls and dividers round
    // its space, to move or change them together (the room goes with them). Cutting a wall in two is the Split tool's.
    if (hit?.node.type === 'wall') {
      const run = connectedWalls(s.doc, hit.node)
      const whole = run.every((id) => s.selection.includes(id)) && s.selection.length === run.length
      select(whole ? connectedWalls(s.doc, hit.node, true) : run)
    } else if (hit?.node.type === 'room') {
      const bounds = roomBounds(s.doc, hit.node).map((n) => n.id)
      if (bounds.length > 0) select(bounds)
    } else if (hit?.node.type === 'instance') editComponent(hit.node.component, hit.node)
    // Into a view, to work in it, in its own coordinates: change what it shows of the plan, show more
    // or less of it, draw its dimensions and notes; what was double-clicked in it selected there.
    // A plan view onto the plan it shows, framed on its area. A click on a view selected alone does
    // the same (`pressUp`): its double-click has gone in already at its first release.
    else if ((hit?.node.type === 'elevation' || hit?.node.type === 'planview') && hit.id === hit.node.id) goIntoViewAt(hit.node, toWorld(local(c, e), s.view))
    else if (hit?.node.type === 'group') {
      // Into the innermost group there, with what was double-clicked in it selected: a door seen
      // through groups in groups is picked up in one double-click, and Esc climbs out a group at a
      // time, the one left selected. It stops at a component's placement, which a second
      // double-click goes into: changing a component changes it everywhere it is placed.
      // It is the thing the pointer outlines (`pointedAt`).
      const thing = pointedAt(c, local(c, e), toWorld(local(c, e), s.view))?.thing
      if (!thing || thing.id === hit.id || !thing.node.parent) return editComponent(hit.id)
      editComponent(thing.node.parent)
      select([thing.id])
    }
    else if (hit?.node.type === 'text' || hit?.node.type === 'annotation') useStore.setState({ editingText: { id: hit.id } })
    else if (hit?.node.type === 'gridline') {
      // Its label is typed in the bubble nearest where it was double-clicked; with no bubble it has nowhere to be typed.
      const at = toWorld(local(c, e), s.view)
      const bubbles = gridlineBubbles(hit.node)
      const nearest = bubbles.reduce((best, b, i) => (dist(b.centre, at) < dist(bubbles[best].centre, at) ? i : best), 0)
      if (bubbles.length > 0) useStore.setState({ editingText: { id: hit.id, bubble: nearest } })
    }
  }

  useEffect(() => {
    const canvas = canvasRef.current!
    // A pinch or Ctrl zooms; a trackpad's two fingers move the view, a mouse wheel zooms (wheel.ts, and the `scroll` preference).
    let stream: WheelStream | null = null
    // About the pointer; about the middle of the plan when the pointer is off it (`around`).
    const onWheel = (e: WheelEvent, around?: Vec2) => {
      e.preventDefault()
      const { view, viewport } = get()
      const { scroll, wheelSpeed } = usePrefs.getState()
      const step = wheelMove(e, scroll, stream, performance.now(), viewport.height, wheelSpeed)
      stream = step.stream
      if ('pan' in step.move) return useStore.setState({ view: { ...view, x: view.x + step.move.pan.x, y: view.y + step.move.pan.y } })
      const at = around ?? local(c, e)
      const zoom = Math.min(20, Math.max(0.002, view.zoom * step.move.zoom))
      const world = toWorld(at, view)
      useStore.setState({ view: { zoom, x: at.x - world.x * zoom, y: at.y - world.y * zoom } })
    }
    // While something is dragged on the plan, the wheel zooms the plan wherever the pointer is, to see
    // where to put it down: over what is dragged (a view by its name, a 3D view by its picture), which
    // took the wheel for itself, about the pointer; over the Pages panel, to be carried to another
    // page, about the middle of the plan.
    // Whether a button is held: what the wheel event says of the buttons is not to be relied on.
    let held = false
    const press = () => void (held = true)
    const release = () => void (held = false)
    const offPlan = (e: WheelEvent) => {
      if (!held || (c.gesture.kind === 'idle' && !carrying()) || e.target === canvas) return
      e.stopPropagation()
      const { viewport } = get()
      const at = local(c, e)
      const over = at.x >= 0 && at.y >= 0 && at.x <= viewport.width && at.y <= viewport.height
      onWheel(e, over ? at : { x: viewport.width / 2, y: viewport.height / 2 })
    }
    const onPlan = (e: WheelEvent) => onWheel(e)
    canvas.addEventListener('wheel', onPlan, { passive: false })
    window.addEventListener('wheel', offPlan, { passive: false, capture: true })
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', release, true)
    return () => {
      canvas.removeEventListener('wheel', onPlan)
      window.removeEventListener('wheel', offPlan, { capture: true })
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('pointerup', release, true)
      window.removeEventListener('pointercancel', release, true)
    }
  }, [])

  // Commands such as undo replace the document, so a half-finished gesture no longer applies.
  useEffect(() => onCommand((command) => command.interrupts && reset(c)), [])

  // Rebindable shortcuts are handled by the command registry. These three stay with the canvas
  // because what they do depends on the gesture in progress. Space held moves the view; a tap on
  // it puts the drawing down and goes back to selecting, which is what usually follows, and in the
  // Select tool goes back to the last tool, as Enter does (`tool.repeat`).
  useEffect(() => {
    // Shift pressed or let go while something is moved holds it level or upright, or no longer, at once.
    const onShift = (e: KeyboardEvent) => {
      if (e.key !== 'Shift' || e.repeat || c.gesture.kind !== 'move' || !c.lastPointer) return
      c.lastPointer = { ...c.lastPointer, shiftKey: e.type === 'keydown' }
      drawing.refresh?.()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      onShift(e)
      if ((e.target as HTMLElement).closest('input, textarea, select, .select') && !keysPassedOn.has(e)) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const s = get()
      // Space with Shift flips what is drawn or selected (a command, which can be given plain Space
      // too): a key a command takes neither pans nor finishes the drawing.
      if (e.key === ' ' && commandFor(e)) return
      if (e.key === ' ') {
        c.space = true
        if (!e.repeat) c.spaceTap = { at: performance.now(), used: false }
        e.preventDefault()
      } else if (((/^[0-9]$/.test(e.key) && !e.shiftKey) || (e.key === '*' && !commandFor(e))) && document.querySelector('.quickbar .quick-size')) {
        // Typing a number while drawing goes to the first size field; the digit lands in it. So does
        // a star, which starts a number of the grid's main lines ("*2", `parseLength`).
        document.querySelector<HTMLInputElement>('.quickbar .quick-size input')?.focus()
      } else if ((e.key === 'Escape' || e.key === 'Enter') && c.gesture.kind === 'poly') {
        // A polyline is finished, not thrown away, by Esc or Enter.
        finishPoly(c, c.gesture, false)
      } else if (e.key === 'Escape') {
        // The connect tool goes from the switch selected: Esc lets it go.
        if (c.gesture.kind === 'connect') select([])
        if (c.gesture.kind !== 'idle') reset(c)
        // A proposal of the assistant shown on the plan: closed first.
        else if (useReview.getState().previewing) closePreview()
        else if (s.tool !== 'select') setTool('select')
        // Going through the placements of a component: Escape stops, leaving the one shown selected.
        // In a 3D view gone into: out of it, its viewpoint selected, as out of a group.
        else if (s.openView) comeOutOfView()
        else if (useWindows.getState().browsing) stopBrowsing()
        else if (s.selection.length > 0 || s.corner) select([])
        // In a plan view gone into, with nothing selected: back to where it was gone into from.
        else if (s.openPlan) comeOutOfView()
        else if (s.scope !== s.page) editComponent(null)
        // Out on the page with nothing to let go of but the places just left.
        else if (s.trail) forgetTrail()
      } else if (e.key === 'Enter') {
        // In the Select tool with nothing under way, Enter goes back to the last tool, as in AutoCAD;
        // not on a button, which Enter presses.
        if (s.tool === 'select' && c.gesture.kind === 'idle' && !e.repeat && !(e.target as HTMLElement).closest('button, a')) executeById('tool.repeat')
        else reset(c)
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      onShift(e)
      if (e.key !== ' ') return
      c.space = false
      const tap = c.spaceTap
      c.spaceTap = null
      if (!tap || tap.used || performance.now() - tap.at > 300) return
      if ((e.target as HTMLElement).closest('input, textarea, select, .select')) return
      // Not in the middle of dragging something: only a drawing being made is put down, as Esc does.
      const g = c.gesture
      // Already selecting, with nothing under way: back to the last tool, as Enter (so two taps
      // after drawing put it down and take the tool up again).
      if (get().tool === 'select' && g.kind === 'idle') return executeById('tool.repeat')
      if (g.kind === 'poly') finishPoly(c, g, false)
      else if (['draw', 'offset', 'chain', 'arc', 'parallel', 'fillet', 'measure', 'angle', 'turn', 'displace'].includes(g.kind)) reset(c)
      else if (g.kind !== 'idle') return
      if (get().tool !== 'select') setTool('select')
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [])

  // The tag tool picks things, as the select tool does, rather than a point: the arrow (the owner's choice).
  const cursor = tool === 'hand' ? 'grab' : tool === 'select' ? (gripCursor ?? 'default') : tool === 'tag' ? 'default' : tool === 'eyedropper' ? EYEDROPPER_CURSOR : 'crosshair'
  return (
    <canvas
      ref={canvasRef}
      className="canvas"
      style={{ cursor }}
      onPointerDown={(e) => (onPointerDown(e), syncStep(c))}
      // A press that has just opened words to type in place (a text, a note) leaves the focus in
      // them: the browser would otherwise move it as the mouse goes down, after the box took it.
      onMouseDown={(e) => e.button === 0 && get().editingText && e.preventDefault()}
      onPointerMove={(e) => {
        c.pointerIn = true
        return touch.current!.move(e) || moveTo(e)
      }}
      onPointerUp={(e) => touch.current!.up(e) || (onPointerUp(e), syncStep(c))}
      onPointerCancel={(e) => touch.current!.up(e)}
      onPointerLeave={() => {
        c.pointerIn = false
        // A face or a thing pointed at is no longer once the pointer has gone, to the panels or elsewhere.
        setOverlay((o) => (o.hovered ? { ...o, hovered: undefined } : o))
        if (c.gesture.kind !== 'idle' || !get().wallFace) return
        useStore.setState({ wallFace: null })
        setOverlay((o) => ({ ...o, face: undefined }))
      }}
      onDoubleClick={(e) => (onDoubleClick(e), syncStep(c))}
      // A modifier dragged by its name in Properties, let go on an object: given to it, or to the
      // selection it is in; the object outlined while it would take it.
      onDragOver={(e) => {
        if (!carriesModifier(e)) return
        const item = pointedAt(c, local(c, e), toWorld(local(c, e), get().view))?.item
        const takes = canDropModifier(item?.id)
        if (takes) e.preventDefault()
        e.dataTransfer.dropEffect = takes ? 'copy' : 'none'
        setOverlay((o) => (o.hovered?.thing === item || (!takes && !o.hovered) ? o : { ...o, hovered: takes && item ? { thing: item } : undefined }))
      }}
      onDragLeave={() => setOverlay((o) => (o.hovered ? { ...o, hovered: undefined } : o))}
      onDrop={(e) => {
        if (!carriesModifier(e)) return
        e.preventDefault()
        setOverlay((o) => (o.hovered ? { ...o, hovered: undefined } : o))
        const id = pointedAt(c, local(c, e), toWorld(local(c, e), get().view))?.item.id
        const { selection } = get()
        if (id) dropModifier(selection.includes(id) ? selection : [id])
      }}
      onContextMenu={(e) => e.preventDefault()}
    />
  )
}
