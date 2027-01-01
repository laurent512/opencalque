import { create } from 'zustand'
import { askTradeSheet, canAskTradeSheet } from './actions/tradeSheet'
import { platform } from './platform'
import { stepTab, useTabs } from './tabs'
import { buildScene, childrenOf, componentsOf, isOfSheets, levelsOn, ownTitleBlockOf, pagesOf, rootOf, SNAP_KINDS, unusedComponents } from '@opencalque/core'
import {
  addLevel,
  addLevelUnder,
  stepLevel,
  addPage,
  deleteSelection,
  copyModifier,
  focusedModifier,
  deleteUnusedComponents,
  copySelection,
  cutSelection,
  duplicateSelection,
  exportDxf,
  groupSelection,
  exportSvg,
  importLibrary,
  importTitleBlock,
  openComponent,
  makeComponent,
  canSendToPage,
  vectorizeSelection,
  newDocument,
  closeTab,
  openDocument,
  paste,
  reorderSelection,
  runCommand,
  saveDocument,
  ungroupSelection,
  arrangeMosaic,
  canMakeMosaic,
  makeMosaic,
  mosaicInHand,
  zoomBy,
  zoomToFit,
  zoomToViewMark,
  zoomToViewPicture,
  zoomToSelection,
  selectAlike,
  nudgeSelection,
  transformSelection,
  addModifier,
  exportPdf,
  canFitWalls,
  canFlipSide,
  flipSide,
  canOpenOtherSide,
  openOtherSide,
  canNumberOpenings,
  numberOpenings,
  roofWalls,
  canRoofWalls,
  boxLintels,
  canBoxLintels,
  canSplitWall,
  canClosePolylines,
  canOpenPolylines,
  canCurvePolylines,
  canSplinePolylines,
  canStraightenPolylines,
  setPolylines,
  canJoinSelection,
  canExplodeSelection,
  joinSelection,
  explodeSelection,
  splitWall,
  canDimensionPlan,
  dimensionPlan,
  dimensionWalls,
  elevateSides,
  fitWalls,
  importDxf,
  openExample,
  alignSelection,
  distributeSelection,
  browseSelectedInstances,
  stepInstance,
  guarded,
  toggle3d,
} from './actions'
import { registry } from './extensions'
import { editComponent, showPage } from './navigation'
import { apply, layerHere, placesObject, redo, repeatTool, select, setTool, undo, useStore } from './store'
import { unit } from './units'
import { type Tool } from './tools'
import { toast, useWindows } from './windows'
import { letThrough } from './Modal'
import { PANELS, resetLayout, showPanel, togglePanel, useDock, type PanelId } from './dock'
import { newConversation, showCard, useChat } from './ai/chat'
import { useDevNote } from './devNote'
import { drawing } from './canvas/drawing'
import { importFile } from './drop'
import { importFloorPlan } from './floorplan'
import { msg, t, tn } from './i18n'
import { setAiPrefs, setPrefs, usePrefs } from './prefs'
import { APPLY_MODE, APPLY_MODES } from './ai/applyMode'
import { SNAP_CHOICES, snapCommand, snapOn, toggleSnap } from './snaps'
import { toggleTheme, useTheme } from './theme'
import { labelOf } from './ui'
import { checkForUpdate, useUpdate } from './updates'
import { RESERVED_KEYS, readShortcutsFile, settleShortcuts, shortcutsFile } from './shortcuts'
import { richEditor, SIZE_STEP } from './textFormat'
import { textSelected } from './textSelection'
import { materialFromSelection } from './panels/MaterialsPanel'
import { approvalOrder, approve, approveAll, closePreview, decline, togglePreview, useReview } from './ai/review'
import { clearOriginOps } from './ai/proposals'
import { SPEAKERS, type SpeakerId } from './ai/experts'
import { addedBy } from './ai/history'
import { useBoard } from './ai/board'
import { preview } from './ai/review'

/**
 * Everything the user can trigger, in one list. The command palette, the keyboard handler, the
 * main menu and the toolbar tooltips all read from here, so a command added here shows up in all
 * of them and its shortcut can be changed by the user.
 */
export interface Command {
  id: string
  title: string
  /**
   * What the right-click menu calls it, where it is plain that it acts on what was clicked: "Delete"
   * rather than "Delete selection"; and a submenu, where its title says the rest ("Tangents" under
   * Snapping). The menu bar and the palette keep the title.
   */
  short?: string
  category: string
  /** Default shortcuts, written like "Mod+Shift+S". Mod is Ctrl, or Cmd on macOS. */
  keys?: string[]
  run(): void
  /** While this returns false the command cannot run, which lets another command share its key. */
  when?(): boolean
  /** Also works while the cursor is in a text field. */
  global?: boolean
  /** Abandons whatever is being drawn or dragged on the canvas. */
  interrupts?: boolean
  /** For a command that switches something on and off: whether it is on. */
  checked?(): boolean
  /** Extra words the palette search matches, for titles that are built already translated; in their translation too, where they have one. */
  keywords?: string
}

const get = useStore.getState
const prefs = usePrefs.getState
const selected = () => get().selection.length > 0
/** The type of the one thing selected, if one is. */
const selectedType = () => (get().selection.length === 1 ? get().doc.nodes[get().selection[0]]?.type : undefined)
const onlyInstance = () => get().selection.length === 1 && get().doc.nodes[get().selection[0]]?.type === 'instance'
/** One placement selected: an instance, or a parametric object, which is placed as a model is (`entries.ts`). */
const onlyPlacement = () => get().selection.length === 1 && ['instance', 'parametric'].includes(get().doc.nodes[get().selection[0]]?.type ?? '')
/** The placements of a component are being gone through (`InstanceBar`). */
const browsing = () => useWindows.getState().browsing !== null
/** One parametric object or one table of quantities selected: what can be made into the shapes it draws. */
const onlyVectorizable = () => get().selection.length === 1 && ['parametric', 'table'].includes(get().doc.nodes[get().selection[0]]?.type ?? '')
/** A line, a wall or a divider has its first point and is waiting for the next. */
const drawingLine = () => get().drawStep > 0 && ['line', 'curve', 'wall', 'divider', 'move', 'copy'].includes(get().tool)
/** Something is being dragged with the select tool: moved, or reshaped by one of its points. */
const dragging = () => get().tool === 'select' && get().base !== null && !get().editingText
const canHold = () => drawingLine() || dragging()
/** A text is being typed in place, its words to be set apart (`textFormat.ts`). */
const typingRich = () => richEditor() !== null
/** Holds what is being drawn or dragged level or upright, or lets it go when it is already held that way. */
const lockAxis = (axis: 'x' | 'y') => {
  useStore.setState({ axisLock: get().axisLock === axis ? null : axis })
  drawing.refresh?.()
}
const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
const STORAGE_KEY = 'opencalque.shortcuts'
const SHORTCUTS_FILE = 'opencalque-shortcuts.json'

export { RESERVED_KEYS }

function loadOverrides(): Record<string, string[]> {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return stored && typeof stored === 'object' ? stored : {}
  } catch {
    return {}
  }
}

/** `overrides` holds the shortcuts the user changed, by command id; an empty list means "none". */
export const useCommands = create(() => ({ overrides: loadOverrides(), paletteOpen: false }))

function storeOverrides(overrides: Record<string, string[]>): void {
  useCommands.setState({ overrides })
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides))
  } catch {
    // Storage can be unavailable (private windows); the change then lasts for this session.
  }
}

const tool = (id: Tool, title: string, key: string, keywords?: string): Command => ({ id: `tool.${id}`, title, category: 'Tools', keys: [key], ...(keywords && { keywords }), run: () => setTool(id) })

/** The categories commands are grouped under, listed here so that their names get translated. */
export const CATEGORIES = [msg('General'), msg('File'), msg('Edit'), msg('Components'), msg('View'), msg('Panels'), msg('Tools'), msg('Pages'), msg('Layers'), msg('Insert'), msg('Extensions'), msg('Text'), msg('Assistant'), msg('Added by')]

const panel = (id: PanelId, keys?: string[]): Command => ({
  id: `view.panel.${id}`,
  title: PANELS[id],
  category: 'Panels',
  keys,
  global: true,
  checked: () => useDock.getState().open.includes(id),
  run: () => togglePanel(id),
})

/** The card of a proposal the keys are pressed in (its buttons take the focus when clicked), if any. */
const focusedProposal = (): string | null => (document.activeElement instanceof HTMLElement ? (document.activeElement.closest<HTMLElement>('[data-proposal]')?.dataset.proposal ?? null) : null)

/**
 * The proposal of the assistant a command acts on: the card in focus, else the one shown on the
 * plan, else the latest still waiting. Only one waiting: the others are done or out of date.
 */
function proposalAimed(): string | null {
  const { proposals, previewing } = useReview.getState()
  const focused = focusedProposal()
  const id = focused ?? previewing ?? Object.values(proposals).filter((p) => p.status === 'proposed').sort((a, b) => b.made - a.made)[0]?.id ?? null
  return id && proposals[id]?.status === 'proposed' ? id : null
}
const aimed = () => proposalAimed() !== null
const inCard = () => focusedProposal() !== null && aimed()
/** Whether anything in the drawing says the assistant added or changed it. */
const hasOrigins = () => Object.values(get().doc.nodes).some((node) => node.origin)

/** What a speaker added, among what can be picked where the person is. */
const addedHere = (speaker: SpeakerId) =>
  buildScene(get().doc, get().scope, registry)
    .filter((item) => !item.locked && addedBy(item.node, speaker))
    .map((item) => item.node.id)

/** Select › Added by: one command for each speaker, its name for a title. */
export const ADDED_BY_COMMANDS = SPEAKERS.map((s) => `assistant.selectAddedBy.${s.id}`)
const ADDED_BY: Command[] = SPEAKERS.map((s) => ({
  id: `assistant.selectAddedBy.${s.id}`,
  title: s.name,
  category: 'Added by',
  keywords: 'select origin provenance who expert assistant ai',
  when: () => Object.values(get().doc.nodes).some((node) => addedBy(node, s.id)),
  run: () => {
    const ids = addedHere(s.id)
    select(ids)
    toast(tn(ids.length, '{n} object selected', '{n} objects selected'))
  },
}))

/** Previews the proposal waiting after the one shown (the first when none is), and brings its card into sight. */
function nextProposal(): void {
  const { proposals, previewing } = useReview.getState()
  const waiting = Object.values(proposals)
    .filter((p) => p.status === 'proposed')
    .sort((a, b) => a.made - b.made)
  if (waiting.length === 0) return
  const at = waiting.findIndex((p) => p.id === previewing)
  const next = waiting[(at + 1) % waiting.length]
  showPanel('assistant')
  preview(next.id)
  requestAnimationFrame(() => {
    const card = document.querySelector<HTMLElement>(`[data-proposal="${CSS.escape(next.id)}"]`)
    card?.scrollIntoView({ block: 'nearest' })
    card?.focus({ preventScroll: true })
  })
}

const STATIC: Command[] = [
  // In a card of the assistant's: before every other command, so that its keys (Delete, Space) are its own there.
  { id: 'assistant.newConversation', title: msg('New conversation'), category: 'Assistant', keywords: 'chat assistant ai clear start fresh', when: () => !useChat.getState().busy && useChat.getState().entries.length > 0, run: () => (newConversation(), showPanel('assistant')) },
  { id: 'assistant.approve', title: msg('Approve the proposal'), category: 'Assistant', keys: ['Mod+Enter'], keywords: 'accept apply assistant ai', when: aimed, run: () => void approve(proposalAimed()!) },
  { id: 'assistant.decline', title: msg('Decline the proposal'), category: 'Assistant', keys: ['Delete'], keywords: 'refuse reject assistant ai', when: inCard, run: () => decline(proposalAimed()!) },
  { id: 'assistant.togglePreview', title: msg('Preview the proposal on the plan'), category: 'Assistant', keys: ['Space'], keywords: 'show assistant ai', when: inCard, run: () => togglePreview(proposalAimed()!) },
  {
    id: 'assistant.approveAll',
    title: msg('Approve every proposal waiting'),
    category: 'Assistant',
    keywords: 'accept apply all every cards assistant ai experts',
    when: () => approvalOrder().length > 0 && !useChat.getState().busy,
    run: () => {
      const { approved, stoppedAt } = approveAll()
      showPanel('assistant')
      if (stoppedAt) requestAnimationFrame(() => showCard(stoppedAt))
      toast(stoppedAt ? tn(approved, 'Approved {n}; the next one is yours to look at.', 'Approved {n}; the next one is yours to look at.') : tn(approved, 'Approved {n} proposal.', 'Approved {n} proposals.'))
    },
  },
  { id: 'assistant.closePreview', title: msg('Close the preview of the proposal'), category: 'Assistant', when: () => useReview.getState().previewing !== null, run: closePreview },
  {
    id: 'assistant.nextApplyMode',
    title: msg('Change what the Assistant may change without asking'),
    category: 'Assistant',
    keywords: 'permission approve approval auto full access mode shield assistant ai experts',
    run: () => {
      const { apply } = usePrefs.getState().ai
      const next = APPLY_MODES[(APPLY_MODES.indexOf(apply) + 1) % APPLY_MODES.length]
      setAiPrefs({ apply: next })
      toast(t(APPLY_MODE[next].name))
    },
  },
  {
    id: 'assistant.nextProposal',
    title: msg('Go to the next proposal'),
    category: 'Assistant',
    keywords: 'card waiting review expert assistant ai',
    when: () => Object.values(useReview.getState().proposals).some((p) => p.status === 'proposed'),
    run: nextProposal,
  },
  { id: 'assistant.tradeSheet', title: msg('Prepare the plan of a trade'), category: 'Assistant', keywords: 'sheet craftsman electrician heating lighting kitchen plumber legend quantities hand over trade assistant ai', when: canAskTradeSheet, run: askTradeSheet },
  {
    id: 'assistant.chooseExpert',
    title: msg('Choose an expert to write to'),
    category: 'Assistant',
    keywords: 'to mention kitchen electrician lighting heating interior architect plumber garden assistant ai',
    when: () => prefs().ai.team,
    run: () => {
      showPanel('assistant')
      // Once the panel has drawn its chip, which the picker opens from.
      requestAnimationFrame(() => useBoard.setState({ picking: true }))
    },
  },
  ...ADDED_BY,
  // While a text is typed in place: before every other command, so that their keys (Mod+I) are theirs there.
  { id: 'text.bold', title: msg('Bold'), category: 'Text', keys: ['Mod+B'], global: true, when: typingRich, run: () => richEditor()?.toggle('bold') },
  { id: 'text.italic', title: msg('Italic'), category: 'Text', keys: ['Mod+I'], global: true, when: typingRich, run: () => richEditor()?.toggle('italic') },
  { id: 'text.underline', title: msg('Underline'), category: 'Text', keys: ['Mod+U'], global: true, when: typingRich, run: () => richEditor()?.toggle('underline') },
  { id: 'text.strike', title: msg('Strikethrough'), category: 'Text', keys: ['Mod+Shift+X'], global: true, when: typingRich, run: () => richEditor()?.toggle('strike') },
  { id: 'text.bigger', title: msg('Larger text'), category: 'Text', keys: ['Mod+Shift+>'], global: true, when: typingRich, run: () => richEditor()?.grow(SIZE_STEP) },
  { id: 'text.smaller', title: msg('Smaller text'), category: 'Text', keys: ['Mod+Shift+<'], global: true, when: typingRich, run: () => richEditor()?.grow(1 / SIZE_STEP) },
  { id: 'text.plain', title: msg('Clear formatting'), category: 'Text', keys: ['Mod+\\'], global: true, when: typingRich, run: () => richEditor()?.plain() },

  { id: 'palette.open', title: msg('Show all commands'), category: 'General', keys: ['Mod+K'], global: true, run: () => useCommands.setState({ paletteOpen: true }) },
  { id: 'shortcuts.reset', title: msg('Reset all keyboard shortcuts'), category: 'General', run: () => (storeOverrides({}), toast(t('Keyboard shortcuts reset'))) },
  { id: 'shortcuts.export', title: msg('Export keyboard shortcuts…'), category: 'General', keywords: 'export backup', run: exportShortcuts },
  { id: 'shortcuts.import', title: msg('Import keyboard shortcuts…'), category: 'General', keywords: 'import restore', run: importShortcuts },

  { id: 'file.new', title: msg('New drawing'), category: 'File', keys: ['Mod+N'], global: true, interrupts: true, run: () => newDocument() },
  { id: 'file.open', title: msg('Open…'), category: 'File', keys: ['Mod+O'], global: true, interrupts: true, run: openDocument },
  { id: 'file.openExample', title: msg('Open the example drawing'), category: 'File', interrupts: true, run: () => openExample() },
  { id: 'file.save', title: msg('Save'), category: 'File', keys: ['Mod+S'], global: true, interrupts: true, run: () => saveDocument() },
  { id: 'file.saveAs', title: msg('Save as…'), category: 'File', keys: ['Mod+Shift+S'], global: true, interrupts: true, run: () => saveDocument(true) },
  // The drawings open in the window, a tab each (#132). The browser keeps Ctrl+W and Ctrl+Tab for its own tabs; the desktop app hears them.
  { id: 'file.closeTab', title: msg('Close the drawing'), category: 'File', keys: ['Mod+W', 'Mod+F4'], global: true, interrupts: true, keywords: 'tab close', run: () => closeTab() },
  { id: 'file.nextTab', title: msg('Next drawing'), category: 'File', keys: ['Mod+Tab', 'Mod+PageDown'], global: true, interrupts: true, keywords: 'tab switch', when: () => useTabs.getState().order.length > 1, run: () => stepTab(1) },
  { id: 'file.previousTab', title: msg('Previous drawing'), category: 'File', keys: ['Mod+Shift+Tab', 'Mod+PageUp'], global: true, interrupts: true, keywords: 'tab switch', when: () => useTabs.getState().order.length > 1, run: () => stepTab(-1) },
  { id: 'file.autosave', title: msg('Save automatically'), category: 'File', checked: () => prefs().autosave, run: () => setPrefs({ autosave: !prefs().autosave }) },
  { id: 'file.import', title: msg('Import…'), category: 'File', keys: ['Mod+I'], global: true, interrupts: true, keywords: 'pdf picture image dxf library components extension plan', run: importFile },
  // What the drawing can tell is wrong with it, in the Problems panel, which checks it again as it changes.
  { id: 'file.check', title: msg('Check the drawing'), category: 'File', global: true, keywords: 'problems errors mistakes inconsistencies verify heights walls rooms', run: () => showPanel('problems') },
  { id: 'file.clearAssistantHistory', title: msg('Clear the experts’ history'), category: 'File', keywords: 'origin provenance who added assistant ai privacy', when: hasOrigins, run: () => void apply(clearOriginOps(get().doc)) },
  { id: 'file.drawingSettings', title: msg('Drawing settings'), category: 'File', global: true, interrupts: true, keywords: 'units decimal comma square feet metres project client address author', run: () => useWindows.setState({ drawingSettingsOpen: true }) },
  { id: 'file.export', title: msg('Export…'), category: 'File', keys: ['Mod+P', 'Mod+E'], global: true, interrupts: true, keywords: 'pdf svg dxf print', run: () => useWindows.setState({ exportOpen: true, exportSelection: false }) },
  // From the right-click menu: what is selected, papers as their sheets in a PDF, anything else alone in a picture.
  { id: 'file.exportSelection', title: msg('Export the selection…'), category: 'File', when: () => get().selection.length > 0, run: () => useWindows.setState({ exportOpen: true, exportSelection: true }) },
  { id: 'file.importPlan', title: msg('Import floor plan (PDF or picture)…'), category: 'File', interrupts: true, run: importFloorPlan },
  { id: 'file.importDxf', title: msg('Import DXF (from other CAD programs)…'), category: 'File', interrupts: true, run: importDxf },
  { id: 'file.importLibrary', title: msg('Import component library…'), category: 'File', interrupts: true, run: importLibrary },
  // What Drawing settings offers for a title block of the drawing's own.
  { id: 'file.editTitleBlock', title: msg('Edit the title block'), category: 'File', interrupts: true, keywords: 'sheet paper cartouche own', when: () => ownTitleBlockOf(get().doc)?.titleBlock === true, run: () => openComponent(ownTitleBlockOf(get().doc)!.id) },
  { id: 'file.importTitleBlock', title: msg('Take a title block from a file…'), category: 'File', interrupts: true, keywords: 'sheet paper cartouche own dxf import', run: importTitleBlock },
  { id: 'file.exportDxf', title: msg('Export DXF (for other CAD programs)…'), category: 'File', run: () => exportDxf() },
  { id: 'file.exportPdf', title: msg('Export PDF (sheets, to scale)…'), category: 'File', run: () => exportPdf() },
  { id: 'file.exportSvg', title: msg('Export SVG…'), category: 'File', run: () => exportSvg() },

  { id: 'edit.undo', title: msg('Undo'), category: 'Edit', keys: ['Mod+Z'], interrupts: true, run: undo },
  { id: 'edit.redo', title: msg('Redo'), category: 'Edit', keys: ['Mod+Shift+Z', 'Mod+Y'], interrupts: true, run: redo },
  { id: 'edit.delete', title: msg('Delete selection'), short: msg('Delete'), category: 'Edit', keys: ['Delete', 'Backspace'], interrupts: true, run: deleteSelection },
  { id: 'edit.cut', title: msg('Cut'), category: 'Edit', keys: ['Mod+X'], interrupts: true, when: selected, run: cutSelection },
  // A modifier whose name was clicked in Properties is copied alone, to be pasted on other objects.
  { id: 'edit.copy', title: msg('Copy'), category: 'Edit', keys: ['Mod+C'], when: selected, run: () => {
    const modifier = focusedModifier()
    return modifier ? copyModifier(modifier.node, modifier.index) : copySelection()
  } },
  { id: 'edit.paste', title: msg('Paste'), category: 'Edit', keys: ['Mod+V'], interrupts: true, run: () => paste() },
  { id: 'edit.pasteInPlace', title: msg('Paste in place'), category: 'Edit', keys: ['Mod+Shift+V'], interrupts: true, keywords: 'same position page floor', run: () => paste(true) },
  // Moved or copied to another page, or a new one, at the same place: the window asks which.
  { id: 'edit.sendToPage', title: msg('Send to page…'), category: 'Edit', keys: ['Mod+Shift+M'], interrupts: true, keywords: 'move copy cut sheet page level floor', when: canSendToPage, run: () => useWindows.setState({ sendToPage: true }) },
  { id: 'edit.duplicate', title: msg('Duplicate selection'), short: msg('Duplicate'), category: 'Edit', keys: ['Mod+D'], interrupts: true, run: duplicateSelection },
  {
    id: 'edit.selectAll',
    title: msg('Select all'),
    category: 'Edit',
    keys: ['Mod+A'],
    interrupts: true,
    run: () => {
      const { doc, scope } = get()
      select(buildScene(doc, scope, registry).filter((item) => !item.locked && !item.foreign).map((item) => item.id))
    },
  },
  { id: 'edit.selectSimilar', title: msg('Select similar'), category: 'Edit', keys: ['Mod+Shift+A'], when: selected, keywords: 'same alike matching', run: () => selectAlike('similar') },
  { id: 'edit.selectSameType', title: msg('Select all of the same type'), category: 'Edit', when: selected, keywords: 'similar kind', run: () => selectAlike('type') },
  { id: 'edit.selectSameLayer', title: msg('Select all on the same layer'), category: 'Edit', when: selected, keywords: 'similar', run: () => selectAlike('layer') },
  { id: 'edit.selectSameMaterial', title: msg('Select all of the same material'), category: 'Edit', when: () => get().selection.some((id) => ['wall', 'room'].includes(get().doc.nodes[id]?.type)), keywords: 'similar walls floors', run: () => selectAlike('material') },
  { id: 'edit.deselect', title: msg('Deselect all'), category: 'Edit', run: () => select([]) },
  { id: 'edit.bringToFront', title: msg('Bring to front'), category: 'Edit', keys: [']'], when: selected, run: () => reorderSelection('front') },
  { id: 'edit.bringForward', title: msg('Bring forward'), category: 'Edit', keys: ['Mod+]'], when: selected, run: () => reorderSelection('forward') },
  { id: 'edit.sendBackward', title: msg('Send backward'), category: 'Edit', keys: ['Mod+['], when: selected, run: () => reorderSelection('backward') },
  { id: 'edit.sendToBack', title: msg('Send to back'), category: 'Edit', keys: ['['], when: selected, run: () => reorderSelection('back') },
  { id: 'edit.rotateRight', title: msg('Rotate 90° clockwise'), category: 'Edit', keys: ['Shift+R'], when: selected, run: () => transformSelection({ rotation: 90 }) },
  { id: 'edit.rotateLeft', title: msg('Rotate 90° counter-clockwise'), category: 'Edit', keys: ['Alt+Shift+R'], when: selected, run: () => transformSelection({ rotation: -90 }) },
  { id: 'edit.flipHorizontal', title: msg('Mirror horizontally'), category: 'Edit', keys: ['Shift+H'], when: selected, run: () => transformSelection({ mirror: 'horizontal' }) },
  { id: 'edit.flipVertical', title: msg('Mirror vertically'), category: 'Edit', keys: ['Shift+V'], when: selected, run: () => transformSelection({ mirror: 'vertical' }) },
  { id: 'edit.scaleUp', title: msg('Scale up by 10%'), category: 'Edit', keywords: 'resize bigger', when: selected, run: () => transformSelection({ scale: 1.1 }) },
  { id: 'edit.scaleDown', title: msg('Scale down by 10%'), category: 'Edit', keywords: 'resize smaller', when: selected, run: () => transformSelection({ scale: 1 / 1.1 }) },
  // Listed before the arrow keys' other use: while a line is being drawn there is nothing selected to move.
  { id: 'draw.lockLevel', title: msg('Keep what is being drawn or dragged level'), category: 'Tools', keys: ['ArrowLeft', 'ArrowRight'], keywords: 'axis lock horizontal', when: canHold, run: () => lockAxis('x') },
  { id: 'draw.lockUpright', title: msg('Keep what is being drawn or dragged upright'), category: 'Tools', keys: ['ArrowUp', 'ArrowDown'], keywords: 'axis lock vertical', when: canHold, run: () => lockAxis('y') },
  { id: 'edit.nudgeLeft', title: msg('Move left by one grid step'), category: 'Edit', keys: ['ArrowLeft'], when: selected, run: () => nudgeSelection(-1, 0) },
  { id: 'edit.nudgeRight', title: msg('Move right by one grid step'), category: 'Edit', keys: ['ArrowRight'], when: selected, run: () => nudgeSelection(1, 0) },
  { id: 'edit.nudgeUp', title: msg('Move up by one grid step'), category: 'Edit', keys: ['ArrowUp'], when: selected, run: () => nudgeSelection(0, -1) },
  { id: 'edit.nudgeDown', title: msg('Move down by one grid step'), category: 'Edit', keys: ['ArrowDown'], when: selected, run: () => nudgeSelection(0, 1) },
  { id: 'wall.split', title: msg('Split the wall in two'), category: 'Edit', keywords: 'split cut divide corner', when: canSplitWall, run: splitWall },
  { id: 'wall.extend', title: msg('Extend walls to the next wall'), category: 'Edit', keywords: 'extend lengthen', when: canFitWalls, run: () => fitWalls('extend') },
  { id: 'shape.close', title: msg('Close the shape'), category: 'Edit', keywords: 'polygon polyline join', when: canClosePolylines, run: () => setPolylines({ closed: true }) },
  { id: 'shape.open', title: msg('Open the shape'), category: 'Edit', keywords: 'polygon polyline', when: canOpenPolylines, run: () => setPolylines({ closed: null }) },
  { id: 'shape.curve', title: msg('Curve the line through its points'), category: 'Edit', keywords: 'smooth spline round polyline', when: canCurvePolylines, run: () => setPolylines({ smooth: true }) },
  { id: 'shape.spline', title: msg('Make it a spline its points pull'), category: 'Edit', keywords: 'spline nurbs bspline control points curve', when: canSplinePolylines, run: () => setPolylines({ smooth: 'spline' }) },
  { id: 'shape.straighten', title: msg('Straighten the line between its points'), category: 'Edit', keywords: 'straight sharp polyline', when: canStraightenPolylines, run: () => setPolylines({ smooth: null }) },
  { id: 'shape.join', title: msg('Join lines end to end'), category: 'Edit', keywords: 'join merge connect chain polyline pedit', when: canJoinSelection, run: joinSelection },
  { id: 'shape.explode', title: msg('Explode into lines'), category: 'Edit', keywords: 'explode break apart segments sides polyline polygon rectangle', when: canExplodeSelection, run: explodeSelection },
  { id: 'wall.dimension', title: msg('Dimension the selected walls'), category: 'Edit', keywords: 'chain dimensions openings', when: canFitWalls, run: dimensionWalls },
  { id: 'wall.dimensionPlan', title: msg('Dimension the plan'), category: 'Edit', keywords: 'automatic dimensions overall building outside', when: canDimensionPlan, run: dimensionPlan },
  { id: 'wall.trim', title: msg('Trim walls that stick out'), category: 'Edit', keywords: 'trim cut shorten', when: canFitWalls, run: () => fitWalls('trim') },
  { id: 'modifier.crop', title: msg('Crop'), category: 'Edit', when: selected, run: () => addModifier('crop') },
  { id: 'edit.align.left', title: msg('Align left'), category: 'Edit', when: () => get().selection.length > 1, run: () => alignSelection('left') },
  { id: 'edit.align.center', title: msg('Align centres, across'), category: 'Edit', when: () => get().selection.length > 1, run: () => alignSelection('center') },
  { id: 'edit.align.right', title: msg('Align right'), category: 'Edit', when: () => get().selection.length > 1, run: () => alignSelection('right') },
  { id: 'edit.align.top', title: msg('Align top'), category: 'Edit', when: () => get().selection.length > 1, run: () => alignSelection('top') },
  { id: 'edit.align.middle', title: msg('Align middles, up and down'), category: 'Edit', when: () => get().selection.length > 1, run: () => alignSelection('middle') },
  { id: 'edit.align.bottom', title: msg('Align bottom'), category: 'Edit', when: () => get().selection.length > 1, run: () => alignSelection('bottom') },
  { id: 'edit.distribute.x', title: msg('Space evenly, across'), category: 'Edit', when: () => get().selection.length > 2, run: () => distributeSelection('x') },
  { id: 'edit.distribute.y', title: msg('Space evenly, up and down'), category: 'Edit', when: () => get().selection.length > 2, run: () => distributeSelection('y') },
  { id: 'modifier.array', title: msg('Repeat in rows and columns'), category: 'Edit', keywords: 'array copies grid rectangular', when: selected, run: () => addModifier('array') },
  { id: 'modifier.hatch', title: msg('Hatch or floor pattern'), category: 'Edit', when: selected, run: () => addModifier('hatch') },
  { id: 'edit.group', title: msg('Group selection'), short: msg('Group together'), category: 'Edit', keys: ['Mod+G'], interrupts: true, when: selected, run: groupSelection },
  {
    id: 'edit.ungroup',
    title: msg('Ungroup'),
    category: 'Edit',
    keywords: 'explode break apart',
    keys: ['Mod+Shift+G'],
    interrupts: true,
    // A group, a mosaic (its pictures and views staying where they are), or a component, whose contents then become objects of the drawing.
    when: () => get().selection.some((id) => ['group', 'mosaic', 'instance'].includes(get().doc.nodes[id]?.type ?? '')),
    run: ungroupSelection,
  },
  { id: 'mosaic.make', title: msg('Make a mosaic of the pictures and views selected'), short: msg('Make a mosaic'), category: 'Edit', keywords: msg('bento grid board layout pictures gallery'), interrupts: true, when: canMakeMosaic, run: makeMosaic },
  { id: 'mosaic.arrange', title: msg('Arrange the mosaic to suit its pictures'), short: msg('Arrange the mosaic'), category: 'Edit', keywords: msg('bento grid board layout pictures gallery'), when: () => mosaicInHand() !== null, run: arrangeMosaic },

  // A component alone is one already: making another from it would only wrap it.
  { id: 'component.vectorize', title: msg('Vectorize'), category: 'Edit', keywords: 'explode break apart lines', interrupts: true, when: onlyVectorizable, run: vectorizeSelection },
  { id: 'component.browse', title: msg('Go through the instances of this component'), category: 'Components', keywords: 'find placements next', when: onlyPlacement, run: browseSelectedInstances },
  { id: 'component.nextInstance', title: msg('Next instance'), category: 'Components', keys: ['Alt+ArrowRight'], when: browsing, run: () => stepInstance(1) },
  { id: 'component.previousInstance', title: msg('Previous instance'), category: 'Components', keys: ['Alt+ArrowLeft'], when: browsing, run: () => stepInstance(-1) },
  { id: 'material.create', title: msg('Make into a material'), category: 'Edit', interrupts: true, keywords: 'hatch pattern tile texture motif', when: selected, run: materialFromSelection },
  { id: 'component.create', title: msg('Make into a component'), category: 'Components', keys: ['Mod+Alt+K'], interrupts: true, when: () => selected() && !onlyInstance(), run: makeComponent },
  { id: 'component.purge', title: msg('Delete unused components'), category: 'Components', when: () => unusedComponents(get().doc).length > 0, run: deleteUnusedComponents },
  { id: 'component.finish', title: msg('Finish editing this group or component'), category: 'Components', when: () => get().scope !== get().page, run: () => editComponent(null) },

  { id: 'view.zoomToFit', title: msg('Zoom to fit'), category: 'View', keys: ['Shift+1'], run: zoomToFit },
  // A view (3D, elevation, section) is in two places: where it looks from, on its plan, and its picture.
  { id: 'view.zoomToEye', title: msg('Zoom to the eye'), category: 'View', when: () => selectedType() === 'camera', run: zoomToViewMark },
  { id: 'view.zoomToLine', title: msg('Zoom to its line'), category: 'View', when: () => selectedType() === 'elevation', run: zoomToViewMark },
  // A view's own dimensions, put back in it once taken out.
  {
    id: 'view.addAutoDimensions',
    title: msg('Add automatic dimensions'),
    category: 'Edit',
    when: () => {
      const { doc, selection } = get()
      return selectedType() === 'elevation' && !childrenOf(doc, selection[0]).some((n) => n.type === 'autodimensions')
    },
    run: () => {
      const { selection } = get()
      apply([{ op: 'add_node', node: { type: 'autodimensions', parent: selection[0], unit: unit(), ...layerHere() } }])
    },
  },
  { id: 'view.zoomToView', title: msg('Zoom to the view'), category: 'View', when: () => selectedType() === 'camera' || selectedType() === 'elevation', run: zoomToViewPicture },
  { id: 'view.zoomToSelection', title: msg('Zoom to selection'), short: msg('Zoom to it'), category: 'View', keys: ['Shift+2'], when: selected, run: zoomToSelection },
  { id: 'view.zoomIn', title: msg('Zoom in'), category: 'View', keys: ['+', 'Shift++', 'Mod+='], run: () => zoomBy(1.25) },
  { id: 'view.toggleTheme', title: msg('Dark theme'), category: 'View', keywords: 'dark light mode appearance colours', checked: () => useTheme.getState().dark, run: toggleTheme },
  { id: 'view.toggleGrid', title: msg('Show grid'), category: 'View', checked: () => prefs().showGrid, run: () => setPrefs({ showGrid: !prefs().showGrid }) },
  {
    id: 'view.toggleToolbar',
    title: msg('Show toolbar'),
    category: 'View',
    keywords: 'hide collapse expand bottom tools',
    checked: () => prefs().showToolbar,
    run: () => setPrefs({ showToolbar: !prefs().showToolbar }),
  },
  {
    id: 'view.assistantWork',
    title: msg('Show the experts’ work'),
    category: 'View',
    keywords: 'cursor trail ai assistant draft',
    checked: () => prefs().assistantWork,
    run: () => setPrefs({ assistantWork: !prefs().assistantWork }),
  },
  {
    id: 'view.expertNotes',
    title: msg('Experts’ notes'),
    category: 'View',
    keywords: 'notes rooms plan pinned assistant ai',
    checked: () => prefs().expertNotes,
    run: () => setPrefs({ expertNotes: !prefs().expertNotes }),
  },
  {
    id: 'view.toggleClearances',
    title: msg('Show temporary dimensions'),
    category: 'View',
    keywords: 'clearance distance walls revit',
    checked: () => prefs().showClearances,
    run: () => setPrefs({ showClearances: !prefs().showClearances }),
  },
  {
    id: 'view.toggleLevelHeights',
    title: msg('Show height ladder'),
    category: 'View',
    keywords: 'slab ceiling void floor to floor storey gauge 3d',
    checked: () => prefs().showLevelHeights,
    run: () => setPrefs({ showLevelHeights: !prefs().showLevelHeights }),
  },

  { id: 'view.toggleSnapGrid', title: msg('Snap to grid'), category: 'View', checked: () => prefs().snapToGrid, run: () => setPrefs({ snapToGrid: !prefs().snapToGrid }) },
  {
    id: 'view.toggleSnapObjects',
    title: msg('Snap to objects'),
    category: 'View',
    checked: () => prefs().snapToObjects,
    run: () => setPrefs({ snapToObjects: !prefs().snapToObjects }),
  },
  ...SNAP_KINDS.map(
    (kind): Command => ({
      id: snapCommand(kind),
      title: SNAP_CHOICES[kind].title,
      short: SNAP_CHOICES[kind].short,
      category: 'View',
      keywords: 'object snap osnap',
      checked: () => snapOn(kind),
      run: () => toggleSnap(kind),
    }),
  ),
  {
    id: 'view.alignAcrossSheets',
    title: msg('Line up what is moved with what is on other sheets'),
    short: msg('Lined up across sheets'),
    category: 'View',
    keywords: 'smart guides align paper sheet layout',
    checked: () => prefs().alignAcrossSheets,
    // Switched on, it turns snapping to objects on too, without which it would do nothing.
    run: () => setPrefs(prefs().alignAcrossSheets ? { alignAcrossSheets: false } : { alignAcrossSheets: true, snapToObjects: true }),
  },
  {
    id: 'view.snapOtherLevels',
    title: msg('Snap to the other levels drawn faint'),
    short: msg('Other levels drawn faint'),
    category: 'View',
    keywords: 'object snap osnap floor storey level below above faint',
    checked: () => prefs().snapToOtherLevels,
    // Switched on, it turns snapping to objects on too, without which it would do nothing.
    run: () => setPrefs(prefs().snapToOtherLevels ? { snapToOtherLevels: false } : { snapToOtherLevels: true, snapToObjects: true }),
  },
  {
    id: 'view.toggleOrtho',
    title: msg('Ortho'),
    category: 'View',
    keys: ['F8'],
    keywords: 'orthogonal level upright horizontal vertical axis',
    checked: () => prefs().ortho,
    run: () => {
      setPrefs({ ortho: !prefs().ortho })
      drawing.refresh?.()
    },
  },
  panel('pages'),
  panel('layers'),
  panel('components'),
  panel('objects'),
  panel('colors'),
  panel('materials'),
  panel('dimensionStyles'),
  panel('properties'),
  panel('assistant', ['Mod+J']),
  panel('problems'),
  panel('circuits'),
  { id: 'view.resetLayout', title: msg('Reset the panel layout'), category: 'View', run: resetLayout },
  { id: 'view.performance', title: msg('Performance monitor'), category: 'View', keywords: 'profiler slow speed debug frames', checked: () => prefs().perfMonitor, run: () => setPrefs({ perfMonitor: !prefs().perfMonitor }) },
  // The dev server's only: what it was given to try (`devNote.ts`).
  ...(import.meta.env.DEV ? [{ id: 'view.devNote', title: msg('What to try'), category: 'View', checked: () => useDevNote.getState().open, run: () => useDevNote.setState((s) => ({ open: !s.open })) } satisfies Command] : []),
  { id: 'help.welcome', title: msg('Welcome window'), category: 'General', global: true, run: () => useWindows.setState({ welcomeOpen: true }) },
  { id: 'help.feedback', title: msg('Feedback'), category: 'General', keywords: 'report bug idea issue problem feature request answer reply', global: true, run: () => useWindows.setState({ feedbackOpen: true }) },
  { id: 'help.about', title: msg('About OpenCalque and what is new'), category: 'General', global: true, run: () => useWindows.setState({ aboutOpen: true }) },
  { id: 'prefs.open', title: msg('Preferences'), category: 'General', keys: ['Mod+,'], global: true, run: () => useWindows.setState({ preferencesOpen: true }) },
  { id: 'view.zoomOut', title: msg('Zoom out'), category: 'View', keys: ['-', 'Mod+-'], run: () => zoomBy(0.8) },

  tool('select', msg('Select'), 'V'),
  tool('hand', msg('Pan'), 'H'),
  tool('line', msg('Line'), 'L'),
  tool('curve', msg('Curved line'), 'Shift+L'),
  tool('arc', msg('Arc'), 'Shift+O'),
  // Listed before the rectangle tool so that R rotates while an object is being placed.
  {
    id: 'place.rotate',
    title: msg('Rotate the object being placed'),
    category: 'Tools',
    keys: ['R'],
    when: () => placesObject(get().tool),
    run: () => useStore.setState({ placingRotation: (get().placingRotation + 90) % 360 }),
  },
  {
    id: 'edit.flipSide',
    title: msg('Flip: the wall being drawn to the other side, a door to its other hinge'),
    category: 'Edit',
    keywords: 'flip swap side hinge swing turn over',
    keys: ['Shift+Space'],
    when: canFlipSide,
    run: flipSide,
  },
  {
    id: 'edit.openOtherSide',
    title: msg('Open the selected doors and windows to the other side of their wall'),
    category: 'Edit',
    keywords: 'flip swing side inside outside facing reverse',
    when: canOpenOtherSide,
    run: openOtherSide,
  },
  {
    id: 'opening.number',
    title: msg('Number the doors and windows'),
    category: 'Edit',
    keywords: 'mark tag label position schedule door window',
    when: canNumberOpenings,
    run: numberOpenings,
  },
  { id: 'lintel.box', title: msg('Add a boxing'), category: 'Edit', keywords: 'boxing box casing soffit bulkhead plasterboard drywall hide lintel beam coffrage habillage verkleidung', when: canBoxLintels, run: boxLintels },
  { id: 'wall.roof', title: msg('Roof over the walls'), category: 'Edit', keywords: 'roof gable hip shed overhang eaves', when: canRoofWalls, run: roofWalls },
  tool('rect', msg('Rectangle'), 'R'),
  tool('ellipse', msg('Ellipse'), 'O'),
  tool('circle', msg('Circle'), 'C'),
  tool('wall', msg('Wall'), 'W'),
  tool('lintel', msg('Lintel'), 'B', 'beam steel ipn upn lintel'),
  // No key of its own yet: one can be given under Keyboard shortcuts.
  { id: 'tool.column', title: msg('Column'), category: 'Tools', keywords: 'pillar post pier column structure', run: () => setTool('column') },
  { id: 'tool.railing', title: msg('Railing'), category: 'Tools', keywords: 'balustrade railing balcony terrace parapet guard handrail fence', run: () => setTool('railing') },
  { id: 'tool.slab', title: msg('Slab'), category: 'Tools', keywords: 'slab floor plate deck storey level concrete dalle plancher decke', run: () => setTool('slab') },
  { id: 'tool.hole', title: msg('Opening in the floor'), category: 'Tools', keywords: 'floor opening hole void stairwell shaft double height mezzanine tremie trémie vide deckenöffnung', run: () => setTool('hole') },
  { id: 'tool.breakthrough', title: msg('Opening'), category: 'Tools', keywords: 'breakthrough penetration opening hole shaft duct pipe ceiling floor wall foundation durchbruch aussparung réservation din', run: () => setTool('breakthrough') },
  { id: 'tool.slot', title: msg('Slot'), category: 'Tools', keywords: 'slot chase groove recess channel pit sump conduit cable pipe ceiling floor wall schlitz kanal pumpensumpf saignée engravure caniveau fosse din', run: () => setTool('slot') },
  { id: 'tool.roofopening', title: msg('Roof opening'), category: 'Tools', keywords: 'roof opening hole cut storey through lower roof toit trémie dach', run: () => setTool('roofopening') },
  tool('dimension', msg('Dimension'), 'D'),
  tool('radial', msg('Radius dimension'), 'U', 'radius arc circle'),
  tool('angular', msg('Angle dimension'), 'Shift+U', 'angle degrees'),
  tool('construction', msg('Construction line'), 'Q', 'xline guide infinite'),
  tool('fill', msg('Fill area'), 'Shift+G', 'hatch bhatch brush paint bucket pattern'),
  tool('measure', msg('Measure'), 'M'),
  tool('angle', msg('Measure an angle'), 'Shift+M'),
  tool('split', msg('Split'), 'K'),
  tool('trim', msg('Trim'), 'X'),
  tool('extend', msg('Extend'), 'J'),
  tool('fillet', msg('Fillet'), 'Shift+J'),
  tool('offset', msg('Offset a wall, a line or a shape'), 'Shift+X'),
  tool('rotate', msg('Rotate'), 'E'),
  tool('move', msg('Move'), 'Shift+E'),
  // Move with Ctrl held, without holding it: each click leaves a copy (Shift+D duplicates and moves, as in Blender).
  tool('copy', msg('Copy'), 'Shift+D', 'duplicate copies'),
  // A copy mirrored across an axis of two points, the original kept, as CAD's mirror does; Shift+H and Shift+V flip the selection on itself.
  tool('mirror', msg('Mirror'), 'N', 'mirror symmetry symmetrical reflect flip copy axis'),
  tool('eyedropper', msg('Eyedropper: copy the look of an object'), 'I'),
  tool('text', msg('Text'), 'T'),
  tool('annotation', msg('Annotation'), 'Shift+T'),
  tool('gridline', msg('Grid line'), 'G'),
  tool('tag', msg('Tag'), 'Y', 'mark label door window'),
  tool('paper', msg('Paper'), 'F'),
  // No key of its own yet: one can be given under Keyboard shortcuts.
  { id: 'tool.mosaic', title: msg('Mosaic'), category: 'Tools', keywords: msg('bento grid board layout pictures gallery'), run: () => setTool('mosaic') },
  tool('room', msg('Room'), 'A'),
  tool('divider', msg('Room divider'), 'Shift+A'),
  // It makes sections too: found by that word, in the user's language as well (`matchesCommand`).
  tool('elevation', msg('Elevation'), 'Shift+W', msg('section cut')),
  // Beside the paper's F: a plan put on a sheet.
  tool('planview', msg('Plan view'), 'Shift+F', msg('detail enlarged viewport part of the plan')),
  tool('camera', msg('Viewpoint'), 'Shift+P'),
  // Found by the words of a shadow study too, in the user's language as well.
  tool('sun', msg('Sun'), 'Shift+S', msg('shade shadow sunlight')),
  tool('connect', msg('Connect switches to lights'), 'Shift+C'),
  { id: 'tool.calibrate', title: msg('Set the scale of an imported plan'), category: 'Tools', run: () => setTool('calibrate') },
  // Run by Enter or a tap of Space in the Select tool (the canvas keeps those keys), as in AutoCAD.
  { id: 'tool.repeat', title: msg('Repeat the last tool'), category: 'Tools', keywords: 'again previous last command', when: () => get().lastTool !== null, run: repeatTool },

  { id: 'warehouse.components', title: msg('Object library'), category: 'Insert', global: true, run: () => useWindows.setState({ warehouse: 'components' }) },
  { id: 'prefs.toolbar', title: msg('Customise the toolbar'), category: 'General', global: true, run: () => useWindows.setState({ preferencesOpen: true, preferencesPage: 'toolbar' }) },
  { id: 'warehouse.extensions', title: msg('Extensions'), category: 'General', global: true, run: () => useWindows.setState({ preferencesOpen: true, preferencesPage: 'extensions' }) },
  { id: 'page.add', title: msg('Add page'), category: 'Pages', run: addPage },
  // Levels: the storeys of a building on the page shown, gone to as pages are.
  { id: 'level.add', title: msg('Add a level'), category: 'Pages', keywords: 'storey floor level building', run: () => addLevel() },
  { id: 'view.toggle3d', title: msg('Switch between 2D and 3D'), category: 'View', keys: ['F3'], keywords: 'perspective 3d plan building levels storeys axonometric exploded walk', run: toggle3d },
  { id: 'level.addUnder', title: msg('Add a level under the lowest'), category: 'Pages', keywords: 'storey floor level basement cellar crawl space below', run: () => addLevelUnder() },
  { id: 'level.addEmpty', title: msg('Add an empty level'), category: 'Pages', keywords: 'storey floor level blank no walls', run: () => addLevel(undefined, false) },
  { id: 'level.up', title: msg('Go to the level above'), category: 'Pages', keys: ['PageUp'], keywords: 'storey floor', when: () => onLevel(), run: () => stepLevel(1) },
  { id: 'level.down', title: msg('Go to the level below'), category: 'Pages', keys: ['PageDown'], keywords: 'storey floor', when: () => onLevel(), run: () => stepLevel(-1) },
  { id: 'layer.add', title: msg('Add layer'), category: 'Layers', run: () => apply([{ op: 'add_layer', layer: { name: t('Layer {n}', { n: Object.keys(get().doc.layers).length + 1 }) } }]) },
]

const update = useUpdate.getState

/** Whether the plan shown is a level of a page. */
const onLevel = () => get().doc.nodes[get().page]?.type === 'level'

const UPDATES: Command[] = [
  { id: 'app.checkUpdate', title: msg('Check for a new version'), category: 'General', keywords: 'update upgrade', run: checkForUpdate },
  { id: 'app.installUpdate', title: msg('Restart to install the new version'), category: 'General', keywords: 'update upgrade', when: () => update().status === 'ready', run: () => platform.installUpdate?.() },
  {
    id: 'app.downloadUpdate',
    title: msg('Download the new version'),
    category: 'General',
    keywords: 'update upgrade',
    when: () => update().status === 'available',
    // The desktop app opens the page in the browser.
    run: () => {
      const state = update()
      if (state.status === 'available') window.open(state.url, '_blank')
    },
  },
]

/** Every command available right now, including those that depend on the drawing and on extensions. */
export function allCommands(): Command[] {
  const { doc } = get()
  return [
    ...STATIC,
    // The desktop app copies a drawing before it first writes over it; the web app has no such folder.
    ...(platform.showBackups ? [{ id: 'file.backups', title: msg('Show backups of drawings'), category: 'File', run: () => platform.showBackups?.() }] : []),
    // The desktop app looks for newer versions of itself; the web app is always the newest.
    ...(platform.checkForUpdate ? UPDATES : []),
    // What a tool draws (a lintel) has that tool's command instead.
    ...[...registry.parametric.values()].filter((kind) => !kind.drawnBy).map((kind): Command => ({
      id: `place.${kind.kind}`,
      title: t('Place: {name}', { name: t(kind.label) }),
      keywords: `Place ${kind.label}`,
      category: 'Insert',
      run: () => setTool('place', { type: 'parametric', kind: kind.kind }),
    })),
    // Its ready configurations, each a command of its own: Place: Sink places a base unit with a sink.
    ...[...registry.parametric.values()].filter((kind) => !kind.drawnBy).flatMap((kind) =>
      (kind.models ?? []).map((model): Command => ({
        id: `place.${model.id}`,
        title: t('Place: {name}', { name: t(model.label) }),
        keywords: `Place ${model.label}`,
        category: 'Insert',
        run: () => setTool('place', { type: 'parametric', kind: kind.kind, props: model.props }),
      })),
    ),
    // Modifier kinds brought by extensions; the built-in ones have commands of their own above.
    ...[...registry.modifiers.values()].map((kind): Command => ({
      id: `modifier.${kind.type}`,
      title: t('Add modifier: {name}', { name: t(kind.label) }),
      keywords: `Add modifier ${kind.label}`,
      category: 'Edit',
      when: selected,
      run: () => addModifier(kind.type),
    })),
    ...componentsOf(doc).filter((component) => !isOfSheets(component)).map((component): Command => ({
      id: `place.component.${component.id}`,
      title: t('Place component: {name}', { name: labelOf(doc, component) }),
      keywords: 'Place component',
      category: 'Insert',
      run: () => setTool('place', { type: 'instance', component: component.id }),
    })),
    ...pagesOf(doc).map((page): Command => ({
      id: `page.show.${page.id}`,
      title: t('Go to page: {name}', { name: labelOf(doc, page) }),
      keywords: 'Go to page',
      category: 'Pages',
      run: () => showPage(page.id),
    })),
    ...pagesOf(doc).flatMap((page) =>
      levelsOn(doc, page.id).map((level): Command => ({
        id: `level.show.${level.id}`,
        title: t('Go to level: {name}', { name: `${labelOf(doc, page)} › ${labelOf(doc, level)}` }),
        keywords: 'Go to level storey floor',
        category: 'Pages',
        run: () => showPage(level.id),
      })),
    ),
    ...[...registry.commands.values()].map((command): Command => ({
      id: `extension.${command.id}`,
      title: command.title,
      category: 'Extensions',
      interrupts: true,
      run: () => runCommand(command.id),
    })),
  ]
}

/** The shortcuts currently bound to a command: the user's choice if they made one, else the defaults. */
export function keysOf(command: Command, overrides = useCommands.getState().overrides): string[] {
  return overrides[command.id] ?? command.keys ?? []
}

export const isCustomised = (id: string) => id in useCommands.getState().overrides

/** The commands other than `id` that `key` runs now, to say so before it is taken from them. */
export function keyUsedBy(key: string, id: string): Command[] {
  return allCommands().filter((other) => other.id !== id && keysOf(other).includes(key))
}

/**
 * Gives `key` to a command, beside the keys it has, or in place of `replacing`, one of them; with
 * `key` null, takes `replacing` away from it, or every key it has. A key belongs to one command,
 * so it is taken away from any other that had it; their titles are returned.
 */
export function setShortcut(id: string, key: string | null, replacing?: string): string[] {
  const overrides = { ...useCommands.getState().overrides }
  const command = allCommands().find((c) => c.id === id)
  const own = command ? keysOf(command) : []
  const taken: string[] = []
  if (key) {
    for (const other of keyUsedBy(key, id)) {
      overrides[other.id] = keysOf(other).filter((k) => k !== key)
      taken.push(other.title)
    }
  }
  const kept = replacing === undefined ? (key ? own : []) : own.filter((k) => k !== replacing)
  const at = replacing === undefined ? kept.length : Math.max(0, own.indexOf(replacing))
  overrides[id] = key && !kept.includes(key) ? [...kept.slice(0, at), key, ...kept.slice(at)] : kept
  storeOverrides(overrides)
  return taken
}

export function resetShortcut(id: string): void {
  const { [id]: _, ...rest } = useCommands.getState().overrides
  storeOverrides(rest)
}

/** Saves the shortcuts the user changed to a file, to load them on another computer or after a reinstall. */
function exportShortcuts(): void {
  void guarded(async () => {
    const saved = await platform.save(shortcutsFile(useCommands.getState().overrides), SHORTCUTS_FILE)
    if (saved) toast(t('Keyboard shortcuts exported'))
  })
}

/** Replaces the user's shortcuts with those of a file saved by `exportShortcuts`. */
function importShortcuts(): void {
  void guarded(async () => {
    const file = await platform.open(['json'])
    if (!file) return
    let overrides
    try {
      overrides = readShortcutsFile(file.content)
    } catch {
      throw new Error(t('{file} is not a file of keyboard shortcuts', { file: file.name }))
    }
    storeOverrides(settleShortcuts(overrides, allCommands()))
    toast(t('Keyboard shortcuts imported'))
  })
}

/**
 * The shortcut a key event stands for, e.g. "Mod+Shift+S", or null for a bare modifier. Letters
 * follow the keyboard layout; digits follow the key's position, so Shift+1 works on any layout.
 */
export function eventKey(e: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'].includes(e.key)) return null
  const digit = /^Digit(\d)$/.exec(e.code)
  const name = digit ? digit[1] : e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key
  return [(e.ctrlKey || e.metaKey) && 'Mod', e.altKey && 'Alt', e.shiftKey && 'Shift', name].filter(Boolean).join('+')
}

const SYMBOLS: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backspace: '⌫', Delete: 'Del' }
const MAC_MODIFIERS: Record<string, string> = { Mod: '⌘', Alt: '⌥', Shift: '⇧' }

/** A shortcut as shown to the user on this platform. */
export function formatKey(key: string): string {
  // The key itself may be "+", so only the separators before it are split on.
  const parts = key.match(/[^+]+|\+$/g) ?? [key]
  const shown = parts.map((part) => (isMac ? MAC_MODIFIERS[part] : part === 'Mod' ? 'Ctrl' : undefined) ?? SYMBOLS[part] ?? part)
  return shown.join(isMac ? '' : '+')
}

/** The first shortcut of a command, formatted, or '' when it has none. Re-renders when shortcuts change. */
export function useShortcutLabel(id: string): string {
  const overrides = useCommands((s) => s.overrides)
  const command = STATIC.find((c) => c.id === id)
  const key = command && keysOf(command, overrides)[0]
  return key ? formatKey(key) : ''
}

export const commandTitle = (id: string) => allCommands().find((c) => c.id === id)?.title ?? id

const listeners = new Set<(command: Command) => void>()

/** Calls `listener` after every command that ran. Returns the function that stops it. */
export function onCommand(listener: (command: Command) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function execute(command: Command): void {
  if (command.when && !command.when()) return
  command.run()
  for (const listener of listeners) listener(command)
}

export const executeById = (id: string) => {
  const command = allCommands().find((c) => c.id === id)
  if (command) execute(command)
}

/** Keys a slider moves by, which it keeps rather than letting them nudge the selection. */
const SLIDER_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']

/**
 * Whether a key pressed in a field is for the field rather than a command: every key in a text
 * field or a list (the system's or the app's), the keys that move a slider, none on a checkbox. So Ctrl+Z still undoes right
 * after a slider was dragged or a box ticked.
 */
function forTheField(e: KeyboardEvent): boolean {
  // The app's dropdown (`Select`) is a button, its keys its own as a list's are: arrows, Enter, Space,
  // letters; not Ctrl or Cmd with a key, so that Ctrl+Z undoes right after a choice in one.
  const field = (e.target as HTMLElement).closest('input, textarea, select, .select, [contenteditable]')
  if (field instanceof HTMLButtonElement && field.classList.contains('select') && (e.ctrlKey || e.metaKey)) return false
  if (!(field instanceof HTMLInputElement)) return field !== null
  if (field.type === 'checkbox' || field.type === 'radio' || field.type === 'button') return false
  return field.type !== 'range' || SLIDER_KEYS.includes(e.key)
}

/**
 * Whether a key reaches a command that works in a text field (`global`) while one is being typed in:
 * one held with Ctrl or Cmd, or a function key. Any other is for the field, even when the user gave
 * it to such a command (a panel shown with S still lets S be typed); so is a key typed with AltGr,
 * which comes as Ctrl+Alt.
 */
function reachesFromField(e: KeyboardEvent): boolean {
  if (e.getModifierState?.('AltGraph')) return false
  return e.ctrlKey || e.metaKey || /^F\d+$/.test(e.key)
}

/** The command a key press runs, if any: one bound to it that applies now. */
export function commandFor(e: KeyboardEvent): Command | null {
  const { overrides, paletteOpen } = useCommands.getState()
  if (paletteOpen) return null
  const key = eventKey(e)
  if (!key) return null
  const typing = forTheField(e)
  if (typing && !reachesFromField(e)) return null
  const command = allCommands().find((c) => keysOf(c, overrides).includes(key) && (!typing || c.global) && (c.when?.() ?? true)) ?? null
  // Text selected on the page (a reply of the assistant) is what its key copies, as anywhere else.
  return command?.id === 'edit.copy' && textSelected() ? null : command
}

// A window over the editor lets through only the keys of commands that work from a field.
letThrough((e) => commandFor(e)?.global === true)

/** Runs the command bound to a key press, if any. Installed once on the window. */
export function handleKeyDown(e: KeyboardEvent): void {
  const command = commandFor(e)
  if (!command) return
  e.preventDefault()
  execute(command)
}
