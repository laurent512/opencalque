import { useEffect, useMemo, useState } from 'react'
import { applyOps, toSVG, type Document } from '@opencalque/core'
import { registry } from '../extensions'
import { t } from '../i18n'
import { Modal } from '../Modal'
import { showPage } from '../navigation'
import { sheetOf, type Proposal } from '../ai/proposals'
import { select, useStore } from '../store'
import { useWindows } from '../windows'

/*
 * A proposal that makes the sheet a trade hands its craftsman (`make_trade_sheet`): its card shows
 * the sheet small, Preview shows it large in a window, read only, and once approved it opens the
 * page or exports the sheet as a PDF (spec of the experts, §9.3).
 */

/** The drawing with the proposal in it: the drawing itself once it is applied, else the drawing as approving it would leave it. */
function withProposal(doc: Document, proposal: Proposal): Document | null {
  const sheet = sheetOf(proposal)
  if (!sheet) return null
  if (doc.nodes[sheet.page]) return doc
  try {
    return proposal.ops ? applyOps(doc, proposal.ops) : null
  } catch {
    return null
  }
}

/** The sheet's page drawn as it prints, as an SVG. */
function useSheetSvg(proposal: Proposal): string | null {
  const doc = useStore((s) => s.doc)
  return useMemo(() => {
    const sheet = sheetOf(proposal)
    const after = sheet ? withProposal(doc, proposal) : null
    if (!sheet || !after) return null
    try {
      return toSVG(after, sheet.page, registry)
    } catch {
      return null
    }
  }, [doc, proposal])
}

/** An SVG as a picture: by a URL of its own, let go when it changes or goes. */
function SvgImage({ svg, className }: { svg: string; className?: string }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const made = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [svg])
  return url ? <img className={className} src={url} alt="" /> : null
}

/** The sheet, small, on its card: a click shows it large. */
export function SheetThumbnail({ proposal, onOpen }: { proposal: Proposal; onOpen: () => void }) {
  const svg = useSheetSvg(proposal)
  if (!svg) return null
  return (
    <button type="button" className="sheet-thumbnail" onClick={onOpen} title={t('Show the sheet large')}>
      <SvgImage svg={svg} />
    </button>
  )
}

/** The sheet, large, in a window of its own: what it will print, before it is approved. */
export function SheetPreview({ proposal, onClose }: { proposal: Proposal; onClose: () => void }) {
  const svg = useSheetSvg(proposal)
  const sheet = sheetOf(proposal)
  return (
    <Modal label={t('Preview of the sheet')} onClose={onClose} className="sheet-preview">
      <header>
        <h2>{sheet?.name ?? t('Sheet')}</h2>
      </header>
      <div className="sheet-preview-body">{svg ? <SvgImage svg={svg} /> : <p className="faint">{t('The sheet cannot be drawn.')}</p>}</div>
      <footer>
        <button type="button" className="pill" onClick={onClose}>
          {t('Close')}
        </button>
      </footer>
    </Modal>
  )
}

/** Shows the sheet's page, once approved. */
export function openSheetPage(proposal: Proposal): void {
  const sheet = sheetOf(proposal)
  if (sheet && useStore.getState().doc.nodes[sheet.page]) showPage(sheet.page)
}

/** Opens the export on the sheet's papers, as a PDF, once approved. */
export function exportSheet(proposal: Proposal): void {
  const sheet = sheetOf(proposal)
  const { doc } = useStore.getState()
  if (!sheet || !doc.nodes[sheet.page]) return
  showPage(sheet.page)
  select(sheet.papers.filter((id) => doc.nodes[id]))
  useWindows.setState({ exportOpen: true, exportSelection: true })
}
