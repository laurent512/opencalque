import type { UpdateState } from './updateState'

export type { UpdateState }

/**
 * Everything the editor needs from its host. The browser and the desktop shell each provide one;
 * a hosted version would add a third backed by a server.
 */
export interface StoredFile {
  name: string
  /** Opaque identity used to save back to the same place: a path on desktop, a file handle in the browser. */
  token: unknown
}

export interface OpenedFile extends StoredFile {
  content: string
}

/** The words of the dialogs the desktop app shows itself, in the user's language. */
export interface DialogLabels {
  /** Asked before closing a window with unsaved changes. */
  unsaved: string
  discard: string
  cancel: string
  /** Asked the first time the assistant reaches a service that is not on this computer; {origin} is its address. */
  connect: string
  connectDetail: string
  allow: string
  deny: string
}

export interface Platform {
  /** True in the desktop app, which can reach programs and local services a web page cannot. */
  desktop: boolean
  /**
   * Desktop only: an HTTP request made outside the page, so a local model server need not allow this
   * app's origin. With `stream`, the body of a successful answer is also handed to `onChunk` as it
   * arrives (a model's reply as it is written), under the request's `id`; `cancelRequest` stops it
   * (an AbortSignal cannot be handed across the bridge: its methods do not survive the trip).
   */
  request?(
    url: string,
    init: { method: string; headers: Record<string, string>; body: string },
    stream?: { onChunk(text: string): void; id: number },
  ): Promise<{ status: number; body: string }>
  /** Desktop only: stops a streamed request `request` was given, by its `id`. */
  cancelRequest?(id: number): void
  /** Desktop only: sends a prompt to the Claude Code CLI installed on this computer. */
  claudeCli?(input: { prompt: string; session?: string; model?: string; pictures?: { mime: string; data: string }[] }, onDelta?: (delta: { thinking?: string; text?: string }) => void): Promise<{ text: string; session: string; usage?: unknown }>
  /** Desktop only: stops the CLI request in progress. */
  cancelClaudeCli?(): void
  /** Desktop only: lets agents on this computer work on the open drawing (`opencalque mcp --live`). */
  agentBridge?: AgentBridge
  /** Desktop only: tells the window whether the interface is dark, and whether that is the system's choice, for the system's buttons and dialogs. */
  setTheme?(dark: boolean, followsSystem: boolean): void
  /** The words of the questions the desktop app asks itself: before closing with unsaved changes, before reaching a new service. */
  setDialogLabels(labels: DialogLabels): void
  /**
   * Desktop only: the proxy the app's network goes through, as typed in Preferences › AI (`''`
   * follows the system). Resolves to false when the address is not understood.
   */
  setProxy?(address: string): Promise<boolean>
  open(extensions: string[]): Promise<OpenedFile | null>
  /** Like `open`, for files that are not text (pictures, PDFs). */
  openBytes(extensions: string[]): Promise<{ name: string; bytes: Uint8Array } | null>
  /** Saves to `token` when given, otherwise asks where. Resolves to null when the user cancels. */
  save(content: string | Uint8Array, suggestedName: string, token?: unknown): Promise<StoredFile | null>
  /** Desktop only: the drawings opened or saved lately, newest first, that are still where they were. */
  recent?(): Promise<{ name: string; path: string }[]>
  /** Desktop only: opens one of the drawings `recent` listed. */
  openRecent?(path: string): Promise<OpenedFile | null>
  /** The file the app was launched with, if any. */
  initial(): Promise<OpenedFile | null>
  /** Desktop only: hears of drawings the system asks the running app to open (on macOS, a double-click in the Finder). */
  onOpenFile?(listener: (file: OpenedFile) => void): void
  /** Desktop only: shows the folder where drawings are copied before the app first writes over them. */
  showBackups?(): void
  /** Desktop only: looks for a newer version of the app; what is found comes to `onUpdate`. */
  checkForUpdate?(): void
  /** Desktop only: hears what is known of a newer version, at once and then on every change. */
  onUpdate?(listener: (state: UpdateState) => void): void
  /**
   * Desktop only: asked when the window is closed with unsaved changes, the listener says whether it
   * may close, once the user has answered in the app's own window (`confirmDiscard`). Until a page
   * listens, or when it does not answer at once, the desktop app asks in a dialog of the system's.
   */
  onCloseRequest?(listener: () => Promise<boolean>): void
  /** Desktop only: closes the app, asking first about unsaved changes, installs the downloaded version and starts it. */
  installUpdate?(): void
  setDirty(dirty: boolean): void
  /** Desktop, development builds only: appends to a log in the app's logs folder (`snap.log`, what moved objects lined up with; `assistant.log`, what the Assistant does in the background, `ai/trace.ts`). */
  log?(name: 'snap' | 'assistant', text: string): void
  /**
   * Desktop only: where the keys of the assistant's services are kept, encrypted by the system
   * (Electron's `safeStorage`: the keychain on macOS, DPAPI on Windows, the keyring on Linux), rather
   * than in plain text with the other preferences. `available` is false where the system has no
   * way to encrypt them, and they stay with the preferences.
   */
  secrets?: SecretStore
  /**
   * Desktop, macOS only: the menus go in the system's menu bar, at the top of the screen, rather
   * than in the window (`nativeMenu.ts`).
   */
  nativeMenu?: NativeMenu
}

/** One line of a menu in the system's menu bar. */
export interface NativeMenuItem {
  /** The command it runs, heard by `NativeMenu.onCommand`. */
  id?: string
  label?: string
  /** Electron's way of writing a shortcut ("CmdOrCtrl+Shift+S"). */
  accelerator?: string
  enabled?: boolean
  /** Set for a command that switches something on and off: whether it is on. */
  checked?: boolean
  separator?: true
  submenu?: NativeMenuItem[]
  /** One of the system's own items (Hide, Quit, Minimise…), under `label`. */
  role?: NativeMenuRole
}

export type NativeMenuRole = 'services' | 'hide' | 'hideOthers' | 'unhide' | 'quit' | 'minimize' | 'zoom' | 'front'

export interface NativeMenuBar {
  /** The menu named after the app, before the system's lines (Services, Hide, Quit), which it holds too. */
  app: NativeMenuItem[]
  /** The menus after it, in order; `kind` marks the one the system fills with the windows, and the one that gets its search field. */
  menus: { label: string; items: NativeMenuItem[]; kind?: 'window' | 'help' }[]
}

/** Text editing the system does in the focused field, as its own Edit menu would. */
export type FieldEdit = 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll'

export interface NativeMenu {
  /** Puts these menus in the menu bar, in place of the ones there. */
  set(bar: NativeMenuBar): void
  /**
   * Hears a line of the menus chosen: its `id`, and whether it was reached by its shortcut, which
   * happens only when the page left that key alone.
   */
  onCommand(listener: (id: string, byKey: boolean) => void): void
  /** Does in the focused text field what the system's Edit menu does there. */
  edit(action: FieldEdit): void
}

/** What an agent outside the app is told of a tool it called. */
export interface BridgeResult {
  content: string
  isError?: boolean
  image?: { mime: string; data: string }
}

/** The door the desktop app opens for agents on the same computer. */
export interface AgentBridge {
  /** Opens or closes it. */
  set(on: boolean): void
  /** What an agent runs to come in: the app itself as an MCP server, or on macOS the npm package's (`node`: it needs Node.js). */
  command(): Promise<{ command: string; args: string[]; node?: boolean }>
  /** Hears what agents ask for and answers. */
  onCall(listener: (name: string, input: unknown) => Promise<BridgeResult>): void
}

/** The keys of the assistant's services, kept apart: by the service they are for. */
export interface SecretStore {
  available(): Promise<boolean>
  get(name: SecretName): Promise<string | null>
  /** An empty value forgets the key. */
  set(name: SecretName, value: string): Promise<void>
}

export type SecretName = 'anthropic' | 'compatible'

declare global {
  interface Window {
    opencalqueDesktop?: Platform
  }
}

function pickFile(extensions: string[]): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = extensions.map((e) => `.${e}`).join(',')
    input.oncancel = () => resolve(null)
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.click()
  })
}

/** What files are saved as, by extension: the save dialog shows it, and adds the extension to a name typed without one. */
const SAVED_TYPES: Record<string, { description: string; mime: string }> = {
  opencalque: { description: 'OpenCalque', mime: 'application/json' },
  opencad: { description: 'OpenCalque', mime: 'application/json' },
  json: { description: 'JSON', mime: 'application/json' },
  pdf: { description: 'PDF', mime: 'application/pdf' },
  svg: { description: 'SVG', mime: 'image/svg+xml' },
  png: { description: 'PNG', mime: 'image/png' },
  dxf: { description: 'DXF', mime: 'image/vnd.dxf' },
  csv: { description: 'CSV', mime: 'text/csv' },
  zip: { description: 'ZIP', mime: 'application/zip' },
}

function savedTypes(name: string) {
  const extension = name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase()
  const type = extension && SAVED_TYPES[extension]
  return type ? [{ description: type.description, accept: { [type.mime]: [`.${extension}`] } }] : undefined
}

function createBrowserPlatform(): Platform {
  let dirty = false
  window.addEventListener('beforeunload', (e) => {
    if (dirty) e.preventDefault()
  })
  return {
    desktop: false,
    // The browser asks its own question when a page with unsaved changes is closed.
    setDialogLabels: () => {},
    async open(extensions) {
      const file = await pickFile(extensions)
      return file && { name: file.name, content: await file.text(), token: null }
    },
    async openBytes(extensions) {
      const file = await pickFile(extensions)
      return file && { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }
    },
    async save(content, suggestedName, token) {
      // File System Access API (Chromium): saves in place. Elsewhere, fall back to a download.
      const picker = (window as any).showSaveFilePicker
      if (picker) {
        try {
          const handle = token ?? (await picker({ suggestedName, types: savedTypes(suggestedName) }))
          const writable = await handle.createWritable()
          await writable.write(content)
          await writable.close()
          return { name: handle.name, token: handle }
        } catch (error) {
          if ((error as Error).name === 'AbortError') return null
          // The picker only opens soon after a click; a save that had to wait (for a font to load) is downloaded instead.
          if ((error as Error).name !== 'SecurityError' && (error as Error).name !== 'NotAllowedError') throw error
        }
      }
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([content as BlobPart]))
      link.download = suggestedName
      link.click()
      URL.revokeObjectURL(link.href)
      return { name: suggestedName, token: null }
    },
    initial: async () => null,
    setDirty: (value) => {
      dirty = value
    },
  }
}

export const platform: Platform = window.opencalqueDesktop ?? createBrowserPlatform()
