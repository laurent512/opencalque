import { useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, CornerDownRight, RotateCcw, Undo2 } from 'lucide-react'
import { rootOf } from '@opencalque/core'
import { goTo } from '../actions/instances'
import { zoomToSelection } from '../actions/view'
import { useChat, type ChatEntry } from '../ai/chat'
import { speakerOf, type SpeakerId } from '../ai/experts'
import { speakerOfProposal, undoTogether, useReview } from '../ai/review'
import { mergeChanges, nodesOf, sheetOf, type Proposal } from '../ai/proposals'
import { toast } from '../windows'
import { useWork } from '../ai/work'
import { t } from '../i18n'
import { lastWords, MentionText, NeedLine, ReportCard, SpeakerHead, ThoughtToCome, ToolsRow, TurnStatus } from './assistantEntries'
import { ObjectText, readable } from './objectText'
import { select, useStore } from '../store'
import { ProposalCard } from './ProposalCard'
import { SpeakerDot, SpeakerIconOf, useWho } from './speakers'

/*
 * The conversation of the Assistant panel as a person reads it (the owner's design, December
 * 2026): one request, one turn. A turn has one voice, the Assistant's (or the expert's the person
 * wrote to), named at its head; an expert it brought in answers in the thread, in its colour, and
 * two or more brought in are a discussion, one block of their rounds, folded on a line of each,
 * unfolded on who said what to whom (the owner's choice);
 * then, at the foot of the turn: the cards to decide on, if any, and one line of what it changed,
 * with Undo (the owner's choice, as an assistant of code shows its edits); ↺ beside a message puts
 * the drawing back as it was before it. What a button of the panel sends (Arbitrate, Update) is not
 * drawn as a message of the person: it goes on the turn it acts on.
 */

/** One thing a turn shows in its body, in the order it came. */
type Item = { kind: 'entry'; entry: ChatEntry; index: number } | { kind: 'part'; part: Part } | { kind: 'action'; entry: ChatEntry; index: number }

/** An expert's part of a turn: brought in by the Assistant (`head` a 'consult') or asked by the person from a button (`head` a quiet message). */
interface Part {
  speaker: SpeakerId
  head: ChatEntry
  index: number
  inner: { entry: ChatEntry; index: number }[]
}

interface Turn {
  key: number
  /** What the person wrote; none for what came before any message, or a turn a button began. */
  user?: ChatEntry
  /** The voice of the turn: whom the person wrote to. */
  author: SpeakerId
  items: Item[]
  /** The cards made in it and the reports, by their ids, in the order they came. */
  cards: string[]
  reports: string[]
}

/** The turns of a conversation (`thread`'s first half): entries gathered by request. */
function turnsOf(entries: ChatEntry[]): Turn[] {
  const inner = new Map<string, { entry: ChatEntry; index: number }[]>()
  const consults = new Set(entries.flatMap((e) => (e.role === 'consult' && e.id ? [e.id] : [])))
  entries.forEach((entry, index) => entry.within && consults.has(entry.within) && inner.set(entry.within, [...(inner.get(entry.within) ?? []), { entry, index }]))
  const turns: Turn[] = []
  let turn: Turn | null = null
  // The part each expert speaks into in the current turn, when it is not the turn's voice.
  let parts = new Map<SpeakerId, Part>()
  const start = (key: number, author: SpeakerId, user?: ChatEntry): Turn => {
    const made: Turn = { key, user, author, items: [], cards: [], reports: [] }
    turns.push(made)
    parts = new Map()
    return made
  }
  /** What comes to the foot of the turn rather than where it was said. */
  const gathered = (into: Turn, entry: ChatEntry): boolean => {
    if (entry.role === 'proposal') into.cards.push(entry.text)
    else if (entry.role === 'report') into.reports.push(entry.text)
    else return false
    return true
  }
  entries.forEach((entry, index) => {
    if (entry.within && consults.has(entry.within)) return
    if (entry.role === 'user' && !entry.quiet) {
      turn = start(index, entry.speaker ?? 'assistant', entry)
      return
    }
    const here: Turn = turn ?? (turn = start(index, 'assistant'))
    if (entry.role === 'user') {
      // Sent by a button: to an expert other than the voice, a part of its own; else a line of what was asked.
      const to = entry.speaker ?? 'assistant'
      if (to !== here.author) {
        const part: Part = { speaker: to, head: entry, index, inner: [] }
        parts.set(to, part)
        here.items.push({ kind: 'part', part })
      } else here.items.push({ kind: 'action', entry, index })
      return
    }
    if (entry.role === 'consult') {
      const part: Part = { speaker: entry.speaker ?? 'assistant', head: entry, index, inner: [] }
      for (const one of inner.get(entry.id ?? '') ?? []) {
        if (!gathered(here, one.entry)) part.inner.push(one)
      }
      here.items.push({ kind: 'part', part })
      return
    }
    if (gathered(here, entry)) return
    const who = entry.speaker ?? 'assistant'
    const app = entry.role === 'activity' || entry.role === 'error'
    const part = parts.get(who)
    if (part && !app) part.inner.push({ entry, index })
    else if (app || who === here.author) here.items.push({ kind: 'entry', entry, index })
    else {
      // An expert speaking in a turn not its own, unasked: still its own part.
      const made: Part = { speaker: who, head: entry, index, inner: [{ entry, index }] }
      parts.set(who, made)
      here.items.push({ kind: 'part', part: made })
    }
  })
  return turns
}

/**
 * The conversation drawn by turns; `render` draws one entry (a reply, thinking, a note, a plan of
 * rooms). Filtered on one speaker: the turns it is in, and in them only what it said and made.
 */
export function thread(entries: ChatEntry[], busy: boolean, filter: SpeakerId | null, render: (entry: ChatEntry, key: number, live: boolean) => ReactNode): ReactNode[] {
  const last = entries.length - 1
  const turns = turnsOf(entries)
  // The cards of each turn and every turn after it: what ↺ on its message undoes.
  const from = turns.map((_, n) => turns.slice(n).flatMap((turn) => turn.cards))
  return turns.flatMap((turn, n) => {
    const live = busy && n === turns.length - 1
    let { items, cards, reports } = turn
    if (filter) {
      const mine = (id: string) => {
        const proposal = useReview.getState().proposals[id]
        return proposal ? speakerOfProposal(proposal) === filter : false
      }
      items = filter === turn.author ? items.filter((item) => item.kind !== 'part') : items.filter((item) => item.kind === 'part' && item.part.speaker === filter)
      cards = cards.filter(mine)
      reports = filter === turn.author ? reports : []
      if (items.length === 0 && cards.length === 0) return []
    }
    return [<TurnView key={turn.key} turn={turn} items={items} cards={cards} reports={reports} live={live} rewind={from[n]} thinking={live && entries[last]?.role === 'thinking'} render={(e, i) => render(e, i, busy && i === last)} />]
  })
}

function TurnView({ turn, items, cards, reports, live, rewind, thinking, render }: { turn: Turn; items: Item[]; cards: string[]; reports: string[]; live: boolean; rewind: string[]; thinking: boolean; render: (entry: ChatEntry, key: number) => ReactNode }) {
  const style = useWho(turn.author)
  const parts = items.flatMap((item) => (item.kind === 'part' ? [item.part] : []))
  // A part a button began works while its turn does, if it is the last one.
  const works = (part: Part) => (part.head.role === 'consult' ? !part.head.done : live && part === parts.at(-1))
  // While an expert works, its part says so; else the voice of the turn does, below what it said.
  const expertWorks = parts.some(works)
  // Two experts or more in a turn are a discussion, one block where the first came in; one expert answers in the thread.
  const together = new Set(parts.map((part) => part.speaker)).size > 1
  const runs = runsOf(items, turn.author)
  // The voice at work says so in its bubble: the last one when that is what came last, else a new one.
  const voiceWorks = live && !expertWorks
  const lastRun = runs.at(-1)
  const inBubble = voiceWorks && Array.isArray(lastRun)
  // Once done, its work folds under how long it took, its answers shown (the owner's choice, after Orca); a click opens it.
  const [open, setOpen] = useState(false)
  const worked = live ? undefined : turn.user?.worked
  const folded = worked !== undefined && !open
  const lastBubble = runs.findLastIndex((run) => Array.isArray(run))
  // What a button sent goes on the turn: the clock starts at the latest request.
  const since = [turn.user, ...items.flatMap((item) => (item.kind === 'action' ? [item.entry] : []))].reduce<number | undefined>((at, e) => (e?.at !== undefined && (at === undefined || e.at > at) ? e.at : at), undefined)
  return (
    // The turn in the colour of its voice: the Assistant's bubbles are of its own colour, as an expert's answer is of its.
    <div className="assistant-turn" style={style}>
      {turn.user && (
        <div className="turn-ask">
          {turn.author !== 'assistant' && <SpeakerHead id={turn.author} to />}
          <div className="turn-ask-row">
            <Rewind ids={rewind} busy={live} />
            {render(turn.user, turn.key)}
          </div>
        </div>
      )}
      {worked !== undefined && <TurnStatus worked={worked} ended={turn.user?.ended} open={open} onToggle={() => setOpen(!open)} />}
      {runs.map((run, n) =>
        Array.isArray(run) ? (
          folded ? (
            // Folded, the voice says only its answer, the last thing it wrote.
            n === lastBubble && run.at(-1)?.entry.role === 'assistant' ? <VoiceBubble key={run[0].index} id={turn.author} working={false} thinking={false} entries={run.slice(-1)} render={render} /> : null
          ) : (
            <VoiceBubble key={run[0].index} id={turn.author} working={inBubble && run === lastRun} thinking={thinking} entries={run} render={render} />
          )
        ) : run.kind === 'part' ? (
          !together ? (
            <ExpertAnswer key={run.part.index} part={run.part} working={works(run.part)} folded={folded} render={render} />
          ) : run.part === parts[0] ? (
            <Discussion key={run.part.index} parts={parts} works={works} render={render} />
          ) : null
        ) : run.kind === 'action' ? (
          <div key={run.index} className="turn-action">
            <CornerDownRight size={12} aria-hidden />
            <MentionText text={run.entry.text} />
          </div>
        ) : (
          render(run.entry, run.index)
        ),
      )}
      {voiceWorks && !inBubble && <VoiceBubble id={turn.author} working thinking={thinking} entries={[]} render={render} />}
      {live && <TurnStatus since={since} />}
      <TurnFoot cards={cards} reports={reports} live={live} />
    </div>
  )
}

/** What the voice of a turn says, in its bubble: its replies, its thinking, and the steps of its tools between them. */
const SAID = new Set<ChatEntry['role']>(['assistant', 'thinking', 'activity'])

/** The items of a turn with what the voice said in a row gathered into one bubble (an array), the rest as they were. */
function runsOf(items: Item[], voice: SpeakerId): (Item | { entry: ChatEntry; index: number }[])[] {
  const runs: (Item | { entry: ChatEntry; index: number }[])[] = []
  for (const item of items) {
    const said = item.kind === 'entry' && SAID.has(item.entry.role) && (item.entry.role === 'activity' || (item.entry.speaker ?? 'assistant') === voice)
    const last = runs.at(-1)
    if (!said) runs.push(item)
    else if (Array.isArray(last)) last.push({ entry: item.entry, index: item.index })
    else runs.push([{ entry: item.entry, index: item.index }])
  }
  return runs
}

/**
 * The voice's bubble, of its colour, its name at its head (a spinner instead of its icon while it
 * works): what it said in a row, its thinking folded and the steps of its tools as quiet lines
 * between its replies, and while it works, what its cursor says it does on its last line. One bubble
 * from the start (the owner's choice): "Thinking…" waits in it as the folded thinking that comes
 * in its place looks, rather than beside the name on a line of its own.
 */
function VoiceBubble({ id, working, thinking, entries, render }: { id: SpeakerId; working: boolean; thinking: boolean; entries: { entry: ChatEntry; index: number }[]; render: (entry: ChatEntry, key: number) => ReactNode }) {
  const doing = useWork((s) => (working ? s.cursors[id]?.label : undefined))
  return (
    <div className="voice-bubble">
      <div className="voice-bubble-head">
        <NameOf id={id} working={working} />
      </div>
      {said(entries, render, working)}
      {/* Only the wait for its thinking: what it does is a line of its own as it is done, and the cursor's words, a little behind, said it out of order. */}
      {working && !thinking && doing === t('Thinking…') && <ThoughtToCome />}
    </div>
  )
}

/**
 * What a speaker said in a row, as an assistant of code shows its work (the owner's choice, after
 * Orca): its thinking a line with a brain, what the tools of a step did one line with a wrench
 * ("Added 25 objects and looked at the drawing"), what it wrote between them as text set in line
 * with those lines' words; its answer, the last reply once it is done, as it is. While it works,
 * what it writes is a step from its first word. A step of its model is an entry of its own (`step`
 * in `ai/chat.ts`). `own` draws an entry otherwise, when it returns something.
 */
function said(entries: { entry: ChatEntry; index: number }[], render: (entry: ChatEntry, key: number) => ReactNode, working: boolean, own?: (one: { entry: ChatEntry; index: number }) => ReactNode): ReactNode[] {
  const out: ReactNode[] = []
  for (let n = 0; n < entries.length; n++) {
    const one = entries[n]
    const drawn = own?.(one)
    if (drawn) out.push(drawn)
    else if (one.entry.role === 'activity') {
      const run = [one.entry.text]
      while (entries[n + 1]?.entry.role === 'activity') run.push(entries[++n].entry.text)
      out.push(<ToolsRow key={one.index} texts={run} />)
    } else if (one.entry.role !== 'assistant' || (!working && n === entries.length - 1)) out.push(render(one.entry, one.index))
    else
      out.push(
        <div key={one.index} className="assistant-step">
          {render(one.entry, one.index)}
        </div>,
      )
  }
  return out
}

/** A spinner in the colour of whoever is at work (`--who-ink`). */
const Spinner = () => <span className="work-spinner" aria-hidden />

/** A speaker's icon and name, in its ink; while it works, a spinner instead of its icon. */
function NameOf({ id, working = false }: { id: SpeakerId; working?: boolean }) {
  return (
    <span className="expert-name">
      {working ? <Spinner /> : <SpeakerIconOf id={id} size={12} />}
      {t(speakerOf(id).name)}
    </span>
  )
}

/** What a part was asked, by the Assistant (a consultation) or by the person (a button), if it was. */
const askedOf = (part: Part): string => (part.head.role === 'consult' || part.head.role === 'user' ? part.head.text : '')

/**
 * One expert brought into a turn: its answer in the thread, a bubble of its colour under its name
 * (a spinner and what its cursor does while it works), and below it, on one line that opens, what
 * it was asked.
 */
function ExpertAnswer({ part, working, folded = false, render }: { part: Part; working: boolean; folded?: boolean; render: (entry: ChatEntry, key: number) => ReactNode }) {
  const [whole, setWhole] = useState(false)
  const style = useWho(part.speaker)
  const doing = useWork((s) => (working ? s.cursors[part.speaker]?.label : undefined))
  const asked = askedOf(part)
  return (
    <div className="expert-answer" style={style}>
      <div className="expert-answer-head">
        <NameOf id={part.speaker} working={working} />
        {working && doing && <span className="turn-working-what">{doing}</span>}
      </div>
      {said(folded ? part.inner.filter((one, n) => one.entry.role === 'need' || (n === part.inner.length - 1 && one.entry.role === 'assistant')) : part.inner, render, working, (one) => (one.entry.role === 'need' ? <NeedLine key={one.index} id={one.entry.text} /> : null))}
      {asked && (
        // A line that opens on a click, not a button: the objects it names are chips, buttons of their own.
        <div className={`expert-answer-asked${whole ? ' whole' : ''}`} role="button" tabIndex={0} aria-expanded={whole} onClick={() => setWhole(!whole)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setWhole(!whole))}>
          <MentionText text={part.head.role === 'consult' ? t('Asked by the Assistant: {what}', { what: asked }) : t('You asked: {what}', { what: asked })} />
        </div>
      )}
    </div>
  )
}

/**
 * Experts brought in together: one block, their rounds stacked at its head; folded, a line of each
 * saying what it does or did; unfolded, who said what to whom, in the order it came.
 */
function Discussion({ parts, works, render }: { parts: Part[]; works: (part: Part) => boolean; render: (entry: ChatEntry, key: number) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const speakers = [...new Set(parts.map((part) => part.speaker))]
  const lines = parts
    .flatMap((part) => [...(askedOf(part) ? [{ part, entry: part.head, index: part.index }] : []), ...part.inner.map((one) => ({ part, ...one }))])
    .sort((a, b) => a.index - b.index)
  return (
    <div className="discussion">
      <div className="discussion-head">
        <span className="speaker-stack">
          {speakers.map((id) => (
            <SpeakerDot key={id} id={id} size={20} />
          ))}
        </span>
        <span className="discussion-title">{t('Discussion')}</span>
        <button type="button" className="fold-toggle" aria-expanded={open} title={open ? t('Fold') : t('Unfold')} onClick={() => setOpen(!open)}>
          <ChevronDown size={13} className={open ? 'open' : undefined} aria-hidden />
        </button>
      </div>
      {open ? (
        <div className="discussion-log">
          {lines.map(({ part, entry, index }) =>
            entry.role === 'need' ? (
              <NeedLine key={index} id={entry.text} />
            ) : entry === part.head && askedOf(part) ? (
              <Said key={index} by={entry.role === 'consult' ? 'assistant' : null} to={part.speaker}>
                <MentionText text={entry.text} />
              </Said>
            ) : entry.role === 'assistant' ? (
              <Said key={index} by={entry.speaker ?? part.speaker}>
                {render(entry, index)}
              </Said>
            ) : (
              render(entry, index)
            ),
          )}
        </div>
      ) : (
        <div className="discussion-outcomes">
          {speakers.map((id) => (
            <Outcome key={id} parts={parts.filter((part) => part.speaker === id)} working={parts.some((part) => part.speaker === id && works(part))} />
          ))}
        </div>
      )}
    </div>
  )
}

/** An expert's line in a folded discussion: what it does now, or what it said last. */
function Outcome({ parts, working }: { parts: Part[]; working: boolean }) {
  const id = parts[0].speaker
  const style = useWho(id)
  const doing = useWork((s) => (working ? s.cursors[id]?.label : undefined))
  const said = lastWords(parts.flatMap((part) => part.inner.map((one) => one.entry)))
  const what = working ? (doing ?? '') : said || (parts.some((part) => part.head.role === 'user') ? t('at your request') : '')
  const doc = useStore((s) => s.doc)
  return (
    <div className="discussion-outcome" style={style}>
      <NameOf id={id} working={working} />
      <span className={`discussion-outcome-what${working ? ' live' : ''}`} title={readable(what, doc)}>
        <ObjectText text={what} />
      </span>
    </div>
  )
}

/** One message of an unfolded discussion: who said it (the person when `by` is null), to whom, and what. */
function Said({ by, to, children }: { by: SpeakerId | null; to?: SpeakerId; children: ReactNode }) {
  const style = useWho(by ?? 'assistant')
  return (
    <div className={`discussion-said${by ? '' : ' you'}`} style={by ? style : undefined}>
      <div className="discussion-said-who">
        {by ? <NameOf id={by} /> : <span className="expert-name">{t('You')}</span>}
        {to && <span className="discussion-said-to">→ {t(speakerOf(to).name)}</span>}
      </div>
      <div className="discussion-said-text">{children}</div>
    </div>
  )
}

/**
 * ↺ beside a message, while the drawing holds something it or a later request changed: puts the
 * drawing back as it was before it, in one step (the owner's choice, after the rewind of an
 * assistant of code). The conversation stays as it is; each turn undone says so at its foot.
 */
function Rewind({ ids, busy }: { ids: string[]; busy: boolean }) {
  const any = useReview((s) => ids.some((id) => s.proposals[id]?.status === 'applied'))
  const working = useChat((s) => s.busy)
  if (!any || busy) return null
  const title = t('Put the drawing back as it was before this message')
  return (
    <button type="button" className="turn-rewind" title={title} aria-label={title} disabled={working} onClick={() => undone(undoTogether(ids))}>
      <RotateCcw size={12} aria-hidden />
    </button>
  )
}

/** Says why the drawing could not be put back, when it could not. */
const undone = (done: boolean) => {
  if (!done) toast(t('What it changed was changed since: undo what came after first, from its message (↺) or with Ctrl+Z.'))
}

/** The cards of a turn whose changes are in the drawing, or were and were undone with it: what its line of changes counts. */
const changesOf = (proposals: Record<string, Proposal>, ids: string[], status: 'applied' | 'undone') =>
  ids.map((id) => proposals[id]).filter((p): p is Proposal => p?.status === status && !p.programme)

/**
 * What a turn changed in the drawing, on one line at its foot (the owner's choice, as an assistant of
 * code shows its edits): who made it, how much was added, changed and removed, Show, and Undo, which
 * takes the whole turn back out in one step; once undone, said so, Ctrl+Z putting it back.
 */
function ChangesLine({ ids, busy }: { ids: string[]; busy: boolean }) {
  const proposals = useReview((s) => s.proposals)
  const applied = changesOf(proposals, ids, 'applied')
  const shown = applied.length > 0 ? applied : changesOf(proposals, ids, 'undone')
  const counts = useMemo(() => {
    const { added, changed, removed } = nodesOf(mergeChanges(shown.map((p) => p.applied ?? p)))
    return { added: added.length, changed: changed.length, removed: removed.length, ids: [...added.map((n) => n.id), ...changed.map((c) => c.after.id)] }
  }, [shown.map((p) => `${p.id}:${p.status}`).join(' ')])
  if (shown.length === 0) return null
  const who = [...new Set(shown.map(speakerOfProposal))]
  const live = applied.length > 0
  // Undone in one step only while each card knows what it applied: a conversation reopened has forgotten it, as the undo history has.
  const canUndo = live && applied.every((p) => p.applied)
  const show = () => {
    const doc = useStore.getState().doc
    const here = counts.ids.filter((id) => doc.nodes[id])
    if (here.length === 0 || !goTo(here[0])) return
    const page = rootOf(useStore.getState().doc, here[0])
    select(here.filter((id) => rootOf(useStore.getState().doc, id) === page))
    zoomToSelection()
  }
  const what = (
    <>
      <span className="turn-changes-what">{live ? t('Changes made') : t('Undone')}</span>
      <span className="turn-changes-count">
        {counts.added > 0 && <span className="proposal-sign added">+{counts.added}</span>}
        {counts.changed > 0 && <span className="proposal-sign changed">~{counts.changed}</span>}
        {counts.removed > 0 && <span className="proposal-sign removed">−{counts.removed}</span>}
      </span>
    </>
  )
  return (
    <div className={`turn-changes${live ? '' : ' undone'}`}>
      <span className="speaker-stack" aria-hidden>
        {who.map((id) => (
          <SpeakerDot key={id} id={id} />
        ))}
      </span>
      {live && counts.ids.length > 0 ? (
        // The line itself shows what the turn changed, selected and zoomed to: a button beside it caught the eye for a rare action (the owner's choice).
        <button type="button" className="turn-changes-show" onClick={show} title={`${shown.map((p) => p.title).join('\n')}\n\n${t('Select what it added and changed, and show it on the plan')}`}>
          {what}
        </button>
      ) : (
        <span className="turn-changes-show" title={shown.map((p) => p.title).join('\n')}>
          {what}
        </span>
      )}
      {canUndo && (
        <button type="button" className="icon-button turn-changes-undo" disabled={busy} onClick={() => undone(undoTogether(applied.map((p) => p.id)))} aria-label={t('Undo')} title={t('Take everything this request changed back out; Ctrl+Z puts it back')}>
          <Undo2 size={13} aria-hidden />
        </button>
      )}
    </div>
  )
}

/**
 * The foot of a turn: the cards to decide on (asking for approval, or what could not be applied as
 * it came), the reports, the sheets made with what can be done with them, the line of what it
 * changed, and what was set aside. The needs between trades are not shown: the Assistant passes them
 * on itself (the owner's choice).
 */
function TurnFoot({ cards, reports, live }: { cards: string[]; reports: string[]; live: boolean }) {
  // As text, so that the foot is drawn again only when a state changes.
  const states = useReview((s) => cards.map((id) => s.proposals[id]?.status ?? '').join(' ')).split(' ')
  const sheets = useReview((s) => cards.filter((id) => s.proposals[id]?.status === 'applied' && sheetOf(s.proposals[id])).join(' '))
  const of = (wanted: string[]) => cards.filter((_, i) => wanted.includes(states[i]))
  const deciding = of(['proposed', 'stale'])
  const changed = of(['applied', 'undone'])
  const aside = of(['declined', 'replaced', 'failed'])
  if (deciding.length + changed.length + aside.length + reports.length === 0) return null
  return (
    <div className="turn-foot">
      {/* What waits for the person comes right under what was said, with no title: the cards are plain enough (the owner's choice). */}
      {(deciding.length > 0 || reports.length > 0) && (
        <div className="turn-section deciding">
          {deciding.map((id) => (
            <ProposalCard key={id} id={id} />
          ))}
          {reports.map((id) => (
            <ReportCard key={id} id={id} />
          ))}
        </div>
      )}
      {sheets && (
        <div className="turn-section applied">
          {sheets.split(' ').map((id) => (
            <ProposalCard key={id} id={id} />
          ))}
        </div>
      )}
      {changed.length > 0 && <ChangesLine ids={changed} busy={live} />}
      {aside.length > 0 && (
        <div className="turn-section aside">
          <div className="turn-section-title">{t('Set aside · {n}', { n: aside.length })}</div>
          {aside.map((id) => (
            <ProposalCard key={id} id={id} />
          ))}
        </div>
      )}
    </div>
  )
}
