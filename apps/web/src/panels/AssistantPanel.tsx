import { searchable } from '../search'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUp, Check, ChevronDown, ChevronRight, MousePointer2, Paperclip, Plus, Square, X } from 'lucide-react'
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
  type ModelChoice,
} from '../ai/chat'
import { attachmentFrom, pictureFiles } from '../ai/pictures'
import { msg, t, tn } from '../i18n'
import { REASONING_EFFORTS, setAiPrefs, usePrefs, type Prefs, type ReasoningEffort } from '../prefs'
import { FLOATING, useFloating } from '../floating'
import { useStore } from '../store'
import { IconButton, labelOf } from '../ui'
import { useWindows } from '../windows'
import { Select } from '../Select'
import { Markdown } from '../MarkdownText'

const EXAMPLES = [
  msg('Draw a 5 × 4 m room with a door on the bottom wall'),
  msg('Add a window to each exterior wall'),
  msg('Put the selected objects on a new layer called Furniture'),
]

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

/** The most of the model's latest words shown on the folded line while it thinks. */
const LATEST = 90

/**
 * What the model thought before a reply or a tool call, folded to one line, which shows its latest
 * words while it is thinking. A click unfolds the whole of it.
 */
function Thinking({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false)
  const line = live ? (text.trimEnd().split('\n').at(-1) ?? '').trim() : ''
  const latest = line.length > LATEST ? `…${line.slice(-LATEST)}` : line
  return (
    <div className="assistant-entry thinking">
      <button type="button" className="assistant-thinking-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight size={12} className={open ? 'open' : undefined} />
        <span>{live ? t('Thinking…') : t('Thinking')}</span>
        {!open && latest && <span className="assistant-thinking-latest">{latest}</span>}
      </button>
      {open && <div className="assistant-thinking-text">{text}</div>}
    </div>
  )
}

/** One line of the list that opens above the message while a command is being typed. */
interface Suggestion {
  key: string
  label: string
  hint?: string
  run(): void
}

/** How a thinking effort is named, on the button and on the card. 'default' sends none: the service decides. */
const EFFORT_WORD: Record<ReasoningEffort, string> = {
  default: msg('Auto'),
  none: msg('Off'),
  low: msg('Low'),
  medium: msg('Medium'),
  high: msg('High'),
}
/** The levels of the slider, least first; 'default' is the Auto button beside it. */
const LEVELS: ReasoningEffort[] = REASONING_EFFORTS.filter((level) => level !== 'default')

/**
 * The model button of the composer: the model and, for a service that takes one, its thinking
 * effort ("deepseek-v4.1-flash High"). A click opens a card: the models to choose from, and under
 * them, for those services, the effort as a slider of its levels with an Auto button (the service
 * decides). Each applies at once; the card stays open until a click elsewhere or Escape.
 */
function ModelCard(props: { ai: Prefs['ai']; model: string; models: ModelChoice[]; busy: boolean }) {
  const { ai, model, models, busy } = props
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  // Thinking effort is a field of the OpenAI chat-completions protocol: only those services take it.
  const thinking = ai.provider === 'compatible' || ai.provider === 'ollama' || ai.provider === 'test'
  const effort = ai.reasoningEffort
  const close = () => setOpen(false)
  const { closing, style } = useFloating(open, close, button, card)
  const list = models.some(([id]) => id === model) ? models : [...models, [model, model] as ModelChoice]
  const setEffort = (level: ReasoningEffort) => level !== effort && setAiPrefs({ reasoningEffort: level })
  return (
    <>
      <button
        ref={button}
        type="button"
        className="assistant-model"
        title={thinking ? t('Model and thinking effort') : t('Model')}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={busy}
        onClick={() => {
          if (closing.current) return
          setOpen(!open)
        }}
      >
        {/* The model's name is cut when the row is short, never the effort. */}
        <span className="select-value">{model || t('Model')}</span>
        {thinking && effort !== 'default' && <span className="assistant-model-effort">{t(EFFORT_WORD[effort])}</span>}
        <ChevronDown className="select-chevron" size={12} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div ref={card} className={`assistant-model-card ${FLOATING}`} role="dialog" aria-label={thinking ? t('Model and thinking effort') : t('Model')} style={style}>
            <div className="assistant-model-list" role="listbox" aria-label={t('Model')}>
              {list.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="option"
                  aria-selected={id === model}
                  className={id === model ? 'active' : undefined}
                  onClick={() => {
                    if (id !== model) setModel(id)
                    close()
                  }}
                >
                  <span className="assistant-model-name">{label || t('Model')}</span>
                  {id === model && <Check size={14} aria-hidden />}
                </button>
              ))}
            </div>
            {thinking && (
              <div className="assistant-effort">
                {/* The level chosen; while it is Auto, which the button beside says, what the row is for. */}
                <span className="assistant-effort-word">{effort === 'default' ? t('Thinking') : t(EFFORT_WORD[effort])}</span>
                <EffortSlider value={effort} onChange={setEffort} />
                <button type="button" className={`assistant-effort-auto${effort === 'default' ? ' active' : ''}`} aria-pressed={effort === 'default'} title={t('The model decides')} onClick={() => setEffort('default')}>
                  {t('Auto')}
                </button>
              </div>
            )}
          </div>,
          document.body,
        )}
    </>
  )
}

/**
 * The thinking effort as a slider of its levels, from Off to High: a stop for each, the knob on the
 * one chosen, none while it is Auto (then a click or an arrow key picks a level). A range field, so
 * that dragging, the arrow keys and screen readers work as they do everywhere.
 */
function EffortSlider(props: { value: ReasoningEffort; onChange: (level: ReasoningEffort) => void }) {
  const at = LEVELS.indexOf(props.value)
  const last = LEVELS.length - 1
  const pick = (index: number) => props.onChange(LEVELS[Math.max(0, Math.min(last, index))])
  return (
    <div className={`assistant-effort-slider${at < 0 ? ' unset' : ''}`} style={{ '--at': Math.max(0, at) / last } as CSSProperties}>
      <span className="assistant-effort-fill" />
      {LEVELS.map((level, i) => (
        <span key={level} className="assistant-effort-stop" style={{ '--stop': i / last } as CSSProperties} />
      ))}
      <input
        type="range"
        min={0}
        max={last}
        step={1}
        value={Math.max(0, at)}
        aria-label={t('Thinking effort')}
        aria-valuetext={t(EFFORT_WORD[props.value])}
        onChange={(e) => pick(Number(e.target.value))}
        // While it is Auto, a click on the stop the hidden knob rests on changes nothing: it still picks it.
        onPointerUp={(e) => at < 0 && pick(Number(e.currentTarget.value))}
        onKeyDown={(e) => {
          if (at < 0 && (e.key === 'ArrowLeft' || e.key === 'ArrowDown')) {
            e.preventDefault()
            pick(0)
          }
        }}
      />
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
    setText('')
    setAttachments([])
    follow.current = true
    sendMessage(message.trim(), attachments, { selection: withSelection })
  }

  /** The choices for what is typed when it is a command, or null when it is an ordinary message. */
  const suggestions = (): Suggestion[] | null => {
    if (!text.startsWith('/')) return null
    const [, name = '', rest] = /^\/(\S*)(?:\s+(.*))?$/s.exec(text) ?? []
    const query = searchable((rest ?? '').trim())
    const done = () => setText('')
    if (rest === undefined) {
      return SLASH.filter((c) => c.name.startsWith(name.toLowerCase())).map((c) => ({
        key: c.name,
        label: `/${c.name}`,
        hint: t(c.hint),
        run: () => {
          if (c.takes) return setText(`/${c.name} `)
          done()
          if (c.name === 'new') newConversation()
          else if (c.name === 'clear') deleteConversation()
          else note(SLASH.map((s) => `/${s.name}: ${t(s.hint)}`).join('\n'))
        },
      }))
    }
    if (name === 'resume') {
      return conversations
        .filter((c) => c.id !== current && searchable(c.title).includes(query))
        .map((c) => ({ key: c.id, label: c.title, hint: new Date(c.updated).toLocaleDateString(), run: () => (done(), openConversation(c.id)) }))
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
          <button className="text-button" onClick={() => useWindows.setState({ preferencesOpen: true })}>
            {t('Set it up in Preferences')}
          </button>
        </div>
      </div>
    )
  }

  const kept = conversations.some((c) => c.id === current)

  return (
    <div className="assistant-panel">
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
      </div>

      <div className="panel-scroll">
        <div
          ref={log}
          className="assistant-log"
          onScroll={(e) => {
            follow.current = atBottom(e.currentTarget)
          }}
        >
          {entries.length === 0 &&
            EXAMPLES.map((example) => (
              <button key={example} className="assistant-example" onClick={() => send(t(example))}>
                {t(example)}
              </button>
            ))}
          {entries.map((entry, i) =>
            entry.role === 'thinking' ? (
              <Thinking key={i} text={entry.text} live={busy && i === entries.length - 1} />
            ) : (
              <div key={i} className={`assistant-entry ${entry.role}`}>
                {entry.pictures?.map((src, n) => <img key={n} src={src} alt="" />)}
                {/* A model writes Markdown (bold, lists, tables); what the person typed and the app's notes are shown as they are. */}
                {entry.role === 'assistant' ? <Markdown text={entry.text} /> : entry.text}
              </div>
            ),
          )}
          {/* While the model thinks, its folded thinking says so. */}
          {busy && entries.at(-1)?.role !== 'thinking' && <div className="assistant-entry activity">{t('Working…')}</div>}
        </div>
      </div>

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
                <span>{s.label}</span>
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
          rows={3}
          placeholder={t('Ask for a change, or type / for commands…')}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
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
