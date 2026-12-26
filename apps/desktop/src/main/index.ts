import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, safeStorage, session, shell, type WebContents } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { cpSync, existsSync, readFileSync } from 'node:fs'
import { appendFile, copyFile, mkdir, readdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { agentCommand, startBridge, type Bridge } from './bridge'
import { FIELD_EDITS, FIRST_MENUS, menuTemplate } from './menu'
import { proxyConfig } from './proxy'
import { withExtension } from './savePath'
import { checkForUpdate, installOnClose, installUpdate, keptOpen, listen } from './updates'

// Under test, on a computer someone is working at: the window is shown, so that the page runs as it
// does for a person, but off the screen, out of the taskbar and without taking the focus. Windows
// would count it as covered and Chromium stop painting it, so that is switched off, and nothing
// asks about unsaved changes: that dialog would come up on the screen, with the focus.
const inBackground = process.env.OPENCALQUE_BACKGROUND === '1'
if (inBackground) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
// A test of closing with unsaved changes, in the background too: asked in the page only, never in a dialog of the system's.
const askOnClose = !inBackground || process.env.OPENCALQUE_ASK_ON_CLOSE === '1'

// Started by an agent (mcp.ts): no window, and a profile of its own, to leave the running app's alone.
const servingAgents = process.argv.includes('--mcp')
if (servingAgents) app.setPath('userData', join(app.getPath('temp'), 'opencalque-mcp'))

// Settings made while the project was called OpenCAD (preferences, shortcuts, conversations) are
// carried over the first time the renamed app starts.
const former = join(app.getPath('appData'), '@opencad', 'desktop')
if (!servingAgents && !existsSync(app.getPath('userData')) && existsSync(former)) cpSync(former, app.getPath('userData'), { recursive: true })

// Files the user chose in a dialog or launched the app with. The window may only write to these.
const granted = new Set<string>()
let dirty = false
// The words of the app's own dialogs. The window supplies them in the user's language once it has loaded.
let labels = {
  unsaved: 'You have unsaved changes.',
  discard: 'Discard changes',
  cancel: 'Cancel',
  connect: 'Let the assistant connect to {origin}?',
  connectDetail: 'OpenCalque reaches an AI service only at an address set in Preferences. Allow it if you entered this address yourself.',
  allow: 'Allow',
  deny: 'Do not allow',
}
/** The runs of the Claude CLI under way: the Assistant's, and an expert's beside it. */
const claudes = new Set<ChildProcess>()

/**
 * A run of the CLI stopped. On Windows it is started through the shell, and killing the shell left
 * the CLI thinking on, its output still open, so that a stop came only once it had finished: the
 * whole tree goes.
 */
function stopClaude(child: ChildProcess): void {
  if (process.platform === 'win32' && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }).on('error', () => child.kill())
  else child.kill()
}

// Closing a window with unsaved changes is asked in the page, in the app's own window (`confirmDiscard`):
// the pages that listen for the question, those asked and not yet answered (whether they heard it),
// and those whose closing was agreed to.
const askable = new WeakSet<WebContents>()
const asked = new WeakMap<WebContents, { heard: boolean }>()
const leaving = new WeakSet<WebContents>()
/** How long a page has to say it heard the question before the app asks in a dialog of the system's instead, in milliseconds. */
const HEARD_WITHIN = 1500

/**
 * Asks whether a window with unsaved changes may close: in the page, which answers once the user
 * has; in a dialog of the system's when the page does not listen (not loaded yet) or does not say
 * at once that it heard (stuck), so that the window can always be closed.
 */
function askBeforeClosing(win: BrowserWindow): void {
  const page = win.webContents
  // Asked already: the question is on the screen.
  if (asked.has(page)) return
  if (!askable.has(page) || page.isCrashed()) return askInDialog(win)
  const question = { heard: false }
  asked.set(page, question)
  page.send('app:closeRequest')
  setTimeout(() => {
    if (question.heard || asked.get(page) !== question) return
    asked.delete(page)
    askInDialog(win)
  }, HEARD_WITHIN)
}

/** The question of `askBeforeClosing`, in a dialog of the system's. */
function askInDialog(win: BrowserWindow): void {
  if (win.isDestroyed()) return
  // Off the screen, a dialog would come up on it all the same: the window closes.
  if (inBackground) return closeAnswered(win, true)
  const choice = dialog.showMessageBoxSync(win, {
    type: 'warning',
    message: labels.unsaved,
    buttons: [labels.discard, labels.cancel],
    defaultId: 1,
    cancelId: 1,
  })
  closeAnswered(win, choice === 0)
}

/** Closes the window once that was agreed to; otherwise it stays, and an update waiting for it to close waits for the app to close later. */
function closeAnswered(win: BrowserWindow, close: boolean): void {
  if (win.isDestroyed()) return
  if (!close) return keptOpen()
  leaving.add(win.webContents)
  win.close()
}

/**
 * Writes a file so that it is never left half-written, whatever happens while it is being
 * written (the app stopped, the computer switched off, the disk full): the content goes to a file
 * beside it, which then takes its place in one step. The file that was there stays whole until then.
 */
async function writeSafely(path: string, content: string | Uint8Array): Promise<void> {
  // A link is followed, so that the file it points to is replaced, not the link.
  const target = await realpath(path).catch(() => path)
  const temporary = join(dirname(target), `.${basename(target)}.${process.pid}-${Date.now()}.tmp`)
  await writeFile(temporary, content)
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(temporary, target)
    } catch (error) {
      // On Windows a program that has the file open for a moment (a cloud folder synchronising it, an
      // antivirus reading it) makes the replacement fail: it is tried again, and in the end the file
      // is written over in place, which is what saving did before, rather than not saved at all.
      const code = (error as NodeJS.ErrnoException).code ?? ''
      if (attempt < 5 && ['EPERM', 'EBUSY', 'EACCES'].includes(code)) {
        await new Promise((done) => setTimeout(done, 100 * attempt))
        continue
      }
      await unlink(temporary).catch(() => {})
      if (!['EPERM', 'EBUSY', 'EACCES', 'EXDEV'].includes(code)) throw error
      return writeFile(target, content)
    }
  }
}

/** Where the drawings are copied before this app first writes over them. */
const backups = join(app.getPath('userData'), 'backups')
/** How many of those copies are kept, the newest. */
const BACKUPS_KEPT = 30
/** The drawings already copied since the app started. */
const backedUp = new Set<string>()

/**
 * Copies a drawing as it was before the app first writes over it, once each time the app runs:
 * what was saved before can be found again in the backups folder, whatever the app later does to it.
 */
async function backUp(path: string): Promise<void> {
  if (backedUp.has(path) || !/\.(opencalque|opencad)$/i.test(path) || !existsSync(path)) return
  backedUp.add(path)
  try {
    await mkdir(backups, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    await copyFile(path, join(backups, `${stamp} ${basename(path)}`))
    // Named after the time they were made, they sort oldest first.
    const kept = (await readdir(backups)).filter((name) => /\.(opencalque|opencad)$/i.test(name)).sort()
    for (const old of kept.slice(0, Math.max(0, kept.length - BACKUPS_KEPT))) await unlink(join(backups, old)).catch(() => {})
  } catch {
    // A backup that cannot be made must not stop the drawing from being saved.
  }
}

/**
 * Addresses the assistant may reach through the main process (see 'net:request'). A model server
 * on this computer always; any other only once the user has said yes to it, in a dialog the page
 * cannot fake, so that a page that went wrong could not use the app to reach the network around it.
 */
const allowedFile = join(app.getPath('userData'), 'allowed-hosts.json')
let allowedOrigins: string[] = []
try {
  const stored = JSON.parse(readFileSync(allowedFile, 'utf8'))
  if (Array.isArray(stored)) allowedOrigins = stored.filter((origin) => typeof origin === 'string')
} catch {
  // None allowed yet.
}

/** The streamed requests in progress, by the window's number for each, to stop one it no longer waits for. */
const streams = new Map<number, AbortController>()

async function mayReach(url: URL, win: BrowserWindow | null): Promise<boolean> {
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return true
  if (allowedOrigins.includes(url.origin)) return true
  const options = {
    type: 'question' as const,
    message: labels.connect.replace('{origin}', url.origin),
    detail: labels.connectDetail,
    buttons: [labels.allow, labels.deny],
    defaultId: 1,
    cancelId: 1,
  }
  const { response } = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
  if (response !== 0) return false
  allowedOrigins = [...allowedOrigins, url.origin]
  writeFile(allowedFile, JSON.stringify(allowedOrigins)).catch(() => {})
  return true
}

/** The kinds of picture the CLI is given, how many at most with one message, and how large each, in characters of base64. */
const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const MAX_CLI_PICTURES = 8
const MAX_PICTURE_LENGTH = 10 * 1024 * 1024

/** The pictures of a message, as the window sends them: only those of a known kind, in base64, within the limits. */
function cliPictures(pictures: unknown): { mime: string; data: string }[] {
  if (!Array.isArray(pictures)) return []
  return pictures
    .filter((p): p is { mime: string; data: string } => typeof p?.mime === 'string' && PICTURE_TYPES.includes(p.mime) && typeof p.data === 'string' && p.data.length <= MAX_PICTURE_LENGTH && /^[A-Za-z0-9+/]+=*$/.test(p.data))
    .slice(0, MAX_CLI_PICTURES)
}

/**
 * Sends one prompt to the Claude Code CLI and resolves with its reply. The CLI runs in an empty
 * folder of its own in restricted mode, without MCP servers or skills: it is used here as a model,
 * not as an agent, so it gets nothing to act on. Every argument is fixed or validated, and the
 * prompt goes through stdin, so nothing the user typed reaches a command line. The folder is the
 * same every time, because the CLI keeps its conversations by folder: `--resume` finds one only there.
 *
 * Its reply comes as a stream of events, one per line (`stream-json`): `onDelta` is given what the
 * model thinks (the summaries the CLI shows when `showThinkingSummaries` is on, in a settings file of
 * that folder) and writes, as it comes; the reply itself, its conversation and the tokens it took are
 * read from the `result` event that ends the stream. A message with pictures goes as the CLI's JSON
 * messages (one user message with the text and each picture) instead of plain text.
 */
async function runClaude(input: { prompt: string; session?: string; model?: string; pictures?: unknown }, onDelta?: (delta: { thinking?: string; text?: string }) => void): Promise<{ text: string; session: string; usage?: unknown }> {
  const pictures = cliPictures(input.pictures)
  const withPictures = pictures.length > 0
  const cwd = join(app.getPath('userData'), 'assistant')
  await mkdir(cwd, { recursive: true })
  // A path relative to the folder, so that no path of this computer goes on the command line the shell reads.
  await writeFile(join(cwd, 'settings.json'), JSON.stringify({ showThinkingSummaries: true }))
  const args = ['-p', ...(withPictures ? ['--input-format', 'stream-json'] : []), '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--settings', 'settings.json', '--restricted', '--strict-mcp-config', '--disable-slash-commands']
  if (input.session && /^[\w-]+$/.test(input.session)) args.push('--resume', input.session)
  if (input.model && /^[\w.[\]-]+$/.test(input.model)) args.push('--model', input.model)
  return new Promise((done, fail) => {
    // On Windows the CLI is a .cmd or .exe found through the shell's PATH lookup.
    const child = spawn('claude', args, { cwd, shell: process.platform === 'win32', windowsHide: true })
    claudes.add(child)
    let pending = ''
    let result: { is_error?: boolean; result?: unknown; session_id?: unknown; usage?: unknown } | null = null
    let stderr = ''
    const line = (text: string) => {
      if (!text.trim()) return
      let event: { type?: string; event?: { type?: string; delta?: { type?: string; thinking?: string; text?: string } } }
      try {
        event = JSON.parse(text)
      } catch {
        return
      }
      if (event.type === 'result') result = event as typeof result
      const delta = event.type === 'stream_event' && event.event?.type === 'content_block_delta' ? event.event.delta : undefined
      if (delta?.type === 'thinking_delta' && delta.thinking) onDelta?.({ thinking: delta.thinking })
      if (delta?.type === 'text_delta' && delta.text) onDelta?.({ text: delta.text })
    }
    child.stdout.on('data', (chunk) => {
      pending += chunk
      const lines = pending.split('\n')
      pending = lines.pop() ?? ''
      lines.forEach(line)
    })
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('error', () => fail(new Error('The "claude" program was not found. Install Claude Code and sign in first.')))
    child.on('close', (code) => {
      claudes.delete(child)
      line(pending)
      const reply = result as { is_error?: boolean; result?: unknown; session_id?: unknown; usage?: unknown } | null
      if (reply) {
        if (reply.is_error) return fail(new Error(String(reply.result ?? 'The CLI reported an error.')))
        return done({ text: String(reply.result ?? ''), session: String(reply.session_id ?? ''), usage: reply.usage })
      }
      const missing = code !== 0 && /not recognized|not found|ENOENT/i.test(stderr)
      fail(new Error(missing ? 'The "claude" program was not found. Install Claude Code and sign in first.' : stderr.trim().slice(0, 300) || `The CLI stopped with code ${code}.`))
    })
    if (withPictures) {
      const content = [{ type: 'text', text: input.prompt }, ...pictures.map((picture) => ({ type: 'image', source: { type: 'base64', media_type: picture.mime, data: picture.data } }))]
      child.stdin.end(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`)
    } else child.stdin.end(input.prompt)
  })
}

// The drawings opened or saved lately, newest first. Kept here, not in the window, so that the
// window can only ask to reopen a file the user already chose once.
const recentFile = join(app.getPath('userData'), 'recent.json')
let recent: string[] = []
try {
  const stored = JSON.parse(readFileSync(recentFile, 'utf8'))
  if (Array.isArray(stored)) recent = stored.filter((path) => typeof path === 'string')
} catch {
  // No list yet.
}

function remember(path: string): void {
  recent = [path, ...recent.filter((other) => other !== path)].slice(0, 8)
  writeFile(recentFile, JSON.stringify(recent)).catch(() => {})
}

// The keys of the assistant's services, encrypted by the system (`safeStorage`), each by the
// service it is for, so that they are not kept in plain text with the window's preferences.
const secretsFile = join(app.getPath('userData'), 'secrets.json')
const SECRET_NAMES = ['anthropic', 'compatible']
let secrets: Record<string, string> = {}
try {
  const stored = JSON.parse(readFileSync(secretsFile, 'utf8'))
  if (stored && typeof stored === 'object') secrets = Object.fromEntries(Object.entries(stored).filter(([name, value]) => SECRET_NAMES.includes(name) && typeof value === 'string')) as Record<string, string>
} catch {
  // None kept yet.
}

/** Whether keys can be kept encrypted: on Linux without a keyring, Electron would only obscure them, so they stay where they were. */
const canEncrypt = () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')

function secret(name: string): string | null {
  if (!SECRET_NAMES.includes(name) || !secrets[name] || !canEncrypt()) return null
  try {
    return safeStorage.decryptString(Buffer.from(secrets[name], 'base64'))
  } catch {
    return null
  }
}

async function keepSecret(name: string, value: string): Promise<void> {
  if (!SECRET_NAMES.includes(name) || typeof value !== 'string' || !canEncrypt()) return
  if (value) secrets[name] = safeStorage.encryptString(value).toString('base64')
  else delete secrets[name]
  await writeFile(secretsFile, JSON.stringify(secrets))
}

async function read(path: string) {
  granted.add(path)
  remember(path)
  return { name: basename(path), content: await readFile(path, 'utf8'), token: path }
}

/**
 * Drawings macOS asks the app to open (a double-click in the Finder, a drop on the Dock icon),
 * which come as events rather than as arguments. The window may read only these, and each once.
 */
const requested = new Set<string>()
/** Those that came before the window was ready to hear of them. */
const waiting: string[] = []
let listening: Electron.WebContents | null = null

/** The drawing among the arguments the app was started with, if any. */
const drawingIn = (args: string[]) => args.find((arg) => /\.(opencalque|opencad)$/i.test(arg))

/** Hands a drawing the system asked for to the window, or keeps it until the window listens. */
function askToOpen(path: string): void {
  requested.add(path)
  if (listening && !listening.isDestroyed()) listening.send('file:openRequest', path)
  else waiting.push(path)
}

app.on('open-file', (event, path) => {
  event.preventDefault()
  askToOpen(path)
})

// One app at a time, for one profile (#132): a drawing double-clicked while it runs (Windows, Linux)
// opens in a tab of its window rather than in a second app, which could not share the first one's
// preferences. The window comes to the front, as the person asked for it. Not the server for agents,
// which runs beside the app with a profile of its own, nor a development build (`pnpm dev`), which
// shares the installed app's profile and would otherwise hand its work to it and stop.
if (!servingAgents && app.isPackaged && !app.requestSingleInstanceLock()) app.exit(0)
app.on('second-instance', (_, argv, workingDirectory) => {
  const file = drawingIn(argv.slice(1))
  if (file) askToOpen(resolve(workingDirectory, file))
  const win = BrowserWindow.getAllWindows()[0]
  if (!win || inBackground) return
  if (win.isMinimized()) win.restore()
  win.focus()
})

/**
 * How the system's buttons sit over the menu bar on Windows. The strip behind them is see-through,
 * so it is whatever the app shows there: the menu bar, or the veil of an open window. The height
 * is that of `.menubar` in the web app.
 *
 * The highlight under the minimise and maximise buttons is not set here: Windows draws it dark or
 * light according to `nativeTheme`, so that must always say what the app is showing (see
 * 'app:theme'), or a light bar gets a white highlight that cannot be seen.
 */
const titleBarButtons = (dark: boolean) => ({ color: '#00000000', symbolColor: dark ? '#e6e6e6' : '#1e1e1e', height: 36 })

/** Longest an agent waits for the editor, in ms. */
const BRIDGE_TIMEOUT = 120_000
let bridge: Bridge | null = null
/** The window that answers, which a reload replaces. */
let bridgeWindow: WebContents | null = null
let nextBridgeCall = 0
const bridgeCalls = new Map<number, (result: unknown) => void>()
/** Turning it on and off are done in turn, so that quick clicks cannot leave two doors open. */
let bridgeChange: Promise<void> = Promise.resolve()

/** Hands a call from an agent to the window and waits for its answer. */
function callEditor(name: string, input: unknown): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (!bridgeWindow || bridgeWindow.isDestroyed()) return reject(new Error('The window of the app is closed.'))
    const id = nextBridgeCall++
    const timer = setTimeout(() => {
      bridgeCalls.delete(id)
      reject(new Error('The app did not answer in time.'))
    }, BRIDGE_TIMEOUT)
    bridgeCalls.set(id, (result) => {
      clearTimeout(timer)
      resolve(result)
    })
    bridgeWindow.send('bridge:call', id, name, input)
  })
}

function setBridge(on: boolean, sender: WebContents): Promise<void> {
  bridgeWindow = sender
  bridgeChange = bridgeChange
    .then(async () => {
      if (on && !bridge) bridge = await startBridge(callEditor)
      if (!on && bridge) {
        bridge.stop()
        bridge = null
      }
    })
    .catch((error) => console.error('The door for agents could not be changed:', error))
  return bridgeChange
}

function createWindow(): void {
  // On Windows and macOS the window has no title bar of its own: the app's menu bar is the top of
  // the window, with the system's buttons drawn over its end. Linux keeps its usual frame.
  const merged = process.platform === 'win32' || process.platform === 'darwin'
  // The system's light or dark until the page says which theme it shows ('app:theme'); the
  // loading screen in index.html takes the same colours.
  const dark = nativeTheme.shouldUseDarkColors
  const win = new BrowserWindow({
    titleBarStyle: merged ? 'hidden' : 'default',
    titleBarOverlay: merged ? titleBarButtons(dark) : false,
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'OpenCalque',
    backgroundColor: dark ? '#1e1e1e' : '#ffffff',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true },
    ...(inBackground ? { show: false, x: -10000, y: -10000, skipTaskbar: true } : {}),
  })
  if (inBackground) win.showInactive()
  // A link never opens a window of the app: a web address goes to the user's browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url)
    return { action: 'deny' }
  })
  // Nor does the window ever leave the app for another page, by a link or a file dropped where the page does not take it.
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) event.preventDefault()
  })
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools()
    // While developing, Ctrl+R (Cmd+R) and F5 reload the window, as a browser does: the app has no menu that would.
    if (!app.isPackaged && input.type === 'keyDown' && (input.key === 'F5' || ((input.control || input.meta) && !input.shift && !input.alt && input.key.toLowerCase() === 'r'))) {
      event.preventDefault()
      win.webContents.reload()
    }
  })
  win.on('close', (event) => {
    if (!dirty || !askOnClose || leaving.has(win.webContents)) return
    event.preventDefault()
    askBeforeClosing(win)
  })

  // `electron-vite dev` serves the web app with hot reload; a build loads it from disk.
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))

  // Smoke test hook: OPENCALQUE_SCREENSHOT=<file.png> saves a picture of the window, then quits.
  const screenshot = process.env.OPENCALQUE_SCREENSHOT
  if (screenshot) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        await writeFile(screenshot, (await win.webContents.capturePage()).toPNG())
        dirty = false
        app.quit()
      }, 2000)
    })
  }
}

app.whenReady().then(() => {
  if (servingAgents) {
    app.dock?.hide()
    // Not app.quit(), which would wait for the read of stdin in progress.
    return void import('./mcp').then(({ serveAgents }) => serveAgents(app.getVersion(), () => app.exit(0)))
  }
  // On macOS the menus are in the system's menu bar, which the window fills ('menu:set'); elsewhere
  // they are in the window, and the system's menu is taken away.
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate(FIRST_MENUS) : null)

  // A report of a bug or an idea may take a picture or a recording of part of the app
  // (feedback/capture.ts, through getDisplayMedia). What is given is only the window's own page,
  // without asking: never the screen or another window, which nothing in the app needs.
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    const page = request.frame?.top
    const ours = page && BrowserWindow.getAllWindows().some(({ webContents: { mainFrame } }) => mainFrame.processId === page.processId && mainFrame.routingId === page.routingId)
    callback(ours && !request.audioRequested ? { video: page } : null)
  })

  ipcMain.handle('file:open', async (event, extensions: string[]) => {
    const win = BrowserWindow.fromWebContents(event.sender)!
    const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'OpenCalque', extensions }] })
    return result.canceled ? null : read(result.filePaths[0])
  })

  ipcMain.handle('file:openBytes', async (event, extensions: string[]) => {
    const win = BrowserWindow.fromWebContents(event.sender)!
    const result = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Plans and pictures', extensions }] })
    if (result.canceled) return null
    return { name: basename(result.filePaths[0]), bytes: new Uint8Array(await readFile(result.filePaths[0])) }
  })

  ipcMain.handle('file:save', async (event, content: string | Uint8Array, suggestedName: string, token?: string) => {
    let path = token
    if (!path || !granted.has(path)) {
      const win = BrowserWindow.fromWebContents(event.sender)!
      // A filter of the file's type: the dialog shows it ("OpenCalque (*.opencalque)"), and on Windows
      // and macOS adds the extension to a name typed without one. GTK's (Linux) does neither that nor,
      // unless told, ask before replacing a file.
      const extension = extname(suggestedName).slice(1).toLowerCase()
      const filters = extension ? [{ name: /^(opencalque|opencad)$/.test(extension) ? 'OpenCalque' : extension.toUpperCase(), extensions: [extension] }] : []
      let defaultPath = suggestedName
      for (let asked = 0; ; asked++) {
        const result = await dialog.showSaveDialog(win, { defaultPath, filters, properties: ['showOverwriteConfirmation'] })
        if (result.canceled || !result.filePath) return null
        path = withExtension(result.filePath, extension)
        // The name with its extension added is a file there already, which the dialog did not ask
        // about: asked again at that name, which it then asks about. Twice at most.
        if (path === result.filePath || !existsSync(path) || asked >= 1) break
        defaultPath = path
      }
      granted.add(path)
    }
    await backUp(path)
    await writeSafely(path, content)
    // Exports (PDF, SVG, DXF) are saved this way too; only drawings are worth reopening.
    if (/\.(opencalque|opencad)$/i.test(path)) remember(path)
    return { name: basename(path), token: path }
  })

  ipcMain.handle('file:recent', () => recent.filter((path) => existsSync(path)).map((path) => ({ name: basename(path), path })))

  ipcMain.handle('file:openRecent', (_, path: string) => (recent.includes(path) && existsSync(path) ? read(path) : null))

  ipcMain.handle('file:initial', () => {
    const asked = waiting.shift()
    if (asked) return read(asked)
    const file = drawingIn(process.argv.slice(1))
    return file ? read(resolve(file)) : null
  })

  // The window is ready to be told of drawings to open; those that came before it was are told now.
  ipcMain.on('file:listen', (event) => {
    listening = event.sender
    for (const path of waiting.splice(0)) event.sender.send('file:openRequest', path)
  })

  ipcMain.handle('file:openRequested', (_, path: string) => {
    if (!requested.delete(path) || !existsSync(path)) return null
    return read(path)
  })

  ipcMain.on('file:showBackups', async () => {
    await mkdir(backups, { recursive: true }).catch(() => {})
    shell.openPath(backups)
  })

  // Logs for development: what moved objects lined up with (snap), what the Assistant does in the
  // background (assistant, `ai/trace.ts`; `pnpm trace` sums it up). Started over past their size,
  // the Assistant's kept once as .old.log; never in the installed app.
  const logSizes: Record<string, number> = { snap: 1_000_000, assistant: 5_000_000 }
  ipcMain.on('log:write', async (_, name: unknown, text: unknown) => {
    if (app.isPackaged || typeof name !== 'string' || !Object.hasOwn(logSizes, name) || typeof text !== 'string') return
    const file = join(app.getPath('logs'), `${name}.log`)
    await mkdir(dirname(file), { recursive: true })
    const size = await stat(file).then((info) => info.size, () => 0)
    if (size <= logSizes[name]) await appendFile(file, text)
    else if (name === 'assistant') await rename(file, join(app.getPath('logs'), `${name}.old.log`)).then(() => writeFile(file, text), () => writeFile(file, text))
    else await writeFile(file, text)
  })
  ipcMain.on('doc:dirty', (_, value: boolean) => {
    dirty = value
  })
  ipcMain.on('app:closeListen', (event) => askable.add(event.sender))
  ipcMain.on('app:closeAsked', (event) => {
    const question = asked.get(event.sender)
    if (question) question.heard = true
  })
  ipcMain.on('app:closeAnswer', (event, close: unknown) => {
    if (!asked.has(event.sender)) return
    asked.delete(event.sender)
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win) closeAnswered(win, close === true)
  })

  // The web app chooses light or dark; the system's buttons over the menu bar and its dialogs follow.
  // When the app follows the system, so does the window, which keeps the page told of its changes.
  ipcMain.on('app:theme', (event, dark: boolean, followsSystem?: boolean) => {
    nativeTheme.themeSource = followsSystem ? 'system' : dark ? 'dark' : 'light'
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win && process.platform === 'win32') win.setTitleBarOverlay(titleBarButtons(dark))
    win?.setBackgroundColor(dark ? '#1e1e1e' : '#ffffff')
  })

  // The menus of the system's menu bar on macOS (menu.ts): a line chosen goes back to the window that set them.
  ipcMain.on('menu:set', (event, bar: unknown) => {
    if (process.platform !== 'darwin') return
    const window = event.sender
    Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate(bar, (id, byKey) => window.isDestroyed() || window.send('menu:command', id, byKey))))
  })
  ipcMain.on('menu:edit', (event, action: unknown) => {
    if (FIELD_EDITS.includes(action as (typeof FIELD_EDITS)[number])) event.sender[action as (typeof FIELD_EDITS)[number]]()
  })

  ipcMain.on('app:labels', (_, given: Partial<typeof labels>) => {
    for (const key of Object.keys(labels) as (keyof typeof labels)[]) if (typeof given[key] === 'string') labels[key] = given[key]
  })

  // The proxy of the app's network, from Preferences › AI (`proxy.ts`): everything the app reaches
  // goes through it, the assistant and the check for a new version alike. An address that is not
  // understood leaves the network as it was and says so to the window.
  ipcMain.handle('app:proxy', async (_event, address: string) => {
    try {
      await session.defaultSession.setProxy(proxyConfig(address))
      await session.defaultSession.closeAllConnections()
      return { ok: true }
    } catch {
      return { ok: false }
    }
  })

  // Lets the assistant reach a model server on this computer without that server having to
  // accept requests from the app's page.
  ipcMain.handle('net:request', async (event, url: string, init: { method: string; headers: Record<string, string>; body: string }, stream?: number) => {
    if (!/^https?:\/\//i.test(url)) throw new Error('Only http and https addresses can be requested.')
    if (!(await mayReach(new URL(url), BrowserWindow.fromWebContents(event.sender)))) throw new Error(`Connecting to ${new URL(url).origin} was not allowed.`)
    const abort = new AbortController()
    if (typeof stream === 'number') streams.set(stream, abort)
    try {
      // A request without a body (GET) must not be given one, even an empty one.
      const response = await net.fetch(url, { ...(init.body ? init : { method: init.method, headers: init.headers }), signal: abort.signal })
      if (typeof stream !== 'number' || !response.ok || !response.body) return { status: response.status, body: await response.text() }
      // Handed to the window as it comes, so that a model's reply shows as it is written.
      let body = ''
      const decoder = new TextDecoder()
      for await (const piece of response.body) {
        const text = decoder.decode(piece, { stream: true })
        body += text
        if (text && !event.sender.isDestroyed()) event.sender.send('net:chunk', stream, text)
      }
      const rest = decoder.decode()
      if (rest && !event.sender.isDestroyed()) event.sender.send('net:chunk', stream, rest)
      return { status: response.status, body: body + rest }
    } finally {
      if (typeof stream === 'number') streams.delete(stream)
    }
  })
  ipcMain.on('net:cancel', (_, stream: number) => streams.get(stream)?.abort())

  ipcMain.handle('secret:available', () => canEncrypt())
  ipcMain.handle('secret:get', (_, name: string) => secret(name))
  ipcMain.handle('secret:set', (_, name: string, value: string) => keepSecret(name, value))

  // What the model thinks and writes goes back to the window as it comes, told apart by the number the window gave the call.
  ipcMain.handle('claude:run', (event, input: { prompt: string; session?: string; model?: string; pictures?: unknown }, id?: unknown) =>
    runClaude(input, typeof id === 'number' ? (delta) => !event.sender.isDestroyed() && event.sender.send('claude:delta', id, delta) : undefined),
  )
  ipcMain.on('claude:cancel', () => claudes.forEach(stopClaude))

  // Agents on this computer, while the person lets them (bridge.ts): what they ask runs in the window.
  ipcMain.on('bridge:set', (event, on: boolean) => void setBridge(on, event.sender))
  ipcMain.handle('bridge:command', () => agentCommand({ exe: process.execPath, packaged: app.isPackaged, appPath: app.getAppPath(), env: process.env, platform: process.platform, version: app.getVersion() }))
  ipcMain.on('bridge:result', (_, id: number, result: unknown) => {
    bridgeCalls.get(id)?.(result)
    bridgeCalls.delete(id)
  })

  // A newer version of the app: looked for when the window asks (updates.ts).
  ipcMain.on('update:listen', (event) => listen(event.sender))
  ipcMain.on('update:check', () => checkForUpdate())
  ipcMain.on('update:install', () => installUpdate())

  createWindow()
})

// The door for agents closes with the app, and the file that says where it was goes with it.
app.on('will-quit', () => bridge?.stop())

// Unless the windows closed to install an update, which then quits the app itself.
app.on('window-all-closed', () => installOnClose() || app.quit())
