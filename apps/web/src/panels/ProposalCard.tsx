import { useMemo, useState } from 'react'
import { AlertTriangle, ChevronRight, ClipboardList, Eye, EyeOff, FileDown, FileText, Link2, Scale, ArrowLeftRight } from 'lucide-react'
import type { Document, Node } from '@opencalque/core'
import { zoomToSelection } from '../actions'
import { sendMessage } from '../ai/chat'
import { nodesOf, otherChanges, sheetOf, type Proposal } from '../ai/proposals'
import { approve, decline, failedReason, previewBoth, reopen, setDeclineReason, speakerOfProposal, togglePreview, useReview, waitsOn } from '../ai/review'
import type { Conflict } from '../ai/conflicts'
import { speakerOf } from '../ai/experts'
import { useShortcutLabel } from '../commands'
import { t, tn } from '../i18n'
import { select, useStore } from '../store'
import { kindOf } from '../ui'
import { describe } from './ProblemsPanel'
import { SpeakerIconOf, SpeakerPill, useWho } from './speakers'
import { exportSheet, openSheetPage, SheetPreview, SheetThumbnail } from './SheetCard'

/*
 * A proposal of the assistant in the conversation (`ai/proposals.ts`): whole while it waits for the
 * person, with what it changes counted by the app (never as the model says it), the problems it
 * makes, and Preview, Adjust, Decline and Approve; folded to one line once decided.
 */

/** How many kinds of thing a line of the summary names before "and n more". */
const KINDS_SHOWN = 6

/** The kinds of node in a list, each with how many: "Wall ×4, Door". */
function counted(doc: Document, nodes: Node[], also: Record<string, Node | null>): string {
  const counts = new Map<string, number>()
  for (const node of nodes) {
    const kind = kindOf(doc, node, also)
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  const all = [...counts].sort((a, b) => b[1] - a[1])
  const shown = all.slice(0, KINDS_SHOWN).map(([kind, n]) => (n > 1 ? `${kind} ×${n}` : kind))
  const rest = all.slice(KINDS_SHOWN).reduce((sum, [, n]) => sum + n, 0)
  return rest > 0 ? `${shown.join(', ')}, ${tn(rest, '{n} other', '{n} others')}` : shown.join(', ')
}

/** Lights on the plan what a line of a card is about, while the pointer is on it. */
const lights = (ids: string[]) => ({ onMouseEnter: () => useReview.setState({ lit: ids }), onMouseLeave: () => useReview.getState().lit === ids || useReview.setState({ lit: null }) })

/** What a proposal changes, line by line, as the app counts it. */
function Summary({ proposal, doc }: { proposal: Proposal; doc: Document }) {
  const { added, changed, removed } = nodesOf(proposal)
  const also = proposal.after.nodes ?? {}
  const others = otherChanges(proposal)
  const ids = useMemo(() => ({ added: added.map((n) => n.id), changed: changed.map((c) => c.after.id), removed: removed.map((n) => n.id) }), [proposal])
  return (
    <ul className="proposal-summary">
      {added.length > 0 && (
        <li {...lights(ids.added)}>
          <span className="proposal-sign added" aria-label={t('Added')}>
            +
          </span>
          {counted(doc, added, also)}
        </li>
      )}
      {changed.length > 0 && (
        <li {...lights(ids.changed)}>
          <span className="proposal-sign changed" aria-label={t('Changed')}>
            ~
          </span>
          {counted(
            doc,
            changed.map(({ after }) => after),
            also,
          )}
        </li>
      )}
      {removed.length > 0 && (
        <li {...lights(ids.removed)}>
          <span className="proposal-sign removed" aria-label={t('Removed')}>
            −
          </span>
          {counted(doc, removed, also)}
        </li>
      )}
      {others > 0 && (
        <li>
          <span className="proposal-sign changed">~</span>
          {tn(others, '{n} setting of the drawing (a layer, a material…)', '{n} settings of the drawing (layers, materials…)')}
        </li>
      )}
    </ul>
  )
}

/** What a proposal changes room by room (spec §8.3), each line lighting its things on the plan. */
function Rooms({ proposal, doc }: { proposal: Proposal; doc: Document }) {
  const rooms = proposal.rooms ?? []
  if (rooms.length < 2) return null
  const also = proposal.after.nodes ?? {}
  return (
    <ul className="proposal-rooms">
      {rooms.map((room) => {
        const nodes = room.ids.flatMap((id) => (also[id] ? [also[id]!] : []))
        return (
          <li key={room.name} {...lights(room.ids)}>
            <span className="proposal-room">{room.name || t('Outside the rooms')}</span>
            <span className="faint">{counted(doc, nodes, also)}</span>
          </li>
        )
      })}
    </ul>
  )
}

/** Why the expert proposes it, folded under its summary. */
function Why({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="proposal-why">
      <button type="button" className="assistant-thinking-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight size={12} className={open ? 'open' : undefined} aria-hidden />
        <span>{t('Why')}</span>
      </button>
      {open && <p>{text}</p>}
    </div>
  )
}

/** Why a declined proposal was declined, said by the person if they want: its speaker is told with the next message. */
function DeclineReason({ proposal }: { proposal: Proposal }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(proposal.declineReason ?? '')
  if (proposal.declineReason && !open)
    return (
      <span className="proposal-reason faint" title={proposal.declineReason}>
        “{proposal.declineReason}”
      </span>
    )
  if (!open)
    return (
      <button type="button" className="text-button" onClick={() => setOpen(true)} title={t('The expert is told with your next message')}>
        {t('Say why')}
      </button>
    )
  const done = () => {
    setDeclineReason(proposal.id, text)
    setOpen(false)
  }
  return (
    <input
      className="proposal-reason-field"
      autoFocus
      value={text}
      placeholder={t('Why? (optional)')}
      maxLength={500}
      onChange={(e) => setText(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === 'Enter') done()
        if (e.key === 'Escape') {
          e.stopPropagation()
          setOpen(false)
        }
      }}
    />
  )
}

/** Selects what an applied proposal added and changed, and shows it. */
function showApplied(proposal: Proposal): void {
  const { doc } = useStore.getState()
  const ids = Object.entries(proposal.after.nodes ?? {}).flatMap(([id, node]) => (node && doc.nodes[id] ? [id] : []))
  if (ids.length === 0) return
  select(ids)
  zoomToSelection()
}

/** Asks the expert who made a sheet to write its remarks again, from the plan as it is now: its views and tables follow the plan by themselves. */
const updateRemarks = (proposal: Proposal) => {
  const sheet = sheetOf(proposal)
  if (sheet) void sendMessage(t('Update the remarks of the sheet “{name}” from the plan as it is now.', { name: sheet.name }), [], { selection: false, quiet: true }, undefined, speakerOfProposal(proposal))
}

/** Asks the Assistant to arbitrate between two cards in conflict: it recommends, by its order of precedence, or has one made again. */
const arbitrate = (proposal: Proposal, other: Proposal) =>
  void sendMessage(t('Arbitrate between “{a}” ({whoA}) and “{b}” ({whoB}), which are in conflict.', { a: proposal.title, whoA: t(speakerOf(speakerOfProposal(proposal)).name), b: other.title, whoB: t(speakerOf(speakerOfProposal(other)).name) }), [], { selection: false, quiet: true }, undefined, 'assistant')

/** What a card says of a conflict with another waiting, the app's finding (§11 of the spec), with what to do about it. */
function ConflictLine({ proposal, conflict, doc }: { proposal: Proposal; conflict: Conflict; doc: Document }) {
  const other = useReview((s) => s.proposals[conflict.with])
  const both = useReview((s) => s.previewing === proposal.id && s.previewingWith === conflict.with)
  if (!other) return null
  const words = { title: other.title, who: t(speakerOf(speakerOfProposal(other)).name) }
  const said =
    conflict.kind === 'same'
      ? t('Touches the same objects as “{title}” ({who}).', words)
      : conflict.kind === 'place'
        ? t('Puts objects where “{title}” ({who}) puts its own.', words)
        : t('Together with “{title}” ({who}), it makes a problem: {problem}', { ...words, problem: conflict.problems?.[0] ? describe(doc, conflict.problems[0]) : '' })
  return (
    <div className="proposal-conflict" {...lights(conflict.ids)}>
      <p>
        <ArrowLeftRight size={12} aria-hidden />
        {said}
      </p>
      <div className="proposal-conflict-actions">
        <button type="button" className={`text-button${both ? ' on' : ''}`} aria-pressed={both} onClick={() => (both ? togglePreview(proposal.id) : previewBoth(proposal.id, other.id))}>
          <Eye size={12} aria-hidden />
          {t('See both')}
        </button>
        <button type="button" className="text-button" onClick={() => arbitrate(proposal, other)} title={t('The Assistant recommends which to keep, safety first, then your programme, use and looks')}>
          <Scale size={12} aria-hidden />
          {t('Ask for arbitration')}
        </button>
      </div>
    </div>
  )
}

/** Asks the assistant to make a proposal again on the drawing as it is now; the new one replaces it. */
const update = (proposal: Proposal) => void sendMessage(t('Make your proposal “{title}” again, on the drawing as it is now.', { title: proposal.title }), [], { selection: false, quiet: true }, proposal.id, speakerOfProposal(proposal))

export function ProposalCard({ id }: { id: string }) {
  const proposal = useReview((s) => s.proposals[id])
  const previewing = useReview((s) => s.previewing === id)
  const doc = useStore((s) => s.doc)
  const approveKey = useShortcutLabel('assistant.approve')
  const who = useWho(proposal ? speakerOfProposal(proposal) : 'assistant')
  // What it goes on from and is not applied yet: Approve waits for them.
  const waits = useReview((s) =>
    s.proposals[id]
      ? waitsOn(s.proposals[id])
          .map((p) => p.title)
          .join('\n')
      : '',
  )
  // The problems speak of what the proposal adds too.
  const withAdded = useMemo(() => (proposal ? ({ ...doc, nodes: { ...doc.nodes, ...Object.fromEntries(nodesOf(proposal).added.map((n) => [n.id, n])) } } as Document) : doc), [doc, proposal])
  const sheet = useMemo(() => (proposal ? sheetOf(proposal) : null), [proposal])
  const [sheetShown, setSheetShown] = useState(false)
  const conflicts = useReview((s) => s.conflicts[id])
  const overruler = useReview((s) => {
    const by = s.proposals[id]?.overruledBy
    return by && s.proposals[by]?.status === 'applied' ? s.proposals[by] : undefined
  })
  if (!proposal) return null
  const { status, title } = proposal
  const sheetWindow = sheet && sheetShown ? <SheetPreview proposal={proposal} onClose={() => setSheetShown(false)} /> : null

  // Decided: a quiet line, who first, then what; Ctrl+Z takes an approval back (the card waits again).
  const author = (
    <span className="proposal-line-who">
      <SpeakerIconOf id={speakerOfProposal(proposal)} size={11} />
      {t(speakerOf(speakerOfProposal(proposal)).name)}
    </span>
  )
  if (status === 'applied') {
    const line = (
      <div
        className="proposal-line applied"
        data-proposal={sheet ? undefined : id}
        tabIndex={sheet ? undefined : -1}
        style={who}
        onClick={sheet ? undefined : () => showApplied(proposal)}
        title={sheet ? undefined : t('Show what it added on the plan; Ctrl+Z takes it back out')}
      >
        {author}
        <span className="proposal-line-title">{title}</span>
        {!sheet && (
          <button
            type="button"
            className="text-button proposal-line-show"
            onClick={(e) => {
              e.stopPropagation()
              showApplied(proposal)
            }}
          >
            <Eye size={12} aria-hidden />
            {t('Show')}
          </button>
        )}
      </div>
    )
    if (!sheet) return line
    // A sheet once made: opened, exported, its remarks asked for again, on a row of their own.
    return (
      <div className="proposal-sheet-applied" data-proposal={id} tabIndex={-1} style={who}>
        {line}
        <div className="proposal-sheet-actions">
          <button type="button" className="text-button" onClick={() => openSheetPage(proposal)}>
            <FileText size={12} aria-hidden />
            {t('Open the page')}
          </button>
          <button type="button" className="text-button" onClick={() => exportSheet(proposal)}>
            <FileDown size={12} aria-hidden />
            {t('Export as PDF…')}
          </button>
          <button type="button" className="text-button" onClick={() => updateRemarks(proposal)} title={t('Ask for the remarks again, on the plan as it is now')}>
            {t('Update the remarks')}
          </button>
        </div>
      </div>
    )
  }
  if (status === 'declined' || status === 'undone' || status === 'replaced') {
    const state = status === 'declined' ? t('declined') : status === 'undone' ? t('applied, then undone') : t('replaced by the one below')
    return (
      <div className={`proposal-line ${status}`} data-proposal={id} tabIndex={-1} style={who}>
        {author}
        <span className="proposal-line-title" title={title}>
          {title}
        </span>
        <span className="proposal-line-state">{state}</span>
        {status === 'declined' && speakerOfProposal(proposal) !== 'assistant' && <DeclineReason proposal={proposal} />}
        {status !== 'replaced' && proposal.ops && (
          <button type="button" className="text-button" onClick={() => reopen(id)}>
            {status === 'declined' ? t('Open again') : t('Propose again')}
          </button>
        )}
      </div>
    )
  }
  if (status === 'failed') {
    return (
      <div className="proposal-line failed" data-proposal={id} tabIndex={-1} style={who}>
        {author}
        <AlertTriangle size={12} aria-hidden />
        <span className="proposal-line-title" title={failedReason(proposal)}>
          {t('Could not be applied: {reason}', { reason: failedReason(proposal) })}
        </span>
        <button type="button" className="text-button" onClick={() => update(proposal)}>
          {t('Update')}
        </button>
      </div>
    )
  }

  if (proposal.programme) {
    return (
      <div className="proposal-card programme" data-proposal={id} tabIndex={-1} style={who}>
        <div className="proposal-head">
          <SpeakerPill id={speakerOfProposal(proposal)} />
          <span className="proposal-state">
            <ClipboardList size={12} aria-hidden />
            {t('Programme')}
          </span>
        </div>
        <div className="proposal-title">{title}</div>
        <ul className="proposal-programme">
          {proposal.programme.map((need, i) => (
            <li key={i}>{need}</li>
          ))}
        </ul>
        <p className="faint proposal-programme-hint">{t('Approved, it is given to every expert.')}</p>
        <div className="proposal-actions">
          <span className="proposal-gap" />
          <button type="button" className="pill" onClick={() => decline(id)}>
            {t('Decline')}
          </button>
          <button type="button" className="pill active" onClick={() => approve(id)}>
            {t('Approve')}
          </button>
        </div>
      </div>
    )
  }

  const stale = status === 'stale'
  return (
    <div
      className={`proposal-card${stale ? ' stale' : ''}${previewing ? ' previewing' : ''}${conflicts && !stale ? ' in-conflict' : ''}`}
      data-proposal={id}
      tabIndex={-1}
      style={who}
      // Pointed at, its proposal is outlined on the plan, to find it there.
      onMouseEnter={() => !stale && useReview.setState({ hovered: id })}
      onMouseLeave={() => useReview.getState().hovered === id && useReview.setState({ hovered: null })}
    >
      <div className="proposal-head">
        <SpeakerPill id={speakerOfProposal(proposal)} />
        {/* What the card is, only when it is more than a proposal waiting. */}
        {(sheet || stale || conflicts) && (
          <span className="proposal-state">
            {sheet && !stale ? (
              <>
                <FileText size={12} aria-hidden />
                {t('Sheet to hand over · {name}', { name: sheet.name })}
              </>
            ) : stale ? (
              t('Out of date')
            ) : (
              t('In conflict')
            )}
          </span>
        )}
        {/* Seen on the plan or not: an eye, open while it is (a sheet, on a page of its own, opens large in a window). */}
        {!stale &&
          (sheet ? (
            <button type="button" className="proposal-eye" title={t('Preview')} aria-label={t('Preview')} onClick={() => setSheetShown(true)}>
              <Eye size={14} aria-hidden />
            </button>
          ) : (
            <button type="button" className={`proposal-eye${previewing ? ' on' : ''}`} aria-pressed={previewing} title={previewing ? t('Hide it on the plan') : t('Show it on the plan')} aria-label={t('Preview the proposal on the plan')} onClick={() => togglePreview(id)}>
              {previewing ? <Eye size={14} aria-hidden /> : <EyeOff size={14} aria-hidden />}
            </button>
          ))}
      </div>
      <div className="proposal-title">{title}</div>
      {sheet && !stale && <SheetThumbnail proposal={proposal} onOpen={() => setSheetShown(true)} />}
      {sheetWindow}
      {stale ? (
        <p className="proposal-stale">{overruler ? t('“{title}”, in conflict with it, was approved anyway.', { title: overruler.title }) : t('The drawing changed since: what it changes is no longer as it found it.')}</p>
      ) : (
        <>
          {proposal.summary && <p className="proposal-said">{proposal.summary}</p>}
          <Summary proposal={proposal} doc={doc} />
          <Rooms proposal={proposal} doc={doc} />
          {proposal.rationale && <Why text={proposal.rationale} />}
          {conflicts?.map((conflict) => (
            <ConflictLine key={conflict.with} proposal={proposal} conflict={conflict} doc={withAdded} />
          ))}
          {waits && (
            <p className="proposal-depends" title={waits}>
              <Link2 size={12} aria-hidden />
              {t('Goes on from “{title}”: approve that one first.', { title: waits.split('\n')[0] })}
            </p>
          )}
          {proposal.problems.length > 0 && (
            <ul className="proposal-problems">
              {proposal.problems.map((problem, i) => (
                <li key={i}>
                  <AlertTriangle size={12} aria-hidden />
                  {describe(withAdded, problem)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <div className="proposal-actions">
        {stale ? (
          <>
            <button type="button" className="pill" onClick={() => decline(id)}>
              {t('Decline')}
            </button>
            <button type="button" className="pill active" onClick={() => update(proposal)}>
              {t('Update')}
            </button>
          </>
        ) : (
          <>
            <span className="proposal-gap" />
            <button type="button" className="pill" onClick={() => decline(id)}>
              {t('Decline')}
            </button>
            <button type="button" className="pill active" disabled={waits !== ''} onClick={() => approve(id)} title={conflicts ? t('The cards in conflict with it go out of date') : approveKey ? `${t('Approve')} (${approveKey})` : undefined}>
              {conflicts ? t('Approve anyway') : t('Approve')}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
