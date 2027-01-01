import { applyOps, componentsOf, createDocument, dxfOps, freeComponentName, importComponents, NewerFormatError, newId, numbersOps, ownTitleBlockOf, ownTitleBlockSize, papersInOrder, parseDocument, pdfDraft, pdfFontCharacters, pdfFromDraft, pdfPictures, quantities, quantitiesCsv, readDocument, replaceTitleBlockOps, serializeDocument, rootOf, settingsOf, sheetSVG, svgBox, svgScale, toDXF, toSVG, type Document, type Op, type PdfPicture, type QuantityLabels } from '@opencalque/core'
import { abortable } from '../abortable'
import { showPanel } from '../dock'
import { registry } from '../extensions'
import { language, t, tn } from '../i18n'
import { pdfFonts } from '../pdfFonts'
import { qualityOf, smallerPictures, type PdfQuality } from '../pdfQuality'
import { platform, type OpenedFile } from '../platform'
import { usePrefs } from '../prefs'
import { recoverable } from '../recovery'
import { hideSplash } from '../splash'
import { apply, cancel, forFile, isDirty, restate, select, useStore } from '../store'
import { dropParkedTab, dropShownTab, openInTab, switchTab, useTabs } from '../tabs'
import { labelOf } from '../ui'
import { readNumbers } from '../units'
import { crc32, fileNames, zip } from '../zip'
import { ask, toast, useWindows, type Question } from '../windows'
import { baseName, guarded } from './common'
import { zoomToFit } from './view'
import { keepViewPictures } from '../perspective/keep'

/* Drawings and files: new, open, save, the welcome window's ways in, exports, and what is imported from files. */

const get = useStore.getState

/** What a drawing file may be called: the current extension, the one from before the project was renamed, and plain JSON. */
export const DRAWING_EXTENSIONS = ['opencalque', 'opencad', 'json']

// The question being asked, so that asking again while it is open (the window's cross clicked twice) waits for the same answer.
let asking: { question: Question; answer: Promise<boolean> } | null = null

/**
 * Whether the drawing shown may be left (its tab closed, or the app): at once when nothing is
 * unsaved, else once the user has said so in the app's own window (`ask`): Save, which saves it
 * first and goes on only once it is saved, Don't save, or Cancel.
 */
export function confirmDiscard(): Promise<boolean> {
  if (!isDirty()) return Promise.resolve(true)
  if (asking && useWindows.getState().question === asking.question) return asking.answer
  let done: (go: boolean) => void = () => {}
  const answer = new Promise<boolean>((resolve) => (done = resolve))
  const { doc, file } = get()
  const question: Question = {
    title: t('Save the changes?'),
    message: t('The changes to “{name}” are not saved. They are lost unless you save them.', { name: file?.name ?? doc.name }),
    action: t('Save'),
    tone: 'accent',
    run: () => void saveDocument().then(() => done(!isDirty())),
    other: { action: t("Don't save"), run: () => done(true) },
    cancel: () => done(false),
  }
  asking = { question, answer }
  ask(question)
  return answer
}

/** An empty drawing whose first page and layer are named in the current language. */
export function blankDocument(): Document {
  return applyOps(createDocument(t('Untitled')), [
    { op: 'update_node', id: 'page_1', patch: { name: t('Page {n}', { n: 1 }) } },
    { op: 'update_layer', id: 'layer_1', patch: { name: t('Layer {n}', { n: 1 }) } },
  ])
}

/**
 * Makes the open drawing write its numbers as the user now reads them, after the unit, the decimal
 * mark or the language changed: its rooms in ft² once lengths are in feet, in m² once in metres
 * (`readNumbers`). It is how one person reads, as lengths in the panels are, so it is no edit to
 * undo (`restate`); the drawing is saved so, for what reads it outside the editor.
 */
export function followNumbers(): void {
  const numbers = readNumbers()
  restate((doc) => numbersOps(doc, numbers))
}

/**
 * Whether every drawing open may be left, to close the app: each tab with unsaved changes is shown
 * in turn and asked about (`confirmDiscard`), the one shown first; Cancel on any keeps them all.
 */
export async function confirmLeaving(): Promise<boolean> {
  const { active, order } = useTabs.getState()
  for (const id of [active, ...order.filter((other) => other !== active)]) {
    const kept = useTabs.getState().parked[id]
    if (kept ? !isDirty(kept) : !isDirty()) continue
    switchTab(id)
    if (!(await confirmDiscard())) return false
  }
  return true
}

/** Closes a tab (the one shown unless another is given), asking first about what is unsaved in its drawing. */
export const closeTab = (id = useTabs.getState().active) =>
  guarded(async () => {
    const kept = useTabs.getState().parked[id]
    if (kept && !isDirty(kept)) return dropParkedTab(id)
    if (kept) switchTab(id)
    if (await confirmDiscard()) dropShownTab(blankDocument)
  })

/**
 * A new drawing, in a tab of its own even beside an empty one (+, File › New drawing); `own` false,
 * from the welcome window, it takes the place of an untouched one (`openInTab`).
 */
export const newDocument = (own = true) => guarded(() => openInTab(blankDocument(), null, own))

/**
 * Reads the text of a drawing file. A drawing from a newer version of the app is refused in the
 * user's language. One that needed putting right to open (see `repairDocument`) opens: what was
 * done goes to the console, and `then`, called once the drawing is shown, says so.
 */
export function readDrawing(name: string, text: string): { doc: Document; then: () => void } {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error(t('{file} is not an OpenCalque drawing: it does not hold JSON text.', { file: name }))
  }
  try {
    const { doc, repairs } = readDocument(json)
    if (repairs.length > 0) console.warn(`Put right on opening ${name}:\n${repairs.join('\n')}`)
    // Said once the drawing is in place: loading one clears what was being said.
    const then = () => {
      if (repairs.length > 0) toast(tn(repairs.length, 'One problem in {file} was put right so that it could be opened. Save it to keep the repair.', '{n} problems in {file} were put right so that it could be opened. Save it to keep the repairs.', { file: name }))
    }
    return { doc, then }
  } catch (error) {
    if (error instanceof NewerFormatError) throw new Error(t('{file} was saved by a newer version of OpenCalque. Update OpenCalque to open it.', { file: name }))
    throw new Error(t('{file} could not be opened: {reason}', { file: name, reason: (error as Error).message }))
  }
}

/**
 * Opens a drawing file that was chosen or handed over, in a tab of its own; one open already is
 * shown rather than opened twice, which would make two drawings saved to one file.
 */
function openFile(file: OpenedFile): void {
  const open = openWith(file.token)
  if (open) {
    switchTab(open)
    useWindows.setState({ welcomeOpen: false })
    return
  }
  const { doc, then } = readDrawing(file.name, file.content)
  openInTab(doc, file)
  useWindows.setState({ welcomeOpen: false })
  then()
}

/** The tab whose drawing is saved to `token` (a path on desktop), if any. */
function openWith(token: unknown): string | null {
  const { active, order, parked } = useTabs.getState()
  // A file handle of the browser is a new object each time it is chosen: only paths are compared.
  if (typeof token !== 'string') return null
  return order.find((id) => (id === active ? useStore.getState().file : parked[id]?.file)?.token === token) ?? null
}

export const openDocument = () =>
  guarded(async () => {
    const file = await platform.open(DRAWING_EXTENSIONS)
    if (file) openFile(file)
  })

/** Opens a drawing the system asked the running app to open (a double-click in the Finder or the Explorer while it runs). */
export const openRequested = (file: OpenedFile) => guarded(() => openFile(file))

let started = false

/** How long the loading screen may wait for `startUp` before the editor is shown anyway, in milliseconds. */
const SPLASH_LIMIT = 8000

/**
 * What happens once when the app starts: the file it was launched with is opened, or, without
 * one, the welcome window offers where to begin. The loading screen covers the editor until then.
 */
export const startUp = () =>
  guarded(async () => {
    // The interface is rebuilt when the language changes; the app starts only once.
    if (started) return
    started = true
    // Browser storage that never answers must not keep the editor hidden.
    setTimeout(hideSplash, SPLASH_LIMIT)
    try {
      // Unsaved work from a window that stopped without closing is offered back in the welcome window.
      // A dev server given a note of what to try (`devNote.ts`) serves an editor being tried: no welcome window in the way.
      const tried = import.meta.env.DEV ? import('../devNote').then((note) => note.noteGiven()) : false
      const [kept, file, trying] = await Promise.all([recoverable(), platform.initial(), tried])
      if (file) openFile(file)
      if (!trying && (kept.length > 0 || (!file && usePrefs.getState().showWelcome))) useWindows.setState({ welcomeOpen: true })
      // Asked only now, so that a drawing the app was started for counts as the one it was launched with.
      platform.onOpenFile?.((file) => openRequested(file))
      // The desktop app asks here, in the app's own window, before closing with unsaved changes.
      platform.onCloseRequest?.(confirmLeaving)
    } finally {
      hideSplash()
    }
  })

/**
 * The drawings that come with the app, to explore (`pnpm example` makes them): each fetched only
 * when asked for, so that none weighs on every start.
 */
const EXAMPLES = {
  apartment: () => import('../../../../examples/apartment.opencalque?raw'),
  house: () => import('../../../../examples/house.opencalque?raw'),
  office: () => import('../../../../examples/office.opencalque?raw'),
}
export type Example = keyof typeof EXAMPLES

/** Opens a drawing that comes with the app, as a new one with no file: the furnished flat unless another is asked for. */
export const openExample = (which: Example = 'apartment') =>
  guarded(async () => {
    const example = await EXAMPLES[which]()
    openInTab(parseDocument(JSON.parse(example.default)), null)
    useWindows.setState({ welcomeOpen: false })
  })

/** Reopens a drawing from the list the desktop app keeps. */
export const openRecent = (path: string) =>
  guarded(async () => {
    const file = await platform.openRecent?.(path)
    if (!file) return toast(t('This file is no longer there'))
    openFile(file)
  })

export const saveDocument = (saveAs = false) =>
  guarded(async () => {
    cancel()
    await keepViewPictures()
    const { doc, file } = get()
    const token = saveAs ? undefined : (file?.token ?? undefined)
    const stored = await platform.save(serializeDocument(forFile(doc)), file?.name ?? `${baseName()}.opencalque`, token)
    if (!stored) return
    useStore.setState({ saved: doc, file: stored })
    // Saved under a new name (the first time, or with Save as), the drawing takes that name, which
    // the title bar and the names of exports give, and is written again with it. A download (a
    // browser that cannot write files) cannot be written again, and keeps the name it had.
    const named = drawingName(stored.name)
    if (stored.name === file?.name || !stored.token || !named || named === doc.name.trim()) return
    apply([{ op: 'set_document', name: named }])
    const renamed = get().doc
    if (await platform.save(serializeDocument(forFile(renamed)), stored.name, stored.token)) useStore.setState({ saved: renamed })
  })

/** The name of a drawing saved as `fileName`: the file's name without its extension. */
export const drawingName = (fileName: string) => {
  const dot = fileName.lastIndexOf('.')
  const extension = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : ''
  return (DRAWING_EXTENSIONS.includes(extension) ? fileName.slice(0, dot) : fileName).trim()
}

/** What a PDF export is doing, told to the export window as it goes. */
export type PdfExportStage = 'fonts' | 'pictures' | 'rendering' | 'saving'

/** A PDF made and not yet saved: its bytes, and what the export window tells of its size. */
export interface MadePdf {
  bytes: Uint8Array
  /** The pictures on its sheets, and how large each prints. */
  pictures: PdfPicture[]
  /** The lighter copies embedded in place of pictures, by the data URL of each. */
  copies: Map<string, string>
  /** The bytes each picture took in the file, by its data URL: its copy's, or its own. */
  measured: Map<string, number>
}

/**
 * A PDF of these papers (every paper of the drawing, without any given) at a quality of its
 * pictures, made but not saved. The export window draws its sheets itself, a few at a time
 * (`useSheetsDrawn`).
 */
export async function makePdf(ids: string[] | undefined, quality: PdfQuality, onProgress?: (stage: PdfExportStage) => Promise<void>, signal?: AbortSignal): Promise<MadePdf> {
  signal?.throwIfAborted()
  await keepViewPictures()
  const { doc } = get()
  const { exportMarks: marks, pdfColours: colours } = usePrefs.getState()
  const grey = colours !== 'colour'
  // Letters the standard PDF fonts lack (Chinese, Greek, Polish…) need a font, loaded the first time.
  await onProgress?.('fonts')
  signal?.throwIfAborted()
  const fonts = await abortable(pdfFonts(pdfFontCharacters(doc, registry, ids), language()), signal)
  const pictures = pdfPictures(doc, registry, ids, { marks })
  let copies = new Map<string, string>()
  if (pictures.length > 0 && (quality !== 'best' || grey)) {
    await onProgress?.('pictures')
    signal?.throwIfAborted()
    copies = await abortable(smallerPictures(pictures, quality, grey), signal)
  }
  await onProgress?.('rendering')
  signal?.throwIfAborted()
  const draft = pdfDraft(doc, registry, ids, { fonts, marks, colours })
  const measured = new Map<string, number>()
  // Each sheet is a bookmark, by its name as the editor shows it.
  const outline = draft.pages.map((page) => labelOf(doc, doc.nodes[page.paper]))
  const bytes = pdfFromDraft(draft, { pictures: copies, measured, outline })
  return { bytes, pictures, copies, measured }
}

/** Saves a PDF made of `count` sheets, and says so. Whether it was saved. */
export async function savePdf(bytes: Uint8Array, count: number): Promise<boolean> {
  const stored = await platform.save(bytes, `${baseName()}.pdf`)
  if (stored) toast(tn(count, 'Exported {n} sheet as PDF, to scale', 'Exported {n} sheets as PDF, to scale'))
  return stored !== null
}

/** Saves sheets as a PDF each, named after the drawing and the sheet, together in a .zip, and says so. Whether they were saved. */
export async function savePdfSheets(sheets: { title: string; bytes: Uint8Array }[]): Promise<boolean> {
  const stored = await saveSheetFiles(sheets, 'pdf')
  if (stored) toast(tn(sheets.length, 'Exported {n} sheet as a PDF of its own, to scale', 'Exported {n} sheets as a PDF each, to scale, in a .zip'))
  return stored
}

/** Saves a file for each sheet, named after the drawing and the sheet: one alone as it is, several together in a .zip. Whether they were saved. */
async function saveSheetFiles(sheets: { title: string; bytes: Uint8Array }[], extension: string): Promise<boolean> {
  const names = fileNames(sheets.map((sheet) => `${baseName()} - ${sheet.title}.${extension}`))
  const stored = sheets.length === 1 ? await platform.save(sheets[0].bytes, names[0]) : await platform.save(zip(sheets.map((sheet, i) => ({ name: names[i], bytes: sheet.bytes }))), `${baseName()}.zip`)
  return stored !== null
}

/** The resolutions, in dots per inch of paper, a sheet can be exported as a picture at. */
export const SHEET_DPI = [150, 300]

/**
 * Exports sheets as pictures, each at its true size (`sheetSVG`): an SVG of the size of its paper,
 * or a PNG of it at `dpi`, which says so, for a layout program to place it at that size. One file
 * a sheet; several in a .zip.
 */
export const exportSheets = (format: 'svg' | 'png', ids: string[], dpi: number) =>
  guarded(async () => {
    await keepViewPictures()
    const { doc } = get()
    const marks = usePrefs.getState().exportMarks
    const sheets: { title: string; bytes: Uint8Array }[] = []
    for (const id of ids) {
      const paper = doc.nodes[id]
      if (paper?.type !== 'paper') continue
      const svg = sheetSVG(doc, id, registry, { marks })
      if (format === 'svg') {
        sheets.push({ title: labelOf(doc, paper), bytes: new TextEncoder().encode(svg) })
        continue
      }
      // The pixels its longer side needs at that resolution; fewer past what a canvas can hold, and the file says how many an inch it has.
      const inches = Math.max(paper.width, paper.height) / (paper.scale ?? 100) / 25.4
      const canvas = await svgToCanvas(svg, Math.round(inches * dpi))
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (!blob) throw new Error(t('The picture is too large to be made: choose a smaller size.'))
      sheets.push({ title: labelOf(doc, paper), bytes: pngDensity(new Uint8Array(await blob.arrayBuffer()), Math.max(canvas.width, canvas.height) / inches) })
    }
    await saveSheetFiles(sheets, format)
  })

/** A PNG that says how many pixels it has an inch (its `pHYs` chunk, put after its header): a layout program places it at its size on paper. */
export function pngDensity(png: Uint8Array, dpi: number): Uint8Array {
  const perMetre = Math.round(dpi / 0.0254)
  const chunk = new Uint8Array(21)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, 9)
  chunk.set([0x70, 0x48, 0x59, 0x73], 4)
  view.setUint32(8, perMetre)
  view.setUint32(12, perMetre)
  chunk[16] = 1
  view.setUint32(17, crc32(chunk.subarray(4, 17)))
  // The signature (8 bytes), then the header chunk (25): the density goes right after.
  const at = 8 + 25
  const out = new Uint8Array(png.length + chunk.length)
  out.set(png.subarray(0, at))
  out.set(chunk, at)
  out.set(png.subarray(at), at + chunk.length)
  return out
}

/**
 * Exports papers as a PDF at their real size and scale: the selected ones, or every paper of the
 * drawing, one page each, its pictures at the quality last chosen.
 * `only` gives the papers to take, in order; without it, the selected ones, or every paper.
 */
export const exportPdf = async (only?: string[], onProgress?: (stage: PdfExportStage) => Promise<void>, signal?: AbortSignal): Promise<boolean> => {
  let exported = false
  await guarded(async () => {
    try {
      signal?.throwIfAborted()
      const { doc, selection } = get()
      // In the order their sheets are printed (`papersInOrder`), as the export window lists them.
      const papers = papersInOrder(doc)
      if (papers.length === 0) return toast(t('Add a paper first (F): it sets the size and the scale of the printed sheet.'))
      const chosen = only ?? papers.filter((paper) => selection.includes(paper.id)).map((paper) => paper.id)
      const ids = chosen.length > 0 ? chosen : undefined
      const { bytes } = await makePdf(ids, qualityOf(usePrefs.getState().pdfQuality), onProgress, signal)
      await onProgress?.('saving')
      signal?.throwIfAborted()
      const stored = await platform.save(bytes, `${baseName()}.pdf`)
      signal?.throwIfAborted()
      exported = stored !== null
      if (stored) toast(tn(chosen.length || papers.length, 'Exported {n} sheet as PDF, to scale', 'Exported {n} sheets as PDF, to scale'))
    } catch (error) {
      if (!signal?.aborted) throw error
    }
  })
  return exported
}

/**
 * Exports one page (or, without one given, what is being edited) for other CAD programs; given
 * `only`, those objects of it alone; given `layers`, those layers of it, hidden or not. Furniture
 * and components are blocks, named in the user's language.
 */
export const exportDxf = (container?: string, only?: string[], layers?: string[]) =>
  guarded(async () => {
    const { doc, scope } = get()
    await platform.save(toDXF(doc, container ?? scope, registry, { marks: usePrefs.getState().exportMarks, only, layers, translate: (text) => t(text) }), `${baseName()}.dxf`)
  })

/**
 * Exports what a page holds as a table for a spreadsheet: rooms and their areas, walls with their
 * lengths and faces, doors and windows by kind, floors and walls by material, the objects placed. It is written as
 * spreadsheets expect it: with a decimal comma (the drawing's), cells are separated by semicolons.
 */
export const exportQuantities = (pageId?: string) =>
  guarded(async () => {
    const { doc, page } = get()
    // In the units and with the decimal mark of the drawing, which are the user's (`followNumbers`), as its rooms and tables are.
    const { system, decimal } = settingsOf(doc)
    const comma = decimal === ','
    const [length, area, volume, thickness] = system === 'imperial' ? ['ft', 'ft²', 'ft³', 'in'] : ['m', 'm²', 'm³', 'mm']
    const labels: QuantityLabels = {
      rooms: t('Rooms'),
      walls: t('Walls'),
      openings: t('Doors and windows'),
      floors: t('Floors'),
      materials: t('Walls by material'),
      objects: t('Objects'),
      material: t('Material'),
      none: '—',
      name: t('Name'),
      kind: t('Kind'),
      count: t('Count'),
      total: t('Total'),
      area: t('Area ({unit})', { unit: area }),
      perimeter: t('Perimeter ({unit})', { unit: length }),
      length: t('Length ({unit})', { unit: length }),
      thickness: t('Thickness ({unit})', { unit: thickness }),
      height: t('Height ({unit})', { unit: length }),
      width: t('Width ({unit})', { unit: length }),
      footprint: t('Footprint ({unit})', { unit: area }),
      gross: t('Face area, gross ({unit})', { unit: area }),
      cut: t('Openings ({unit})', { unit: area }),
      net: t('Face area, net ({unit})', { unit: area }),
      volume: t('Volume ({unit})', { unit: volume }),
    }
    const csv = quantitiesCsv(quantities(doc, pageId ?? page, registry), { separator: comma ? ';' : ',', decimal: comma ? ',' : '.', labels, name: (label) => t(label), system })
    await platform.save(csv, `${baseName()}.csv`)
  })

/** Exports one page (or, without one given, what is being edited) as a picture. */
export const exportSvg = (container?: string, only?: string[]) =>
  guarded(async () => {
    await keepViewPictures()
    const { doc, scope } = get()
    // At the scale of the page's sheets, so that a layout program opens it at a size on paper.
    const of = container ?? scope
    const page = rootOf(doc, of)?.id ?? of
    await platform.save(toSVG(doc, of, registry, { marks: usePrefs.getState().exportMarks, only, scale: svgScale(doc, page) }), `${baseName()}.svg`)
  })

/** The sizes, in pixels along its longer side, a page can be exported as a picture at; browsers draw no canvas much larger. */
export const PNG_SIZES = [2000, 4000, 8000]

/**
 * An SVG of a drawing drawn by the browser on a canvas `pixels` long on its longer side, at most
 * 8000. Given its size in pixels, it is drawn at it rather than stretched from a small one.
 */
export async function svgToCanvas(svg: string, pixels: number): Promise<HTMLCanvasElement> {
  const box = svgBox(svg)
  const [width, height] = [box.maxX - box.minX, box.maxY - box.minY]
  const scale = Math.min(pixels, 8000) / Math.max(width, height)
  const [w, h] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))]
  // Drawn at that size in pixels, rather than at the size on paper a sheet states.
  const sized = svg.replace(/(<svg[^>]*?) width="[^"]*mm" height="[^"]*mm"/, '$1').replace('<svg ', `<svg width="${w}" height="${h}" `)
  const url = URL.createObjectURL(new Blob([sized], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d')!.drawImage(image, 0, 0, w, h)
    return canvas
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Exports one page (or, without one given, what is being edited), or given `only` those objects of
 * it alone, as a PNG picture `pixels` wide on its longer side, at most 8000: the SVG export, drawn by the browser on a white canvas, so that
 * the two look alike.
 */
export const exportPng = (container: string | undefined, pixels: number, only?: string[]) =>
  guarded(async () => {
    await keepViewPictures()
    const { doc, scope } = get()
    const canvas = await svgToCanvas(toSVG(doc, container ?? scope, registry, { marks: usePrefs.getState().exportMarks, only }), pixels)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error(t('The picture is too large to be made: choose a smaller size.'))
    await platform.save(new Uint8Array(await blob.arrayBuffer()), `${baseName()}.png`)
  })

/** Adds the geometry of a DXF file to what is being edited, selects it and brings it into view. */
export function placeDxf(name: string, content: string): void {
  const { doc, scope } = get()
  const { ops, added, skipped } = dxfOps(doc, scope, content)
  if (added === 0) return toast(t('{file} holds nothing that can be imported: no lines, circles, arcs or text.', { file: name }))
  const before = new Set(Object.keys(doc.nodes))
  if (!apply(ops)) return
  select(Object.keys(get().doc.nodes).filter((id) => !before.has(id)))
  zoomToFit()
  const left = skipped > 0 ? ' ' + tn(skipped, '{n} other was left out (a kind of object that is not read).', '{n} others were left out (kinds of object that are not read).') : ''
  toast(tn(added, 'Imported {n} object from {file}.', 'Imported {n} objects from {file}.', { file: name }) + left)
}

export const importDxf = () =>
  guarded(async () => {
    const file = await platform.open(['dxf'])
    if (file) placeDxf(file.name, file.content)
  })

/**
 * Copies the components of another drawing, given as the text of its file, into this one, each a
 * component of its own however many times it was taken before (`libraryOps`), and shows them in
 * the Components panel.
 */
export function importLibraryFrom(name: string, content: string): void {
  const source = parseDocument(JSON.parse(content))
  const ids = componentsOf(source).map((c) => c.id)
  if (ids.length === 0) return toast(t('{file} has no components to import. To work on that drawing, open it instead (File → Open).', { file: name }))
  if (!apply(libraryOps(get().doc, source, ids).ops)) return
  showPanel('components')
  toast(tn(ids.length, 'Imported {n} component from {file}', 'Imported {n} components from {file}', { file: name }))
}

/**
 * The operations that copy components of a library into the drawing, as the library has them, each
 * a component of its own however many times it was taken before (`importComponents`, `fresh`), and
 * the id each is given. Each is named in the user's language as the library shows it (`names`, its
 * translations), with a number when the drawing has one of that name already.
 */
export function libraryOps(doc: Document, library: Document, ids: string[], names: Record<string, string> = {}): { ops: Op[]; imported: Record<string, string> } {
  const result = importComponents(doc, library, ids, { fresh: true })
  const given = new Set<string>()
  const named = Object.values(result.imported).flatMap((id): Op[] => {
    const name = result.doc.nodes[id]?.name ?? ''
    const shown = freeComponentName(doc, names[name] ?? (name || 'Component'), given)
    given.add(shown)
    return shown !== name ? [{ op: 'update_node', id, patch: { name: shown } }] : []
  })
  return { ops: [...result.ops, ...named], imported: result.imported }
}

/**
 * Makes the title block a file holds the drawing's own, in place of the one it had, in one step to
 * undo: that of another drawing (`ownTitleBlockOf`), or what a DXF draws, in millimetres of paper.
 */
export function takeTitleBlock(name: string, content: string): void {
  const { doc } = get()
  const taken = /\.dxf$/i.test(name) ? titleBlockOfDxf(doc, content) : titleBlockOfDrawing(doc, content)
  if (!taken) {
    return toast(/\.dxf$/i.test(name) ? t('{file} holds nothing that can be imported: no lines, circles, arcs or text.', { file: name }) : t('{file} has no title block of its own. Open it and choose one under File › Drawing settings, then take it from there.', { file: name }))
  }
  if (!apply(replaceTitleBlockOps(doc, taken.ops, taken.id))) return
  const size = ownTitleBlockSize(get().doc, registry)
  toast(t('Title block taken from {file}: {width} × {height} mm.', { file: name, width: Math.round(size?.width ?? 0), height: Math.round(size?.height ?? 0) }))
}

function titleBlockOfDrawing(doc: Document, content: string): { ops: Op[]; id: string } | null {
  const source = parseDocument(JSON.parse(content))
  const own = ownTitleBlockOf(source)
  if (!own) return null
  const { ops, imported } = importComponents(doc, source, [own.id], { fresh: true })
  return { ops, id: imported[own.id] }
}

function titleBlockOfDxf(doc: Document, content: string): { ops: Op[]; id: string } | null {
  const id = newId('component')
  const start: Op[] = [{ op: 'add_node', node: { type: 'component', id, name: t('Title block') } }]
  const { ops, added } = dxfOps(applyOps(doc, start), id, content)
  return added > 0 ? { ops: [...start, ...ops], id } : null
}

export const importTitleBlock = () =>
  guarded(async () => {
    const file = await platform.open([...DRAWING_EXTENSIONS, 'dxf'])
    if (file) takeTitleBlock(file.name, file.content)
  })

/** Any OpenCalque document can be used as a library: this copies all of its components in. */
export const importLibrary = () =>
  guarded(async () => {
    const file = await platform.open(DRAWING_EXTENSIONS)
    if (file) importLibraryFrom(file.name, file.content)
  })
