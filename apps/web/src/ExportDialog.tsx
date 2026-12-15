import { Modal } from './Modal'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Image as Picture, LoaderCircle, PenTool, Ruler, Table2, type LucideIcon } from 'lucide-react'
import { levelsOn, pageOf, pagesOf, pdfFontCharacters, toSVG, type NodeOf } from '@opencalque/core'
import { exportDxf, exportPng, exportQuantities, exportSvg, forgetDrawnPdf, PNG_SIZES, savePdf } from './actions'
import { pdfSummary, PROGRESS, QualityStep, SheetPicker, usePdfBuild } from './exportSteps'
import { language, msg, t, tn } from './i18n'
import { preparePdfFonts } from './pdfFonts'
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
  const [chosen, setChosen] = useState<string[]>([])
  const [from, setFrom] = useState(page)
  // What was selected when it opened, and where: exported alone when asked.
  const [what, setWhat] = useState<'page' | 'selection'>('page')
  const [only, setOnly] = useState<string[]>([])
  const [within, setWithin] = useState(page)
  const [saving, setSaving] = useState(false)
  const marks = usePrefs((s) => s.exportMarks)
  const quality = qualityOf(usePrefs((s) => s.pdfQuality))
  const box = useRef<HTMLDivElement>(null)

  const pages = pagesOf(doc)
  // Each page's papers, those in groups too, page by page.
  const papers = pages.flatMap((p) => Object.values(doc.nodes).filter((node): node is NodeOf<'paper'> => node.type === 'paper' && pageOf(doc, node.parent)?.id === p.id))
  const ids = papers.filter((paper) => chosen.includes(paper.id)).map((paper) => paper.id)
  const build = usePdfBuild(open && format === 'pdf' && step === 'quality', ids, quality, marks)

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
    if (open) box.current?.focus()
    else {
      forgetSmallerPictures()
      forgetDrawnPdf()
    }
  }, [open])
  // A PDF that needs a font gets it loading now, while the papers are chosen: the Chinese one is large.
  useEffect(() => {
    if (open && format === 'pdf' && papers.length > 0) preparePdfFonts(pdfFontCharacters(doc, registry), language())
  }, [open, format])

  // The selection is offered for a picture or a DXF; a PDF is of sheets, a table of a page.
  const offersSelection = only.length > 0 && format !== 'pdf' && format !== 'csv'
  const selected = offersSelection && what === 'selection'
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
    if (!open || step !== 'content' || format === 'pdf' || format === 'csv') return null
    try {
      return toSVG(doc, selected ? within : from, registry, { marks, only: selected ? only : undefined })
    } catch {
      return null
    }
  }, [open, step, format, selected, within, from, only, marks, doc])

  if (!open) return null
  const steps: [Step, string][] = format === 'pdf' ? [['format', t('Format')], ['content', t('Sheets')], ['quality', t('Quality')]] : [['format', t('Format')], ['content', t('Content')]]
  const at = steps.findIndex(([id]) => id === step)
  const dismiss = () => {
    if (saving) return
    close()
  }
  const choose = (id: Format) => {
    setFormat(id)
    if (id === 'csv' || id === 'pdf') setWhat('page')
    setStep('content')
  }
  const run = async () => {
    if (saving) return
    if (format === 'pdf') {
      if (build.stage !== 'ready' || !build.made) return
      setSaving(true)
      try {
        if (await savePdf(build.made.bytes, ids.length)) close()
      } finally {
        setSaving(false)
      }
      return
    }
    close()
    const alone = selected ? only : undefined
    const of = selected ? within : from
    if (format === 'svg') await exportSvg(of, alone)
    else if (format === 'png') await exportPng(of, pixels, alone)
    else if (format === 'dxf') await exportDxf(of, alone)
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
        <ol className="export-steps" aria-label={t('Steps')}>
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

      {step === 'format' && (
        <div className="export-formats">
          {FORMATS.map(([id, name, note, Icon]) => (
            <button key={id} type="button" className={`welcome-choice${id === format ? ' active' : ''}`} onClick={() => choose(id)}>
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
            <SheetPicker doc={doc} papers={papers} chosen={ids} onChange={setChosen} open={open} />
          )}
        </div>
      )}

      {step === 'content' && format !== 'pdf' && (
        <div className={format === 'csv' ? 'export-options' : 'export-split'}>
          {preview !== null && (
            <div className="export-preview">
              <div className="export-preview-box">
                <SvgPicture svg={preview} />
              </div>
              {format === 'dxf' && <p className="hint">{t('Fills, line weights and pictures are not carried over to a DXF.')}</p>}
            </div>
          )}
          <div className="export-settings">
            <section className="export-section">
              <h3>{t('What is exported')}</h3>
              {offersSelection && (
                <Tabs
                  label={t('What is exported')}
                  value={what}
                  options={[
                    { value: 'page', label: t('A page') },
                    { value: 'selection', label: tn(only.length, 'The selection ({n} object)', 'The selection ({n} objects)') },
                  ]}
                  onChange={setWhat}
                />
              )}
              {!selected && (
                <label className="pref-field">
                  <span>{t('Page')}</span>
                  <Select value={from} onChange={setFrom} options={plansOffered} />
                </label>
              )}
            </section>
            <section className="export-section">
              <h3>{t('Options')}</h3>
              {format === 'png' && (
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

      {step !== 'format' && (
        <footer>
          <button className="text-button" disabled={saving} onClick={() => setStep(steps[at - 1][0])}>
            {t('Back')}
          </button>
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
          {format !== 'pdf' && (
            <button className="pill active" onClick={run}>
              {t('Export…')}
            </button>
          )}
        </footer>
      )}
    </Modal>
  )
}

/** An SVG drawn as a picture, fitted to its box. */
function SvgPicture({ svg }: { svg: string }) {
  const url = useMemo(() => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })), [svg])
  useEffect(() => () => URL.revokeObjectURL(url), [url])
  return <img src={url} alt="" />
}
