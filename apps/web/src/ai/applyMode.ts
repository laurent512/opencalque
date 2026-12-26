import { msg } from '../i18n'
import type { ApplyMode } from '../prefs'

export { APPLY_MODES, type ApplyMode } from '../prefs'

/*
 * How much the Assistant and its experts may change without asking, chosen in the composer (a
 * shield, after the composer of Claude) and in Preferences › AI: everything applied at once, each
 * turn undone from its foot (the default, the owner's choice, as an assistant of code works), or
 * every change asked for. A third mode, approving the safe changes for the person, was taken out
 * (the owner's choice): two are told apart at a glance. No store and no DOM: tested alone.
 */

/** Each mode's name and what it does, for the person: said under its name in the list. */
export const APPLY_MODE: Record<ApplyMode, { name: string; does: string }> = {
  now: { name: msg('Full access'), does: msg('Everything is applied by itself; each request is undone from under it.') },
  approve: { name: msg('Ask for approval'), does: msg('Every change waits for your approval.') },
}

/** Whether a proposal is applied as it comes, in a mode. */
export const appliedAtOnce = (mode: ApplyMode): boolean => mode === 'now'
