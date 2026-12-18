import { allCommands, executeById, keysOf, useCommands, type Command } from './commands'
import { useDock } from './dock'
import { useExtensions } from './extensions'
import { language, t } from './i18n'
import { items, MENUS } from './MenuBar'
import { platform, type FieldEdit, type NativeMenuBar, type NativeMenuItem } from './platform'
import { usePrefs } from './prefs'
import { useStore } from './store'
import { textSelected } from './textSelection'
import { useUpdate } from './updates'
import { useWindows } from './windows'

/*
 * On macOS the menus are in the system's menu bar, at the top of the screen, as every Mac app's
 * are; the window's own bar then shows only the drawing's name (`MenuBar.tsx`). They hold what the
 * window's menus hold (`MENUS`), but for the one called Preferences: as on every Mac, Preferences and
 * About go in the menu named after the app, with the system's lines (Hide, Quit), and the rest in Help.
 *
 * The keys stay the page's (`handleKeyDown`): macOS hands a key to the page first and to the menus
 * only when the page left it alone. A line reached by its key therefore does nothing of the app's,
 * only, in a text field, the editing the system's Edit menu does there (Cmd+C copies the text), and
 * Copy copies the text selected on the page (a reply of the assistant), which `handleKeyDown` leaves alone.
 */

/** The menus of the window that are not in the system's bar as they are. */
const PREFERENCES = 'Preferences'
const APP: (string | null)[] = ['help.about', null, 'app.checkUpdate', null, 'prefs.open']
const HELP: (string | null)[] = ['palette.open', null, 'help.welcome', 'help.feedback']

/** The commands that, chosen while a text field has the focus, do there what the system does in one. */
const IN_FIELD: Record<string, FieldEdit> = {
  'edit.undo': 'undo',
  'edit.redo': 'redo',
  'edit.cut': 'cut',
  'edit.copy': 'copy',
  'edit.paste': 'paste',
  'edit.selectAll': 'selectAll',
}

/** Keys as Electron names them, where they are not the same. */
const KEY_NAMES: Record<string, string> = { '+': 'Plus', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Escape: 'Esc' }

/**
 * A shortcut ("Mod+Shift+S") as Electron writes it ("CmdOrCtrl+Shift+S"), or undefined for one
 * without Cmd: macOS would give a menu the keys a text field left alone, and a key typed there (-)
 * must stay the field's.
 */
export function accelerator(key: string): string | undefined {
  const match = /^((?:(?:Mod|Alt|Shift)\+)*)(.+)$/.exec(key)
  if (!match) return undefined
  const modifiers = match[1].split('+').filter(Boolean)
  if (!modifiers.includes('Mod')) return undefined
  return [...modifiers.map((m) => (m === 'Mod' ? 'CmdOrCtrl' : m)), KEY_NAMES[match[2]] ?? match[2]].join('+')
}

function line(command: Command, overrides: Record<string, string[]>): NativeMenuItem {
  const key = keysOf(command, overrides).map(accelerator).find(Boolean)
  return {
    id: command.id,
    label: t(command.title),
    ...(key ? { accelerator: key } : {}),
    enabled: (command.when ? command.when() : true) || systemEdit(command.id) !== null,
    ...(command.checked ? { checked: command.checked() } : {}),
  }
}

function lines(entries: Parameters<typeof items>[0], commands: Command[], overrides: Record<string, string[]>): NativeMenuItem[] {
  return items(entries, commands).map((item): NativeMenuItem => {
    if (item === null) return { separator: true }
    if ('list' in item) return { label: t(item.title), submenu: lines(item.commands, commands, overrides) }
    return line(item, overrides)
  })
}

/** What the system's menu bar holds now. */
export function nativeMenuBar(): NativeMenuBar {
  const commands = allCommands()
  const { overrides } = useCommands.getState()
  const app = lines(APP, commands, overrides)
  // The window's About is the app's, with what is new; macOS calls it after the app.
  const about = app.find((item) => item.id === 'help.about')
  if (about) about.label = t('About OpenCalque')
  return {
    app: [
      ...app,
      { separator: true },
      { role: 'services', label: t('Services') },
      { separator: true },
      { role: 'hide', label: t('Hide OpenCalque') },
      { role: 'hideOthers', label: t('Hide others') },
      { role: 'unhide', label: t('Show all') },
      { separator: true },
      { role: 'quit', label: t('Quit OpenCalque') },
    ],
    menus: [
      ...MENUS.filter(([title]) => title !== PREFERENCES).map(([title, entries]) => ({ label: t(title), items: lines(entries, commands, overrides) })),
      {
        // "Window" is already the one in a wall (窓 in Japanese): this one has a key of its own.
        label: language() === 'en' ? 'Window' : t('Window (menu)'),
        kind: 'window' as const,
        items: [{ role: 'minimize', label: t('Minimise') }, { role: 'zoom', label: t('Zoom') }, { separator: true }, { role: 'front', label: t('Bring all to front') }],
      },
      { label: t('Help'), kind: 'help' as const, items: lines(HELP, commands, overrides) },
    ],
  }
}

/** The system's editing a line does now instead of its command: in a text field, or Copy with text selected on the page. */
function systemEdit(id: string): FieldEdit | null {
  const edit = IN_FIELD[id]
  if (!edit || typeof document === 'undefined') return null
  return inTextField() || (edit === 'copy' && textSelected()) ? edit : null
}

/** Whether the focus is in a field that takes text, where the system's editing applies. */
function inTextField(): boolean {
  const field = document.activeElement
  if (field instanceof HTMLTextAreaElement) return true
  if (field instanceof HTMLInputElement) return !['checkbox', 'radio', 'button', 'range', 'color', 'file'].includes(field.type)
  return field instanceof HTMLElement && field.isContentEditable
}

/** How long, in ms, the menus wait after a change before they are set again: a drag changes the drawing at every step. */
const SETTLE = 150

/** Fills the system's menu bar and keeps it as the drawing and the settings change. Returns what stops it. */
export function startNativeMenu(): () => void {
  const menu = platform.nativeMenu
  if (!menu) return () => {}
  menu.onCommand((id, byKey) => {
    const edit = systemEdit(id)
    if (edit) return menu.edit(edit)
    // A key comes to the menus only when the page did not want it: for a field, or for nothing.
    if (!byKey) executeById(id)
  })
  let sent = ''
  let timer: ReturnType<typeof setTimeout> | null = null
  const send = () => {
    timer = null
    const bar = nativeMenuBar()
    const json = JSON.stringify(bar)
    // Setting the menus again closes one that is open: only when something in them changed.
    if (json === sent) return
    sent = json
    menu.set(bar)
  }
  const later = () => {
    timer ??= setTimeout(send, SETTLE)
  }
  send()
  // Whatever can change a line: its title (the language), its key, whether it applies, whether it is ticked, and which there are.
  const stops = [useStore, usePrefs, useCommands, useDock, useWindows, useUpdate, useExtensions].map((store) => (store as { subscribe(listener: () => void): () => void }).subscribe(later))
  // And where the focus is and what text is selected: the lines of the system's editing apply then (`systemEdit`).
  const events = ['selectionchange', 'focusin', 'focusout'] as const
  for (const event of events) document.addEventListener(event, later)
  return () => {
    for (const stop of stops) stop()
    for (const event of events) document.removeEventListener(event, later)
    if (timer) clearTimeout(timer)
  }
}
