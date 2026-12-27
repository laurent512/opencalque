import * as core from '@opencalque/core'
import { layersOf, readDocument, type Document, type Node } from '@opencalque/core'
import * as actions from './actions'
import { executeById } from './commands'
import { installExtension } from './drop'
import { registry } from './extensions'
import * as navigation from './navigation'
import { usePrefs } from './prefs'
import * as store from './store'
import { labelOf } from './ui'
import { useWindows } from './windows'
import { useChat, stop, sendMessage, openConversation, newConversation } from './ai/chat'
import { approve, decline, preview, useReview } from './ai/review'
import { useWork, workAs } from './ai/work'
import { useBoard } from './ai/board'
import { traceLines } from './ai/trace'

/*
 * A handle on the running editor for scripts and agents (`window.opencalque`; docs/RECIPES.md,
 * "Looking at the app"): the store, the actions and the core as the app itself holds them, and a
 * few helpers to open a drawing, find and select things by name and say where a point of the
 * drawing is on the screen. Installed in the dev server, or anywhere once `opencalque.debug` is
 * "1" in the local storage (`pnpm probe` sets it). Importing `/src/store.ts` from a page instead
 * gives a second store once the dev server has reloaded a module, which the app does not see.
 * It changes nothing by itself and is no part of the interface.
 */

const get = store.useStore.getState

/** The ids of the nodes named `name` (or whose name matches it), in the drawing open. */
function ids(name: string | RegExp): string[] {
  const { doc } = get()
  return Object.values(doc.nodes)
    .filter((node) => (typeof name === 'string' ? node.name === name || labelOf(doc, node) === name : name.test(node.name ?? labelOf(doc, node))))
    .map((node) => node.id)
}

/** A node by its id, else by its name; throws when there is none, so that a script stops where it went wrong. */
function one(idOrName: string): Node {
  const { doc } = get()
  const node = doc.nodes[idOrName] ?? doc.nodes[ids(idOrName)[0]]
  if (!node) throw new Error(`No node with the id or name "${idOrName}".`)
  return node
}

const handle = {
  core,
  actions,
  navigation,
  store,
  registry,
  windows: useWindows,
  prefs: usePrefs,
  /** The Assistant's stores: the conversation (`chat`), its cards and their conflicts (`review`, with `preview`, `approve`, `decline` by id), `stop` the request under way, `send(text, attachments)` a message as the composer does, `open(id)` a stored conversation and `fresh()` a new one, the cursors at work (`work`; `cursor` starts one, as `workAs`), needs and notes (`board`). */
  assistant: { chat: useChat, review: useReview, work: useWork, cursor: workAs, board: useBoard, preview, approve, decline, stop, send: sendMessage, open: openConversation, fresh: newConversation },
  /** The Assistant's log in a development build (`ai/trace.ts`): one line a step of each request, the newest last. */
  trace: traceLines,
  /** The store's state now: the drawing (`doc`), the page shown, the selection, the tool, the view. */
  state: () => get(),
  /** Runs a command of `commands.ts` by its id ('edit.copy', 'tool.wall'), as its key or menu would. */
  run: (id: string) => executeById(id),
  /** Opens a drawing (its JSON, or the text of it) as a file opened would be, without a file. Returns what reading it repaired. */
  open(json: string | object): string[] {
    const { doc, repairs } = readDocument(typeof json === 'string' ? JSON.parse(json) : json)
    store.loadDocument(doc, null)
    return repairs
  },
  /** Installs an extension written as data (its JSON, or the text of it), as one imported from a file is: the objects of a reporter's own library. */
  install: (json: string | object) => installExtension(typeof json === 'string' ? JSON.parse(json) : json),
  ids,
  /** Selects nodes by id or name, on the page shown. */
  select: (...names: string[]) => store.select(names.map((name) => one(name).id)),
  /** Shows a page or a level, by id or name. */
  show: (name: string) => navigation.showPage(one(name).id),
  /** What is open, in a few words: the page shown, the selection, how many of each type, the tool, the zoom. */
  summary() {
    const { doc, page, selection, tool, view } = get()
    const counts: Record<string, number> = {}
    for (const node of Object.values(doc.nodes)) counts[node.type] = (counts[node.type] ?? 0) + 1
    const named = (id: string) => ({ id, type: doc.nodes[id]?.type, name: doc.nodes[id] ? labelOf(doc, doc.nodes[id]) : undefined })
    return { page: named(page), selection: selection.map(named), counts, layers: layersOf(doc).map((layer) => layer.name), tool, zoom: view.zoom }
  },
  /** Where a point of the drawing (mm, on the page shown) is in the window, in CSS pixels, for a click or a drag there. */
  onScreen(x: number, y: number): { x: number; y: number } {
    const canvas = document.querySelector('.stage canvas.canvas')
    if (!canvas) throw new Error('The plan is not shown.')
    const box = canvas.getBoundingClientRect()
    const { view } = get()
    return { x: box.left + x * view.zoom + view.x, y: box.top + y * view.zoom + view.y }
  },
  /** The drawing open as a file would save it, without its assets (megabytes of pictures). */
  drawing: (): Document => core.withoutAssets(get().doc),
}

export type DebugHandle = typeof handle

export function installDebugHandle(): void {
  ;(window as unknown as { opencalque: DebugHandle }).opencalque = handle
}
