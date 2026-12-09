import type { MenuItemConstructorOptions } from 'electron'

/*
 * The menus of the system's menu bar on macOS. The window says what they hold (`nativeMenu.ts` in
 * the web app), in the user's language and as the drawing stands; this turns that into Electron's
 * template, keeping only what is well formed, and sends each line chosen back to the window.
 */

/** The system's own lines the window may ask for. */
const ROLES = ['services', 'hide', 'hideOthers', 'unhide', 'quit', 'minimize', 'zoom', 'front'] as const
/** Text edits the window may have done in its focused field. */
export const FIELD_EDITS = ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'] as const

/** How many menus, how many lines in one, and how deep they nest, at most. */
const MAX_MENUS = 20
const MAX_ITEMS = 200
const MAX_DEPTH = 3

const text = (value: unknown, max = 200) => (typeof value === 'string' && value.length <= max ? value : undefined)
/** A shortcut as Electron writes them: keys joined by +, each a word or one character. */
const accelerator = (value: unknown) => {
  const key = text(value, 60)
  return key && /^(?:[\w]+\+)*(?:[\w]+|[^\s+]|Plus)$/.test(key) ? key : undefined
}

/** Calls `run` with a line's id and whether its shortcut chose it. */
type Run = (id: string, byKey: boolean) => void

function items(given: unknown, run: Run, depth: number): MenuItemConstructorOptions[] {
  if (!Array.isArray(given) || depth > MAX_DEPTH) return []
  return given.slice(0, MAX_ITEMS).flatMap((item): MenuItemConstructorOptions[] => {
    if (!item || typeof item !== 'object') return []
    const label = text(item.label)
    if (item.separator === true) return [{ type: 'separator' }]
    if (ROLES.includes(item.role)) return [{ role: item.role, ...(label ? { label } : {}), ...(item.role === 'services' ? { submenu: [] } : {}) }]
    if (!label) return []
    if (Array.isArray(item.submenu)) return [{ label, submenu: items(item.submenu, run, depth + 1) }]
    const id = text(item.id)
    if (!id) return []
    const key = accelerator(item.accelerator)
    return [
      {
        label,
        ...(key ? { accelerator: key } : {}),
        enabled: item.enabled !== false,
        ...(typeof item.checked === 'boolean' ? { type: 'checkbox' as const, checked: item.checked } : {}),
        click: (_, __, event) => run(id, event.triggeredByAccelerator === true),
      },
    ]
  })
}

/** The menu bar the window asked for, as Electron's template: the app's menu first, then the others. */
export function menuTemplate(bar: unknown, run: Run): MenuItemConstructorOptions[] {
  const given = bar && typeof bar === 'object' ? (bar as { app?: unknown; menus?: unknown }) : {}
  const menus = Array.isArray(given.menus) ? given.menus.slice(0, MAX_MENUS) : []
  return [
    // macOS names this one after the app, whatever its label.
    { label: 'OpenCalque', submenu: items(given.app, run, 1) },
    ...menus.flatMap((menu): MenuItemConstructorOptions[] => {
      const label = text(menu?.label)
      if (!label) return []
      const role = menu.kind === 'window' ? 'window' : menu.kind === 'help' ? 'help' : undefined
      return [{ label, ...(role ? { role } : {}), submenu: items(menu.items, run, 1) }]
    }),
  ]
}

/**
 * Until the window says what its menus hold: the app's menu, so that it can be quit, and the
 * system's Edit and Window menus.
 */
export const FIRST_MENUS: MenuItemConstructorOptions[] = [{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]
