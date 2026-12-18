import { describe, expect, it, vi } from 'vitest'
import type { NativeMenuItem } from './platform'

// The editor's modules read the window as they load; these tests run without one.
const stored = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value), removeItem: (key: string) => void stored.delete(key) })
vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {}, matchMedia: () => ({ matches: false, addEventListener: () => {} }) })
const { MENUS } = await import('./MenuBar')
const { accelerator, nativeMenuBar } = await import('./nativeMenu')

/*
 * On macOS the menus are in the system's menu bar: they hold what the window's menus hold,
 * Preferences and About in the app's menu as on every Mac, and show the keys held with Cmd.
 */

const ids = (items: NativeMenuItem[]): string[] => items.flatMap((item) => (item.submenu ? ids(item.submenu) : item.id ? [item.id] : []))

describe('the menus of the system’s menu bar', () => {
  it('give a key held with Cmd, and only such a key, as Electron writes it', () => {
    expect(accelerator('Mod+Shift+S')).toBe('CmdOrCtrl+Shift+S')
    expect(accelerator('Mod+Alt+K')).toBe('CmdOrCtrl+Alt+K')
    expect(accelerator('Mod+=')).toBe('CmdOrCtrl+=')
    expect(accelerator('Mod+,')).toBe('CmdOrCtrl+,')
    expect(accelerator('Mod+Shift++')).toBe('CmdOrCtrl+Shift+Plus')
    // Typed in a text field, such a key must stay the field's.
    expect(accelerator('-')).toBeUndefined()
    expect(accelerator('Shift++')).toBeUndefined()
    expect(accelerator('Delete')).toBeUndefined()
  })

  it('hold every command of the window’s menus, Preferences and About in the app’s menu', () => {
    const bar = nativeMenuBar()
    const shown = [...ids(bar.app), ...bar.menus.flatMap((menu) => ids(menu.items))]
    const inWindow = MENUS.flatMap(([, entries]) => entries.filter((entry): entry is string => typeof entry === 'string' && !entry.startsWith('@')))
    // Those the web app has; the desktop app's own (backups, updates) come with its platform.
    for (const id of inWindow.filter((id) => !['file.backups', 'app.checkUpdate'].includes(id))) expect(shown).toContain(id)
    expect(ids(bar.app)).toEqual(expect.arrayContaining(['help.about', 'prefs.open']))
    expect(bar.app.at(-1)?.role).toBe('quit')
    expect(bar.menus.map((menu) => menu.label)).toEqual(['File', 'Edit', 'Object', 'View', 'Window', 'Help'])
    expect(bar.menus.find((menu) => menu.label === 'Help')?.kind).toBe('help')
  })

  it('show a command’s key, whether it applies now, and whether it is on', () => {
    const lines = nativeMenuBar().menus.flatMap((menu) => menu.items)
    const all = (items: NativeMenuItem[]): NativeMenuItem[] => items.flatMap((item) => [item, ...all(item.submenu ?? [])])
    const find = (id: string) => all(lines).find((item) => item.id === id)
    expect(find('file.save')).toMatchObject({ label: 'Save', accelerator: 'CmdOrCtrl+S', enabled: true })
    // Nothing selected: nothing to copy.
    expect(find('edit.copy')).toMatchObject({ accelerator: 'CmdOrCtrl+C', enabled: false })
    expect(typeof find('view.toggleGrid')?.checked).toBe('boolean')
    // The snapping list, its lines ticked or not.
    expect(typeof find('view.toggleSnapGrid')?.checked).toBe('boolean')
  })

  it('copy the text selected on the page, a reply of the assistant, though nothing is selected in the drawing (#110)', () => {
    let selected = ''
    vi.stubGlobal('HTMLElement', class {})
    vi.stubGlobal('HTMLInputElement', class {})
    vi.stubGlobal('HTMLTextAreaElement', class {})
    vi.stubGlobal('document', {
      activeElement: null,
      getSelection: () => ({ isCollapsed: selected === '', rangeCount: 1, toString: () => selected, getRangeAt: () => ({ commonAncestorContainer: { contains: () => true } }) }),
    })
    try {
      const copy = () => nativeMenuBar().menus.flatMap((menu) => menu.items).find((item) => item.id === 'edit.copy')
      expect(copy()).toMatchObject({ enabled: false })
      selected = 'A reply to keep'
      expect(copy()).toMatchObject({ enabled: true })
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
