import { Modal } from './Modal'
import { searchable } from './search'
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react'
import { PAPER_SERIES, type PaperSeries } from '@opencalque/core'
import { Bot, ChevronRight, ChevronUp, GripVertical, Keyboard, PanelBottom, PencilRuler, Plus, Puzzle, RefreshCw, Settings2, X, type LucideIcon } from 'lucide-react'
import { allCommands, executeById, formatKey, isCustomised, keysOf, resetShortcut, useCommands, type Command } from './commands'
import { ShortcutKeys } from './ShortcutKeys'
import { resetLayout } from './dock'
import { language, LANGUAGES, msg, t } from './i18n'
import { platform } from './platform'
import { BRIEF_LENGTH, setAiPrefs, setPrefs, usePrefs, type AiProvider } from './prefs'
import { isConfigured, isOn, reachable, serviceModels, switchService, testConnection, THRIFTY_MODELS } from './ai/chat'
import { nameOf, providerIcon, providersHere } from './panels/ModelPicker'
import { APPLY_MODE, APPLY_MODES } from './ai/applyMode'
import { ALSO_CHANGES, EXPERT_RULES, kindsOf, speakerOf, SPEAKERS, standardsOf, tradeBrief, type SpeakerId } from './ai/experts'
import { SpeakerIconOf, useWho } from './panels/speakers'
import { registry } from './extensions'
import { ColorChoice } from './ColorChoice'
import { REPOSITORY } from './release'
import { Select } from './Select'
import { IconButton } from './ui'
import { useStore } from './store'
import { toast, useWindows } from './windows'
import { FRACTIONS, UNITS } from './units'
import { ExtensionWarehouse } from './WarehouseDialog'
import { WHEEL_SPEEDS } from './canvas/wheel'
import { addEntry, ALL_ITEMS, canJoin, dropOn, itemOf, itemsIn, removeEntry, sameToolbar, saveToolbar, SEPARATOR, tidyToolbar, TOOLBAR_DEFAULT, type DragSource, type DropTarget, type SavedToolbar, type ToolbarLayout } from './toolbar'

const close = () => useWindows.setState({ preferencesOpen: false })

/** Says how a key is kept: encrypted by the system where the app can have it so (`keepKeysIn`), in plain text otherwise. */
function KeyNote(props: { encrypted: string; plain: string }) {
  const [encrypted, setEncrypted] = useState(false)
  useEffect(() => {
    void platform.secrets?.available().then(setEncrypted)
  }, [])
  return <p className="hint">{encrypted ? props.encrypted : props.plain}</p>
}

/** What a setting does, said under it: a sentence, or what is given as it is. */
function Hint({ hint }: { hint?: React.ReactNode }) {
  if (hint === undefined || hint === null || hint === false) return null
  return typeof hint === 'string' ? <p className="hint">{hint}</p> : <>{hint}</>
}

/** A titled part of a page of the preferences: its settings in one box, one under another. */
function Section(props: { title: string; children: React.ReactNode }) {
  return (
    <section className="pref-section">
      <h3 className="pref-heading">{props.title}</h3>
      <div className="pref-card">{props.children}</div>
    </section>
  )
}

/** One setting: its name on the left, what sets it on the right, what it does under both. */
/** `control`, when given, is the id of the field the label names, where it is not the first control inside it. */
function Setting(props: { label: string; hint?: React.ReactNode; control?: string; children: React.ReactNode }) {
  return (
    <div className="pref-item">
      <label className="pref-field" htmlFor={props.control}>
        <span>{props.label}</span>
        {props.children}
      </label>
      <Hint hint={props.hint} />
    </div>
  )
}

function Toggle(props: { label: string; checked: boolean; onChange: (checked: boolean) => void; hint?: React.ReactNode; nested?: boolean; beta?: boolean }) {
  return (
    // A setting that means something only with the one over it on is set in under it.
    <div className={props.nested ? 'pref-item pref-nested' : 'pref-item'}>
      <label className="pref-row">
        <span>
          {props.label}
          {props.beta && <span className="pref-beta">{t('Beta')}</span>}
        </span>
        <input type="checkbox" role="switch" className="pref-switch" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      </label>
      <Hint hint={props.hint} />
    </div>
  )
}

/** A text setting saved when the field is left, so a key is not written to storage on every keystroke. */
function TextSetting(props: { label: string; value: string; secret?: boolean; placeholder?: string; hint?: React.ReactNode; onCommit: (value: string) => void }) {
  const [text, setText] = useState(props.value)
  useEffect(() => {
    setText(props.value)
  }, [props.value])
  return (
    <Setting label={props.label} hint={props.hint}>
      <input
        type={props.secret ? 'password' : 'text'}
        autoComplete="off"
        spellCheck={false}
        placeholder={props.placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text.trim() !== props.value && props.onCommit(text.trim())}
      />
    </Setting>
  )
}

/** Everything that lets AI reach a drawing: the assistant in the app, then agents outside it where the app can let them in. */
function AiSettings() {
  return (
    <>
      <Section title={t('Assistant')}>
        <AssistantSettings />
      </Section>
      {platform.agentBridge && (
        <Section title={t('Agents')}>
          <AgentSettings />
        </Section>
      )}
    </>
  )
}

function AssistantSettings() {
  const ai = usePrefs((p) => p.ai)
  return (
    <>
      <ServiceList />
      {platform.setProxy && (
        <TextSetting
          label={t('Proxy')}
          placeholder="http://127.0.0.1:7890"
          value={ai.proxy}
          onCommit={(proxy) => setAiPrefs({ proxy })}
          hint={t('The proxy through which the app reaches the network (the assistant and updates): http:// or socks5://, as in http://127.0.0.1:7890. Leave empty to follow the proxy of the system.')}
        />
      )}
      <Setting label={t('Apply its changes')} hint={t(APPLY_MODE[ai.apply].does)}>
        <Select value={ai.apply} onChange={(apply) => setAiPrefs({ apply: apply as typeof ai.apply })} options={APPLY_MODES.map((mode) => ({ value: mode, label: t(APPLY_MODE[mode].name) }))} />
      </Setting>
      <Toggle
        label={t('Call on experts')}
        beta
        checked={ai.team}
        onChange={(team) => setAiPrefs({ team })}
        hint={t('The Assistant brings in a kitchen designer, an electrician… for what is of their trade, and you can write to one of them with @. Each works on the layer of its trade.')}
      />
      {ai.team && THRIFTY_MODELS[ai.provider] && (
        <Toggle
          nested
          label={t('Economical coordinator')}
          checked={ai.thrifty}
          onChange={(thrifty) => setAiPrefs({ thrifty })}
          hint={t('The Assistant brings the experts in and sums up with a smaller model, Claude Haiku; the experts keep the model you chose. Fewer tokens, but it may bring in the wrong expert more often.')}
        />
      )}
      {ai.team && <TeamSettings />}
    </>
  )
}

/**
 * The services the Assistant may go through, each switched on or off, its own settings under it
 * (the owner's choice: here services are switched on; the model is chosen in the composer's picker,
 * among those of every service on).
 */
function ServiceList() {
  // The service in use opens to its settings while it cannot answer (a first start, a key missing).
  const [open, setOpen] = useState<AiProvider | null>(() => (isConfigured(usePrefs.getState().ai) ? null : usePrefs.getState().ai.provider))
  return (
    <div className="pref-item">
      <div className="pref-field">
        <span>{t('Services')}</span>
      </div>
      <p className="hint">{t('Switch on the services you want to use; choose among their models beside the message. When you use the assistant, your drawing is sent to the service in use. Imported pictures are left out unless the assistant asks to look at one.')}</p>
      <div className="team-list">
        {providersHere().map(({ id }) => (
          <ServiceRow key={id} id={id} open={open === id} onToggle={() => setOpen(open === id ? null : id)} onSwitchedOn={() => setOpen(id)} />
        ))}
      </div>
    </div>
  )
}

/** One service: its icon, its name, what it needs or that it is in use, its switch; opened, its settings and a test. */
function ServiceRow(props: { id: AiProvider; open: boolean; onToggle: () => void; onSwitchedOn: () => void }) {
  const { id, open } = props
  const ai = usePrefs((p) => p.ai)
  const on = isOn(id, ai)
  const ready = reachable(id, ai)
  const Icon = providerIcon(id)
  // Starting a program is something only the desktop app can do.
  const unavailable = id === 'claude-cli' && !platform.claudeCli
  const last = on && ai.on.length === 0
  const state = unavailable ? t('Desktop app only') : !on ? '' : !ready ? t('Needs setting up') : id === ai.provider ? t('The one in use') : t('On')
  return (
    <div className={`team-row${open ? ' open' : ''}${on ? '' : ' off'}`}>
      <div className="team-head">
        <button type="button" className="team-name" aria-expanded={open} onClick={props.onToggle}>
          <ChevronRight className="team-chevron" size={12} aria-hidden />
          <Icon size={14} aria-hidden />
          <span className="team-title">{nameOf(id)}</span>
          {state && <span className={`team-does ${on && !ready ? 'needs' : 'faint'}`}>{state}</span>}
        </button>
        <input
          type="checkbox"
          role="switch"
          className="pref-switch"
          checked={on}
          disabled={unavailable || last}
          title={last ? t('The only service on: switch another one on first') : on ? t('Switch {service} off', { service: nameOf(id) }) : t('Switch {service} on', { service: nameOf(id) })}
          aria-label={t('{service} on', { service: nameOf(id) })}
          onChange={(e) => {
            switchService(id, e.target.checked)
            if (e.target.checked && !reachable(id, usePrefs.getState().ai)) props.onSwitchedOn()
          }}
        />
      </div>
      {open && (
        <div className="team-detail">
          <ServiceSettings id={id} />
          {!unavailable && <ConnectionTest provider={id} />}
        </div>
      )}
    </div>
  )
}

/** What a service needs to be reached: Claude its key, a service its address (and key), Ollama the model to try; the CLI nothing. */
function ServiceSettings({ id }: { id: AiProvider }) {
  const ai = usePrefs((p) => p.ai)
  if (id === 'anthropic')
    return (
      <TextSetting
        label={t('API key')}
        secret
        placeholder="sk-ant-…"
        value={ai.anthropic.apiKey}
        onCommit={(apiKey) => setAiPrefs({ anthropic: { ...ai.anthropic, apiKey } })}
        hint={
          <>
            <p className="hint">{t('Create a key at console.anthropic.com. Usage is billed to your Anthropic account.')}</p>
            <KeyNote encrypted={t('The key is stored on this computer, encrypted by the system, and is sent only to Anthropic.')} plain={t('The key is stored on this computer, unencrypted, and is sent only to Anthropic.')} />
          </>
        }
      />
    )
  if (id === 'claude-cli')
    return (
      <>
        <p className="hint">{t('Uses the Claude Code command-line program installed on this computer, with the account it is signed in to, so no API key is needed here. It must be installed and signed in (run “claude” in a terminal once).')}</p>
        <p className="hint">{t('It runs with its command and file tools switched off, in an empty folder. It cannot look at imported pictures.')}</p>
      </>
    )
  if (id === 'ollama')
    return (
      <>
        <TextSetting
          label={t('Address')}
          value={ai.ollama.baseUrl}
          onCommit={(baseUrl) => setAiPrefs({ ollama: { ...ai.ollama, baseUrl } })}
          hint={
            <>
              <p className="hint">{t('Runs entirely on this computer: nothing is sent over the internet. The model must support tool calling.')}</p>
              {!platform.desktop && <p className="hint">{t('In a browser, Ollama must be told to accept requests from this page (its OLLAMA_ORIGINS setting). The desktop app does not need that.')}</p>}
            </>
          }
        />
        <ServiceModel service={{ ...ai.ollama, apiKey: '' }} placeholder={t('A model you have pulled, as listed by “ollama list”')} value={ai.ollama.model} onChange={(model) => setAiPrefs({ ollama: { ...ai.ollama, model } })} />
      </>
    )
  if (id === 'compatible')
    return (
      <>
        <TextSetting label={t('Address')} placeholder="https://api.openai.com/v1" value={ai.compatible.baseUrl} onCommit={(baseUrl) => setAiPrefs({ compatible: { ...ai.compatible, baseUrl } })} />
        <TextSetting
          label={t('API key')}
          secret
          value={ai.compatible.apiKey}
          onCommit={(apiKey) => setAiPrefs({ compatible: { ...ai.compatible, apiKey } })}
          hint={
            <>
              <p className="hint">{t('Works with any service that accepts the OpenAI chat-completions format and supports tool calling.')}</p>
              <KeyNote encrypted={t('The key is stored on this computer, encrypted by the system, and is sent only to the address above.')} plain={t('The key is stored on this computer, unencrypted, and is sent only to the address above.')} />
            </>
          }
        />
        <ServiceModel service={ai.compatible} placeholder={t('The model name your service expects')} value={ai.compatible.model} onChange={(model) => setAiPrefs({ compatible: { ...ai.compatible, model } })} />
      </>
    )
  return (
    <p className="hint">
      The dev server's pretend model (apps/web/devModel.ts): no key, no tokens. Pick “thinker” or “quick” in the Assistant panel. Words in a message change what it does: long, slow, tool, draw, error; with the experts, kitchen plays the team.
    </p>
  )
}

/**
 * The team, as the person may see and set it: for each speaker its colour, whether it is in the
 * team, and, opened, the instructions it is given of its trade (which the person may rewrite, in
 * any language), what it may change and the standards it goes by where the drawing stands; then
 * what every expert is told of how to work in the app (the owner's wish: to understand and to set
 * what each trade is told).
 */
function TeamSettings() {
  const colors = usePrefs((p) => p.ai.colors)
  const [open, setOpen] = useState<SpeakerId | null>(null)
  return (
    <div className="pref-item">
      <div className="pref-field">
        <span>{t('The team')}</span>
      </div>
      <p className="hint">{t('Open one to read what it is told of its trade, and to change it. Its colour is its cursor’s and its cards’.')}</p>
      <div className="team-list">
        {SPEAKERS.map((s) => (
          <TeamRow key={s.id} id={s.id} open={open === s.id} onToggle={() => setOpen(open === s.id ? null : s.id)} />
        ))}
      </div>
      {Object.keys(colors).length > 0 && (
        <button type="button" className="text-button" onClick={() => setAiPrefs({ colors: {} })}>
          {t('Reset the colours')}
        </button>
      )}
      <details className="team-rules">
        <summary>{t('What every expert is told of how to work in OpenCalque')}</summary>
        <pre>{EXPERT_RULES}</pre>
      </details>
    </div>
  )
}

/** One speaker of the team: its colour, its name, whether it is in the team; opened, what it is told and may do. */
function TeamRow(props: { id: SpeakerId; open: boolean; onToggle: () => void }) {
  const { id, open } = props
  const color = usePrefs((p) => p.ai.colors[id])
  const off = usePrefs((p) => p.ai.expertsOff.includes(id))
  const own = usePrefs((p) => p.ai.briefs[id])
  const doc = useStore((s) => s.doc)
  const speaker = speakerOf(id)
  const who = useWho(id)
  const setColor = (value: unknown) => {
    const next = { ...usePrefs.getState().ai.colors }
    if (typeof value === 'string' && /^#[0-9a-f]{6}/i.test(value)) next[id] = value.slice(0, 7).toLowerCase()
    else delete next[id]
    setAiPrefs({ colors: next })
  }
  const setOn = (on: boolean) => {
    const rest = usePrefs.getState().ai.expertsOff.filter((e) => e !== id)
    setAiPrefs({ expertsOff: on ? rest : [...rest, id] })
  }
  const changes = id === 'assistant' ? [] : [...new Set(kindsOf(id, registry).map((kind) => t(registry.parametric.get(kind)?.label ?? kind)))]
  const also = ALSO_CHANGES[id]
  return (
    <div className={`team-row${open ? ' open' : ''}${off ? ' off' : ''}`} style={who}>
      <div className="team-head">
        <ColorChoice stored={color} fallback={speaker.color} plain compact title={t('Colour of {expert}', { expert: t(speaker.name) })} commit={setColor} />
        <button type="button" className="team-name" aria-expanded={open} onClick={props.onToggle}>
          <ChevronRight className="team-chevron" size={12} aria-hidden />
          <SpeakerIconOf id={id} size={14} />
          <span className="team-title">{t(speaker.name)}</span>
          <span className="team-does faint">{t(speaker.does)}</span>
          {own && <span className="team-own">{t('Your instructions')}</span>}
        </button>
        {id !== 'assistant' && (
          <input type="checkbox" role="switch" className="pref-switch" checked={!off} title={off ? t('Bring {expert} back into the team', { expert: t(speaker.name) }) : t('Leave {expert} out of the team', { expert: t(speaker.name) })} aria-label={t('{expert} in the team', { expert: t(speaker.name) })} onChange={(e) => setOn(e.target.checked)} />
        )}
      </div>
      {open && (
        <div className="team-detail">
          <BriefField id={id} />
          {(changes.length > 0 || also) && (
            <div className="team-part">
              <span className="team-label">{t('What it may change')}</span>
              <p>{[also ? t(also) : null, ...changes].filter(Boolean).join(', ')}</p>
            </div>
          )}
          {id !== 'assistant' && (
            <div className="team-part">
              <span className="team-label">{t('The rules it goes by, where this drawing stands')}</span>
              <p className="team-english">{standardsOf(id, doc, language())}</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** What a speaker is told of its trade: the person's own words, or the app's, which Reset brings back. Saved when the field is left. */
function BriefField({ id }: { id: SpeakerId }) {
  const own = usePrefs((p) => p.ai.briefs[id])
  const shipped = tradeBrief(id)
  const [text, setText] = useState(own ?? shipped)
  useEffect(() => setText(own ?? shipped), [own, shipped])
  const commit = (value: string) => {
    const next = { ...usePrefs.getState().ai.briefs }
    const kept = value.trim().slice(0, BRIEF_LENGTH)
    if (kept === '' || kept === shipped.trim()) delete next[id]
    else next[id] = kept
    setAiPrefs({ briefs: next })
  }
  return (
    <div className="team-part">
      <span className="team-label">{id === 'assistant' ? t('How it brings the experts in') : t('What it knows of its trade')}</span>
      <textarea className="team-brief" rows={7} spellCheck={false} value={text} maxLength={BRIEF_LENGTH} onChange={(e) => setText(e.target.value)} onBlur={() => commit(text)} />
      <div className="team-brief-foot">
        <span className="hint">{t('Sent to the model at the start of each conversation, in English as it ships; you may write it in your language.')}</span>
        {own !== undefined && (
          <button type="button" className="text-button" onClick={() => commit('')}>
            {t('Reset')}
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * The model of a service that lists its own (Ollama, one of the chat-completions protocol): chosen
 * from what it reports, or typed when it cannot be reached or does not say.
 */
function ServiceModel(props: { service: { baseUrl: string; apiKey: string }; value: string; placeholder: string; onChange: (model: string) => void }) {
  const { baseUrl, apiKey } = props.service
  const [models, setModels] = useState<string[] | null | 'loading'>(null)
  // Tells whether the last fetch found nothing, so a service that cannot be reached says so.
  const [failed, setFailed] = useState(false)
  // The number of the last fetch asked for: an older answer (or a changed address) is left out.
  const asked = useRef(0)
  const fetchModels = () => {
    const id = ++asked.current
    setModels('loading')
    setFailed(false)
    void serviceModels({ baseUrl, apiKey }).then((list) => {
      if (id !== asked.current) return
      setModels(list)
      setFailed(list === null)
    })
  }
  useEffect(() => {
    fetchModels()
    return () => {
      asked.current++
    }
    // Fetched again when the address or the key changes: `fetchModels` reads the ones of that render.
  }, [baseUrl, apiKey])
  // Typed while the list is not known yet or could not be fetched: saved when the field is left.
  const [text, setText] = useState(props.value)
  useEffect(() => setText(props.value), [props.value])
  const loading = models === 'loading'
  // The label names the field, not the refresh button before it: a click on "Model" does not fetch again.
  const field = useId()
  const listed = models === null || loading ? null : props.value === '' || models.includes(props.value) ? models : [...models, props.value]
  return (
    <Setting
      label={t('Model')}
      control={field}
      hint={
        listed === null && !loading && failed
          ? t('The service did not list its models. Type the model name, or try again.')
          : loading
            ? t('Fetching the models…')
            : t('The models the service at this address says it has.')
      }
    >
      <IconButton title={t('Fetch the list of models again')} onClick={fetchModels} disabled={loading}>
        <RefreshCw size={14} />
      </IconButton>
      {listed === null ? (
        <input
          id={field}
          type="text"
          autoComplete="off"
          spellCheck={false}
          placeholder={props.placeholder}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => text.trim() !== props.value && props.onChange(text.trim())}
        />
      ) : (
        <Select
          id={field}
          value={props.value}
          placeholder={t('Choose a model')}
          search={listed.length > 12 ? t('Find a model') : undefined}
          options={listed.map((id) => ({ value: id, label: id }))}
          onChange={props.onChange}
        />
      )}
    </Setting>
  )
}

/**
 * Sends one short message to the chosen model and says whether it answered, so that settings can be
 * checked before the assistant is used. What it said is cleared when the settings change.
 */
function ConnectionTest({ provider }: { provider: AiProvider }) {
  const ai = usePrefs((p) => p.ai)
  const [result, setResult] = useState<{ ok: boolean; message: string } | 'testing'>()
  const settings = JSON.stringify(ai)
  useEffect(() => setResult(undefined), [settings])
  const test = () => {
    setResult('testing')
    // Read as they are now: leaving a field to press the button has just saved it.
    const now = usePrefs.getState().ai
    void testConnection({ ...now, provider }).then((outcome) => JSON.stringify(usePrefs.getState().ai) === JSON.stringify(now) && setResult(outcome))
  }
  return (
    <div className="pref-item">
      <button className="text-button" disabled={result === 'testing'} onClick={test}>
        {t('Test connection')}
      </button>
      {result === 'testing' ? (
        <p className="hint">{t('Waiting for the model to answer…')}</p>
      ) : result ? (
        <p className={`hint ${result.ok ? 'success' : 'warning'}`} role="status">
          {result.message}
        </p>
      ) : (
        <p className="hint">{t('Sends one short message to the model, which costs a few tokens.')}</p>
      )}
    </div>
  )
}

/** A word of a command line, quoted unless it is plain: a path on Windows has backslashes, and often spaces. */
const shellWord = (word: string) => (/^[\w./:=-]+$/.test(word) ? word : `"${word}"`)

/** Agents outside the app: whether they may work on the open drawing, and how to connect one. */
function AgentSettings() {
  const agentBridge = usePrefs((p) => p.agentBridge)
  const [server, setServer] = useState<{ line: string; node?: boolean }>()
  useEffect(() => {
    void platform.agentBridge?.command().then(({ command, args, node }) => setServer({ line: [command, ...args].map(shellWord).join(' '), node }))
  }, [])
  // The same server for each agent, added the way that agent adds one.
  const connect = server ? ['claude', 'codex'].map((agent) => `${agent} mcp add opencalque-live -- ${server.line}`) : []
  const copy = (line: string) => void navigator.clipboard.writeText(line).then(() => toast(t('Copied to the clipboard')))
  return (
    <>
      <Toggle
        label={t('Let agents on this computer work on the open drawing')}
        checked={agentBridge}
        onChange={(on) => setPrefs({ agentBridge: on })}
        hint={
          <>
            <p className="hint">{t('Programs on this computer that know how to reach it, such as Claude Code through the OpenCalque MCP server, can then read the open drawing and change it. Each change can be undone.')}</p>
            <p className="hint">{t('Any program you run on this computer can then reach the open drawing, so turn this off when you are not using it.')}</p>
          </>
        }
      />
      <div className="pref-item">
        <p className="hint">{t('To connect Claude Code or Codex, run its line once in a terminal:')}</p>
        {connect.map((line) => (
          <div key={line} className="pref-command">
            <code>{line}</code>
            <button className="text-button" onClick={() => copy(line)}>
              {t('Copy')}
            </button>
          </div>
        ))}
        {server?.node && <p className="hint">{t('This needs Node.js 22 or later on this computer.')}</p>}
        <p className="hint">
          <a href={`${REPOSITORY}#ai-agents`} target="_blank" rel="noreferrer">
            {t('Other agents, and working on files')}
          </a>
        </p>
      </div>
    </>
  )
}

function GeneralSettings() {
  const prefs = usePrefs()
  return (
    <>
      <Section title={t('Language and appearance')}>
        <Setting label={t('Language')}>
          <Select value={prefs.language} onChange={(language) => setPrefs({ language })} options={[{ value: 'auto', label: t('Same as the system') }, ...LANGUAGES.map(([code, name]) => ({ value: code, label: name }))]} />
        </Setting>
        <Setting label={t('Theme')}>
          <Select
            value={prefs.theme}
            onChange={(theme) => setPrefs({ theme: theme as typeof prefs.theme })}
            options={[
              { value: 'system', label: t('Same as the system') },
              { value: 'light', label: t('Light') },
              { value: 'dark', label: t('Dark') },
            ]}
          />
        </Setting>
        {prefs.theme !== 'light' && (
          <Toggle
            label={t('Dark drawing area')}
            checked={prefs.darkCanvas}
            onChange={(darkCanvas) => setPrefs({ darkCanvas })}
            hint={t('In the dark theme, the drawing is shown light on dark. Turned off, it keeps the colours it will have on paper. Exports are never changed.')}
          />
        )}
        <div className="pref-item">
          <button className="text-button" onClick={resetLayout}>
            {t('Reset the panel layout')}
          </button>
        </div>
      </Section>
      <Section title={t('Units')}>
        <Setting label={t('Unit')} hint={t('Lengths are shown and typed in this unit, and rooms and tables write their areas in m², or in ft² for feet and inches, in every drawing opened. A different unit can always be typed after a number, such as 350 cm.')}>
          <Select value={prefs.unit} onChange={(unit) => setPrefs({ unit: unit as typeof prefs.unit })} options={UNITS.map(([code, name]) => ({ value: code, label: t(name) }))} />
        </Setting>
        {prefs.unit === 'ft-in' && (
          <Setting label={t('To the nearest')}>
            <Select value={String(prefs.fraction)} onChange={(under) => setPrefs({ fraction: Number(under) })} options={FRACTIONS.map((under) => ({ value: String(under), label: `1/${under}"` }))} />
          </Setting>
        )}
        <Setting label={t('Sheet sizes')} hint={t('The standard sheets a paper is drawn to: ISO (A4, A3…), or the ARCH and ANSI sizes used in the United States. Any of them can be given to a paper in its properties.')}>
          <Select value={prefs.paperSeries} onChange={(series) => setPrefs({ paperSeries: series as PaperSeries })} options={PAPER_SERIES.map((series) => ({ value: series, label: series }))} />
        </Setting>
        <Setting label={t('Decimal mark')} hint={t('Numbers are written with it, in the panels and on the drawing. Either mark can be typed.')}>
          <Select
            value={prefs.decimal}
            onChange={(decimal) => setPrefs({ decimal: decimal as typeof prefs.decimal })}
            options={[
              { value: 'auto', label: t('As the language writes it') },
              { value: '.', label: t('With a point: 1.5') },
              { value: ',', label: t('With a comma: 1,5') },
            ]}
          />
        </Setting>
      </Section>
      <Section title={t('Starting and saving')}>
        <Toggle
          label={t('Save automatically')}
          checked={prefs.autosave}
          onChange={(autosave) => setPrefs({ autosave })}
          hint={t('A drawing is saved to its file a moment after each change. A new drawing has to be saved once first, to give it a file.')}
        />
        <Toggle label={t('Show the welcome window when the app starts')} checked={prefs.showWelcome} onChange={(showWelcome) => setPrefs({ showWelcome })} />
        {platform.checkForUpdate && (
          <Toggle
            label={t('Check for a new version when the app starts')}
            checked={prefs.checkUpdates}
            onChange={(checkUpdates) => setPrefs({ checkUpdates })}
            hint={t('OpenCalque asks GitHub, where it is published, whether a newer version is out. Where it can, it downloads it and installs it when the app closes.')}
          />
        )}
      </Section>
    </>
  )
}

function DrawingSettings() {
  const prefs = usePrefs()
  return (
    <>
      <Section title={t('Grid and snapping')}>
        <Toggle label={t('Show the grid')} checked={prefs.showGrid} onChange={(showGrid) => setPrefs({ showGrid })} />
        <Toggle label={t('Snap to the grid')} checked={prefs.snapToGrid} onChange={(snapToGrid) => setPrefs({ snapToGrid })} />
        <Toggle
          label={t('Snap to existing objects, and line up what is moved with them')}
          checked={prefs.snapToObjects}
          onChange={(snapToObjects) => setPrefs({ snapToObjects })}
          hint={
            <>
              <p className="hint">{t('A point being placed snaps to the points of objects, the middle of a line, the centre and the quadrant points of a circle, where two lines or circles cross, the foot of a perpendicular, where a line touches a circle, or the line itself. An object being moved lines up with the sides and middles of the others, and keeps equal gaps with its neighbours.')}</p>
              <p className="hint">{t('Each of these is switched on and off in View › Snapping, or under Snapping in the display options, beside the 2D / 3D switch.')}</p>
              <p className="hint">{t('Holding Alt while drawing or moving turns snapping off for that moment.')}</p>
            </>
          }
        />
      </Section>
      <Section title={t('Rooms')}>
        <Toggle
          label={t('Add a room when walls close a space')}
          checked={prefs.autoRooms}
          onChange={(autoRooms) => setPrefs({ autoRooms })}
          hint={<p className="hint">{t('With its name and area, as the Room tool puts one. Spaces smaller than a square metre are left out, and a room deleted is not put back.')}</p>}
        />
      </Section>
      <Section title={t('Groups and components')}>
        <Setting label={t('Editing inside a group')}>
          <Select
            value={prefs.editGroups}
            onChange={(editGroups) => setPrefs({ editGroups: editGroups as typeof prefs.editGroups })}
            options={[
              { value: 'faded', label: t('Show the rest of the drawing faded') },
              { value: 'alone', label: t('Show the group alone') },
            ]}
          />
        </Setting>
        <Setting
          label={t('Editing a component')}
          hint={t('Faded, the rest of the drawing can be snapped to but not selected. A component opened from the Components panel or the object library, or placed both stretched and turned, is always shown alone.')}
        >
          <Select
            value={prefs.editComponents}
            onChange={(editComponents) => setPrefs({ editComponents: editComponents as typeof prefs.editComponents })}
            options={[
              { value: 'faded', label: t('Show the rest of the drawing faded') },
              { value: 'alone', label: t('Show the component alone') },
            ]}
          />
        </Setting>
      </Section>
    </>
  )
}

/** Names a toolbar item in a list: its tooltip up to the colon, the explanation after it being for the tooltip. */
const itemName = (id: string) => (id === SEPARATOR ? t('Separator') : t(itemOf(id)!.title).split(/\s*:/)[0])

/** The picture of a toolbar item; a separator as the line it is. */
function ItemIcon({ id }: { id: string }) {
  if (id === SEPARATOR) return <span className="toolbar-separator" />
  const Icon = itemOf(id)!.icon
  return <Icon size={15} />
}

/** The toolbar as it will look: its buttons, a list shown by its first tool and an arrow, and its separators. */
function ToolbarPreview({ layout }: { layout: ToolbarLayout }) {
  return (
    <div className="toolbar-preview" aria-hidden>
      {tidyToolbar(layout).map((entry, i) =>
        entry === SEPARATOR ? (
          <hr key={i} />
        ) : (
          <span key={i} className="toolbar-preview-button" title={entry.map(itemName).join(', ')}>
            <ItemIcon id={entry[0]} />
            {entry.length > 1 && <ChevronUp size={10} />}
          </span>
        ),
      )}
    </div>
  )
}

/** A small button of a row: here, only taking it out; everything else is done by dragging. */
function RowAction(props: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button className="icon-button" title={props.title} aria-label={props.title} onClick={props.onClick}>
      {props.children}
    </button>
  )
}

/** Which saved toolbar the one in use is: its place among them, 'default' for the one that comes, or 'changed' for none. */
function toolbarInUse(layout: ToolbarLayout, saved: SavedToolbar[]): string {
  const at = saved.findIndex((one) => sameToolbar(one.toolbar, layout))
  return at >= 0 ? String(at) : sameToolbar(layout, TOOLBAR_DEFAULT) ? 'default' : 'changed'
}

/**
 * The floating toolbar, set up by dragging, as it reads from left to right: its buttons and its
 * separators, a list of tools open under its button. A row is dragged between two others to move it,
 * onto a button to join its list, out of a list to a button of its own, or onto what is not in the
 * toolbar to take it out; what is not in it, a separator among them, is dragged in. The toolbar in
 * use can be saved under a name, and those saved switched between, at the top.
 */
function ToolbarSettings() {
  const layout = tidyToolbar(usePrefs((p) => p.toolbar), true)
  const saved = usePrefs((p) => p.savedToolbars)
  const [dragging, setDragging] = useState<DragSource | null>(null)
  // Read by the handlers, which may run before the drag's start is drawn: what is dragged, now.
  const carried = useRef<DragSource | null>(null)
  const [over, setOver] = useState<DropTarget | null>(null)
  const [name, setName] = useState('')
  const save = (toolbar: ToolbarLayout) => setPrefs({ toolbar })
  const held = itemsIn(layout)
  const missing = [SEPARATOR, ...ALL_ITEMS.filter((id) => !held.has(id))]
  const inUse = toolbarInUse(layout, saved)

  const start = (source: DragSource) => (e: React.DragEvent) => {
    e.stopPropagation()
    e.dataTransfer.effectAllowed = 'move'
    // Something must be carried for the drag to start everywhere; what is carried is in `dragging`.
    e.dataTransfer.setData('text/plain', '')
    carried.current = source
    setDragging(source)
  }
  const end = () => {
    carried.current = null
    setDragging(null)
    setOver(null)
  }
  /** Lets go of what is dragged at `target`, or wherever `aim` says from where the pointer is over the row. */
  const target = (aim: (e: React.DragEvent) => DropTarget | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!carried.current) return
      const at = aim(e)
      if (!at) return
      e.preventDefault()
      e.stopPropagation()
      if (JSON.stringify(at) !== JSON.stringify(over)) setOver(at)
    },
    onDrop: (e: React.DragEvent) => {
      const source = carried.current
      const at = source && aim(e)
      if (!at) return
      e.preventDefault()
      e.stopPropagation()
      save(dropOn(layout, source!, at))
      end()
    },
  })
  /** Over a row of the toolbar: its upper half puts before it, its lower half after it, and its middle, on a button of tools, joins its list. */
  const onRow = (at: number) => (e: React.DragEvent): DropTarget => {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const y = (e.clientY - box.top) / box.height
    if (carried.current && canJoin(layout, carried.current, at) && y > 0.25 && y < 0.75) return { kind: 'join', at }
    return { kind: 'before', at: y < 0.5 ? at : at + 1 }
  }
  /** Over a tool of a list: before it or after it, in the list. */
  const onListRow = (at: number, index: number) => (e: React.DragEvent): DropTarget => {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    return { kind: 'list', at, index: e.clientY - box.top < box.height / 2 ? index : index + 1 }
  }
  const lineBefore = (at: number) => over?.kind === 'before' && over.at === at
  const joining = (at: number) => over?.kind === 'join' && over.at === at
  const lineInList = (at: number, index: number) => over?.kind === 'list' && over.at === at && over.index === index

  return (
    <>
      <Section title={t('Toolbars')}>
        <Setting label={t('Toolbar in use')} hint={t('Switching applies it at once. Changes are made to the toolbar in use; save it again to keep them under its name.')}>
          <Select
            value={inUse}
            onChange={(chosen) => {
              if (chosen === 'default') save(TOOLBAR_DEFAULT)
              else if (chosen !== 'changed') save(saved[Number(chosen)].toolbar)
            }}
            options={[
              { value: 'default', label: t('As it comes') },
              ...saved.map((one, i) => ({ value: String(i), label: one.name })),
              ...(inUse === 'changed' ? [{ value: 'changed', label: t('Changed, not saved') }] : []),
            ]}
          />
        </Setting>
        <form
          className="pref-item toolbar-save"
          onSubmit={(e) => {
            e.preventDefault()
            if (!name.trim()) return
            setPrefs({ savedToolbars: saveToolbar(saved, name, layout) })
            setName('')
          }}
        >
          <input aria-label={t('Name of the toolbar')} placeholder={t('Name of the toolbar')} value={name} onChange={(e) => setName(e.target.value)} />
          <button className="pill" type="submit" disabled={!name.trim()}>
            {t('Save')}
          </button>
          {/^\d+$/.test(inUse) && (
            <button type="button" className="text-button" onClick={() => setPrefs({ savedToolbars: saved.filter((_, i) => i !== Number(inUse)) })}>
              {t('Delete “{name}”', { name: saved[Number(inUse)].name })}
            </button>
          )}
        </form>
      </Section>
      <Section title={t('Toolbar')}>
        <div className="pref-item">
          <ToolbarPreview layout={layout} />
          <p className="hint">{t('Drag a row between two others to move it, onto a button to put it in its list, out of a list to give it a button of its own, or onto “Not in the toolbar” to take it out. A button with a list shows the tool used last; the small arrow beside it opens the list. A right-click on the toolbar opens this page.')}</p>
        </div>
        <ol className="toolbar-items" onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(null)}>
          {layout.map((entry, at) => {
            const list = entry !== SEPARATOR && entry.length > 1
            const ids = entry === SEPARATOR ? [SEPARATOR] : entry
            return (
              <li key={`${ids.join(' ')} ${at}`} className={`toolbar-item${dragging?.kind === 'entry' && dragging.at === at ? ' dragged' : ''}`}>
                <div
                  className={`toolbar-item-row${lineBefore(at) ? ' drop-before' : ''}${joining(at) ? ' drop-join' : ''}${entry === SEPARATOR ? ' separator-row' : ''}`}
                  draggable
                  onDragStart={start({ kind: 'entry', at })}
                  onDragEnd={end}
                  {...target(onRow(at))}
                >
                  <GripVertical size={13} className="faint" />
                  <ItemIcon id={ids[0]} />
                  <span className="toolbar-item-name">{list ? t('List of {n} tools', { n: String(ids.length) }) : itemName(ids[0])}</span>
                  <RowAction title={t('Take out of the toolbar')} onClick={() => save(removeEntry(layout, at))}>
                    <X size={13} />
                  </RowAction>
                </div>
                {list && (
                  <ol className="toolbar-list">
                    {ids.map((id, index) => (
                      <li
                        key={id}
                        className={`toolbar-item-row${lineInList(at, index) ? ' drop-before' : ''}${dragging?.kind === 'tool' && dragging.at === at && dragging.index === index ? ' dragged' : ''}`}
                        draggable
                        onDragStart={start({ kind: 'tool', at, index })}
                        onDragEnd={end}
                        {...target(onListRow(at, index))}
                      >
                        <GripVertical size={13} className="faint" />
                        <ItemIcon id={id} />
                        <span className="toolbar-item-name">{itemName(id)}</span>
                        <RowAction title={t('Take out of the toolbar')} onClick={() => save(removeEntry(layout, at, index))}>
                          <X size={13} />
                        </RowAction>
                      </li>
                    ))}
                    {/* After its last tool, the end of the list. */}
                    <li className={`toolbar-list-end${lineInList(at, ids.length) ? ' drop-before' : ''}`} {...target(() => ({ kind: 'list', at, index: ids.length }))} />
                  </ol>
                )}
              </li>
            )
          })}
          <li className={`toolbar-end${lineBefore(layout.length) ? ' drop-before' : ''}`} {...target(() => ({ kind: 'before', at: layout.length }))}>
            {t('Drop here to put it at the end')}
          </li>
        </ol>
        <div className="toolbar-actions">
          <button className="text-button" onClick={() => save(TOOLBAR_DEFAULT)}>
            {t('Back to the toolbar as it comes')}
          </button>
        </div>
      </Section>
      <section className="pref-section">
        <h3 className="pref-heading">{t('Not in the toolbar')}</h3>
        <ol
          className={`pref-card toolbar-items toolbar-palette${over?.kind === 'remove' ? ' drop-remove' : ''}`}
          {...target(() => (carried.current && carried.current.kind !== 'new' ? { kind: 'remove' } : null))}
        >
          {missing.map((id) => (
            <li key={id} className={`toolbar-item-row${id === SEPARATOR ? ' separator-row' : ''}`} draggable onDragStart={start({ kind: 'new', id })} onDragEnd={end}>
              <GripVertical size={13} className="faint" />
              <ItemIcon id={id} />
              <span className="toolbar-item-name">{itemName(id)}</span>
              <RowAction title={`${t('Add to the toolbar')}: ${itemName(id)}`} onClick={() => save(addEntry(layout, id))}>
                <Plus size={13} />
              </RowAction>
            </li>
          ))}
        </ol>
      </section>
    </>
  )
}

const matches = (command: Command, query: string) => {
  const text = searchable(`${t(command.category)} ${t(command.title)} ${command.category} ${command.title} ${command.keywords ?? ''} ${keysOf(command).map(formatKey).join(' ')}`)
  return searchable(query).split(/\s+/).every((word) => text.includes(word))
}

/** The name of each speed of the wheel. */
const WHEEL_SPEED_NAMES: Record<(typeof WHEEL_SPEEDS)[number], string> = { 0.5: msg('Slow'), 1: msg('Normal'), 2: msg('Fast'), 3: msg('Very fast') }

/** What the drawing is scrolled with: a mouse, whose wheel zooms, or a trackpad, on which two fingers move the view (`canvas/wheel.ts`). */
function PointingSetting() {
  const scroll = usePrefs((s) => s.scroll)
  const wheelSpeed = usePrefs((s) => s.wheelSpeed)
  return (
    <Section title={t('Mouse and trackpad')}>
      <Setting
        label={t('Scrolling with')}
        hint={
          <>
            <p className="hint">{t('With a mouse, the wheel zooms. On a trackpad, two fingers move the view. Automatic tells them apart by how they scroll, which a mouse with a fine wheel can get wrong: then say which you use.')}</p>
            <p className="hint">{t('A pinch on a trackpad, or Ctrl (⌘ on a Mac) with the wheel, always zooms. Shift with the wheel moves the view sideways. Space, or the middle button, held while dragging, moves it too.')}</p>
          </>
        }
      >
        <Select
          value={scroll}
          onChange={(chosen) => setPrefs({ scroll: chosen as typeof scroll })}
          options={[
            { value: 'auto', label: t('Automatic') },
            { value: 'mouse', label: t('Mouse') },
            { value: 'trackpad', label: t('Trackpad') },
          ]}
        />
      </Setting>
      <Setting label={t('Wheel speed')} hint={<p className="hint">{t('How far a turn of the mouse wheel zooms, or moves the view with Shift. A trackpad follows your fingers.')}</p>}>
        <Select
          value={String(wheelSpeed)}
          onChange={(chosen) => setPrefs({ wheelSpeed: Number(chosen) })}
          options={WHEEL_SPEEDS.map((speed) => ({ value: String(speed), label: t(WHEEL_SPEED_NAMES[speed]) }))}
        />
      </Setting>
    </Section>
  )
}

/** Every command with its shortcut, to look through and to change. */
function ShortcutSettings() {
  const overrides = useCommands((s) => s.overrides)
  const [query, setQuery] = useState('')
  // `overrides` is a dependency so that the shortcuts shown stay current after a change.
  const commands = useMemo(() => allCommands().filter((c) => matches(c, query)), [query, overrides])

  return (
    <>
      <PointingSetting />
      <h3 className="pref-heading">{t('Shortcuts')}</h3>
      <p className="hint">{t('Click a shortcut, then press the keys you want for it; + gives the command one more. Backspace removes it; Esc leaves it as it is.')}</p>
      <div className="shortcut-bar">
        <input placeholder={t('Search a command or a key…')} value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="text-button" onClick={() => executeById('shortcuts.reset')}>
          {t('Reset all shortcuts')}
        </button>
        <button className="text-button" title={t('Export keyboard shortcuts…')} onClick={() => executeById('shortcuts.export')}>
          {t('Export…')}
        </button>
        <button className="text-button" title={t('Import keyboard shortcuts…')} onClick={() => executeById('shortcuts.import')}>
          {t('Import…')}
        </button>
      </div>
      <div className="shortcut-list">
        {commands.length === 0 && <p className="hint">{t('Nothing matches.')}</p>}
        {commands.map((command) => {
          return (
            <div key={command.id} className="shortcut-row">
              <span className="faint">{t(command.category)}</span>
              <span className="shortcut-title">{t(command.title)}</span>
              {isCustomised(command.id) && (
                <button className="text-button" title={t('Back to the default shortcut')} onClick={() => resetShortcut(command.id)}>
                  {t('Reset')}
                </button>
              )}
              <ShortcutKeys command={command} title={t('Click, then press the new shortcut. Backspace removes it, Esc cancels.')} />
            </div>
          )
        })}
      </div>
    </>
  )
}

/** The pages of the preferences, in the order of the list on the left. */
const PAGES: [id: string, title: string, icon: LucideIcon, page: () => React.ReactNode][] = [
  ['general', msg('General'), Settings2, GeneralSettings],
  ['drawing', msg('Drawing'), PencilRuler, DrawingSettings],
  ['ai', msg('AI'), Bot, AiSettings],
  ['toolbar', msg('Toolbar'), PanelBottom, ToolbarSettings],
  ['shortcuts', msg('Keyboard shortcuts'), Keyboard, ShortcutSettings],
  ['extensions', msg('Extensions'), Puzzle, ExtensionWarehouse],
]

/** The app's settings: a list of pages on the left, the chosen page on the right. */
export function Preferences() {
  const open = useWindows((s) => s.preferencesOpen)
  const asked = useWindows((s) => s.preferencesPage)
  const [current, setCurrent] = useState(PAGES[0][0])
  // A command that opens Preferences on a given page (Extensions) says which, once.
  useEffect(() => {
    if (!asked) return
    setCurrent(asked)
    useWindows.setState({ preferencesPage: null })
  }, [asked])
  if (!open) return null
  const [, title, , Page] = PAGES.find(([id]) => id === current) ?? PAGES[0]

  return (
    <Modal label={t('Preferences')} className="prefs" onClose={close}>
      <nav className="prefs-nav" aria-label={t('Preferences')}>
        <h2>{t('Preferences')}</h2>
        {PAGES.map(([id, name, Icon]) => (
          <button key={id} className={id === current ? 'active' : ''} aria-current={id === current ? 'page' : undefined} onClick={() => setCurrent(id)}>
            <Icon size={15} />
            {t(name)}
          </button>
        ))}
      </nav>
      <div className="prefs-page">
        <header>
          <h2>{t(title)}</h2>
          <button className="text-button" onClick={close}>
            {t('Done')}
          </button>
        </header>
        <div className="prefs-content">
          <Page />
        </div>
      </div>
    </Modal>
  )
}
