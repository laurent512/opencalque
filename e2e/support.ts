import { expect, test, type Locator, type Page } from '@playwright/test'

/*
 * What the browser tests share: a fresh profile with chosen settings, a stand-in save dialog, the
 * canvas and the Structure list, and the check that no test leaves a script error behind.
 */

/**
 * The arrangement of the panels the tests start from, saved as the app saves one, for a window of
 * 1400 × 900: "LPCKMD/S | * | RA" as `e2e/docking.e2e.ts` writes it (Layers, Pages, Components,
 * Colours, Materials and Dimension styles in a rail on the left, Structure under them; Properties
 * and the Assistant in a rail on the right), the default until 2.24. Fixed here so that what a test
 * checks does not hang on the default arrangement, which the owner may change; that one has a test
 * of its own (`firstArrangement`).
 */
const leaf = (id: string, views: string[], rail: boolean, extra: Record<string, unknown> = {}) => ({ type: 'leaf', data: { views, activeView: views[0], id, ...(rail ? { headerPosition: 'left' } : {}), ...extra } })
const TITLES: Record<string, string> = { layers: 'Layers', pages: 'Pages', components: 'Components', colors: 'Colours', materials: 'Materials', dimensionStyles: 'Dimension styles', objects: 'Structure', canvas: '', properties: 'Properties', assistant: 'Assistant' }
export const ARRANGED = {
  grid: {
    root: {
      type: 'branch',
      data: [
        { type: 'branch', data: [{ ...leaf('2', ['layers', 'pages', 'components', 'colors', 'materials', 'dimensionStyles'], true), size: 432 }, { ...leaf('3', ['objects'], false), size: 432 }], size: 300 },
        { ...leaf('1', ['canvas'], false, { hideHeader: true }), size: 810 },
        { ...leaf('4', ['properties', 'assistant'], true), size: 290 },
      ],
      size: 864,
    },
    width: 1400,
    height: 864,
    orientation: 'HORIZONTAL',
  },
  panels: Object.fromEntries(Object.entries(TITLES).map(([id, title]) => [id, { id, contentComponent: id, tabComponent: 'props.defaultTabComponent', title }])),
  activeGroup: '4',
}
/** Every panel of the app, known to the arrangement saved: none is added to it on opening. */
const PANEL_IDS = ['pages', 'layers', 'components', 'objects', 'colors', 'materials', 'dimensionStyles', 'properties', 'assistant', 'problems']

/**
 * Settings stored before the app starts, as Preferences would store them, and the panels arranged
 * as `ARRANGED`; with `firstArrangement`, none saved, as a new profile has them.
 */
export async function startWith(page: Page, prefs: Record<string, unknown> = {}, { firstArrangement = false } = {}) {
  await page.addInitScript(
    ({ stored, layout, known }) => {
      if (!sessionStorage.getItem('started')) {
        localStorage.setItem('opencalque.prefs', JSON.stringify({ showWelcome: false, unit: 'mm', language: 'en', ...stored }))
        if (layout) {
          localStorage.setItem('opencalque.layout', layout)
          localStorage.setItem('opencalque.layout.panels', JSON.stringify(known))
        }
        sessionStorage.setItem('started', '1')
      }
    },
    { stored: prefs, layout: firstArrangement ? null : JSON.stringify(ARRANGED), known: PANEL_IDS },
  )
}

/**
 * Opens the editor, and waits for its loading screen to let clicks through: until then, a click
 * made by position lands on it rather than on the canvas.
 */
export async function openEditor(page: Page) {
  await page.goto('/')
  await expect(page.locator('#splash:not(.leaving)')).toHaveCount(0)
}

/**
 * Stands in for the browser's save dialog (File System Access API), which a test cannot answer:
 * every save is recorded in `window.saves` instead of written to disk.
 */
export async function recordSaves(page: Page) {
  await page.addInitScript(() => {
    const saves: string[] = []
    ;(window as any).saves = saves
    ;(window as any).showSaveFilePicker = async ({ suggestedName }: { suggestedName: string }) => ({
      name: suggestedName,
      createWritable: async () => {
        let content = ''
        return { write: async (data: unknown) => void (content = typeof data === 'string' ? data : '(bytes)'), close: async () => void saves.push(content) }
      },
    })
  })
}

export const canvas = (page: Page) => page.locator('.stage canvas.canvas')

/** Chooses `label` in one of the app's dropdowns (`Select`, found with `.select`): opens its list and clicks it there. */
export async function pickIn(page: Page, select: Locator, label: string) {
  await select.click()
  await page.getByRole('listbox').getByRole('option', { name: label, exact: true }).click()
}
export const objectRows = (page: Page) => page.locator('[data-panel="objects"] .row')
/** A section of the object library, in the list on its left, by its name. */
export const librarySection = (page: Page, name: string) => page.locator('.warehouse-section', { has: page.locator('.warehouse-section-name', { hasText: new RegExp(`^${name}$`) }) })

/** Draws a wall from one point of the canvas to another, in CSS pixels from its top-left corner. */
export async function drawWall(page: Page, from: [number, number], to: [number, number]) {
  const box = (await canvas(page).boundingBox())!
  await page.keyboard.press('w')
  await page.mouse.click(box.x + from[0], box.y + from[1])
  await page.mouse.click(box.x + to[0], box.y + to[1])
  await page.keyboard.press('Escape')
  await page.keyboard.press('v')
}

/** Chooses a file for the next file dialog the page opens. */
export async function choose(page: Page, open: () => Promise<void>, name: string, content: string) {
  const chooser = page.waitForEvent('filechooser')
  await open()
  await (await chooser).setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(content) })
}

/**
 * Where a point of the drawing is on the page, for a drawing brought into view as it opened: read
 * from the status bar, which says where the pointer is in millimetres, at two places.
 */
export async function drawingOnScreen(page: Page): Promise<(x: number, y: number) => [number, number]> {
  const box = (await canvas(page).boundingBox())!
  const reading = async (x: number, y: number) => {
    await page.mouse.move(box.x + x, box.y + y)
    const text = (await page.locator('.status span').textContent())!.replaceAll(String.fromCharCode(0x2212), '-').replace(/[^\d.,-]/g, '')
    const [wx, wy] = text.split(',').map(Number)
    return { x: wx, y: wy }
  }
  const p = await reading(100, 100)
  const q = await reading(700, 500)
  const zoom = 600 / (q.x - p.x)
  return (x, y) => [box.x + 100 + (x - p.x) * zoom, box.y + 100 + (y - p.y) * zoom]
}

export const drawing = (nodes: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    format: 'opencalque',
    version: 1,
    id: 'doc_test',
    name: 'Test',
    unit: 'mm',
    layers: { layer_1: { id: 'layer_1', name: 'Layer 1', order: 'a0' } },
    nodes: { page_1: { id: 'page_1', type: 'page', name: 'Page 1', parent: null, order: 'a0' }, ...nodes },
    ...extra,
  })


/** Fails any test of the file that leaves a script error or a Content-Security-Policy violation behind. */
export function failOnErrors() {
  test.beforeEach(async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
    ;(page as any).errors = errors
  })

  test.afterEach(async ({ page }) => {
    // No script error and no Content-Security-Policy violation, whatever the test did.
    expect((page as any).errors).toEqual([])
  })
}
