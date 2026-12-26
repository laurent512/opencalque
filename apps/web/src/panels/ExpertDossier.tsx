import { useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CheckCheck, Gauge, LocateFixed } from 'lucide-react'
import { useBoard } from '../ai/board'
import { showCard, useChat } from '../ai/chat'
import { speakerOf, type SpeakerId } from '../ai/experts'
import type { Proposal } from '../ai/proposals'
import { approvalOrder, approveAll, speakerOfProposal, useReview } from '../ai/review'
import { useWork } from '../ai/work'
import { followWork } from '../canvas/AssistantLayer'
import { FLOATING, useFloating } from '../floating'
import { language, msg, t, tn } from '../i18n'
import { Tip } from '../Tip'
import { SpeakerIconOf, useWho } from './speakers'

/*
 * Who is in the conversation, at the head of the Assistant panel (§4.1 of the spec): a pill for each
 * speaker who said or proposed something. A click shows only what that one said and proposed; a
 * right-click opens its file: its proposals by state, the needs addressed to it and those it sent.
 * And the bar over the composer that approves every card waiting at once, in order.
 */

/** The speakers of the conversation, in the order they first spoke. */
function useSpeakers(): SpeakerId[] {
  const entries = useChat((s) => s.entries)
  return useMemo(() => {
    const seen: SpeakerId[] = []
    for (const e of entries) {
      if (e.role === 'user' || e.role === 'activity' || e.role === 'error') continue
      const who = e.speaker ?? 'assistant'
      if (!seen.includes(who)) seen.push(who)
    }
    // The Assistant first, the voice of the conversation; then the experts as they came in.
    return seen.includes('assistant') ? ['assistant', ...seen.filter((id) => id !== 'assistant')] : seen
  }, [entries])
}

/** The pills of who is in the conversation, shown once someone besides the Assistant is. */
export function ExpertFilter() {
  const speakers = useSpeakers()
  const [file, setFile] = useState<SpeakerId | null>(null)
  if (speakers.length < 2) return null
  return (
    <div className="expert-filter" role="toolbar" aria-label={t('Who is in the conversation')}>
      {speakers.map((id) => (
        <FilterPill key={id} id={id} open={file === id} onFile={(open) => setFile(open ? id : null)} />
      ))}
    </div>
  )
}

function FilterPill({ id, open, onFile }: { id: SpeakerId; open: boolean; onFile: (open: boolean) => void }) {
  const style = useWho(id)
  const on = useBoard((s) => s.filter === id)
  const waiting = useReview((s) => Object.values(s.proposals).filter((p) => speakerOfProposal(p) === id && p.status === 'proposed').length)
  const working = useWork((s) => !!s.cursors[id]?.active)
  const anchor = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={`filter-pill${on ? ' on' : ''}${working ? ' working' : ''}`}
        style={style}
        aria-pressed={on}
        title={on ? t('Show the whole conversation (right-click: its file)') : t('Show only what {who} said and proposed (right-click: its file)', { who: t(speakerOf(id).name) })}
        onClick={() => useBoard.setState({ filter: on ? null : id })}
        onContextMenu={(e) => {
          e.preventDefault()
          onFile(!open)
        }}
      >
        <SpeakerIconOf id={id} />
        {t(speakerOf(id).name)}
        {waiting > 0 && <span className="filter-count">{waiting}</span>}
      </button>
      {open && <Dossier id={id} anchor={anchor} close={() => onFile(false)} />}
    </>
  )
}

/** The states a speaker's proposals are listed under in its file. */
const GROUPS: { label: string; has: (p: Proposal) => boolean }[] = [
  { label: msg('Waiting'), has: (p) => p.status === 'proposed' || p.status === 'stale' },
  { label: msg('Applied'), has: (p) => p.status === 'applied' },
  { label: msg('Declined or undone'), has: (p) => p.status === 'declined' || p.status === 'undone' || p.status === 'failed' },
]

/** A speaker's file: its proposals by state, the needs addressed to it and those it sent. */
function Dossier({ id, anchor, close }: { id: SpeakerId; anchor: React.RefObject<HTMLButtonElement | null>; close: () => void }) {
  const card = useRef<HTMLDivElement>(null)
  const { style } = useFloating(true, close, anchor, card)
  const who = useWho(id)
  const proposals = useReview((s) => s.proposals)
  const needs = useBoard((s) => s.needs)
  const working = useWork((s) => !!s.cursors[id]?.active)
  const own = Object.values(proposals)
    .filter((p) => speakerOfProposal(p) === id && p.status !== 'replaced')
    .sort((a, b) => a.made - b.made)
  const toIt = Object.values(needs).filter((n) => n.to === id)
  const fromIt = Object.values(needs).filter((n) => n.from === id)
  const go = (proposal: string) => {
    close()
    useBoard.setState({ filter: null })
    requestAnimationFrame(() => showCard(proposal))
  }
  return createPortal(
    <div ref={card} className={`expert-dossier ${FLOATING}`} role="dialog" aria-label={t('File of {who}', { who: t(speakerOf(id).name) })} style={{ ...style, ...who }}>
      <div className="dossier-head">
        <SpeakerIconOf id={id} size={14} />
        <b>{t(speakerOf(id).name)}</b>
        <span className="faint">{t(speakerOf(id).does)}</span>
      </div>
      {working && (
        <button type="button" className="text-button" onClick={() => (close(), followWork(id))}>
          <LocateFixed size={12} aria-hidden />
          {t('Follow on the plan')}
        </button>
      )}
      {own.length === 0 && toIt.length === 0 && fromIt.length === 0 && <p className="hint">{t('Nothing proposed yet.')}</p>}
      {GROUPS.map((group) => {
        const list = own.filter(group.has)
        if (list.length === 0) return null
        return (
          <section key={group.label}>
            <h4>{t(group.label)}</h4>
            {list.map((p) => (
              <button key={p.id} type="button" className="dossier-row" onClick={() => go(p.id)}>
                <span className="dossier-title" title={p.title}>
                  {p.title}
                </span>
                {p.status === 'stale' && <span className="faint">{t('out of date')}</span>}
              </button>
            ))}
          </section>
        )
      })}
      {toIt.length > 0 && (
        <section>
          <h4>{t('Asked of it')}</h4>
          {toIt.map((n) => (
            <p key={n.id} className="dossier-need">
              <span className="faint">{t(speakerOf(n.from).name)} →</span> {n.what} <span className={`need-state ${n.status}`}>{n.status === 'done' ? t('answered') : t('waiting')}</span>
            </p>
          ))}
        </section>
      )}
      {fromIt.length > 0 && (
        <section>
          <h4>{t('It asked of others')}</h4>
          {fromIt.map((n) => (
            <p key={n.id} className="dossier-need">
              <span className="faint">→ {t(speakerOf(n.to).name)}</span> {n.what} <span className={`need-state ${n.status}`}>{n.status === 'done' ? t('answered') : t('waiting')}</span>
            </p>
          ))}
        </section>
      )}
    </div>,
    document.body,
  )
}

/**
 * Over the composer while two cards or more wait: how many, and Approve all, which approves them in
 * order (each after those it goes on from, else as they came) and stops at the first in conflict or
 * out of date, shown for the person to decide.
 */
export function WaitingBar() {
  const proposals = useReview((s) => s.proposals)
  const conflicts = useReview((s) => s.conflicts)
  const busy = useChat((s) => s.busy)
  const order = useMemo(() => approvalOrder(), [proposals])
  if (order.length < 2) return null
  const clashing = order.filter((p) => (conflicts[p.id] ?? []).length > 0).length
  const run = () => {
    const { stoppedAt } = approveAll()
    if (stoppedAt) requestAnimationFrame(() => showCard(stoppedAt))
  }
  return (
    <div className="assistant-waiting">
      <span>
        {tn(order.length, '{n} card waiting', '{n} cards waiting')}
        {clashing > 0 && <span className="faint"> · {tn(clashing, '{n} in conflict', '{n} in conflict')}</span>}
      </span>
      <button type="button" className="pill" disabled={busy} onClick={run} title={t('In order, each after those it goes on from; stops at the first in conflict or out of date')}>
        <CheckCheck size={12} aria-hidden />
        {t('Approve all')}
      </button>
    </div>
  )
}

/** A number of tokens, short: 1 234, 12.3 k, 1.2 M. */
function tokens(n: number): string {
  if (n < 10_000) return n.toLocaleString(language())
  if (n < 1_000_000) return `${(n / 1000).toLocaleString(language(), { maximumFractionDigits: 1 })} k`
  return `${(n / 1_000_000).toLocaleString(language(), { maximumFractionDigits: 1 })} M`
}

/**
 * What the models took, in tokens, at the head of the panel (§13.1 of the spec): for the last
 * request, speaker by speaker, and for the whole conversation. No price: it is the person's
 * contract. Shown once a service has said; the Claude CLI does not.
 */
export function TokenMeter() {
  const meter = useChat((s) => s.meter)
  if (meter.total.steps === 0) return null
  const speakers = Object.keys(meter.request) as SpeakerId[]
  const row = (label: ReactNode, used: { input: number; output: number; cacheRead?: number }, key: string) => (
    <tr key={key}>
      <th scope="row">{label}</th>
      <td>{tokens(used.input)}</td>
      <td className="faint">{used.cacheRead ? tokens(used.cacheRead) : '–'}</td>
      <td>{tokens(used.output)}</td>
    </tr>
  )
  return (
    <Tip
      tip={() => (
        <div className="token-meter">
          <table>
            <thead>
              <tr>
                <th />
                <th scope="col">{t('Read')}</th>
                <th scope="col">{t('from the cache')}</th>
                <th scope="col">{t('Written')}</th>
              </tr>
            </thead>
            <tbody>
              {speakers.map((id) => row(<SpeakerName id={id} />, meter.request[id]!, id))}
              {row(t('This conversation'), meter.total, 'total')}
            </tbody>
          </table>
          <p className="faint">{t('Tokens of the last request, speaker by speaker. What they cost depends on your plan.')}</p>
        </div>
      )}
    >
      <span className="token-meter-button" aria-label={t('Tokens used')}>
        <Gauge size={14} aria-hidden />
      </span>
    </Tip>
  )
}

function SpeakerName({ id }: { id: SpeakerId }) {
  const style = useWho(id)
  return (
    <span className="token-who" style={style}>
      <SpeakerIconOf id={id} size={11} />
      {t(speakerOf(id).name)}
    </span>
  )
}
