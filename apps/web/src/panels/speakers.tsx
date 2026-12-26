import type { CSSProperties } from 'react'
import { ClipboardList, CookingPot, Droplets, Flame, Lightbulb, Ruler, Sofa, Sparkles, Trees, Zap, type LucideIcon } from 'lucide-react'
import { ASSISTANT, colorOf, expertsIn, inkOf, speakerOf, SPEAKERS, type Speaker, type SpeakerIcon, type SpeakerId } from '../ai/experts'
import { searchable } from '../search'
import { t } from '../i18n'
import { usePrefs } from '../prefs'
import { useTheme } from '../theme'

/*
 * How the Assistant and its experts look wherever they appear: an icon, a pastel colour (the
 * person's own when they chose one, Preferences › Assistant) and its ink, the same hue dark enough
 * to read on the panel (light enough on a dark theme). One place, so that the conversation, the
 * cards, the cursor and the notes agree.
 */

const ICONS: Record<SpeakerIcon, LucideIcon> = {
  sparkles: Sparkles,
  clipboard: ClipboardList,
  sofa: Sofa,
  ruler: Ruler,
  cooking: CookingPot,
  lightbulb: Lightbulb,
  flame: Flame,
  zap: Zap,
  droplets: Droplets,
  trees: Trees,
}

/** The background the ink must read on: the panel's, light or dark. */
const PANEL = { light: '#ffffff', dark: '#2c2c2c' }

/** A speaker's colour and ink, as the panel and the canvas use them. */
export function useSpeakerColors(id: SpeakerId): { color: string; ink: string } {
  const chosen = usePrefs((p) => p.ai.colors)
  const dark = useTheme((s) => s.dark)
  const color = colorOf(id, chosen)
  return { color, ink: inkOf(color, dark ? PANEL.dark : PANEL.light) }
}

/** The same outside React, for the canvas. */
export function speakerColors(id: SpeakerId, dark: boolean): { color: string; ink: string } {
  const color = colorOf(id, usePrefs.getState().ai.colors)
  return { color, ink: inkOf(color, dark ? PANEL.dark : PANEL.light) }
}

/**
 * The colour of a speaker as CSS variables for what is styled with them: `--who` its colour,
 * `--who-ink` its ink on the panel, `--who-on` its ink on its own colour (the text of its pill).
 */
export function useWho(id: SpeakerId): CSSProperties {
  const { color, ink } = useSpeakerColors(id)
  return { '--who': color, '--who-ink': ink, '--who-on': inkOf(color, color) } as CSSProperties
}

export function SpeakerIconOf({ id, size = 12 }: { id: SpeakerId; size?: number }) {
  const Icon = ICONS[speakerOf(id).icon]
  return <Icon size={size} aria-hidden />
}

/** A speaker's icon on a round of its colour (the welcome's team, the lists after `@`, the experts of a discussion). */
export function SpeakerDot({ id, size = 18 }: { id: SpeakerId; size?: number }) {
  const style = useWho(id)
  return (
    <span className="speaker-dot" style={{ ...style, width: size, height: size }}>
      <SpeakerIconOf id={id} size={Math.round(size * 0.6)} />
    </span>
  )
}

/** A speaker's name on a pill of its colour, its icon before it. */
export function SpeakerPill({ id }: { id: SpeakerId }) {
  const style = useWho(id)
  return (
    <span className="speaker-pill" style={style}>
      <SpeakerIconOf id={id} />
      {t(speakerOf(id).name)}
    </span>
  )
}

/** The words a speaker is found by after an `@`: its name in the person's language (whole, joined, and its first word), and its aliases. */
export function wordsOf(speaker: Speaker): string[] {
  const name = searchable(t(speaker.name))
  return [name.replace(/\s+/g, ''), name.split(/\s+/)[0], searchable(speaker.english).replace(/\s+/g, ''), ...speaker.aliases]
}

/** The speakers the person may write to: the Assistant and the experts not left out of the team in the preferences. */
export const speakersInTeam = (): readonly Speaker[] => [ASSISTANT, ...expertsIn({ off: usePrefs.getState().ai.expertsOff })]

/** The speaker an `@word` names, if one does, among `among` (every one, to show a mention; those in the team, to write to). */
export function speakerNamed(word: string, among: readonly Speaker[] = SPEAKERS): Speaker | null {
  const typed = searchable(word).replace(/[^\p{L}\p{N}]/gu, '')
  if (typed === '') return null
  return among.find((s) => wordsOf(s).includes(typed)) ?? null
}

/** The speakers of the team whose words start with what is typed after an `@`. */
export const speakersMatching = (word: string): Speaker[] => {
  const typed = searchable(word)
  return speakersInTeam().filter((s) => typed === '' || wordsOf(s).some((w) => w.startsWith(typed)) || searchable(t(s.name)).includes(typed))
}
