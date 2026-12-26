import { contextBridge, ipcRenderer } from 'electron'
import type { Platform } from '../../../web/src/platform'

let cliCalls = 0

const desktop: Platform = {
  desktop: true,
  request: async (url, init, stream) => {
    if (!stream) return ipcRenderer.invoke('net:request', url, init)
    // The pieces of the answer come as events of their own, told apart by the request's number, which
    // the window gives so that it can stop the request (`cancelRequest`): an AbortSignal cannot be
    // handed over the bridge, its methods do not survive the trip.
    const { id } = stream
    const listener = (_: unknown, of: number, text: string) => {
      if (of === id) stream.onChunk(text)
    }
    ipcRenderer.on('net:chunk', listener)
    try {
      return await ipcRenderer.invoke('net:request', url, init, id)
    } finally {
      ipcRenderer.removeListener('net:chunk', listener)
    }
  },
  cancelRequest: (id: number) => ipcRenderer.send('net:cancel', id),
  claudeCli: async (input, onDelta) => {
    if (!onDelta) return ipcRenderer.invoke('claude:run', input)
    // As for a streamed request: the pieces come as events of their own, told apart by the call's number.
    const id = ++cliCalls
    const listener = (_: unknown, of: number, delta: { thinking?: string; text?: string }) => {
      if (of === id) onDelta(delta)
    }
    ipcRenderer.on('claude:delta', listener)
    try {
      return await ipcRenderer.invoke('claude:run', input, id)
    } finally {
      ipcRenderer.removeListener('claude:delta', listener)
    }
  },
  cancelClaudeCli: () => ipcRenderer.send('claude:cancel'),
  agentBridge: {
    set: (on) => ipcRenderer.send('bridge:set', on),
    command: () => ipcRenderer.invoke('bridge:command'),
    onCall: (listener) => {
      ipcRenderer.on('bridge:call', async (_, id: number, name: string, input: unknown) => ipcRenderer.send('bridge:result', id, await listener(name, input)))
    },
  },
  setTheme: (dark, followsSystem) => ipcRenderer.send('app:theme', dark, followsSystem),
  setDialogLabels: (labels) => ipcRenderer.send('app:labels', labels),
  setProxy: (address) => ipcRenderer.invoke('app:proxy', address).then((result: { ok: boolean }) => result.ok),
  open: (extensions) => ipcRenderer.invoke('file:open', extensions),
  openBytes: (extensions) => ipcRenderer.invoke('file:openBytes', extensions),
  save: (content, suggestedName, token) => ipcRenderer.invoke('file:save', content, suggestedName, token),
  recent: () => ipcRenderer.invoke('file:recent'),
  openRecent: (path) => ipcRenderer.invoke('file:openRecent', path),
  initial: () => ipcRenderer.invoke('file:initial'),
  onOpenFile: (listener) => {
    ipcRenderer.on('file:openRequest', async (_, path: string) => {
      const file = await ipcRenderer.invoke('file:openRequested', path)
      if (file) listener(file)
    })
    ipcRenderer.send('file:listen')
  },
  showBackups: () => ipcRenderer.send('file:showBackups'),
  checkForUpdate: () => ipcRenderer.send('update:check'),
  onUpdate: (listener) => {
    ipcRenderer.on('update:state', (_, state) => listener(state))
    ipcRenderer.send('update:listen')
  },
  installUpdate: () => ipcRenderer.send('update:install'),
  onCloseRequest: (listener) => {
    ipcRenderer.on('app:closeRequest', async () => {
      // Heard at once, so that the app does not ask in a dialog of its own; answered once the user has.
      ipcRenderer.send('app:closeAsked')
      ipcRenderer.send('app:closeAnswer', await listener().catch(() => false))
    })
    ipcRenderer.send('app:closeListen')
  },
  setDirty: (dirty) => ipcRenderer.send('doc:dirty', dirty),
  log: (name, text) => ipcRenderer.send('log:write', name, text),
  secrets: {
    available: () => ipcRenderer.invoke('secret:available'),
    get: (name) => ipcRenderer.invoke('secret:get', name),
    set: (name, value) => ipcRenderer.invoke('secret:set', name, value),
  },
  // On macOS the menus belong in the system's menu bar, at the top of the screen.
  ...(process.platform === 'darwin'
    ? {
        nativeMenu: {
          set: (bar) => ipcRenderer.send('menu:set', bar),
          onCommand: (listener) => {
            ipcRenderer.on('menu:command', (_, id: string, byKey: boolean) => listener(id, byKey))
          },
          edit: (action) => ipcRenderer.send('menu:edit', action),
        },
      }
    : {}),
}

contextBridge.exposeInMainWorld('opencalqueDesktop', desktop)
