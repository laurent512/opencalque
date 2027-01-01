import { InstanceBar } from './InstanceBar'
import { Component, Fragment, useEffect, useRef, useState, type RefObject } from 'react'
import { isOfSheets, type NodeOf, ROOF_KIND, rootOf, type Document } from '@opencalque/core'
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  DoorOpen,
  LibraryBig,
  Redo2,
  FlipHorizontal2,
  FlipVertical2,
  StickyNote,
  Undo2,
  type LucideIcon,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  BringToFront,
  AlignVerticalSpaceAround,
} from 'lucide-react'
import { canFlipSide, show3d, shows3d } from './actions'
import { buttonOfMode, PLACE_MODES, pickButton, placeModeOf, type ModeButton, type PlaceMode } from './placeModes'
import { CanvasView } from './canvas/CanvasView'
import { AssistantLayer } from './canvas/AssistantLayer'
import { executeById, formatKey, useShortcutLabel } from './commands'
import { msg, t } from './i18n'
import { QuickBar } from './QuickBar'
import type { ScopeStep } from './scopePath'
import { registry, useExtensions } from './extensions'
import { leaveTo, returnTo, showPage, trailAhead } from './navigation'
import { redo, selectionHere, setTool, undo, useStore } from './store'
import { hintsFor, type Hint, type Tool } from './tools'
import { buttonOf, ICONS, isPlacer, isTool, itemOf, modeFor, SEPARATOR, shownTool, tidyToolbar, type ButtonTool } from './toolbar'
import { TextEditor } from './TextEditor'
import { ViewFrames } from './perspective/ViewFrames'
import { Stage3D } from './perspective/Stage3D'
import { ElevationLabels } from './canvas/ElevationLabels'
import { CellButtons } from './canvas/CellButtons'
import { HELD_BY_ORTHO } from './canvas/gesture'
import { ClearanceEditor } from './ClearanceEditor'
import { IconButton, labelOf, TypeIcon, useSlidingMark } from './ui'
import { ViewChoice } from './ViewMenus'
import { useWindows } from './windows'
import { usePrefs } from './prefs'


/**
 * Stacking, aligning and spacing the selection: one button in the toolbar, its choices in a list,
 * each offered from the number of objects it needs. The properties panel has none of them.
 */
const ARRANGE: (GroupAction & { least: number })[] = [
  { command: 'edit.bringToFront', title: msg('Bring to front'), icon: ArrowUpToLine, least: 1 },
  { command: 'edit.bringForward', title: msg('Bring forward'), icon: ArrowUp, least: 1 },
  { command: 'edit.sendBackward', title: msg('Send backward'), icon: ArrowDown, least: 1 },
  { command: 'edit.sendToBack', title: msg('Send to back'), icon: ArrowDownToLine, least: 1 },
  { command: 'edit.align.left', title: msg('Align left'), icon: AlignStartVertical, least: 2 },
  { command: 'edit.align.center', title: msg('Align centres, across'), icon: AlignCenterVertical, least: 2 },
  { command: 'edit.align.right', title: msg('Align right'), icon: AlignEndVertical, least: 2 },
  { command: 'edit.align.top', title: msg('Align top'), icon: AlignStartHorizontal, least: 2 },
  { command: 'edit.align.middle', title: msg('Align middles, up and down'), icon: AlignCenterHorizontal, least: 2 },
  { command: 'edit.align.bottom', title: msg('Align bottom'), icon: AlignEndHorizontal, least: 2 },
  { command: 'edit.distribute.x', title: msg('Space evenly, across'), icon: AlignHorizontalSpaceAround, least: 3 },
  { command: 'edit.distribute.y', title: msg('Space evenly, up and down'), icon: AlignVerticalSpaceAround, least: 3 },
]

/** Flipping the selection on itself, listed with the rotate tool. */
const FLIPS: GroupAction[] = [
  { command: 'edit.flipHorizontal', title: msg('Mirror horizontally'), icon: FlipHorizontal2 },
  { command: 'edit.flipVertical', title: msg('Mirror vertically'), icon: FlipVertical2 },
]

/** A toolbar button whose tooltip shows the command's current shortcut. */
function CommandButton(props: { command: string; title: string; onClick: () => void; active?: boolean; disabled?: boolean; children: React.ReactNode }) {
  const shortcut = useShortcutLabel(props.command)
  return (
    <IconButton title={shortcut ? `${props.title} (${shortcut})` : props.title} onClick={props.onClick} active={props.active} disabled={props.disabled}>
      {props.children}
    </IconButton>
  )
}

function ToolButton({ id }: { id: ButtonTool }) {
  const active = useStore((s) => buttonOf(s.tool) === id)
  const [title, Icon] = ICONS[id]
  // A tool with modes (Slab, Trémie) is taken up again in the one used last.
  return (
    <CommandButton command={`tool.${id}`} title={t(title)} active={active} onClick={() => setTool(modeFor(id, useStore.getState().recentTools))}>
      <Icon size={18} />
    </CommandButton>
  )
}

/** A button that places one kind of object, such as a door. It is absent when no extension in use provides the kind. */
function PlaceButton({ kind, icon: Icon }: { kind: string; icon: LucideIcon }) {
  useExtensions((s) => s.version)
  const active = useStore((s) => s.tool === 'place' && s.placing?.type === 'parametric' && s.placing.kind === kind)
  const object = registry.parametric.get(kind)
  if (!object) return null
  return (
    <CommandButton command={`place.${kind}`} title={t(object.label)} active={active} onClick={() => setTool('place', { type: 'parametric', kind })}>
      <Icon size={18} />
    </CommandButton>
  )
}

function ShapeChoice({ id, current, onPick }: { id: Tool; current: boolean; onPick: () => void }) {
  const shortcut = useShortcutLabel(`tool.${id}`)
  const [title, Icon] = ICONS[id as ButtonTool]
  const [name, ...explained] = t(title).split(/\s*:\s*/)
  return (
    // The tool in use is in the accent colour, as its button is: no tick in front, which would take room.
    // What it does, when its title says more than its name, is its tooltip, as on its button: a name
    // alone (an opening in the floor, a spline) does not tell everyone what the tool is for.
    <button role="menuitem" className={current ? 'current' : undefined} aria-current={current || undefined} title={explained.length > 0 ? t(title) : undefined} onClick={onPick}>
      <Icon size={15} />
      {/* Just the name: the explanation after the colon is in the tooltip, not in the list. */}
      <span className="menu-title">{name}</span>
      <kbd>{shortcut}</kbd>
    </button>
  )
}

/** Something done at once to the selection, listed with tools: a command, its name and its picture. */
type GroupAction = { command: string; title: string; icon: LucideIcon }

function ActionChoice({ action, disabled, onPick }: { action: GroupAction; disabled: boolean; onPick: () => void }) {
  const shortcut = useShortcutLabel(action.command)
  const Icon = action.icon
  return (
    <button role="menuitem" disabled={disabled} onClick={onPick}>
      <Icon size={15} />
      <span className="menu-title">{t(action.title)}</span>
      <kbd>{shortcut}</kbd>
    </button>
  )
}

/** A list that opens from a button: it closes on a press anywhere outside `ref`, or on any key. */
function useMenu<T extends HTMLElement>() {
  const [open, setOpen] = useState(false)
  const ref = useRef<T>(null)
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as HTMLElement)) setOpen(false)
    }
    // A key pressed while the list is open is a shortcut or Esc: either way the list has had its turn.
    const onKeyDown = () => setOpen(false)
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open])
  return { open, setOpen, ref }
}

/**
 * One button for several related tools: it shows the one used last, and the arrow beside it lists
 * the others, then any `actions`, which act on the selection at once rather than being tools.
 */
function ToolGroup({ tools, current: shape, more, actions = [] }: { tools: Tool[]; current: Tool; more: string; actions?: GroupAction[] }) {
  const selected = useStore((s) => s.selection.length > 0)
  const { open, setOpen, ref: group } = useMenu<HTMLDivElement>()

  return (
    <div className="tool-group" ref={group}>
      <ToolButton id={shape as ButtonTool} />
      <button className={`tool-more${open ? ' open' : ''}`} title={more} aria-label={more} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronUp size={12} />
      </button>
      {open && (
        <div className="menu-list tool-menu" role="menu">
          {tools.map((id) => (
            <ShapeChoice
              key={id}
              id={id}
              current={id === shape}
              onPick={() => {
                setOpen(false)
                setTool(modeFor(id as ButtonTool, useStore.getState().recentTools))
              }}
            />
          ))}
          {actions.length > 0 && <hr />}
          {actions.map((action) => (
            <ActionChoice
              key={action.command}
              action={action}
              disabled={!selected}
              onPick={() => {
                setOpen(false)
                executeById(action.command)
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * The Window, Roof and Stair buttons (#94, #112, #131, the owner's choice): each places its objects in modes
 * chosen in the bar above the tools (`placeModes.ts`): a window in a wall or in a roof; a roof, or an
 * opening in one drawn by two corners; a stair, straight, L-shaped, U-shaped or spiral. Lit in any of
 * its modes, it takes up the one used last.
 */
function ModesButton({ button, icon: Icon, title }: { button: ModeButton; icon: LucideIcon; title: string }) {
  useExtensions((s) => s.version)
  const active = useStore((s) => buttonOfMode(placeModeOf(s.tool, s.placing)) === button)
  const modes = (PLACE_MODES[button] as PlaceMode[]).filter((mode) => mode.tool || registry.parametric.has(mode.id))
  if (modes.length === 0) return null
  const first = modes[0]
  return (
    <CommandButton command={first.tool ? `tool.${first.tool}` : `place.${first.id}`} title={t(title)} active={active} onClick={() => pickButton(button)}>
      <Icon size={18} />
    </CommandButton>
  )
}

/** Whether a placer (the door, the window, the roof) has something to place: an extension in use provides its objects. */
const placerHere = (id: string): boolean => (id === 'door' ? registry.parametric.has('arch.door') : (PLACE_MODES[id as ModeButton] as PlaceMode[]).some((mode) => mode.tool || registry.parametric.has(mode.id)))
/** The placer in use, if any. */
const placerInUse = (tool: Tool, placing: Parameters<typeof placeModeOf>[1]): string | null => (tool === 'place' && placing?.type === 'parametric' && placing.kind === 'arch.door' ? 'door' : buttonOfMode(placeModeOf(tool, placing)))
/** What a placer's button does. */
const pickPlacer = (id: string) => (id === 'door' ? setTool('place', { type: 'parametric', kind: 'arch.door' }) : pickButton(id as ModeButton))
/** The command whose shortcut a placer shows. */
const placerCommand = (id: string) => (id === 'door' ? 'place.arch.door' : `place.${(PLACE_MODES[id as ModeButton] as PlaceMode[])[0].id}`)

/** A placer's button, alone or shown by a group. */
function PlacerButton({ id }: { id: string }) {
  if (id === 'door') return <PlaceButton kind="arch.door" icon={DoorOpen} />
  const { icon, title } = itemOf(id)!
  return <ModesButton button={id as ModeButton} icon={icon} title={title} />
}

function PlacerChoice({ id, current, onPick }: { id: string; current: boolean; onPick: () => void }) {
  const shortcut = useShortcutLabel(placerCommand(id))
  const { title, icon: Icon } = itemOf(id)!
  return (
    <button role="menuitem" className={current ? 'current' : undefined} aria-current={current || undefined} onClick={onPick}>
      <Icon size={15} />
      <span className="menu-title">{t(title)}</span>
      <kbd>{shortcut}</kbd>
    </button>
  )
}

/**
 * Door, Window and Roof on one button (the owner's choice, to keep the toolbar short): it shows the
 * one in use, else the one used last, else the first, and the arrow beside it lists them all.
 */
function PlacerGroup({ ids }: { ids: string[] }) {
  useExtensions((s) => s.version)
  const inUse = useStore((s) => placerInUse(s.tool, s.placing))
  const [last, setLast] = useState<string | null>(null)
  useEffect(() => {
    if (inUse && ids.includes(inUse)) setLast(inUse)
  }, [inUse, ids])
  const { open, setOpen, ref: group } = useMenu<HTMLDivElement>()
  const here = ids.filter(placerHere)
  if (here.length === 0) return null
  if (here.length === 1) return <PlacerButton id={here[0]} />
  const shown = [inUse, last].find((id): id is string => !!id && here.includes(id)) ?? here[0]
  const more = here.map((id) => t(itemOf(id)!.title)).join(', ')
  return (
    <div className="tool-group" ref={group}>
      <PlacerButton id={shown} />
      <button className={`tool-more${open ? ' open' : ''}`} title={more} aria-label={more} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronUp size={12} />
      </button>
      {open && (
        <div className="menu-list tool-menu" role="menu">
          {here.map((id) => (
            <PlacerChoice
              key={id}
              id={id}
              current={id === inUse}
              onPick={() => {
                setOpen(false)
                pickPlacer(id)
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/** Undo, and beside it an arrow that offers Redo: used far less, it takes no button of its own. */
function UndoGroup({ canUndo, canRedo }: { canUndo: boolean; canRedo: boolean }) {
  const { open, setOpen, ref: group } = useMenu<HTMLDivElement>()
  const more = t('Redo')
  return (
    <div className="tool-group" ref={group}>
      <CommandButton command="edit.undo" title={t('Undo')} onClick={undo} disabled={!canUndo}>
        <Undo2 size={18} />
      </CommandButton>
      <button className={`tool-more${open ? ' open' : ''}`} title={more} aria-label={more} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronUp size={12} />
      </button>
      {open && (
        <div className="menu-list tool-menu" role="menu">
          <ActionChoice
            action={{ command: 'edit.redo', title: msg('Redo'), icon: Redo2 }}
            disabled={!canRedo}
            onPick={() => {
              setOpen(false)
              redo()
            }}
          />
        </div>
      )}
    </div>
  )
}

/** The button that aligns and spaces the selection; usable from two objects, spacing from three. */
function ArrangeMenu() {
  const count = useStore((s) => s.selection.length)
  const { open, setOpen, ref: group } = useMenu<HTMLDivElement>()
  // Nothing to arrange with nothing selected: the list closes rather than offering only greyed choices.
  useEffect(() => {
    if (count < 1) setOpen(false)
  }, [count])
  return (
    <div className="tool-group" ref={group}>
      <IconButton title={t('Arrange: stacking order, align, space evenly')} active={open} disabled={count < 1} onClick={() => setOpen(!open)}>
        <BringToFront size={18} />
      </IconButton>
      {open && (
        <div className="menu-list tool-menu" role="menu">
          {ARRANGE.map((action, i) => (
            <div key={action.command} style={{ display: 'contents' }}>
              {(i === 4 || i === 10) && <hr />}
              <ActionChoice
                action={action}
                disabled={count < action.least}
                onPick={() => {
                  setOpen(false)
                  executeById(action.command)
                }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}


/** What is worth knowing about the space drawn in, once inside a component. */
const COMPONENT_NOTE = msg('The red and green axes cross at the insertion point of the component')
const SHEET_NOTE = msg('Drawn on a sheet as it prints, in millimetres of paper')
const TITLE_NOTE = msg('The title block of every sheet, in millimetres of paper')

/** What is said of the component being edited. */
const noteOf = (component: NodeOf<'component'>) => (component.titleBlock !== undefined ? TITLE_NOTE : component.sheet !== undefined ? SHEET_NOTE : COMPONENT_NOTE)

function Hints() {
  // Going through the placements of a component, its bar takes their place.
  const browsing = useWindows((s) => s.browsing !== null)
  const tool = useStore((s) => s.tool)
  const step = useStore((s) => s.drawStep)
  const typing = useStore((s) => s.editingText !== null)
  const selected = useStore((s) => s.selection.length > 0)
  const brushing = useStore((s) => s.brush !== null)
  const measured = useStore((s) => s.calibration !== null)
  const opening = useStore((s) => s.placing?.type === 'parametric' && Boolean(registry.parametric.get(s.placing.kind)?.opening))
  const mounted = useStore((s) => s.placing?.type === 'parametric' && Boolean(registry.parametric.get(s.placing.kind)?.mount))
  const view = useStore((s) => (s.placing?.type === 'elevation' ? (s.placing.sided ? 'section' : 'elevation') : s.placing?.type === 'views' ? 'views' : null))
  // Whether Shift+Space would flip something: the wall tool drawing by a face, a door being placed.
  const flips = useStore((s) => (s.tool === 'wall' || s.tool === 'railing' ? s.wallJustify !== 'center' : canFlipSide()))
  // With the select tool, a preview in progress is an object being moved, reshaped, scaled or turned.
  const dragging = useStore((s) => s.tool === 'select' && s.base !== null && !s.editingText)
  const clearanceDrag = useStore((s) => s.clearanceDrag)
  const roofing = useStore((s) => s.tool === 'place' && s.placing?.type === 'parametric' && s.placing.kind === ROOF_KIND)
  const walls = useStore((s) => s.selection.some((id) => s.doc.nodes[id]?.type === 'wall'))
  const face = useStore((s) => s.wallFace)
  const inside = useStore((s) => {
    const root = rootOf(s.doc, s.scope)
    return root?.type === 'component' ? noteOf(root) : null
  })
  // A rectangle or an ellipse alone is resized by the frame around it (resize.ts).
  // A placed component is stretched by such a frame too, Shift keeping its proportions.
  // Inside a view, what it shows of the plan, picked there, has none of the plan's frame (`selectionHere`).
  const boxed = useStore((s) => {
    const here = selectionHere(s)
    return s.tool === 'select' && here.length === 1 && ['rect', 'ellipse', 'instance'].includes(s.doc.nodes[here[0]]?.type ?? '')
  })
  // Kept as the Properties panel keeps them, Shift setting them apart; else Shift keeps them.
  const keepProportions = usePrefs((p) => p.keepProportions)
  const dimensionsInLine = usePrefs((p) => p.dimensionMode === 'line')
  const curvedDivider = usePrefs((p) => p.dividerShape === 'curved')
  const pulledCurve = usePrefs((p) => p.curveKind === 'pulled')
  const ortho = usePrefs((p) => p.ortho)
  const orthoKey = useShortcutLabel('view.toggleOrtho')
  // A stair is resized by such a frame too, but makes its own of what it is given (the depth of its treads), and has no proportions to keep.
  const stretchy = useStore((s) => {
    const here = selectionHere(s)
    const node = s.tool === 'select' && here.length === 1 ? s.doc.nodes[here[0]] : undefined
    return node?.type === 'parametric' && Boolean(registry.parametric.get(node.kind)?.box)
  })
  let hints: Hint[]
  if (typing) hints = [['', t('Type the text')], ['Enter', t('starts a new line')], ['Esc', t('finishes')]]
  else if (tool === 'eyedropper')
    hints = brushing
      ? [['', t('Click each object to give it the look taken')], ['Esc', t('finishes')]]
      : [['', selected ? t('Click an object to give its look to what is selected') : t('Click an object to take its look: then each click gives it to what it lands on')]]
  else if (tool === 'calibrate') {
    // Two points on the plan, then their real distance, which is typed in the panel.
    hints = measured
      ? [['', t('Type the real distance between the two points, in the panel on the right')]]
      : step === 0
        ? [['', t('Click the first of two points whose real distance you know')]]
        : [['', t('Click the second point')], ['Shift', t('keeps it level, upright or at 45°')]]
  }
  // The length of a temporary dimension dragged with Alt, as a number field's is.
  else if (clearanceDrag) hints = [['', t('A millimetre a pixel')], ['Shift', t('ten at a time')]]
  // Ctrl grows a wall both ways, as it resizes from the middle in office programs; Alt keeps its meaning.
  else if (face === 'drag') hints = [['', t('The other face stays where it is; joined walls stay joined')], [formatKey('Mod'), t('grows both sides, the middle staying put')], ['Alt', t('ignores the grid and snapping')]]
  else if (face === 'hover' && !dragging) hints = [['', t('Drag the face to make the wall thicker or thinner on this side')], [formatKey('Mod'), t('both sides at once')]]
  else if (face === 'end drag') hints = [['', t('The wall keeps its direction, its other end where it is')], ['Alt', t('ignores the grid and snapping')]]
  else if (face === 'end hover' && !dragging) hints = [['', t('Drag the end to make the wall longer or shorter')], ['', t('the point at the end moves it anywhere')]]
  else if (dragging && stretchy) hints = [['', t('The side opposite stays where it is')], ['Shift', keepProportions ? t('changes width and height apart') : t('keeps its proportions, from a corner')], ['Alt', t('ignores the grid and snapping')]]
  else if (stretchy) hints = [['', t('Drag a side to make it longer or wider, a corner for both')], ['', t('the knob above turns it')]]
  else if (dragging && boxed) hints = [['Shift', keepProportions ? t('changes width and height apart') : t('keeps its proportions, from a corner')], ['Alt', t('ignores the grid and snapping')]]
  else if (boxed) hints = [['', t('Drag the middle of a side to change one size, a corner to change both')], ['', t('the knob above turns it')]]
  else if (dragging) hints = walls ? [['', t('Joined walls stretch to stay joined')], ['Shift', t('moves it level or upright')], ['↑ ←', t('holds it upright or level')], ['Alt', t('moves it alone, off the grid')]] : [['Shift', t('moves it level or upright; keeps an end on its own line, or level, upright or at 45° with its other end')], ['↑ ←', t('holds it upright or level')], ['Alt', t('ignores the grid and snapping')]]
  // A roof fits itself over the building under the pointer (#94).
  else if (roofing) hints = [['', t('In a building or on its walls: the roof fits over them')], ['Alt', t('placed as it is')]]
  else hints = hintsFor(tool, step, opening, selected, flips, mounted, view, dimensionsInLine, curvedDivider, pulledCurve)
  // Ortho stays on from one session to the next, and Alt does not let it go: while it holds what
  // is drawn or dragged, it is said, after the next thing to do, with the key that turns it off.
  if (ortho && !typing && (dragging ? !face : step > 0 && HELD_BY_ORTHO.includes(tool))) {
    const at = hints.length > 0 && !hints[0][0] ? 1 : 0
    const said: Hint = orthoKey ? [orthoKey, t('turns off Ortho, which holds it level or upright')] : ['', t('Ortho holds it level or upright (View › Snapping)')]
    hints = [...hints.slice(0, at), said, ...hints.slice(at)]
  }
  // With nothing else to say, inside a component: what its space is.
  if (hints.length === 0 && inside) hints = [['', t(inside)]]
  if (hints.length === 0 || browsing) return null
  return (
    <div className="hint-bar">
      {hints.map(([key, text], i) => (
        <span key={key + text} className={i === 0 && !key ? 'next' : undefined}>
          {key && <kbd>{key}</kbd>}
          {text}
        </span>
      ))}
    </div>
  )
}

/** The floating toolbar, as the `toolbar` preference lays it out (toolbar.ts); a right-click on it sets it up. */
function Toolbar() {
  const canUndo = useStore((s) => s.past.length > 0)
  const canRedo = useStore((s) => s.future.length > 0)
  const active = useStore((s) => s.tool)
  const recent = useStore((s) => s.recentTools)
  const entries = tidyToolbar(usePrefs((p) => p.toolbar))
  const shownBar = usePrefs((p) => p.showToolbar)
  const bar = useRef<HTMLDivElement>(null)
  // The bars that float above it (the quick bar) sit on its height, as it grows when its tools wrap:
  // the height the toolbar took, kept while it is put away, for the quick bar of a tool in use.
  useEffect(() => {
    const element = bar.current
    const stage = element?.closest<HTMLElement>('.stage')
    if (!element || !stage) return
    const observer = new ResizeObserver(() => stage.style.setProperty('--toolbar-height', `${element.offsetHeight}px`))
    observer.observe(element)
    return () => observer.disconnect()
  }, [shownBar])
  const toggle = () => executeById('view.toggleToolbar')
  const collapseTitle = t('Hide the toolbar')
  if (!shownBar) {
    return (
      <button type="button" className="toolbar-show" title={t('Show toolbar')} aria-label={t('Show toolbar')} aria-expanded={false} onClick={toggle}>
        <ChevronUp size={16} />
      </button>
    )
  }
  const button = (ids: string[]) => {
    const key = ids.join(' ')
    if (ids.every(isPlacer)) return ids.length > 1 ? <PlacerGroup key={key} ids={ids} /> : <PlacerButton key={key} id={ids[0]} />
    if (ids.length > 1 || isTool(ids[0])) {
      const tools = ids as ButtonTool[]
      if (tools.length === 1) return <ToolButton key={key} id={tools[0]} />
      const shown = shownTool(tools, active, recent)
      const more = tools.map((tool) => t(ICONS[tool][0]).split(/\s*:/)[0]).join(', ')
      // Mirroring is not a tool: the selection is flipped on itself, at once, from the list of the tools that move it.
      return <ToolGroup key={key} tools={tools} current={shown} more={more} actions={tools.some((tool) => tool === 'rotate' || tool === 'move') ? FLIPS : []} />
    }
    switch (ids[0]) {
      case 'library':
        return (
          <CommandButton key={key} command="warehouse.components" title={t('Object library: stairs, furniture and every other object')} onClick={() => executeById('warehouse.components')}>
            <LibraryBig size={18} />
          </CommandButton>
        )
      case 'arrange':
        return <ArrangeMenu key={key} />
      default:
        return <UndoGroup key={key} canUndo={canUndo} canRedo={canRedo} />
    }
  }
  return (
    <div
      ref={bar}
      className="toolbar"
      onContextMenu={(e) => {
        e.preventDefault()
        executeById('prefs.toolbar')
      }}
    >
      {entries.map((entry, i) => (entry === SEPARATOR ? <hr key={`separator ${i}`} /> : button(entry)))}
      <hr />
      <button type="button" className="toolbar-collapse" title={collapseTitle} aria-label={collapseTitle} aria-expanded onClick={toggle}>
        <ChevronDown size={15} />
      </button>
    </div>
  )
}

/** How many places the breadcrumb shows before folding the middle of the way into a list. */
const CRUMBS = 5

/** What a place on the way to the scope is called. */
function crumbName(doc: Document, id: string): string {
  const node = doc.nodes[id]
  if (node.type === 'component' && node.titleBlock !== undefined) return t('Title block')
  return node.type === 'component' && node.sheet !== undefined ? t('On every sheet') : labelOf(doc, node)
}

/** A place on the way, with the picture the Structure list gives its kind. */
function CrumbName({ id }: { id: string }) {
  const doc = useStore((s) => s.doc)
  const node = doc.nodes[id]
  return (
    <>
      {node.type === 'component' && isOfSheets(node) ? (
        <i className="type-icon">
          <StickyNote size={13} />
        </i>
      ) : (
        <TypeIcon node={node} />
      )}
      <span>{crumbName(doc, id)}</span>
    </>
  )
}

/** Places in a row, the middle folded into one list when there are more than `most`, keeping `head` first and `tail` last. */
function folded(steps: ScopeStep[], most: number, head: number, tail: number): (ScopeStep | ScopeStep[])[] {
  return steps.length > most ? [...steps.slice(0, head), steps.slice(head, steps.length - tail), ...steps.slice(steps.length - tail)] : steps
}

/** The middle of a long way, as one button listing the places it holds; `ahead`, places just left to go back into. */
function CrumbFold({ steps, ahead }: { steps: ScopeStep[]; ahead: boolean }) {
  const doc = useStore((s) => s.doc)
  const { open, setOpen, ref } = useMenu<HTMLDivElement>()
  return (
    <div className="crumb-fold" ref={ref}>
      <button className={`crumb${ahead ? ' ahead' : ''}`} title={steps.map((step) => crumbName(doc, step.id)).join(' › ')} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>…</span>
      </button>
      {open && (
        <div className="menu-list crumb-menu" role="menu">
          {steps.map((step) => (
            <button
              key={step.id}
              role="menuitem"
              onClick={() => {
                setOpen(false)
                ;(ahead ? returnTo : leaveTo)(step.id)
              }}
            >
              <CrumbName id={step.id} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * Where the editing is, while inside a group or a component: the way there from the page, each
 * place on it a button that goes back out to it (Esc goes out one step). After it, faint, the
 * places just left (`trail` in the store), to go back into at once; they stay on the page too. It
 * sits in the corner, growing to the right, so that going one step further in or out moves nothing
 * that was there.
 */
function Breadcrumb() {
  const doc = useStore((s) => s.doc)
  const scope = useStore((s) => s.scope)
  const page = useStore((s) => s.page)
  const through = useStore((s) => s.through)
  const trail = useStore((s) => s.trail)
  const { path, steps: left } = trailAhead({ doc, page, scope, through, trail })
  if (scope === page && left.length === 0) return null
  const root = doc.nodes[path.steps[0]?.id]
  // A component opened from the library is not seen on any page.
  const unplaced = root?.type === 'component' && !isOfSheets(root)
  // What is part of the sheets has no placement to come back out through: the page it was opened from leads the way, and back.
  const ofSheets = root?.type === 'component' && isOfSheets(root)
  const inside = rootOf(doc, scope)
  const note = inside?.type === 'component' ? t(noteOf(inside)) : null
  const here = path.steps[path.steps.length - 1]
  // A long way keeps where it starts and the last places, the ones gone back to most; a long
  // trail, the place next in and the one left last.
  const shown = [...folded(path.steps, CRUMBS, 1, 3).map((item) => ({ item, ahead: false })), ...folded(left, 3, 1, 1).map((item) => ({ item, ahead: true }))]
  return (
    <nav className="breadcrumb" aria-label={t('Where you are editing')}>
      {unplaced && (
        <span className="crumb-lead">
          <i className="type-icon">
            <LibraryBig size={13} />
          </i>
          <span>{t('Object library')}</span>
        </span>
      )}
      {ofSheets && (
        <button className="crumb" title={crumbName(doc, page)} onClick={() => showPage(page)}>
          <CrumbName id={page} />
        </button>
      )}
      {shown.map(({ item, ahead }, i) => {
        const separator = (i > 0 || unplaced || ofSheets) && <ChevronRight size={13} className={`crumb-sep${ahead ? ' ahead' : ''}`} aria-hidden />
        if (Array.isArray(item))
          return (
            <Fragment key={ahead ? 'fold ahead' : 'fold'}>
              {separator}
              <CrumbFold steps={item} ahead={ahead} />
            </Fragment>
          )
        const name = crumbName(doc, item.id)
        return (
          <Fragment key={item.id}>
            {separator}
            {item === here ? (
              <span className="crumb here" aria-current="location" title={note ? `${name}\n${note}` : name}>
                <CrumbName id={item.id} />
              </span>
            ) : ahead ? (
              <button className="crumb ahead" title={t('Back into “{name}”', { name })} onClick={() => returnTo(item.id)}>
                <CrumbName id={item.id} />
              </button>
            ) : (
              <button className="crumb" title={name} onClick={() => leaveTo(item.id)}>
                <CrumbName id={item.id} />
              </button>
            )}
          </Fragment>
        )
      })}
    </nav>
  )
}

/** The drawing area: the canvas with everything that floats over it. */
/**
 * A reading, out of the way in the corner: where the pointer is. A component of its own, as it
 * changes with every movement of the pointer: read by the stage, it redrew the tool bars each time.
 */
function Status() {
  const status = useStore((s) => s.status)
  return (
    <div className="status">
      <span>{status}</span>
    </div>
  )
}

/**
 * The switch between the plan and the plan seen in 3D, at the top right of the drawing (#99, the
 * owner's choice). 3D is there for the plan of a page or a level; inside a group or a component, it
 * comes out to the plan first.
 */
function ModeSwitch({ in3d }: { in3d: boolean }) {
  const shortcut = useShortcutLabel('view.toggle3d')
  const said = (title: string) => (shortcut ? `${title} (${shortcut})` : title)
  const row = useSlidingMark(in3d)
  return (
    <div ref={row} className="mode-switch slides" role="group" aria-label={t('2D or 3D')}>
      <button type="button" aria-pressed={!in3d} title={said(t('The plan'))} onClick={() => show3d(false)}>
        {t('2D')}
      </button>
      <button type="button" aria-pressed={in3d} title={said(t('The plan seen in 3D'))} onClick={() => show3d(true)}>
        {t('3D')}
      </button>
    </div>
  )
}

/** The bar at the foot of the drawing area: the drawing tools on the plan, the bar to move or walk in 3D. */
const FOOT_BAR = ':scope > .toolbar, :scope > .stage-3d:not([hidden]) > .stage-nav'
/** How long it takes to become the other, in ms. */
const MORPH = 300
const MORPH_EASING = 'cubic-bezier(0.3, 0.8, 0.3, 1)'

/**
 * The bar at the foot of the drawing area becoming the other as the switch goes from 2D to 3D or
 * back (the owner's choice: one bar that changes shape, not one put away and another shown): an
 * outline under it goes from the size of the one to that of the other, what the one held fading
 * out in it as what the other holds fades in. A class, for the bar as it was is only there before
 * the switch is drawn (`getSnapshotBeforeUpdate`, which no hook has); the outline is the page's own
 * element, put beside the new bar while it changes, so that it is under it whichever holds it.
 */
class BarMorph extends Component<{ in3d: boolean; stage: RefObject<HTMLElement | null> }> {
  private ghost: HTMLElement | null = null

  getSnapshotBeforeUpdate(before: { in3d: boolean }): { width: number; height: number; held: HTMLElement } | null {
    const bar = before.in3d !== this.props.in3d ? this.props.stage.current?.querySelector<HTMLElement>(FOOT_BAR) : null
    if (!bar || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null
    const { width, height } = bar.getBoundingClientRect()
    return width > 0 ? { width, height, held: bar.cloneNode(true) as HTMLElement } : null
  }

  componentDidUpdate(_: unknown, __: unknown, was: { width: number; height: number; held: HTMLElement } | null): void {
    const stage = this.props.stage.current
    const bar = was && stage?.querySelector<HTMLElement>(FOOT_BAR)
    if (!was || !bar?.parentElement) return
    this.ghost?.remove()
    const within = bar.parentElement.getBoundingClientRect()
    const now = bar.getBoundingClientRect()
    const ghost = document.createElement('div')
    ghost.className = 'bar-morph'
    ghost.setAttribute('aria-hidden', 'true')
    ghost.inert = true
    Object.assign(ghost.style, { left: `${now.left + now.width / 2 - within.left}px`, bottom: `${within.bottom - now.bottom}px`, zIndex: getComputedStyle(bar).zIndex })
    // What the bar held, as it was, in the middle of the outline: cut at its sides as it narrows. Its
    // width is the one it had, its rows with it: the toolbar is no wider than the stage, which the
    // outline would otherwise be taken for, and its tools wrapped onto more rows as it narrowed.
    Object.assign(was.held.style, { position: 'static', transform: 'none', background: 'none', boxShadow: 'none', flex: 'none', margin: '0', width: `${was.width}px`, maxWidth: 'none' })
    ghost.append(was.held)
    bar.before(ghost)
    this.ghost = ghost
    bar.classList.add('morphing')
    const size = (box: { width: number; height: number }) => ({ width: `${box.width}px`, height: `${box.height}px` })
    const grown = ghost.animate([size(was), size(now)], { duration: MORPH, easing: MORPH_EASING, fill: 'forwards' })
    was.held.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MORPH * 0.45, fill: 'forwards' })
    // The new bar seen only inside the outline as it grows: wider or taller than the old one, cut to it.
    const [across, up] = [Math.max(0, (now.width - was.width) / 2), Math.max(0, now.height - was.height)]
    bar.animate([{ clipPath: `inset(${up}px ${across}px 0 ${across}px round 12px)` }, { clipPath: 'inset(0 0 0 0 round 12px)' }], { duration: MORPH, easing: MORPH_EASING })
    bar.animate([{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }], { duration: MORPH, easing: 'ease-out' })
    const done = () => {
      bar.classList.remove('morphing')
      ghost.remove()
      if (this.ghost === ghost) this.ghost = null
    }
    grown.finished.then(done, done)
  }

  componentWillUnmount(): void {
    this.ghost?.remove()
  }

  render() {
    return null
  }
}

export function Stage() {
  const in3d = useStore(shows3d)
  const stage = useRef<HTMLElement>(null)
  // The 3D, once shown, kept hidden under the plan: seen again, it is not made again (`Stage3D`).
  const [kept3d, setKept3d] = useState(false)
  useEffect(() => {
    if (in3d) setKept3d(true)
  }, [in3d])
  // A drawing tool taken up (by its key) while in 3D: back to the plan, where it draws.
  const tool = useStore((s) => s.tool)
  useEffect(() => {
    if (tool !== 'select' && useStore.getState().stage3d) show3d(false)
  }, [tool])
  return (
    <main ref={stage} className={`stage${in3d ? ' in-3d' : ''}`}>
      <CanvasView />
      {!in3d && <AssistantLayer />}
      {(in3d || kept3d) && <Stage3D active={in3d} />}
      {!in3d && (
        <>
          <ViewFrames />
          <ElevationLabels />
          <CellButtons />
        </>
      )}
      <Breadcrumb />
      <Status />
      {!in3d && (
        <>
          <Hints />
          <InstanceBar />
          <TextEditor />
          <ClearanceEditor />
          <QuickBar />
          <Toolbar />
        </>
      )}
      <div className="stage-corner">
        <ModeSwitch in3d={in3d} />
        <ViewChoice in3d={in3d} />
      </div>
      <BarMorph in3d={in3d} stage={stage} />
    </main>
  )
}
