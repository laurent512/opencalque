import { searchable } from '../search'
import { withObjects } from './objectText'
import { ExpertFilter, TokenMeter, WaitingBar } from './ExpertDossier'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUp, ChevronRight, MousePointer2, Paperclip, Plus, Square, SquarePen, X } from 'lucide-react'
import {
  currentModel,
  deleteConversation,
  isConfigured,
  listModels,
  newConversation,
  note,
  openConversation,
  sendMessage,
  setModel,
  stop,
  useChat,
  type Attachment,
  type ChatEntry,
  type ModelChoice,
} from '../ai/chat'
import { useBoard, writeTo } from '../ai/board'
import { speakerOf, type SpeakerId } from '../ai/experts'
import { ApplyModeButton } from './ApplyModeButton'
import { ModelCard } from './ModelPicker'
import { ExpertsHistory, invite, MentionText, NeedLine, PlanList, ReportCard, ThoughtRow, ToChip } from './assistantEntries'
import { thread } from './assistantThread'
import { SpeakerDot, SpeakerIconOf, speakerNamed, speakersInTeam, speakersMatching, useWho } from './speakers'
import { attachmentFrom, pictureFiles } from '../ai/pictures'
import { msg, t, tn } from '../i18n'
import { usePrefs } from '../prefs'
import { useStore } from '../store'
import { IconButton, labelOf } from '../ui'
import { useWindows } from '../windows'
import { Select } from '../Select'
import { Markdown } from '../MarkdownText'
import { useReview } from '../ai/review'
import { ProposalCard } from './ProposalCard'
import { PanelActions } from '../panelHead'

/** What an empty conversation shows: a welcome, what the Assistant does, and its team to write to (the owner's choice: no examples, no icon over it). */
function Welcome({ team, approving }: { team: boolean; approving: boolean }) {
  const experts = team ? speakersInTeam().filter((s) => s.id !== 'assistant') : []
  return (
    <div className="assistant-welcome">
      <h3>{t('What are we working on?')}</h3>
      <p>
        {team ? t('The Assistant draws and changes the plan with you, and brings in the experts it needs.') : t('The Assistant draws and changes the plan with you.')} {approving && t('Nothing goes into the drawing without your approval.')}
      </p>
      {experts.length > 0 && (
        <div className="assistant-welcome-team" aria-label={t('Its team')}>
          {experts.map((s) => (
            <button key={s.id} type="button" title={`${t(s.name)} · ${t(s.does)}`} aria-label={t('Write to {expert}', { expert: t(s.name) })} onClick={() => writeTo(s.id)}>
              <SpeakerDot id={s.id} size={26} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Pictures one message can carry. */
const MAX_PICTURES = 5

/** What can be typed after a slash instead of a message. Those with `takes` are followed by a choice. */
const SLASH: { name: string; hint: string; takes?: boolean }[] = [
  { name: 'new', hint: msg('Start a new conversation') },
  { name: 'resume', hint: msg('Go back to an earlier conversation'), takes: true },
  { name: 'model', hint: msg('Change the model'), takes: true },
  { name: 'clear', hint: msg('Delete this conversation') },
  { name: 'help', hint: msg('List these commands') },
]
/** The commands of the experts, offered while they are in use. */
const TEAM_SLASH: typeof SLASH = [
  { name: 'experts', hint: msg('Choose whom to write to') },
  { name: 'to', hint: msg('Write to an expert'), takes: true },
  { name: 'invite', hint: msg('Have the Assistant bring in an expert'), takes: true },
]

/** What a message starts with when it is written to someone: `@kitchen ` and the rest. */
const ADDRESSED = /^@([\p{L}\p{N}’'_-]+)\s+([\s\S]*)$/u

/**
 * What the next message will tell the assistant is selected, in a few words, or null when nothing
 * is: like a selection in an editor shown above a chat, so the person sees what "this" will mean.
 */
function useSelectionLabel(): { label: string; detail: string } | null {
  // Read as text, so that the panel is drawn again when the words change, not on every edit of the drawing.
  const [label, detail] = useStore((s) => {
    if (s.corner) return `${t('A wall corner')}\n${t('The wall corner you selected')}`
    const nodes = s.selection.flatMap((id) => (s.doc.nodes[id] ? [s.doc.nodes[id]] : []))
    if (nodes.length === 0) return ''
    const names = nodes.map((node) => labelOf(s.doc, node))
    return `${nodes.length === 1 ? names[0] : tn(nodes.length, '{n} object selected', '{n} objects selected')}\n${names.slice(0, 12).join(', ')}${names.length > 12 ? '…' : ''}`
  }).split('\n')
  return label ? { label, detail } : null
}


/** One line of the list that opens above the message while a command is being typed. */
interface Suggestion {
  key: string
  label: string
  hint?: string
  /** A speaker offered: its icon on its colour before its name. */
  speaker?: SpeakerId
  run(): void
}

/** A reply of a model, in Markdown, the objects of the drawing it names by their ids as chips. */
function Reply({ text }: { text: string }) {
  const doc = useStore((s) => s.doc)
  return <Markdown text={text} words={(words) => withObjects(words, doc)} />
}

/** One entry of the conversation as it is drawn. */
function entryOf(entry: ChatEntry, key: number, live: boolean): ReactNode {
  if (entry.role === 'thinking') return <ThoughtRow key={key} entry={entry} live={live} />
  if (entry.role === 'proposal') return <ProposalCard key={key} id={entry.text} />
  if (entry.role === 'need') return <NeedLine key={key} id={entry.text} />
  if (entry.role === 'report') return <ReportCard key={key} id={entry.text} />
  if (entry.role === 'plan') return entry.steps ? <PlanList key={key} steps={entry.steps} /> : null
  return (
    <div key={key} className={`assistant-entry ${entry.role}`}>
      {entry.pictures?.map((src, n) => <img key={n} src={src} alt="" />)}
      {/* A model writes Markdown (bold, lists, tables); what the person typed and the app's notes are shown as they are. */}
      {entry.role === 'assistant' ? <Reply text={entry.text} /> : entry.role === 'user' ? <MentionText text={entry.text} /> : entry.text}
    </div>
  )
}

/** A conversation with a model that can read and change the drawing. */
export function AssistantPanel() {
  const entries = useChat((s) => s.entries)
  const busy = useChat((s) => s.busy)
  const conversations = useChat((s) => s.conversations)
  const current = useChat((s) => s.current)
  const ai = usePrefs((p) => p.ai)
  const to = useBoard((s) => s.to)
  const filter = useBoard((s) => s.filter)
  const configured = isConfigured(ai)
  const model = currentModel(ai)
  const [text, setText] = useState('')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [models, setModels] = useState<ModelChoice[]>([])
  const [highlighted, setHighlighted] = useState(0)
  const selected = useSelectionLabel()
  // Left out of one message, the selection comes back as soon as another one is made.
  const [withSelection, setWithSelection] = useState(true)
  const selectionKey = useStore((s) => (s.corner ? `${s.corner.x},${s.corner.y}` : s.selection.join(',')))
  useEffect(() => setWithSelection(true), [selectionKey])
  const log = useRef<HTMLDivElement>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  // Whether the log follows what comes in (a reply, thinking, a tool step): true while the person
  // is at the bottom, false once they scroll up to read what was said before: then the log stays
  // where they put it, until they go back down (or send another message).
  const follow = useRef(true)
  const atBottom = (el: HTMLElement) => el.scrollTop + el.clientHeight >= el.scrollHeight - 24
  useEffect(() => {
    const el = log.current
    if (el && follow.current) el.scrollTop = el.scrollHeight
  }, [entries])

  // The list of models depends on the provider, and for local or other services on what they report.
  const service = ai.provider === 'ollama' ? ai.ollama.baseUrl : ai.provider === 'compatible' ? `${ai.compatible.baseUrl} ${ai.compatible.apiKey}` : ''
  useEffect(() => {
    let stale = false
    listModels(usePrefs.getState().ai).then((list) => !stale && setModels(list))
    return () => {
      stale = true
    }
  }, [ai.provider, service, model])

  const attach = (files: File[]) => {
    for (const file of files.slice(0, MAX_PICTURES - attachments.length)) {
      attachmentFrom(file).then(
        (attachment) => setAttachments((list) => (list.length < MAX_PICTURES ? [...list, attachment] : list)),
        () => note(t('That picture could not be read.'), 'error'),
      )
    }
  }

  const send = (message = text) => {
    // A command is carried out here, never sent to the model.
    if (message === text && offered) return offered[pick]?.run()
    if (busy || (message.trim() === '' && attachments.length === 0)) return
    // `@kitchen ` before the message writes it to that expert, as the chip does.
    const addressed = ai.team ? ADDRESSED.exec(message.trim()) : null
    const named = addressed ? speakerNamed(addressed[1], speakersInTeam()) : null
    if (named) writeTo(named.id)
    setText('')
    setAttachments([])
    follow.current = true
    sendMessage(named ? addressed![2].trim() : message.trim(), attachments, { selection: withSelection }, undefined, named?.id ?? (ai.team ? to : 'assistant'))
  }

  /** The choices for what is typed when it is a command, or null when it is an ordinary message. */
  const suggestions = (): Suggestion[] | null => {
    // `@` and the start of a name, before a space: whom to write to.
    const at = ai.team ? /^@(\S*)$/.exec(text) : null
    if (at) {
      return speakersMatching(at[1]).map((s) => ({ key: s.id, label: t(s.name), hint: t(s.does), speaker: s.id, run: () => (setText(''), writeTo(s.id)) }))
    }
    if (!text.startsWith('/')) return null
    const [, name = '', rest] = /^\/(\S*)(?:\s+(.*))?$/s.exec(text) ?? []
    const query = searchable((rest ?? '').trim())
    const done = () => setText('')
    if (rest === undefined) {
      return [...SLASH, ...(ai.team ? TEAM_SLASH : [])].filter((c) => c.name.startsWith(name.toLowerCase())).map((c) => ({
        key: c.name,
        label: `/${c.name}`,
        hint: t(c.hint),
        run: () => {
          if (c.takes) return setText(`/${c.name} `)
          done()
          if (c.name === 'new') newConversation()
          else if (c.name === 'clear') deleteConversation()
          else if (c.name === 'experts') useBoard.setState({ picking: true })
          else note(SLASH.map((s) => `/${s.name}: ${t(s.hint)}`).join('\n'))
        },
      }))
    }
    if (name === 'resume') {
      return conversations
        .filter((c) => c.id !== current && searchable(c.title).includes(query))
        .map((c) => ({ key: c.id, label: c.title, hint: new Date(c.updated).toLocaleDateString(), run: () => (done(), openConversation(c.id)) }))
    }
    if (ai.team && (name === 'to' || name === 'invite')) {
      return speakersMatching(rest ?? '')
        .filter((s) => name === 'to' || s.id !== 'assistant')
        .map((s) => ({ key: s.id, label: t(s.name), hint: t(s.does), speaker: s.id, run: () => (done(), name === 'to' ? writeTo(s.id) : invite(s.id)) }))
    }
    if (name === 'model') {
      return models.filter(([id, label]) => searchable(`${id} ${label}`).includes(query)).map(([id, label]) => ({ key: id, label, hint: id === model ? t('in use') : undefined, run: () => (done(), setModel(id)) }))
    }
    return []
  }
  const offered = configured ? suggestions() : null
  const pick = Math.min(highlighted, (offered?.length ?? 1) - 1)

  if (!configured) {
    return (
      <div className="assistant-panel">
        <div className="assistant-log">
          <p className="hint">{t('No AI provider set up')}</p>
          <button className="text-button" onClick={() => useWindows.setState({ preferencesOpen: true, preferencesPage: 'ai' })}>
            {t('Set it up in Preferences')}
          </button>
        </div>
      </div>
    )
  }

  const kept = conversations.some((c) => c.id === current)

  return (
    <div className="assistant-panel">
      {/* Beside the panel's name, where every panel keeps what it does as a whole. */}
      <PanelActions>
        <TokenMeter />
        <ExpertsHistory />
      </PanelActions>
      <div className="assistant-head">
        <Select
          aria-label={t('Conversation')}
          title={t('Conversation')}
          value={current}
          disabled={busy}
          onChange={(id) => {
            follow.current = true
            openConversation(id)
          }}
          options={[...(kept ? [] : [{ value: current, label: t('New conversation') }]), ...conversations.map((c) => ({ value: c.id, label: c.title }))]}
        />
        {/* Beside the conversations, the one it begins. */}
        <IconButton title={t('New conversation')} disabled={busy || entries.length === 0} onClick={newConversation}>
          <SquarePen size={14} />
        </IconButton>
      </div>
      {ai.team && <ExpertFilter />}

      <div className="panel-scroll">
        <div
          ref={log}
          className="assistant-log"
          onScroll={(e) => {
            follow.current = atBottom(e.currentTarget)
          }}
        >
          {entries.length === 0 && <Welcome team={ai.team} approving={ai.apply === 'approve'} />}
          {thread(entries, busy, filter, entryOf)}
          {filter && (
            <button type="button" className="text-button assistant-unfilter" onClick={() => useBoard.setState({ filter: null })}>
              {t('Show the whole conversation')}
            </button>
          )}
        </div>
      </div>

      <WaitingBar />
      <form
        className="assistant-composer"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const files = pictureFiles(e.dataTransfer)
          if (files.length === 0) return
          e.preventDefault()
          attach(files)
        }}
      >
        {offered && (
          <div className="assistant-suggest" role="listbox">
            {offered.length === 0 && <p className="hint">{t('Nothing matches.')}</p>}
            {offered.map((s, i) => (
              // Pressed, not clicked: the message field must keep the focus.
              <button key={s.key} type="button" role="option" aria-selected={i === pick} className={i === pick ? 'active' : ''} onMouseDown={(e) => (e.preventDefault(), s.run())} onMouseEnter={() => setHighlighted(i)}>
                <span className="assistant-suggest-label">
                  {s.speaker && <SpeakerDot id={s.speaker} />}
                  <span>{s.label}</span>
                </span>
                <span className="faint">{s.hint}</span>
              </button>
            ))}
          </div>
        )}
        {selected && (
          <div className={`assistant-context${withSelection ? '' : ' left-out'}`}>
            <span title={withSelection ? t('Sent with your message, so the assistant knows what you mean by “this”: {what}', { what: selected.detail }) : t('Not sent with your next message')}>
              <MousePointer2 size={12} />
              {selected.label}
            </span>
            <button
              type="button"
              title={withSelection ? t('Do not send the selection with this message') : t('Send the selection with this message')}
              aria-label={withSelection ? t('Do not send the selection with this message') : t('Send the selection with this message')}
              onClick={() => setWithSelection(!withSelection)}
            >
              {withSelection ? <X size={10} /> : <Plus size={10} />}
            </button>
          </div>
        )}
        {attachments.length > 0 && (
          <div className="assistant-attachments">
            {attachments.map((a, i) => (
              <span key={i} className="assistant-attachment">
                <img src={a.preview} alt="" />
                <button type="button" title={t('Remove the picture')} aria-label={t('Remove the picture')} onClick={() => setAttachments(attachments.filter((_, n) => n !== i))}>
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={field}
          rows={3}
          placeholder={ai.team && to !== 'assistant' ? t('Write to {expert}…', { expert: t(speakerOf(to).name) }) : ai.team ? t('Ask for a change, type @ for an expert or / for commands…') : t('Ask for a change, or type / for commands…')}
          value={text}
          onChange={(e) => {
            // `@kitchen ` typed whole, a space after it, turns into the chip.
            const typed = e.target.value
            const head = ai.team ? /^@([\p{L}\p{N}’'_-]+)\s/u.exec(typed) : null
            const named = head ? speakerNamed(head[1], speakersInTeam()) : null
            if (named) {
              writeTo(named.id)
              setText(typed.slice(head![0].length))
            } else setText(typed)
            setHighlighted(0)
          }}
          onPaste={(e) => {
            const files = pictureFiles(e.clipboardData)
            if (files.length === 0) return
            e.preventDefault()
            attach(files)
          }}
          onKeyDown={(e) => {
            if (offered) {
              // While a command is being typed the keys work its list; nothing is sent to the model.
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                if (offered.length > 0) setHighlighted((pick + (e.key === 'ArrowDown' ? 1 : offered.length - 1)) % offered.length)
              } else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
                e.preventDefault()
                setHighlighted(0)
                if (offered.length > 0) offered[pick].run()
                else note(t('There is no such command. Type / to see the commands.'), 'error')
              } else if (e.key === 'Escape') {
                e.stopPropagation()
                setText('')
              }
              return
            }
            // Escape in the empty field writes to the Assistant again.
            if (e.key === 'Escape' && text === '' && to !== 'assistant') {
              e.stopPropagation()
              writeTo('assistant')
              return
            }
            // Enter sends; Shift+Enter makes a new line.
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              send()
            }
          }}
        />
        <div className="assistant-actions">
          <input
            ref={filePicker}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              attach([...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
          <IconButton title={t('Attach a picture (or paste one)')} onClick={() => filePicker.current?.click()} disabled={attachments.length >= MAX_PICTURES}>
            <Paperclip size={14} />
          </IconButton>
          <ApplyModeButton />
          {ai.team && <ToChip />}
          <ModelCard ai={ai} model={model} models={models} busy={busy} />
          {busy ? (
            <IconButton title={t('Stop')} onClick={stop} active>
              <Square size={12} />
            </IconButton>
          ) : (
            <IconButton title={t('Send (Enter)')} onClick={() => send()} active disabled={text.trim() === '' && attachments.length === 0}>
              <ArrowUp size={14} />
            </IconButton>
          )}
        </div>
      </form>
    </div>
  )
}
