import { useEffect, useRef } from 'react'
import { t } from './i18n'
import { Modal } from './Modal'
import { useWindows, type Question } from './windows'

/**
 * The window `ask` opens: what is about to be done, and a choice between doing it and not (and,
 * for some, a second way to go on: Don't save, beside Save). Cancel has the focus, so that Enter
 * does nothing that cannot be seen first; Escape and a click beside the window are Cancel too. A
 * question that goes without an answer (another drawing opened meanwhile) is cancelled.
 */
export function QuestionWindow() {
  const question = useWindows((s) => s.question)
  const no = useRef<HTMLButtonElement>(null)
  // The question answered, so that it is not also cancelled as it goes.
  const answered = useRef<Question | null>(null)
  useEffect(() => {
    if (!question) return
    no.current?.focus()
    return () => {
      if (answered.current !== question) question.cancel?.()
    }
  }, [question])
  if (!question) return null
  const close = () => useWindows.setState({ question: null })
  const answer = (run: () => void) => {
    answered.current = question
    close()
    run()
  }
  return (
    <Modal label={question.title} className="question" role="alertdialog" describedBy="question-message" onClose={close}>
      <header>
        <h2>{question.title}</h2>
      </header>
      <p id="question-message">{question.message}</p>
      {question.body}
      <footer>
        <button ref={no} className="pill" onClick={close}>
          {t('Cancel')}
        </button>
        {question.other && (
          <button className="pill" onClick={() => answer(question.other!.run)}>
            {question.other.action}
          </button>
        )}
        <button className={`pill ${question.tone === 'accent' ? 'active' : 'danger'}`} onClick={() => answer(question.run)}>
          {question.action}
        </button>
      </footer>
    </Modal>
  )
}
