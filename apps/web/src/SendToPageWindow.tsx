import { useEffect, useRef, useState } from 'react'
import { FilePlus } from 'lucide-react'
import { sendTargets, sendToPage } from './actions'
import { t } from './i18n'
import { Select, type SelectOption } from './Select'
import { useStore } from './store'
import { Modal } from './Modal'
import { PageGlyph } from './PageIcon'
import { useWindows } from './windows'

/** The value of the choice that makes a new page. */
const NEW = ''

/** Whether the last sending kept the original where it was (a copy): the window opens on that. */
let lastKept = false

/**
 * The window of Send to page: the page the selection goes to (a level of one, when it has levels),
 * or a new one, where it lands at the same place; it is moved there, unless the original is kept
 * here as well (the owner's wording: one destination, then whether a copy stays behind).
 */
export function SendToPageWindow() {
  const open = useWindows((s) => s.sendToPage)
  // Read again as the drawing changes: its pages are what is offered.
  const doc = useStore((s) => s.doc)
  const [kept, setKept] = useState(lastKept)
  const [to, setTo] = useState(NEW)
  const go = useRef<HTMLButtonElement>(null)

  // Every page but the one the selection is on, and each level of a page that has some, with its picture in the Pages panel; then a new page, with the picture of the button that adds one.
  const targets: SelectOption[] = sendTargets().map(({ id, name }) => ({ value: id, label: name, picture: doc.nodes[id] ? <PageGlyph doc={doc} node={doc.nodes[id]} /> : undefined }))

  useEffect(() => {
    if (!open) return
    setKept(lastKept)
    setTo(targets[0]?.value ?? NEW)
    go.current?.focus()
    // Chosen afresh each time it opens, from the pages there are then.
  }, [open])

  if (!open) return null
  const close = () => useWindows.setState({ sendToPage: false })
  const send = () => {
    lastKept = kept
    close()
    void sendToPage(to === NEW ? null : to, !kept)
  }
  return (
    <Modal label={t('Send to page')} className="question send-to-page" onClose={close}>
      <header>
        <h2>{t('Send to page')}</h2>
      </header>
      <label className="send-to">
        <span>{t('Send to')}</span>
        <Select aria-label={t('Send to')} value={to} onChange={setTo} named options={[...targets, { value: NEW, label: t('New page'), picture: <FilePlus size={14} /> }]} />
      </label>
      <label className="send-keep">
        <input type="checkbox" checked={kept} onChange={(e) => setKept(e.target.checked)} />
        {t('Keep the original')}
      </label>
      <footer>
        <button className="pill" onClick={close}>
          {t('Cancel')}
        </button>
        <button ref={go} className="pill active" onClick={send}>
          {t('Send')}
        </button>
      </footer>
    </Modal>
  )
}
