import { Info, X } from 'lucide-react'
import { AnswerNotice } from './feedback/AnswerNotice'
import { t } from './i18n'
import { useWindows } from './windows'

/**
 * The notices in the top right corner, under the menu bar: what the editor has just to say (`toast`)
 * above a new answer to a report sent from here. Shown there rather than at the foot of the
 * drawing, where the bar of the tool in use covered them.
 */
export function Notices() {
  return (
    <div className="notices">
      <Toast />
      <AnswerNotice />
    </div>
  )
}

/** The message of `toast`, gone after a few seconds or when let go by its cross. */
function Toast() {
  const toast = useWindows((s) => s.toast)
  if (!toast) return null
  return (
    <div className="notice toast" role="status">
      <Info size={16} className="notice-icon" />
      <div className="notice-text">{toast}</div>
      <button className="icon-button" title={t('Dismiss')} aria-label={t('Dismiss')} onClick={() => useWindows.setState({ toast: null })}>
        <X size={14} />
      </button>
    </div>
  )
}
