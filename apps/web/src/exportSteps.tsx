import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react'
import { draftPictures, paperSheet, pdfDrawing, pdfFontCharacters, pdfFromDraft, rootOf, span, type Document, type Node, type NodeOf, type PdfColours, type PdfDraft } from '@opencalque/core'
import { abortable } from './abortable'
import type { MadePdf, PdfExportStage } from './actions'
import { registry } from './extensions'
import { language, msg, t, tn } from './i18n'
import { pdfFonts } from './pdfFonts'
import { closePdf, drawPdfPage, openPdf, type PdfReader } from './pdfjs'
import { formatBytes, pdfSizeWith, PDF_QUALITIES, smallerPictures, type PdfQuality } from './pdfQuality'
import { keepViewPictures } from './perspective/keep'
import { useStore } from './store'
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

/** Waits for what was just set to be painted: the next frame, or a moment when none comes (a window not shown). */
const painted = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0))
    setTimeout(resolve, 50)
  })

/** How long the sheets are drawn for before the window is let paint and answer: about a frame and a half. */
const SLICE_MS = 24

/** The sheets of a PDF drawn for the export window, as far as they are: drawn once, a few at a time, for their small pictures and then the file. */
export interface SheetsDrawn {
  /** The papers, in the order they are drawn: the pages of the draft. */
  papers: string[]
  /** What is drawn so far; null until the fonts are in. */
  draft: PdfDraft | null
  /** Whether every sheet is drawn. */
  done: boolean
  /** Each sheet drawn, small: the PDF it was written in as it came, and its page there. */
  thumbs: ReadonlyMap<string, { pdf: PdfReader; number: number }>
  error?: string
}

const NOTHING_DRAWN: SheetsDrawn = { papers: [], draft: null, done: false, thumbs: new Map() }

/**
 * Draws these papers for a PDF while `active`, a few at a time from the next frame on, so that the
 * window shows at once, each sheet's small picture comes as soon as it is drawn, and the window
 * answers meanwhile. What is drawn is kept, to write the file from (`usePdfBuild`): the sheets are
 * drawn once, whichever are ticked. Drawn again when the drawing, the papers, the marks or the
 * colours change.
 */
export function useSheetsDrawn(active: boolean, doc: Document, ids: string[], marks: boolean, colours: PdfColours): SheetsDrawn {
  const [drawn, setDrawn] = useState<SheetsDrawn>(NOTHING_DRAWN)
  const key = ids.join(',')
  useEffect(() => {
    if (!active || ids.length === 0) return
    const job = new AbortController()
    const { signal } = job
    const readers: PdfReader[] = []
    setDrawn({ ...NOTHING_DRAWN, papers: ids })
    ;(async () => {
      await painted()
      // A 3D view's picture is made again first, when the drawing changed since: what is printed.
      await keepViewPictures()
      signal.throwIfAborted()
      const now = useStore.getState().doc
      // The letters the standard fonts lack, looked for a few sheets at a time too: a font is given before the sheets are drawn.
      const characters = new Set<string>()
      let start = performance.now()
      for (const id of ids) {
        for (const char of pdfFontCharacters(now, registry, [id])) characters.add(char)
        if (performance.now() - start > SLICE_MS) {
          await breathe()
          signal.throwIfAborted()
          start = performance.now()
        }
      }
      const fonts = await abortable(pdfFonts([...characters], language()), signal)
      signal.throwIfAborted()
      const drawing = pdfDrawing(now, registry, ids, { fonts, marks, colours })
      const { draft } = drawing
      setDrawn({ ...NOTHING_DRAWN, papers: drawing.papers, draft })
      let more = true
      while (more) {
        const from = draft.pages.length
        const start = performance.now()
        do more = drawing.next()
        while (more && performance.now() - start < SLICE_MS)
        // Written (compressed, kept for the file) in a task of its own: as long as the drawing.
        await breathe()
        signal.throwIfAborted()
        // The sheets just drawn, written as a PDF of their own to draw them small: their pictures at their lightest, quicker to write.
        const pages = Array.from({ length: draft.pages.length - from }, (_, i) => from + i)
        const light = await abortable(smallerPictures(draftPictures(draft, pages), 'low', colours !== 'colour'), signal)
        signal.throwIfAborted()
        const bytes = span('export: sheets drawn small', () => pdfFromDraft(draft, { pages, pictures: light }))
        const pdf = await openPdf(bytes)
        if (signal.aborted) return closePdf(pdf)
        readers.push(pdf)
        setDrawn((was) => {
          const thumbs = new Map(was.thumbs)
          pages.forEach((page, i) => thumbs.set(drawing.papers[page], { pdf, number: i + 1 }))
          return { ...was, thumbs, done: !more }
        })
        await breathe()
        signal.throwIfAborted()
      }
    })().catch((error) => {
      if (!signal.aborted) setDrawn((was) => ({ ...was, error: error instanceof Error ? error.message : String(error) }))
    })
    return () => {
      job.abort()
      for (const reader of readers) closePdf(reader)
      setDrawn(NOTHING_DRAWN)
    }
  }, [active, doc, key, marks, colours])
  return drawn
}

/**
 * What sheets are drawn from (`useSheetsDrawn`): the drawing and its papers, kept as they were while
 * only the order of the papers changed (a sheet dragged to another place in the export window), so
 * that the sheets are not all drawn again: what each draws is the same, and the file is written
 * from them in the order asked.
 */
export function useSheetsSource(doc: Document, ids: string[]): { doc: Document; ids: string[] } {
  const kept = useRef<{ doc: Document; ids: string[] } | null>(null)
  const was = kept.current
  if (was && sameSet(was.ids, ids) && onlyPapersMoved(was.doc, doc)) return was
  kept.current = { doc, ids }
  return kept.current
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id))

/** Whether two drawings differ only in where their papers stand in the tree (`order`, `parent`). */
function onlyPapersMoved(a: Document, b: Document): boolean {
  if (a === b) return true
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) if (key !== 'nodes' && a[key as keyof Document] !== b[key as keyof Document]) return false
  const ids = Object.keys(b.nodes)
  if (ids.length !== Object.keys(a.nodes).length) return false
  return ids.every((id) => {
    const [x, y]: (Node | undefined)[] = [a.nodes[id], b.nodes[id]]
    if (x === y) return true
    if (x?.type !== 'paper' || y?.type !== 'paper') return false
    const { order: _, parent: __, ...rest } = x
    const { order: ___, parent: ____, ...others } = y
    return JSON.stringify(rest) === JSON.stringify(others)
  })
}

/** Pages being drawn, one after another, and when the window was last let paint. */
let drawing: Promise<void> = Promise.resolve()
let sliceStart = -Infinity

/**
 * Draws pages one after another, a frame's worth at a time, the window painted in between: a step
 * of many sheets shows at once and answers while they come, the first first.
 */
function inTurn(work: () => Promise<void>): Promise<void> {
  const run = drawing.then(async () => {
    if (performance.now() - sliceStart > SLICE_MS) {
      await painted()
      sliceStart = performance.now()
    }
    await work()
  })
  drawing = run.catch(() => {})
  return run
}

/** A page of a PDF drawn to fit a box; nothing until the PDF is there. */
export function PdfPage({ pdf, number, width, height }: { pdf: PdfReader | null; number: number; width: number; height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!pdf || !canvas.current) return
    const job = new AbortController()
    const into = canvas.current
    inTurn(async () => {
      if (!job.signal.aborted) await drawPdfPage(pdf, number, into, width, height, job.signal)
    }).catch(() => {})
    return () => job.abort()
  }, [pdf, number, width, height])
  return pdf ? <canvas ref={canvas} /> : <span className="export-spinner" aria-hidden="true"><LoaderCircle size={18} /></span>
}

/**
 * The papers of the drawing as cards to tick, each with its sheet drawn small, page by page. The
 * sheets are drawn as a PDF (`useSheetsDrawn`), each shown as it comes: what is drawn is what prints.
 */
export function SheetPicker({ doc, papers, chosen, onChange, drawn, onMove }: { doc: Document; papers: Paper[]; chosen: string[]; onChange: (ids: string[]) => void; drawn: SheetsDrawn; onMove?: (id: string, target: string, after: boolean) => void }) {
  const ids = papers.map((paper) => paper.id)
  // A sheet dragged onto another of the same plan goes before or after it, by the half it is over.
  const [dragged, setDragged] = useState<string | null>(null)
  const [over, setOver] = useState<{ id: string; after: boolean } | null>(null)
  const plan = (id: string) => rootOf(doc, doc.nodes[id]?.parent ?? null)?.id
  const drop = (e: DragEvent<HTMLElement>, target: string): { id: string; after: boolean } | null => {
    if (!onMove || !dragged || dragged === target || plan(dragged) !== plan(target)) return null
    const box = e.currentTarget.getBoundingClientRect()
    return { id: target, after: e.clientX > box.left + box.width / 2 }
  }
  const letGo = () => {
    setDragged(null)
    setOver(null)
  }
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
              const mark = over?.id === paper.id ? (over.after ? ' drop-after' : ' drop-before') : ''
              return (
                <label
                  key={paper.id}
                  className={`export-sheet${ticked ? ' chosen' : ''}${dragged === paper.id ? ' dragged' : ''}${mark}`}
                  draggable={!!onMove && papers.length > 1}
                  onDragStart={(e) => {
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('text/plain', paper.id)
                    setDragged(paper.id)
                  }}
                  onDragOver={(e) => {
                    const place = drop(e, paper.id)
                    if (!place) return
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'move'
                    if (over?.id !== place.id || over.after !== place.after) setOver(place)
                  }}
                  onDragLeave={() => over?.id === paper.id && setOver(null)}
                  onDrop={(e) => {
                    const place = drop(e, paper.id)
                    e.preventDefault()
                    if (place && dragged) onMove?.(dragged, place.id, place.after)
                    letGo()
                  }}
                  onDragEnd={letGo}
                >
                  <input type="checkbox" checked={ticked} onChange={(e) => onChange(e.target.checked ? ids.filter((id) => id === paper.id || chosen.includes(id)) : chosen.filter((id) => id !== paper.id))} />
                  <span className="export-thumb">
                    <PdfPage pdf={drawn.thumbs.get(paper.id)?.pdf ?? null} number={drawn.thumbs.get(paper.id)?.number ?? 1} width={150} height={104} />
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
  /** How many pictures the sheets ticked hold, known once they are all drawn, before the file is written: what the qualities are offered for. */
  pictures?: number
  /** The size of the file at each quality: that of the file made at the one chosen, about it at the others. */
  sizes: Partial<Record<PdfQuality, number>>
}

/**
 * Writes the PDF of these papers at this quality from the sheets drawn (`useSheetsDrawn`), as soon
 * as they are all drawn and again a moment after the papers or the quality change, while `active`:
 * from the sheets step on, so that the last step opens on it ready. Then works out how large it
 * would be at the other qualities from the same file: the drawing is the same at all of them, only
 * its pictures change. Its bookmarks are `outline`, the names of the sheets, one for each paper.
 */
export function usePdfBuild(active: boolean, drawn: SheetsDrawn, ids: string[], quality: PdfQuality, outline: string[]): PdfBuild {
  const [build, setBuild] = useState<PdfBuild>({ stage: 'fonts', sizes: {} })
  // How many bytes each picture takes embedded as it is, measured once a PDF had it so.
  const whole = useRef(new Map<string, number>())
  const wholeGrey = useRef(false)
  const shown = useRef<PdfReader | null>(null)
  const key = ids.join(',')
  const titles = outline.join('\n')
  // What the sizes said were worked out for: the sheets drawn and those ticked.
  const sized = useRef<{ draft: PdfDraft; key: string } | null>(null)
  const { draft, done, error } = drawn
  useEffect(() => {
    if (!active || ids.length === 0) return
    if (error) return setBuild((was) => ({ ...was, stage: 'failed', error }))
    if (!draft || !done) return setBuild((was) => ({ ...was, stage: draft ? 'rendering' : 'fonts', made: undefined, pictures: undefined }))
    const job = new AbortController()
    const pages = ids.map((id) => drawn.papers.indexOf(id)).filter((page) => page >= 0)
    const pictures = draftPictures(draft, pages)
    // In greys, a JPEG needs a grey copy at every quality: the PDF greys other pixels itself.
    const grey = draft.colours !== 'colour'
    // What a picture weighs written whole is not the same in greys.
    if (wholeGrey.current !== grey) whole.current.clear()
    wholeGrey.current = grey
    // What it was made of changed: the sizes said before no longer hold.
    if (sized.current?.draft !== draft || sized.current.key !== key) setBuild((was) => ({ ...was, sizes: {} }))
    setBuild((was) => ({ ...was, stage: 'rendering', made: undefined, error: undefined, pictures: pictures.length }))
    // Written at once the first time; again a moment after a change, so that ticking several sheets writes it once.
    const timer = setTimeout(
      async () => {
        try {
          let copies = new Map<string, string>()
          if (pictures.length > 0 && (quality !== 'best' || grey)) {
            setBuild((was) => ({ ...was, stage: 'pictures' }))
            copies = await abortable(smallerPictures(pictures, quality, grey), job.signal)
          }
          job.signal.throwIfAborted()
          const measured = new Map<string, number>()
          const bytes = span('export: pdf written', () => pdfFromDraft(draft, { pages, pictures: copies, measured, outline }))
          const made: MadePdf = { bytes, pictures, copies, measured }
          for (const picture of made.pictures) if (!made.copies.has(picture.href) && made.measured.has(picture.href)) whole.current.set(picture.href, made.measured.get(picture.href)!)
          const pdf = await openPdf(made.bytes)
          if (job.signal.aborted) return closePdf(pdf)
          if (shown.current) closePdf(shown.current)
          shown.current = pdf
          sized.current = { draft, key }
          setBuild((was) => ({ stage: 'ready', made, pdf, pictures: pictures.length, sizes: { ...was.sizes, [quality]: made.bytes.length } }))
          // Everything but its pictures, then each other quality's copies of them.
          const base = made.bytes.length - [...made.measured.values()].reduce((sum, bytes) => sum + bytes, 0)
          for (const level of PDF_QUALITIES) {
            if (level.id === quality) continue
            const others = await smallerPictures(made.pictures, level.id, grey)
            if (job.signal.aborted) return
            setBuild((was) => ({ ...was, sizes: { ...was.sizes, [level.id]: pdfSizeWith(base, made.pictures, whole.current, others) } }))
          }
        } catch (error) {
          if (!job.signal.aborted) setBuild((was) => ({ ...was, stage: 'failed', error: error instanceof Error ? error.message : String(error) }))
        }
      },
      shown.current ? 150 : 0,
    )
    return () => {
      clearTimeout(timer)
      job.abort()
    }
  }, [active, draft, done, error, key, quality, titles])
  // Closed: the PDF shown is let go of.
  useEffect(() => {
    if (active) return
    if (shown.current) closePdf(shown.current)
    shown.current = null
    sized.current = null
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
  const pictures = build.pictures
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
          {pictures === undefined ? null : pictures === 0 ? (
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
