import { Modal } from './Modal'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, FileText, Image as Picture, LoaderCircle, PenTool, Ruler, Table2, type LucideIcon } from 'lucide-react'
import { layersOf, levelsOn, movePaperOps, pageOf, pagesOf, papersInOrder, pdfFromDraft, resolveColor, rootOf, svgScale, toSVG, withLayersShown, type PdfColours } from '@opencalque/core'
import { exportDxf, exportPng, exportQuantities, exportSheets, exportSvg, PNG_SIZES, savePdf, savePdfSheets, SHEET_DPI } from './actions'
import { pdfSummary, PROGRESS, QualityStep, SheetPicker, usePdfBuild, useSheetsDrawn, useSheetsSource } from './exportSteps'
import { msg, t, tn } from './i18n'
import { forgetSmallerPictures, qualityOf } from './pdfQuality'
import { setPrefs, usePrefs } from './prefs'
import { registry } from './extensions'
import { apply, useSettledDoc, useStore } from './store'
import { Field, labelOf, Tabs } from './ui'
import { useWindows } from './windows'
import { Select } from './Select'

const close = () => useWindows.setState({ exportOpen: false })

type Format = 'pdf' | 'svg' | 'png' | 'dxf' | 'csv'
/** The steps of an export: the format, what goes in it, and for a PDF, how light its pictures are. */
type Step = 'format' | 'content' | 'quality'

/** What a drawing can be exported as: a name, what it is for, and what it takes. */
const FORMATS: [Format, string, string, LucideIcon][] = [
  ['pdf', 'PDF', msg('Sheets at their true size and scale, to print or send'), FileText],
  ['svg', 'SVG', msg('A picture that stays sharp at any size, for the web or a layout program'), PenTool],
  ['png', 'PNG', msg('A picture to send or show, readable everywhere'), Picture],
  ['dxf', 'DXF', msg('Lines, circles and text for other CAD programs'), Ruler],
  ['csv', 'CSV', msg('Quantities for a spreadsheet: room areas, walls, doors and windows'), Table2],
]

/** How a PDF prints its colours: as they are, in greys, or its lines black (`tone` in the core). */
const COLOURS: [PdfColours, string][] = [
  ['colour', msg('Colour')],
  ['grey', msg('Greys')],
  ['black', msg('Black lines')],
]

/**
 * The one place a drawing is exported from, a step at a time: the format; then what goes in it, the
 * sheets of a PDF (each drawn small, to tick) or a page or what was selected, drawn as it comes out;
 * then, for a PDF, how light its pictures are, the file shown large with its size at each quality.
 * Opened for the selection (Export the selection…, on a right-click), it starts on what goes in it:
 * papers as a PDF of their sheets, anything else as a picture of it.
 */
export function ExportDialog() {
  const open = useWindows((s) => s.exportOpen)
  const doc = useSettledDoc()
  const page = useStore((s) => s.page)
  const selection = useStore((s) => s.selection)
  const [step, setStep] = useState<Step>('format')
  const [format, setFormat] = useState<Format>('pdf')
  const [pixels, setPixels] = useState(PNG_SIZES[1])
  const [dpi, setDpi] = useState(SHEET_DPI[0])
  const [chosen, setChosen] = useState<string[]>([])
  const [from, setFrom] = useState(page)
  // A page, its sheets (a picture each), or what was selected when it opened, and where: exported alone when asked.
  const [what, setWhat] = useState<'page' | 'sheet' | 'selection'>('page')
  const [only, setOnly] = useState<string[]>([])
  const [within, setWithin] = useState(page)
  // The layers a DXF is written with: those shown, when it opens.
  const [dxfLayers, setDxfLayers] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const marks = usePrefs((s) => s.exportMarks)
  const quality = qualityOf(usePrefs((s) => s.pdfQuality))
  const colours = usePrefs((s) => s.pdfColours)
  const files = usePrefs((s) => s.pdfFiles)
  const box = useRef<HTMLDivElement>(null)

  const pages = pagesOf(doc)
  // Each page's papers, those in groups too, page by page, in the order their sheets are printed: a sheet dragged moves among them.
  const papers = papersInOrder(doc)
  const ids = papers.filter((paper) => chosen.includes(paper.id)).map((paper) => paper.id)
  // The sheets of a PDF are drawn from the moment it is the format, a few at a time, once for both
  // steps: small to tick them, then the file, written while they are ticked so that the last step
  // opens on it ready.
  // The sheets of a PDF, or of pictures a sheet each (drawn as they print, small, in their colours).
  const pictured = (format === 'svg' || format === 'png') && what === 'sheet'
  // A sheet dragged to another place in the PDF: the drawing keeps the order, one step of undo.
  const moveSheet = (id: string, target: string, after: boolean) => {
    const ops = movePaperOps(useStore.getState().doc, id, target, after)
    if (ops.length > 0) apply(ops)
  }
  // Not all drawn again when a sheet is only dragged to another place.
  const source = useSheetsSource(doc, papers.map((paper) => paper.id))
  const drawn = useSheetsDrawn(open && (format === 'pdf' || (pictured && step === 'content')), source.doc, source.ids, marks, format === 'pdf' ? colours : 'colour')
  // Each sheet is a bookmark of the PDF, and names its own file when there is one a sheet.
  const titles = ids.map((id) => labelOf(doc, doc.nodes[id]))
  const build = usePdfBuild(open && format === 'pdf' && step !== 'format', drawn, ids, quality, titles)
  const apart = files === 'each' && ids.length > 1

  // Opened afresh each time: the papers that are selected, or all of them, and the page in view;
  // for the selection, on what goes in it. Set as it opens, before it is drawn: drawn once with
  // the step it was closed on, a click could land on a button that is about to change.
  const [shownOpen, setShownOpen] = useState(false)
  if (open !== shownOpen) {
    setShownOpen(open)
    if (open) {
      const picked = papers.filter((paper) => selection.includes(paper.id)).map((paper) => paper.id)
      setChosen(picked.length > 0 ? picked : papers.map((paper) => paper.id))
      setFrom(page)
      setDxfLayers(layersOf(doc).filter((layer) => layer.visible !== false).map((layer) => layer.id))
      const objects = selection.filter((id) => doc.nodes[id])
      setOnly(objects)
      setWithin(useStore.getState().scope)
      setSaving(false)
      const asked = useWindows.getState().exportSelection && objects.length > 0
      if (asked && objects.every((id) => doc.nodes[id].type === 'paper')) {
        setFormat('pdf')
        setWhat('page')
        setStep('content')
      } else if (asked) {
        setFormat((was) => (was === 'pdf' || was === 'csv' ? 'png' : was))
        setWhat('selection')
        setStep('content')
      } else {
        setWhat('page')
        setStep('format')
      }
    }
  }
  useEffect(() => {
    if (!open) forgetSmallerPictures()
  }, [open])
  // The focus stays in the window as it goes from step to step: the button clicked (a format, a
  // step done) goes, or is disabled, and the focus would fall out of the window with it, taking
  // Escape and the other keys to the drawing behind (a button disabled loses it only later).
  useEffect(() => {
    const at = document.activeElement
    if (open && (!box.current?.contains(at) || (at instanceof HTMLButtonElement && at.disabled))) box.current?.focus()
  }, [open, step])

  // The selection is offered for a picture or a DXF, a sheet for a picture; a PDF is of sheets, a table of a page.
  const offersSelection = only.length > 0 && format !== 'pdf' && format !== 'csv'
  const offersSheet = papers.length > 0 && (format === 'svg' || format === 'png')
  const selected = offersSelection && what === 'selection'
  const sheets = offersSheet && what === 'sheet'
  // What can be exported: each page, or each level of a page that has levels; a table, of the whole building too.
  const plansOffered = pages.flatMap((p) => {
    const levels = levelsOn(doc, p.id)
    if (levels.length === 0) return [{ value: p.id, label: labelOf(doc, p) }]
    const each = [...levels].reverse().map((level) => ({ value: level.id, label: `${labelOf(doc, p)} › ${labelOf(doc, level)}` }))
    return format === 'csv' ? [{ value: p.id, label: t('{page}, every level', { page: labelOf(doc, p) }) }, ...each] : each
  })
  // The walls' height is the page's, for each of its levels.
  const heightOn = pageOf(doc, from)
  const height = heightOn?.type === 'page' ? heightOn.wallHeight : undefined
  // A picture of what is exported, as an SVG is drawn: for the formats that are one picture.
  const preview = useMemo(() => {
    if (!open || step !== 'content' || format === 'pdf' || format === 'csv' || sheets) return null
    try {
      // An SVG as it is saved, its lines as wide as they print at the scale of the page's sheets.
      const of = selected ? within : from
      const scale = format === 'svg' ? svgScale(doc, rootOf(doc, of)?.id ?? of) : undefined
      // A DXF shows the layers it is written with.
      return toSVG(format === 'dxf' ? withLayersShown(doc, dxfLayers) : doc, of, registry, { marks, only: selected ? only : undefined, scale })
    } catch {
      return null
    }
  }, [open, step, format, selected, sheets, within, from, only, marks, doc, dxfLayers])

  if (!open) return null
  const steps: [Step, string][] = format === 'pdf' ? [['format', t('Format')], ['content', t('Sheets')], ['quality', t('Quality')]] : [['format', t('Format')], ['content', t('Content')]]
  const at = steps.findIndex(([id]) => id === step)
  const dismiss = () => {
    if (saving) return
    close()
  }
  const choose = (id: Format) => {
    setFormat(id)
    // Sheets are offered as pictures only, the selection for neither a PDF nor a table.
    if (id === 'csv' || id === 'pdf' || (what === 'sheet' && id !== 'svg' && id !== 'png')) setWhat('page')
    setStep('content')
  }
  const run = async () => {
    if (saving) return
    if (format === 'pdf') {
      if (build.stage !== 'ready' || !build.made) return
      setSaving(true)
      try {
        // One file a sheet, written from what is drawn already, with the same pictures.
        const { draft } = drawn
        const { copies } = build.made
        const saved = apart && draft ? await savePdfSheets(ids.map((id, i) => ({ title: titles[i], bytes: pdfFromDraft(draft, { pages: [drawn.papers.indexOf(id)], pictures: copies, outline: [titles[i]] }) }))) : await savePdf(build.made.bytes, ids.length)
        if (saved) close()
      } finally {
        setSaving(false)
      }
      return
    }
    if (sheets) {
      if (ids.length === 0) return
      close()
      await exportSheets(format as 'svg' | 'png', ids, dpi)
      return
    }
    close()
    const alone = selected ? only : undefined
    const of = selected ? within : from
    if (format === 'svg') await exportSvg(of, alone)
    else if (format === 'png') await exportPng(of, pixels, alone)
    else if (format === 'dxf') await exportDxf(of, alone, dxfLayers)
    else await exportQuantities(from)
  }

  const marksRow = (
    // Drawn on the plan to work with, left out of what is printed unless asked for.
    <label className="pref-row" title={t('The eye of each viewpoint and the line each elevation or section is taken from, as they are drawn on the plan to work with.')}>
      <input type="checkbox" checked={marks} onChange={(e) => setPrefs({ exportMarks: e.target.checked })} />
      {t('Viewpoints and view lines')}
    </label>
  )

  return (
    <Modal label={t('Export')} className={`export step-${step}`} boxRef={box} onClose={dismiss}>
      <header>
        <h2>{t('Export')}</h2>
        <ol className="export-steps" aria-label={t('Steps of the export')}>
          {steps.map(([id, name], i) => (
            <li key={id} className={i === at ? 'current' : i < at ? 'done' : ''} aria-current={i === at ? 'step' : undefined}>
              <button type="button" disabled={i >= at || saving} onClick={() => setStep(id)}>
                <span className="number">{i + 1}</span>
                {name}
                {id === 'format' && i < at && <span className="faint"> · {FORMATS.find(([each]) => each === format)![1]}</span>}
              </button>
            </li>
          ))}
        </ol>
        <button className="text-button" onClick={dismiss} disabled={saving}>
          {t('Cancel')}
        </button>
      </header>

      {/* Only what is between the steps and the buttons scrolls; the window keeps one size at every step. */}
      <div className="export-body">
        {step === 'format' && (
          <div className="export-formats">
            {FORMATS.map(([id, name, note, Icon]) => (
              // The format chosen (the last one used, on opening) is marked as chosen, as a ticked sheet is; a click on any goes on.
              <button key={id} type="button" className={`welcome-choice${id === format ? ' active' : ''}`} onClick={() => choose(id)}>
                {id === format && (
                  <span className="export-chosen" aria-hidden="true">
                    <Check size={12} strokeWidth={3} />
                  </span>
                )}
                <Icon size={20} />
                <strong>{name}</strong>
                <span>{t(note)}</span>
              </button>
            ))}
          </div>
        )}

        {step === 'content' && format === 'pdf' && (
          <div className="export-options">
            {papers.length === 0 ? (
              <p className="hint">{t('Add a paper first (F): it sets the size and the scale of the printed sheet.')}</p>
            ) : (
              <>
                <SheetPicker doc={doc} papers={papers} chosen={ids} onChange={setChosen} drawn={drawn} onMove={moveSheet} />
                {papers.length > 1 && <p className="hint">{t('Drag a sheet to put it elsewhere in the PDF: the order is kept with the drawing.')}</p>}
              </>
            )}
          </div>
        )}

        {step === 'content' && format !== 'pdf' && (
          <div className={format === 'csv' ? 'export-options' : 'export-split'}>
            {sheets && (
              <div className="export-preview export-pick">
                <SheetPicker doc={doc} papers={papers} chosen={ids} onChange={setChosen} drawn={drawn} />
              </div>
            )}
            {preview !== null && (
              <div className="export-preview">
                <div className="export-preview-box">
                  <SvgPicture svg={preview} />
                </div>
                {format === 'dxf' && <p className="hint">{t("Lines, hatches and dimensions stay editable in CAD programs, on the drawing's layers, with their colours and line weights; furniture and components are blocks, one for each model; plain fills and pictures are not carried over.")}</p>}
              </div>
            )}
            <div className="export-settings">
              <section className="export-section">
                <h3>{t('What is exported')}</h3>
                {(offersSelection || offersSheet) && (
                  <Tabs
                    label={t('What is exported')}
                    value={what}
                    options={[
                      { value: 'page' as const, label: t('A page') },
                      ...(offersSheet ? [{ value: 'sheet' as const, label: t('Sheets') }] : []),
                      ...(offersSelection ? [{ value: 'selection' as const, label: tn(only.length, 'The selection ({n} object)', 'The selection ({n} objects)') }] : []),
                    ]}
                    onChange={setWhat}
                  />
                )}
                {sheets && <p className="hint">{format === 'svg' ? t('Each sheet at the size of its paper, its lines as wide as they print: one file a sheet, several in a .zip.') : t('Each sheet at the size of its paper, at the resolution chosen: one file a sheet, several in a .zip.')}</p>}
                {!selected && !sheets && (
                  <label className="pref-field">
                    <span>{t('Page')}</span>
                    <Select value={from} onChange={setFrom} options={plansOffered} />
                  </label>
                )}
              </section>
              {format === 'dxf' && layersOf(doc).length > 1 && (
                <section className="export-section export-layers">
                  <h3>
                    {t('Layers')}
                    <button className="text-button" onClick={() => setDxfLayers(dxfLayers.length === layersOf(doc).length ? [] : layersOf(doc).map((layer) => layer.id))}>
                      {dxfLayers.length === layersOf(doc).length ? t('Untick all') : t('Tick all')}
                    </button>
                  </h3>
                  {layersOf(doc).map((layer) => (
                    <label key={layer.id} className="pref-row">
                      <input type="checkbox" checked={dxfLayers.includes(layer.id)} onChange={(e) => setDxfLayers(e.target.checked ? layersOf(doc).map((each) => each.id).filter((id) => id === layer.id || dxfLayers.includes(id)) : dxfLayers.filter((id) => id !== layer.id))} />
                      <span className="export-layer-swatch" style={{ background: resolveColor(doc, layer.color) ?? 'currentColor' }} />
                      {layer.name}
                      {layer.visible === false && <span className="faint">{t('hidden')}</span>}
                    </label>
                  ))}
                </section>
              )}
              <section className="export-section">
                <h3>{t('Options')}</h3>
                {format === 'png' && sheets && (
                  <label className="pref-field">
                    <span>{t('Resolution')}</span>
                    <Select value={String(dpi)} onChange={(value) => setDpi(Number(value))} options={SHEET_DPI.map((each) => ({ value: String(each), label: t('{n} dpi', { n: each }) }))} />
                  </label>
                )}
                {format === 'png' && !sheets && (
                  <label className="pref-field">
                    <span>{t('Size')}</span>
                    <Select value={String(pixels)} onChange={(size) => setPixels(Number(size))} options={PNG_SIZES.map((size) => ({ value: String(size), label: t('{n} pixels on its longer side', { n: size }) }))} />
                  </label>
                )}
                {format !== 'csv' && marksRow}
                {format === 'csv' && (
                  // Kept on the page: it is asked once, and a wall that stands higher or lower says so itself.
                  <Field
                    label={t('Wall height')}
                    numeric
                    length
                    optional
                    min={1}
                    value={height ?? ''}
                    placeholder={t('not given')}
                    note={
                      height
                        ? t('Each wall is measured along its middle line. The area of its face is its length by this height, less its doors and windows.')
                        : t('Without a height, walls are given by their length and the ground they stand on. Give one to get the area of their faces, less doors and windows.')
                    }
                    onCommit={(value: number | undefined) => heightOn && apply([{ op: 'update_node', id: heightOn.id, patch: { wallHeight: value && value > 0 ? value : null } }])}
                  />
                )}
              </section>
            </div>
          </div>
        )}

        {step === 'quality' && (
          <QualityStep build={build} count={ids.length} quality={quality} onQuality={(pdfQuality) => setPrefs({ pdfQuality })}>
            <section className="export-section">
              <h3>{t('Options')}</h3>
              <div className="pref-field">
                <span>{t('Colours')}</span>
                <Tabs label={t('Colours')} value={colours} options={COLOURS.map(([value, label]) => ({ value, label: t(label) }))} onChange={(pdfColours) => setPrefs({ pdfColours })} />
              </div>
              {ids.length > 1 && (
                <div className="pref-field">
                  <span>{t('Files')}</span>
                  <Tabs
                    label={t('Files')}
                    value={files}
                    options={[
                      { value: 'one', label: t('One PDF') },
                      { value: 'each', label: t('One PDF a sheet') },
                    ]}
                    onChange={(pdfFiles) => setPrefs({ pdfFiles })}
                  />
                </div>
              )}
              {apart && <p className="hint">{t('Each sheet is a PDF of its own, named after it; they are saved together in a .zip.')}</p>}
              {marksRow}
            </section>
          </QualityStep>
        )}

        {saving && (
          <div className="export-progress" role="status" aria-live="polite" aria-atomic="true">
            <span className="export-spinner" aria-hidden="true"><LoaderCircle size={20} /></span>
            <strong>{t(PROGRESS.saving)}</strong>
          </div>
        )}
      </div>

      <footer>
        {step === 'format' ? (
          <button className="pill active" onClick={() => choose(format)}>
            {t('Next')}
          </button>
        ) : (
          <button className="text-button" disabled={saving} onClick={() => setStep(steps[at - 1][0])}>
            {t('Back')}
          </button>
        )}
        {format === 'pdf' && step === 'content' && (
          <>
            <span className="export-summary">{papers.length > 0 && tn(ids.length, '{n} sheet chosen', '{n} sheets chosen')}</span>
            <button className="pill active" disabled={ids.length === 0} onClick={() => setStep('quality')}>
              {t('Next')}
            </button>
          </>
        )}
        {format === 'pdf' && step === 'quality' && (
          <>
            <span className="export-summary">{pdfSummary(build, ids.length)}</span>
            <button className="pill active" disabled={build.stage !== 'ready' || saving} onClick={run}>
              {saving ? t('Exporting…') : t('Export…')}
            </button>
          </>
        )}
        {step !== 'format' && format !== 'pdf' && (
          <>
            {sheets && <span className="export-summary">{tn(ids.length, '{n} sheet chosen', '{n} sheets chosen')}</span>}
            <button className="pill active" disabled={(sheets && ids.length === 0) || (format === 'dxf' && layersOf(doc).length > 1 && dxfLayers.length === 0)} onClick={run}>
              {t('Export…')}
            </button>
          </>
        )}
      </footer>
    </Modal>
  )
}

/**
 * An SVG drawn as a picture, fitted to its box. Its address is made by the effect that lets it go:
 * made beside it (a memo), it was let go and not made again when React runs effects twice (the
 * dev server's StrictMode), and the picture stayed blank.
 */
function SvgPicture({ svg }: { svg: string }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const made = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [svg])
  return url ? <img src={url} alt="" /> : null
}
