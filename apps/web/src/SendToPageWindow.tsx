import { levelsOn, pagesOf } from '@opencalque/core'
import { useEffect, useRef, useState } from 'react'
import { sendToPage } from './actions'
import { t } from './i18n'
import { Select, type SelectOption } from './Select'
import { useStore } from './store'
import { labelOf, OneOf } from './ui'
import { Modal } from './Modal'
import { useWindows } from './windows'

/** The value of the choice that makes a new page. */
const NEW = ''

/** Whether the last sending moved what was selected rather than copied it: the window opens on that. */
let lastMove = true

/**
 * The window of Send to page: whether the selection is moved or copied, and to which page (a level
 * of one, when it has levels), or to a new one. It lands at the same place there.
 */
export function SendToPageWindow() {
  const open = useWindows((s) => s.sendToPage)
  const doc = useStore((s) => s.doc)
  const shown = useStore((s) => s.page)
  const [move, setMove] = useState(lastMove)
  const [to, setTo] = useState(NEW)
  const go = useRef<HTMLButtonElement>(null)

  // Every page but the plan shown, and each level of a page that has some.
  const targets: SelectOption[] = pagesOf(doc).flatMap((page) => {
    const levels = levelsOn(doc, page.id)
    const plans = levels.length > 0 ? levels.map((level) => ({ value: level.id, label: `${labelOf(doc, page)} › ${labelOf(doc, level)}` })) : [{ value: page.id, label: labelOf(doc, page) }]
    return plans.filter((plan) => plan.value !== shown)
  })

  useEffect(() => {
    if (!open) return
    setMove(lastMove)
    setTo(targets[0]?.value ?? NEW)
    go.current?.focus()
    // Chosen afresh each time it opens, from the pages there are then.
  }, [open])

  if (!open) return null
  const close = () => useWindows.setState({ sendToPage: false })
  const send = () => {
    lastMove = move
    close()
    void sendToPage(to === NEW ? null : to, move)
  }
  return (
    <Modal label={t('Send to page')} className="question send-to-page" onClose={close}>
      <header>
        <h2>{t('Send to page')}</h2>
      </header>
      <div className="question-choice">
        <OneOf
          label={t('Move or copy')}
          value={move ? 'move' : 'copy'}
          onChange={(value) => setMove(value === 'move')}
          options={[
            { value: 'move', word: t('Move'), title: t('Take it off this page') },
            { value: 'copy', word: t('Copy'), title: t('Leave it on this page too') },
          ]}
        />
      </div>
      <div className="question-choice">
        <Select aria-label={t('To page')} value={to} onChange={setTo} options={[...targets, { value: NEW, label: t('New page') }]} />
      </div>
      <p>{t('At the same place on that page.')}</p>
      <footer>
        <button className="pill" onClick={close}>
          {t('Cancel')}
        </button>
        <button ref={go} className="pill active" onClick={send}>
          {move ? t('Move') : t('Copy')}
        </button>
      </footer>
    </Modal>
  )
}
