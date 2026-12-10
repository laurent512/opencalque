import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react'
import { paperSheet, rootOf, type Document, type NodeOf } from '@opencalque/core'
import { makePdf, type MadePdf, type PdfExportStage } from './actions'
import { msg, t, tn } from './i18n'
import { closePdf, drawPdfPage, openPdf, type PdfReader } from './pdfjs'
import { formatBytes, pdfSizeWith, PDF_QUALITIES, smallerPictures, type PdfQuality } from './pdfQuality'
import { labelOf } from './ui'

/* The steps of the export window that show what is exported: the sheets of a PDF, each drawn small, and the PDF itself, large, at the quality chosen. */

type Paper = NodeOf<'paper'>

export const PROGRESS: Record<PdfExportStage, string> = {
  fonts: msg('Preparing PDF fonts…'),
  pictures: msg('Making pictures lighter…'),
  rendering: msg('Generating PDF…'),
  saving: msg('Saving file…'),
}

/** Lets what was just set paint, and queued clicks (Cancel) through, before work that holds the page. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** A page of a PDF drawn to fit a box; nothing until the PDF is there. */
export function PdfPage({ pdf, number, width, height }: { pdf: PdfReader | null; number: number; width: number; height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!pdf || !canvas.current) return
    const job = new AbortController()
    drawPdfPage(pdf, number, canvas.current, width, height, job.signal).catch(() => {})
    return () => job.abort()
  }, [pdf, number, width, height])
  return pdf ? <canvas ref={canvas} /> : <span className="export-spinner" aria-hidden="true"><LoaderCircle size={18} /></span>
}

/**
 * The papers of the drawing as cards to tick, each with its sheet drawn small, page by page. The
 * sheets are drawn from a PDF of them all, made once the step shows: what is drawn is what prints.
 */
export function SheetPicker({ doc, papers, chosen, onChange, open }: { doc: Document; papers: Paper[]; chosen: string[]; onChange: (ids: string[]) => void; open: boolean }) {
  const [pdf, setPdf] = useState<PdfReader | null>(null)
  const ids = papers.map((paper) => paper.id)
  const key = ids.join(',')
  useEffect(() => {
    if (!open || ids.length === 0) return
    const job = new AbortController()
    let reader: PdfReader | null = null
    // The pictures at their lightest, quicker to make, drawn small. Drawn once, it is written
    // again at the quality chosen next, all the sheets being ticked, without drawing it again.
    makePdf(ids, 'low', undefined, job.signal)
      .then((made) => (job.signal.aborted ? null : openPdf(made.bytes)))
      .then((opened) => {
        reader = opened
        if (opened && !job.signal.aborted) setPdf(opened)
      })
      .catch(() => {})
    return () => {
      job.abort()
      setPdf(null)
      if (reader) closePdf(reader)
    }
  }, [open, key])

  // Grouped by page when there are several, each paper under the page it is on.
  const pages = new Map<string, Paper[]>()
  for (const paper of papers) {
    const page = rootOf(doc, paper.parent)?.id ?? ''
    pages.set(page, [...(pages.get(page) ?? []), paper])
  }
  const all = chosen.length === papers.length
  return (
    <section className="export-section">
      <h3>
        {t('Sheets')}
        <button className="text-button" onClick={() => onChange(all ? [] : ids)}>
          {all ? t('Untick all') : t('Tick all')}
        </button>
      </h3>
      {[...pages].map(([page, held]) => (
        <div key={page} className="export-page">
          {pages.size > 1 && doc.nodes[page] && <h4>{labelOf(doc, doc.nodes[page])}</h4>}
          <div className="export-sheets">
            {held.map((paper) => {
              const ticked = chosen.includes(paper.id)
              const sheet = paperSheet(paper)
              return (
                <label key={paper.id} className={`export-sheet${ticked ? ' chosen' : ''}`}>
                  <input type="checkbox" checked={ticked} onChange={(e) => onChange(e.target.checked ? ids.filter((id) => id === paper.id || chosen.includes(id)) : chosen.filter((id) => id !== paper.id))} />
                  <span className="export-thumb">
                    <PdfPage pdf={pdf} number={ids.indexOf(paper.id) + 1} width={150} height={104} />
                  </span>
                  <strong>{labelOf(doc, paper)}</strong>
                  <span className="faint">
                    {sheet.format} · 1:{sheet.scale}
                  </span>
                </label>
              )
            })}
          </div>
        </div>
      ))}
    </section>
  )
}

/** The PDF being made for the quality step: where it is at, then the file and how large it would be at each quality. */
export interface PdfBuild {
  stage: PdfExportStage | 'ready' | 'failed'
  made?: MadePdf
  pdf?: PdfReader
  error?: string
  /** The size of the file at each quality: that of the file made at the one chosen, about it at the others. */
  sizes: Partial<Record<PdfQuality, number>>
}

/**
 * Makes the PDF of these papers at this quality while the step shows, again a moment after either
 * changes, then works out how large it would be at the other qualities from the same file: the
 * drawing is the same at all of them, only its pictures change.
 */
export function usePdfBuild(active: boolean, ids: string[], quality: PdfQuality, marks: boolean): PdfBuild {
  const [build, setBuild] = useState<PdfBuild>({ stage: 'fonts', sizes: {} })
  // How many bytes each picture takes embedded as it is, measured once a PDF had it so.
  const whole = useRef(new Map<string, number>())
  const shown = useRef<PdfReader | null>(null)
  const key = ids.join(',')
  const sized = useRef('')
  useEffect(() => {
    if (!active || ids.length === 0) return
    const job = new AbortController()
    const of = `${key}|${marks}`
    // What it was made of changed: the sizes said before no longer hold.
    if (sized.current !== of) setBuild((was) => ({ ...was, sizes: {} }))
    setBuild((was) => ({ ...was, stage: 'fonts', made: undefined, error: undefined }))
    const timer = setTimeout(async () => {
      try {
        const made = await makePdf(ids, quality, async (stage) => {
          if (!job.signal.aborted) setBuild((was) => ({ ...was, stage }))
          await breathe()
        }, job.signal)
        for (const picture of made.pictures) if (!made.copies.has(picture.href) && made.measured.has(picture.href)) whole.current.set(picture.href, made.measured.get(picture.href)!)
        const pdf = await openPdf(made.bytes)
        if (job.signal.aborted) return closePdf(pdf)
        if (shown.current) closePdf(shown.current)
        shown.current = pdf
        sized.current = of
        setBuild((was) => ({ stage: 'ready', made, pdf, sizes: { ...was.sizes, [quality]: made.bytes.length } }))
        // Everything but its pictures, then each other quality's copies of them.
        const base = made.bytes.length - [...made.measured.values()].reduce((sum, bytes) => sum + bytes, 0)
        for (const level of PDF_QUALITIES) {
          if (level.id === quality) continue
          const copies = await smallerPictures(made.pictures, level.id)
          if (job.signal.aborted) return
          setBuild((was) => ({ ...was, sizes: { ...was.sizes, [level.id]: pdfSizeWith(base, made.pictures, whole.current, copies) } }))
        }
      } catch (error) {
        if (!job.signal.aborted) setBuild((was) => ({ ...was, stage: 'failed', error: error instanceof Error ? error.message : String(error) }))
      }
    }, 150)
    return () => {
      clearTimeout(timer)
      job.abort()
    }
  }, [active, key, quality, marks])
  // Closed: the PDF shown is let go of.
  useEffect(() => {
    if (active) return
    if (shown.current) closePdf(shown.current)
    shown.current = null
    sized.current = ''
    setBuild({ stage: 'fonts', sizes: {} })
  }, [active])
  return build
}

/**
 * The last step of a PDF: the file as it will be, large, a sheet at a time, beside the qualities
 * its pictures can have, each with the size of the file it makes.
 */
export function QualityStep({ build, count, quality, onQuality, children }: { build: PdfBuild; count: number; quality: PdfQuality; onQuality: (quality: PdfQuality) => void; children?: ReactNode }) {
  const [shown, setShown] = useState(1)
  useEffect(() => setShown((was) => Math.min(was, count)), [count])
  const pictures = build.made?.pictures.length
  const working = build.stage !== 'ready' && build.stage !== 'failed'
  // Said only when fonts take long to come, the first time: not at each quick remake.
  const slowFonts = useLater(build.stage === 'fonts', 800)
  return (
    <div className="export-split">
      <div className="export-preview">
        <div className="export-preview-box" aria-busy={working}>
          {build.pdf && <PdfPage pdf={build.pdf} number={Math.min(shown, count)} width={396} height={312} />}
          {working && (
            <span className="export-preview-status" role="status">
              <span className="export-spinner" aria-hidden="true"><LoaderCircle size={16} /></span>
              {t(PROGRESS[build.stage as PdfExportStage])}
            </span>
          )}
        </div>
        {slowFonts && <p className="hint">{t('The first PDF export may take longer while fonts download. You can cancel and try again later.')}</p>}
        {count > 1 && (
          <div className="export-preview-nav">
            <button className="icon-button" aria-label={t('Previous sheet')} disabled={shown <= 1} onClick={() => setShown(shown - 1)}>
              <ChevronLeft size={16} />
            </button>
            <span>{t('Sheet {n} of {count}', { n: shown, count })}</span>
            <button className="icon-button" aria-label={t('Next sheet')} disabled={shown >= count} onClick={() => setShown(shown + 1)}>
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </div>
      <div className="export-settings">
        <section className="export-section">
          <h3>{t('Quality')}</h3>
          {pictures === 0 ? (
            <p className="hint">{t('These sheets hold no pictures: their lines and texts stay sharp at any size, and the file is as light as it can be.')}</p>
          ) : (
            <>
              <div className="export-qualities" role="radiogroup" aria-label={t('Quality')}>
                {PDF_QUALITIES.map((level) => {
                  const size = build.sizes[level.id]
                  return (
                    <button key={level.id} type="button" role="radio" aria-checked={level.id === quality} className={`export-quality${level.id === quality ? ' active' : ''}`} onClick={() => onQuality(level.id)}>
                      <span className="dot" aria-hidden="true" />
                      <strong>{t(level.name)}</strong>
                      <span className="size">{size === undefined ? '…' : level.id === quality && build.stage === 'ready' ? formatBytes(size) : t('about {size}', { size: formatBytes(size) })}</span>
                      <span className="note">{t(level.note)}</span>
                    </button>
                  )
                })}
              </div>
              <p className="hint">{t('Lines and texts stay sharp at every quality: only the pictures on the sheets (views of 3D viewpoints, photos, scans) are made lighter.')}</p>
            </>
          )}
        </section>
        {children}
        {build.stage === 'failed' && (
          <p className="export-error" role="alert">
            {t('The PDF could not be made: {error}', { error: build.error ?? '' })}
          </p>
        )}
      </div>
    </div>
  )
}

/** Whether `on` has held for `ms` milliseconds. */
function useLater(on: boolean, ms: number): boolean {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    setHeld(false)
    if (!on) return
    const timer = setTimeout(() => setHeld(true), ms)
    return () => clearTimeout(timer)
  }, [on, ms])
  return held
}

/** What the footer says of the PDF about to be saved: how many sheets, and how large. */
export function pdfSummary(build: PdfBuild, count: number): string {
  const sheets = tn(count, '{n} sheet', '{n} sheets')
  return build.stage === 'ready' && build.made ? `${sheets} · ${formatBytes(build.made.bytes.length)}` : sheets
}
