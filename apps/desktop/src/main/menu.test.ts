import { expect, test } from 'vitest'
import { menuTemplate } from './menu'

test('the menus the window asks for become the menu bar, each line chosen going back to it', () => {
  const chosen: [string, boolean][] = []
  const template = menuTemplate(
    {
      app: [{ id: 'help.about', label: 'About OpenCalque' }, { separator: true }, { role: 'quit', label: 'Quit OpenCalque' }],
      menus: [
        { label: 'File', items: [{ id: 'file.save', label: 'Save', accelerator: 'CmdOrCtrl+S' }] },
        { label: 'View', items: [{ id: 'view.toggleGrid', label: 'Grid', checked: true }, { label: 'Snapping', submenu: [{ id: 'view.toggleOrtho', label: 'Ortho', enabled: false }] }] },
        { label: 'Help', kind: 'help', items: [] },
      ],
    },
    (id, byKey) => chosen.push([id, byKey]),
  )
  expect(template.map((menu) => menu.label)).toEqual(['OpenCalque', 'File', 'View', 'Help'])
  const app = template[0].submenu as Electron.MenuItemConstructorOptions[]
  expect(app.map((item) => item.role ?? item.type ?? item.label)).toEqual(['About OpenCalque', 'separator', 'quit'])
  const [save] = template[1].submenu as Electron.MenuItemConstructorOptions[]
  expect(save).toMatchObject({ label: 'Save', accelerator: 'CmdOrCtrl+S', enabled: true })
  save.click?.({} as never, undefined, { triggeredByAccelerator: true } as never)
  const [grid, snapping] = template[2].submenu as Electron.MenuItemConstructorOptions[]
  expect(grid).toMatchObject({ type: 'checkbox', checked: true })
  grid.click?.({} as never, undefined, {} as never)
  expect((snapping.submenu as Electron.MenuItemConstructorOptions[])[0]).toMatchObject({ label: 'Ortho', enabled: false })
  expect(template[3].role).toBe('help')
  expect(chosen).toEqual([
    ['file.save', true],
    ['view.toggleGrid', false],
  ])
})

test('what is not well formed is left out: the window cannot run anything of the system’s it was not given', () => {
  const template = menuTemplate(
    {
      app: [{ role: 'toggleDevTools', label: 'Tools' }, { role: 'hide' }, { label: 'No command' }, 42, null],
      menus: [{ label: 'Edit', items: [{ id: 'edit.copy', label: 'Copy', accelerator: 'Cmd+C; rm' }] }, { items: [] }, ...Array(50).fill({ label: 'Many', items: [] })],
    },
    () => {},
  )
  expect(template[0].submenu).toEqual([{ role: 'hide' }])
  expect((template[1].submenu as Electron.MenuItemConstructorOptions[])[0].accelerator).toBeUndefined()
  // Twenty menus read at most, one of which had no name: the app's menu and nineteen others.
  expect(template).toHaveLength(20)
  expect(menuTemplate('nonsense', () => {})).toEqual([{ label: 'OpenCalque', submenu: [] }])
})
