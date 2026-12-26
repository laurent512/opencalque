import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Hand, ShieldCheck, type LucideIcon } from 'lucide-react'
import { APPLY_MODE, APPLY_MODES, type ApplyMode } from '../ai/applyMode'
import { FLOATING, useFloating } from '../floating'
import { t } from '../i18n'
import { setAiPrefs, usePrefs } from '../prefs'

const ICON: Record<ApplyMode, LucideIcon> = { now: ShieldCheck, approve: Hand }

/**
 * How much the Assistant and its experts may change without asking, a shield among the composer's
 * buttons (the owner's choice, after the composer of Claude): a click lists the modes above it,
 * each with what it does under its name. Full access, the default, is no longer drawn in the colour
 * of a warning: each request is undone from under it.
 * The same setting as Preferences › AI › Apply its changes.
 */
export function ApplyModeButton() {
  const mode = usePrefs((p) => p.ai.apply)
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const close = () => setOpen(false)
  const { closing, style } = useFloating(open, close, button, card)
  const Icon = ICON[mode]
  return (
    <>
      <button
        ref={button}
        type="button"
        className="apply-mode"
        title={`${t('What the Assistant may change without asking')}: ${t(APPLY_MODE[mode].name)}`}
        aria-label={t('What the Assistant may change without asking')}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => !closing.current && setOpen(!open)}
      >
        <Icon size={14} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div ref={card} className={`apply-modes ${FLOATING}`} role="dialog" aria-label={t('What the Assistant may change without asking')} style={style}>
            {APPLY_MODES.map((m) => {
              const ModeIcon = ICON[m]
              return (
                <button
                  key={m}
                  type="button"
                  className={`apply-mode-row${m === mode ? ' active' : ''}`}
                  aria-current={m === mode ? 'true' : undefined}
                  onClick={() => {
                    if (m !== mode) setAiPrefs({ apply: m })
                    close()
                  }}
                >
                  <span className="apply-mode-dot" aria-hidden />
                  <ModeIcon size={15} aria-hidden />
                  <span className="apply-mode-words">
                    <span className="apply-mode-name">{t(APPLY_MODE[m].name)}</span>
                    <span className="apply-mode-does">{t(APPLY_MODE[m].does)}</span>
                  </span>
                </button>
              )
            })}
          </div>,
          document.body,
        )}
    </>
  )
}
