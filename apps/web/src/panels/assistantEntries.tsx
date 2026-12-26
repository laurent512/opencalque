import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ObjectText, readable, withObjects } from './objectText'
import { createPortal } from 'react-dom'
import { ArrowRight, Brain, Bug, Check, ChevronDown, ChevronRight, Circle, CircleDot, History, UserPlus, Wrench } from 'lucide-react'
import { sendMessage, useChat, type ChatEntry } from '../ai/chat'
import { setReport, useBoard, writeTo } from '../ai/board'
import { speakerOf, SPEAKERS, type SpeakerId } from '../ai/experts'
import { speakerOfProposal, useReview } from '../ai/review'
import type { PlanStep } from '../ai/team'
import { FLOATING, useFloating } from '../floating'
import { language, t, tn } from '../i18n'
import { historyOf } from '../ai/history'
import { select, useStore } from '../store'
import { zoomToSelection } from '../actions'
import { IconButton } from '../ui'
import { useWindows } from '../windows'
import { usePrefs } from '../prefs'
import { SpeakerIconOf, SpeakerPill, speakerNamed, useWho } from './speakers'

/*
 * What the experts add to the Assistant panel's conversation (spec §4): the header of a speaker,
 * a consultation folded to its summary once over, a need passed between trades, the rooms an
 * expert goes through, a report of what the app lacks, mentions in what the person wrote, the
 * "To" chip of the composer and the picker of experts it opens.
 */

/** The header over what a speaker says, when another spoke before: its icon on a pill of its colour, and its name. */
export function SpeakerHead({ id, to }: { id: SpeakerId; to?: boolean }) {
  return (
    <div className="speaker-head">
      {to && <span className="faint">{t('To')}</span>}
      <SpeakerPill id={id} />
    </div>
  )
}

/** What the person wrote, an `@name` in it shown as a pill of who it names (a mention, not whom it is sent to). */
export function MentionText({ text }: { text: string }) {
  const doc = useStore((s) => s.doc)
  // The objects of the drawing it names by their ids as chips, then the `@name`s in what is left.
  const mentions = (rest: string, key: string) =>
    rest.split(/(@[\p{L}\p{N}’'_-]+)/u).map((part, i) => {
      const named = part.startsWith('@') ? speakerNamed(part.slice(1)) : null
      return named ? <Mention key={`${key}-${i}`} id={named.id} /> : part
    })
  return <>{withObjects(text, doc, mentions)}</>
}

function Mention({ id }: { id: SpeakerId }) {
  const style = useWho(id)
  return (
    <span className="speaker-mention" style={style}>
      @{t(speakerOf(id).name)}
    </span>
  )
}

/** The first line of what an expert last said in a consultation, for the block folded. */
const LINE = 140
export function lastWords(entries: ChatEntry[]): string {
  const reply = [...entries].reverse().find((e) => e.role === 'assistant')
  const line = (reply?.text ?? '').replace(/[*_#`>]/g, '').trim().split('\n')[0] ?? ''
  return line.length > LINE ? `${line.slice(0, LINE)}…` : line
}

/**
 * A need one trade sent another, in the expert's part: a line of whom it went to and whether it was
 * met. The Assistant passes it on itself; there is no Ask under the turn any more (the owner's choice).
 */
export function NeedLine({ id }: { id: string }) {
  const need = useBoard((s) => s.needs[id])
  const doc = useStore((s) => s.doc)
  if (!need) return null
  const to = speakerOf(need.to)
  return (
    <div className={`need-line ${need.status}`}>
      <ArrowRight size={11} aria-hidden />
      <strong className="need-to">{t(to.name)}</strong>
      <span className="need-what" title={readable(need.what, doc)}>
        <ObjectText text={need.what} />
      </span>
      <span className="need-state">{need.status === 'done' ? t('met') : t('waiting')}</span>
    </div>
  )
}

/** The rooms an expert said it goes through, each ticked as it leaves its note there. */
export function PlanList({ steps }: { steps: PlanStep[] }) {
  const done = steps.filter((s) => s.state === 'done').length
  return (
    <div className="plan-list">
      <div className="plan-count faint">{tn(steps.length, '{done} of {n} room', '{done} of {n} rooms', { done })}</div>
      <ul>
        {steps.map((step, i) => (
          <li key={i} className={step.state}>
            {step.state === 'done' ? <Check size={11} aria-hidden /> : step.state === 'doing' ? <CircleDot size={11} aria-hidden /> : <Circle size={11} aria-hidden />}
            <span className="plan-room">{step.room}</span>
            {step.note ? <span className="plan-note">{step.note}</span> : step.focus && <span className="plan-note faint">{step.focus}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Writes what an expert could not do as a report for the Feedback window, for the person to read and send (spec §12). */
function reportText(report: { title: string; what: string; why: string; tried?: string; speaker: SpeakerId }): string {
  const lines = [report.what, '', `${t('Why it is needed')}: ${report.why}`]
  if (report.tried) lines.push('', `${t('What was tried')}: ${report.tried}`)
  lines.push('', t('Found by an expert of the Assistant: {expert}.', { expert: t(speakerOf(report.speaker).name) }))
  return lines.join('\n')
}

/** Something the app cannot do yet, that an expert met: the person can send it to the developers, through Feedback, or put it off. */
export function ReportCard({ id }: { id: string }) {
  const report = useBoard((s) => s.reports[id])
  const style = useWho(report?.speaker ?? 'assistant')
  if (!report) return null
  if (report.status !== 'open') {
    return (
      <div className="proposal-line report-line" style={style}>
        <Bug size={12} aria-hidden />
        <span className="proposal-line-title" title={report.title}>
          {report.title}
        </span>
        <span className="proposal-line-state">{report.status === 'sent' ? t('reported') : t('not reported')}</span>
        {report.status === 'later' && (
          <button type="button" className="text-button" onClick={() => setReport(id, { status: 'open' })}>
            {t('Report')}
          </button>
        )}
      </div>
    )
  }
  const prepare = () => {
    useWindows.setState({ feedbackOpen: true, feedbackReport: null, feedbackDraft: { kind: 'idea', title: report.title, description: reportText(report) } })
    setReport(id, { status: 'sent' })
  }
  return (
    <div className="report-card" style={style}>
      <div className="proposal-head">
        <span className="proposal-who">
          <Bug size={12} aria-hidden />
          {t('The app cannot do this yet')}
        </span>
      </div>
      <div className="proposal-title">{report.title}</div>
      <p className="report-what">{report.what}</p>
      <p className="report-why faint">{report.why}</p>
      <div className="proposal-actions">
        <span className="proposal-gap" />
        <button type="button" className="pill" onClick={() => setReport(id, { status: 'later' })}>
          {t('Not now')}
        </button>
        <button type="button" className="pill active" onClick={prepare} title={t('Opens Feedback with the report written, for you to read before sending it')}>
          {t('Prepare the report')}
        </button>
      </div>
    </div>
  )
}

/** Asks the Assistant to bring an expert in on what is being discussed (`/invite`, Bring in on the picker). */
export const invite = (id: SpeakerId) => void sendMessage(t('Bring in this expert on what we are discussing: {expert}.', { expert: t(speakerOf(id).name) }), [], { selection: true, quiet: true }, undefined, 'assistant')

/** How many proposals of a speaker wait for the person, and whether it spoke in this conversation. */
function useTaken(): Record<string, { spoke: boolean; waiting: number }> {
  const entries = useChat((s) => s.entries)
  const proposals = useReview((s) => s.proposals)
  const taken: Record<string, { spoke: boolean; waiting: number }> = {}
  for (const e of entries) if (e.speaker && e.role !== 'user') taken[e.speaker] = { spoke: true, waiting: 0 }
  for (const p of Object.values(proposals)) {
    const who = speakerOfProposal(p)
    if (p.status !== 'proposed') continue
    taken[who] = { spoke: true, waiting: (taken[who]?.waiting ?? 0) + 1 }
  }
  return taken
}

/** One row of the picker, in its speaker's colours. */
function PickerRow(props: { id: SpeakerId; to: SpeakerId; busy: boolean; taken?: { spoke: boolean; waiting: number }; onHover: (top: number) => void; close: () => void }) {
  const { id, to, busy, taken, onHover, close } = props
  const style = useWho(id)
  const s = speakerOf(id)
  return (
    <div className={`expert-row${id === to ? ' active' : ''}`} style={style} onMouseEnter={(e) => onHover(e.currentTarget.offsetTop)}>
      <button
        type="button"
        className="expert-pick"
        aria-current={id === to ? 'true' : undefined}
        onClick={() => {
          writeTo(id)
          close()
        }}
      >
        <span className="expert-icon">
          <SpeakerIconOf id={id} size={14} />
        </span>
        <span className="expert-name">{t(s.name)}</span>
        {taken?.waiting ? <span className="expert-taken">{tn(taken.waiting, '{n} waiting', '{n} waiting')}</span> : taken?.spoke ? <span className="expert-taken faint">{t('here')}</span> : null}
        {id === to && <Check className="expert-chosen" size={13} aria-hidden />}
      </button>
      {id !== 'assistant' && (
        <button
          type="button"
          className="expert-invite"
          disabled={busy}
          title={t('Bring in on what is being discussed: {expert}', { expert: t(s.name) })}
          aria-label={t('Bring in on what is being discussed: {expert}', { expert: t(s.name) })}
          onClick={() => {
            close()
            invite(id)
          }}
        >
          <UserPlus size={13} />
        </button>
      )}
    </div>
  )
}

/**
 * Whom the next message goes to, at the start of the composer's buttons: the Assistant unless the
 * person chose an expert. A click opens the list of them, above it, each with its icon in its
 * colour, what it does said beside the row pointed at (the owner's choice, after the composer of
 * Claude). After a message it stays on whom it was sent to, so that the talk goes on with them
 * (spec §4.2); Escape in the empty field goes back to the Assistant.
 */
export function ToChip() {
  const to = useBoard((s) => s.to)
  const open = useBoard((s) => s.picking)
  const busy = useChat((s) => s.busy)
  const style = useWho(to)
  const chip = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const [aside, setAside] = useState<{ id: SpeakerId; top: number } | null>(null)
  const close = () => {
    useBoard.setState({ picking: false })
    setAside(null)
  }
  const { closing, style: place } = useFloating(open, close, chip, card)
  const taken = useTaken()
  const off = usePrefs((p) => p.ai.expertsOff)
  const team = useMemo(() => SPEAKERS.filter((s) => !off.includes(s.id)), [off])
  return (
    <>
      <button
        ref={chip}
        type="button"
        className={`to-chip-who${to === 'assistant' ? '' : ' expert'}`}
        style={style}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t('Whom your message goes to: the Assistant, or one of its experts')}
        onClick={() => {
          if (closing.current) return
          useBoard.setState({ picking: !open })
        }}
      >
        <SpeakerIconOf id={to} size={13} />
        <span className="select-value">{t(speakerOf(to).name)}</span>
        <ChevronDown className="select-chevron" size={12} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div ref={card} className={`expert-picker ${FLOATING}`} role="dialog" aria-label={t('Experts')} style={place} onMouseLeave={() => setAside(null)}>
            {team.map((s) => (
              <PickerRow key={s.id} id={s.id} to={to} busy={busy} taken={taken[s.id]} onHover={(top) => setAside({ id: s.id, top })} close={close} />
            ))}
            {aside && (
              <div className={`expert-aside${(('left' in place ? place.left : 0) ?? 0) > window.innerWidth / 2 ? ' before' : ''}`} style={{ top: aside.top }} aria-hidden>
                {t(speakerOf(aside.id).does)}
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  )
}

/** The date of a mark, short. */
function shortDate(at: string): string {
  const date = new Date(at)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(language(), { day: 'numeric', month: 'short' })
}

/**
 * The history of the experts, from the clock of the panel's head: every proposal approved in the
 * drawing, latest first, by who made it, read from what it added and changed (`origin`, spec
 * §10.1). A click selects what it added and changed that is still there.
 */
export function ExpertsHistory() {
  const doc = useStore((s) => s.doc)
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLSpanElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const close = () => setOpen(false)
  const { closing, style } = useFloating(open, close, anchor, card)
  const groups = useMemo(() => (open ? historyOf(doc) : []), [open, doc])
  // Worked out again only when the drawing changes, not at every change of the editor.
  const any = useMemo(() => Object.values(doc.nodes).some((n) => n.origin), [doc])
  if (!any) return null
  const show = (ids: string[]) => {
    const here = ids.filter((id) => useStore.getState().doc.nodes[id])
    if (here.length === 0) return
    select(here)
    zoomToSelection()
  }
  return (
    <span ref={anchor}>
      <IconButton title={t('History of the experts')} pressed={open} onClick={() => !closing.current && setOpen(!open)}>
        <History size={14} />
      </IconButton>
      {open &&
        createPortal(
          <div ref={card} className={`experts-history ${FLOATING}`} role="dialog" aria-label={t('History of the experts')} style={style}>
            {groups.length === 0 && <p className="hint">{t('Nothing approved yet.')}</p>}
            {groups.map((g) => (
              <button key={`${g.speaker}${g.at}${g.title}`} type="button" className="history-row" onClick={() => show([...g.added, ...g.changed])}>
                <SpeakerPill id={g.speaker} />
                <span className="history-title" title={g.title}>
                  {g.title || t('Changes to the drawing')}
                </span>
                <span className="faint">
                  {g.added.length > 0 && `+${g.added.length}`}
                  {g.changed.length > 0 && ` ~${g.changed.length}`} · {shortDate(g.at)}
                </span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </span>
  )
}

/** A time as long as a turn takes, in the person's words: "42 s", "6 min 59 s". */
export function durationOf(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return s < 60 ? t('{s} s', { s }) : t('{m} min {s} s', { m: Math.floor(s / 60), s: s % 60 })
}

/**
 * A line of the work of a turn, as an assistant of code shows it (the owner's choice, after Orca):
 * quiet, an icon on its left, the chevron that opens it seen only under the pointer.
 */
function TimelineRow({ icon, children, open, onToggle, live = false }: { icon: ReactNode; children: ReactNode; open?: boolean; onToggle?: () => void; live?: boolean }) {
  const inner = (
    <>
      <span className="timeline-icon" aria-hidden>
        {icon}
      </span>
      <span className="timeline-words">{children}</span>
      {onToggle && <ChevronRight size={13} className={`timeline-chevron${open ? ' open' : ''}`} aria-hidden />}
    </>
  )
  const cls = `timeline-row${live ? ' live' : ''}`
  return onToggle ? (
    <button type="button" className={cls} aria-expanded={open} onClick={onToggle}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  )
}

/**
 * What a model thought: "Thinking…" while it does, then "Thought for 12 s"; none of its words show
 * until a click opens them (the owner's choice: a few lines of it said too little to be read and
 * moved too much to be ignored).
 */
export function ThoughtRow({ entry, live }: { entry: ChatEntry; live: boolean }) {
  const [open, setOpen] = useState(false)
  const seconds = entry.at !== undefined && entry.until !== undefined ? Math.max(1, Math.round((entry.until - entry.at) / 1000)) : null
  const label = live ? t('Thinking…') : seconds ? t('Thought for {time}', { time: durationOf(seconds) }) : t('Thought')
  return (
    <div className="assistant-entry thinking">
      <TimelineRow icon={<Brain size={14} />} open={open} onToggle={entry.text.trim() ? () => setOpen(!open) : undefined} live={live}>
        {label}
      </TimelineRow>
      {open && <div className="assistant-thinking-text">{entry.text}</div>}
    </div>
  )
}

/** The wait for a model's thinking before any of it came: its line, still. */
export function ThoughtToCome() {
  return (
    <div className="assistant-entry thinking" role="status">
      <TimelineRow icon={<Brain size={14} />} live>
        {t('Thinking…')}
      </TimelineRow>
    </div>
  )
}

/**
 * What the tools of one step did, on one line: "Added 25 objects and looked at the drawing", the
 * same line twice counted (×2). Each line is a sentence of its own in the locales: the next ones
 * are joined in lower case.
 */
export function ToolsRow({ texts }: { texts: string[] }) {
  const counted: { text: string; n: number }[] = []
  for (const text of texts) {
    const last = counted.at(-1)
    if (last?.text === text) last.n++
    else counted.push({ text, n: 1 })
  }
  const lang = language()
  const said = counted.map(({ text, n }, i) => {
    const words = i === 0 ? text : `${text.charAt(0).toLocaleLowerCase(lang)}${text.slice(1)}`
    return n > 1 ? `${words} ×${n}` : words
  })
  const line = said.length === 1 ? said[0] : said.length === 2 ? t('{a} and {b}', { a: said[0], b: said[1] }) : t('{list} and {last}', { list: said.slice(0, -1).join(', '), last: said.at(-1)! })
  return <TimelineRow icon={<Wrench size={14} />}>{line}</TimelineRow>
}

/** How long a turn worked: ticking while it works ("Working for 42 s"), then a line that folds its work ("Worked for 6 min 59 s"). */
export function TurnStatus({ since, worked, ended, open, onToggle }: { since?: number; worked?: number; ended?: 'stopped' | 'failed'; open?: boolean; onToggle?: () => void }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (worked !== undefined) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [worked])
  if (worked === undefined) {
    if (since === undefined) return null
    return <div className="turn-status">{t('Working for {time}', { time: durationOf((now - since) / 1000) })}</div>
  }
  const time = durationOf(worked)
  const words = ended === 'stopped' ? t('Stopped after {time}', { time }) : ended === 'failed' ? t('Failed after {time}', { time }) : t('Worked for {time}', { time })
  return (
    <button type="button" className="turn-status" aria-expanded={open} onClick={onToggle} title={open ? t('Fold what it did') : t('Show what it did')}>
      {words}
      <ChevronRight size={13} className={`timeline-chevron${open ? ' open' : ''}`} aria-hidden />
    </button>
  )
}
