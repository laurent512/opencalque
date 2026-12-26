import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, Download, RotateCw, TriangleAlert } from 'lucide-react'
import { allCommands, execute, executeById, formatKey, keysOf, useCommands, type Command } from './commands'
import { msg, t, tn } from './i18n'
import { autosaves } from './autosave'
import { usePrefs } from './prefs'
import { apply, isDirty, useStore } from './store'
import { EditableText } from './ui'
import { useUpdate } from './updates'
import { Logo } from './Welcome'
import { useWindows } from './windows'
import { SNAP_COMMANDS, SnapList } from './SnapMenu'
import { ADDED_BY_COMMANDS, AddedByList } from './AddedByMenu'
import { platform } from './platform'
import { showPanel } from './dock'
import { useProblems } from './problems'

/**
 * A menu inside a menu: its title, and what lists what it holds (its lines switch things on and
 * off, and leave it open); `commands` are those lines, for the system's menu bar (`nativeMenu.ts`).
 */
export interface Submenu {
  title: string
  list: () => React.ReactNode
  commands: (string | null)[]
}

/**
 * What each menu holds: command ids, null for a separator, "@Category" for every command of a
 * category (used for the lists that depend on the drawing and on extensions), or a submenu.
 */
export const MENUS: [string, (string | null | Submenu)[]][] = [
  [msg('File'), ['file.new', 'file.open', 'file.save', 'file.saveAs', 'file.autosave', 'file.backups', 'file.closeTab', null, 'file.import', 'file.export', null, 'file.drawingSettings', 'file.check', 'tool.calibrate']],
  [msg('Edit'), ['edit.undo', 'edit.redo', null, 'edit.cut', 'edit.copy', 'edit.paste', 'edit.duplicate', 'edit.sendToPage', 'edit.delete', null, 'edit.selectAll', 'edit.selectSimilar', 'edit.selectSameType', 'edit.selectSameLayer', 'edit.selectSameMaterial', { title: msg('Select what was added by'), list: AddedByList, commands: ADDED_BY_COMMANDS }, 'edit.deselect']],
  // What is done to the selection as an object, as against editing in general: arranging, transforming, modifying.
  // Not the stacking order, in the toolbar's Arrange list (and the right-click menu, and [ ]), nor
  // turning and mirroring, which are in the toolbar beside the Rotate tool (and on their keys),
  // nor leaving a group or a component (Esc, the breadcrumb), nor making a material (the command
  // list): the owner's choice, to keep the menu to what is reached for there.
  [
    msg('Object'),
    ['edit.group', 'edit.ungroup', 'mosaic.make', 'mosaic.arrange', null, 'shape.close', 'shape.open', 'shape.curve', 'shape.straighten', 'shape.join', 'shape.explode', null, 'wall.split', 'wall.extend', 'wall.trim', 'wall.dimension', 'wall.roof', 'opening.number', null, 'tool.connect', null, 'modifier.crop', 'modifier.array', null, 'component.create', 'component.vectorize'],
  ],
  [msg('View'), ['view.zoomToFit', 'view.zoomIn', 'view.zoomOut', null, 'view.toggleGrid', 'view.toggleClearances', 'view.toggleToolbar', 'view.assistantWork', 'view.expertNotes', { title: msg('Snapping'), list: SnapList, commands: SNAP_COMMANDS }, null, '@Panels', null, 'view.toggleTheme', 'view.resetLayout', 'view.devNote']],
  // There is no Insert or Tools menu: the toolbar holds the tools and the object library, and pages
  // and layers are added from their panels. Every command stays in the command list (Ctrl+K). The
  // Connect tool, used now and then, is in the Object menu and the right-click menu of a switch or
  // a light rather than in the toolbar.
  [msg('Preferences'), ['prefs.open', null, 'palette.open', null, 'help.welcome', 'help.feedback', 'app.checkUpdate']],
]

/** A newer version of the desktop app, once there is something to do about it: restart into it, or fetch it from its page. */
function UpdateNote() {
  const update = useUpdate()
  if (update.status === 'ready') {
    return (
      <button className="menubar-item menubar-update" title={t('Version {version} is ready. It will be installed when OpenCalque closes.', { version: update.version })} onClick={() => executeById('app.installUpdate')}>
        <RotateCw size={13} />
        {t('Restart to update')}
      </button>
    )
  }
  if (update.status === 'available') {
    return (
      <button className="menubar-item menubar-update" title={t('Download the new version')} onClick={() => executeById('app.downloadUpdate')}>
        <Download size={13} />
        {t('Version {version} is out', { version: update.version })}
      </button>
    )
  }
  return null
}

/**
 * Heights that look typed in the wrong unit (`checkScale`), said at the end of the menu bar whatever
 * is open, as a note to open when one wants, never a window or a toast (the owner's choice): the
 * Problems panel, where each is shown. Only those: what a plan half drawn has (a room not closed
 * yet) waits for File › Check the drawing.
 */
function ProblemsNote() {
  const problems = useProblems(false)
  if (!problems || problems.length === 0) return null
  return (
    <button className="menubar-item menubar-problems" title={t('Show what looks wrong in the drawing')} onClick={() => showPanel('problems')}>
      <TriangleAlert size={13} />
      {tn(problems.length, 'A height looks wrong', '{n} heights look wrong')}
    </button>
  )
}

export type Item = Command | Submenu | null

export function items(entries: (string | null | Submenu)[], commands: Command[]): Item[] {
  const out: Item[] = []
  for (const entry of entries) {
    if (entry === null) out.push(null)
    else if (typeof entry === 'object') out.push(entry)
    else if (entry.startsWith('@')) out.push(...commands.filter((c) => c.category === entry.slice(1) && !entries.includes(c.id)))
    else out.push(commands.find((c) => c.id === entry) ?? null)
  }
  // Drop separators left dangling when a dynamic list turned out empty.
  return out.filter((item, i) => item !== null || (i > 0 && out[i - 1] !== null && i < out.length - 1))
}

export function MenuBar() {
  const [open, setOpen] = useState<string | null>(null)
  const bar = useRef<HTMLElement>(null)
  const overrides = useCommands((s) => s.overrides)
  const name = useStore((s) => s.doc.name)
  const dirty = useStore(isDirty)
  const file = useStore((s) => s.file)
  // Read so the note beside the name follows the setting.
  usePrefs((p) => p.autosave)
  const commands = open ? allCommands() : []

  // An open menu closes on Escape or on a press anywhere outside the menus. Nothing covers the bar
  // while a menu is open, so moving along it reaches the other titles.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.menu')) setOpen(null)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      // Esc, or a shortcut, which does its work: the menu has had its turn either way.
      if (e.key !== 'Tab' && !e.key.startsWith('Arrow')) setOpen(null)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <header className="menubar" ref={bar}>
      <strong className="menubar-brand">
        <Logo size={16} />
        OpenCalque
      </strong>
      {/* On macOS the menus are in the system's menu bar, About in the app's menu there (`nativeMenu.ts`). */}
      {!platform.nativeMenu && MENUS.map(([title, entries]) => (
        <div key={title} className="menu">
          <button
            className={`menubar-item${open === title ? ' open' : ''}`}
            aria-haspopup="menu"
            aria-expanded={open === title}
            onClick={() => setOpen(open === title ? null : title)}
            // Once one menu is open, pointing at another title switches to it, as native menus do.
            onPointerEnter={() => open && open !== title && setOpen(title)}
          >
            {t(title)}
          </button>
          {open === title && (
            <div className="menu-list" role="menu">
              {items(entries, commands).map((item, i) =>
                item === null ? (
                  <hr key={i} />
                ) : 'list' in item ? (
                  // Opened by pointing at it or reaching it with Tab; what is ticked in it leaves it open, to tick more.
                  <div key={item.title} className="menu-sub">
                    <button role="menuitem" aria-haspopup="menu">
                      <span className="menu-check" />
                      <span className="menu-title">{t(item.title)}</span>
                      <ChevronRight size={12} />
                    </button>
                    <div className="menu-list menu-sublist" role="menu">
                      <item.list />
                    </div>
                  </div>
                ) : (
                  <button
                    key={item.id}
                    role="menuitem"
                    disabled={item.when ? !item.when() : false}
                    onClick={() => {
                      setOpen(null)
                      execute(item)
                    }}
                  >
                    <span className="menu-check">{item.checked?.() && <Check size={12} />}</span>
                    <span className="menu-title">{t(item.title)}</span>
                    <kbd>{keysOf(item, overrides).slice(0, 1).map(formatKey)}</kbd>
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      ))}
      {/* Not a menu: the one thing behind it is the window that says what this is and what is new. */}
      {!platform.nativeMenu && (
        <button className="menubar-item" onClick={() => useWindows.setState({ aboutOpen: true })}>
          {t('About')}
        </button>
      )}
      <div className="menubar-name">
        <EditableText value={name} onChange={(next) => apply([{ op: 'set_document', name: next }])} />
        {dirty && <span className="faint" title={autosaves(file) ? t('Saving…') : t('Unsaved changes')}>●</span>}
        {!dirty && autosaves(file) && <span className="faint menubar-saved">{t('Saved')}</span>}
      </div>
      <ProblemsNote />
      <UpdateNote />
    </header>
  )
}
