import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { Asterisk, Check, ChevronDown, Cpu, FlaskConical, Plug, Plus, Search, SquareTerminal, type LucideIcon } from 'lucide-react'
import { chooseModel, isOn, listModels, reachable, type ModelChoice } from '../ai/chat'
import { FLOATING, useFloating } from '../floating'
import { msg, t } from '../i18n'
import { REASONING_EFFORTS, setAiPrefs, usePrefs, type Prefs, type ReasoningEffort } from '../prefs'
import { searchable } from '../search'
import { useWindows } from '../windows'

type Provider = Prefs['ai']['provider']

/** How a thinking effort is named, on the button and on the card. 'default' sends none: the service decides. */
export const EFFORT_WORD: Record<ReasoningEffort, string> = {
  default: msg('Auto'),
  none: msg('Off'),
  low: msg('Low'),
  medium: msg('Medium'),
  high: msg('High'),
}
/** The levels of the slider, least first; 'default' is the Auto button beside it. */
const LEVELS: ReasoningEffort[] = REASONING_EFFORTS.filter((level) => level !== 'default')

/** The providers down the picker's left, their icon and name (the names of Preferences › AI › Provider). */
const PROVIDERS: { id: Provider; icon: LucideIcon; name: string }[] = [
  { id: 'anthropic', icon: Asterisk, name: msg('Claude, with an API key') },
  { id: 'claude-cli', icon: SquareTerminal, name: msg('Claude, through the Claude Code CLI on this computer') },
  { id: 'ollama', icon: Cpu, name: msg('Local model, through Ollama') },
  { id: 'compatible', icon: Plug, name: msg('Other (OpenAI-compatible)') },
]
/** The dev server's pretend model, never seen by a user: not translated. */
const TEST = { id: 'test' as Provider, icon: FlaskConical, name: 'Test model (dev only)' }
/** The services offered: those of a build, and the pretend model on the dev server. */
export const providersHere = () => (import.meta.env.DEV ? [...PROVIDERS, TEST] : PROVIDERS)
/** A service's name, as Preferences › AI and the picker show it. */
export const nameOf = (id: Provider) => {
  const found = providersHere().find((p) => p.id === id)
  return found ? (found === TEST ? TEST.name : t(found.name)) : id
}
export const providerIcon = (id: Provider): LucideIcon => providersHere().find((p) => p.id === id)?.icon ?? Asterisk

/**
 * Whether a provider is shown in the picker (the owner's choice: the services switched on in
 * Preferences › AI that have what they need, and a + to set up another): the one in use always.
 */
const setUp = (id: Provider, ai: Prefs['ai']): boolean => id === ai.provider || (isOn(id, ai) && reachable(id, ai))

/** Opens Preferences on the AI page, where a provider is set up. */
const openSetUp = () => useWindows.setState({ preferencesOpen: true, preferencesPage: 'ai' })

/**
 * The model button of the composer: the provider's icon, the model and, for a service that takes
 * one, its thinking effort. A click opens a card after the model picker of Claude (the owner's
 * choice): a search over every provider's models along the top, the providers set up down the
 * left with a + to set up another (in Preferences), the models of the one shown, scrolling in a
 * height of their own, and under them, for those services, the effort as a slider of its levels with an Auto button.
 * Each applies at once. Choosing a model closes the card; the effort leaves it open, to be tried
 * level by level, until a click elsewhere or Escape.
 */
export function ModelCard(props: { ai: Prefs['ai']; model: string; models: ModelChoice[]; busy: boolean }) {
  const { ai, model, models, busy } = props
  const [open, setOpen] = useState(false)
  const [shown, setShown] = useState<Provider>(ai.provider)
  const [query, setQuery] = useState('')
  const [lists, setLists] = useState<Partial<Record<Provider, ModelChoice[]>>>({})
  const button = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLDivElement>(null)
  // Thinking effort is a field of the OpenAI chat-completions protocol: only those services take it.
  const thinking = ai.provider === 'compatible' || ai.provider === 'ollama' || ai.provider === 'test'
  const effort = ai.reasoningEffort
  const close = () => setOpen(false)
  const { closing, style } = useFloating(open, close, button, card)
  const setEffort = (level: ReasoningEffort) => level !== effort && setAiPrefs({ reasoningEffort: level })
  // Opened, it shows the provider in use, and asks every provider for its models.
  useEffect(() => {
    if (!open) return
    setShown(usePrefs.getState().ai.provider)
    setQuery('')
    let stale = false
    for (const { id } of providersHere()) {
      const ai = usePrefs.getState().ai
      // Only those set up are asked: opening the picker sends nothing to a service never set up.
      if (!setUp(id, ai)) continue
      void listModels({ ...ai, provider: id }).then(
        (list) => !stale && setLists((all) => ({ ...all, [id]: list.filter(([mid]) => mid !== '' || id === 'claude-cli') })),
        () => !stale && setLists((all) => ({ ...all, [id]: [] })),
      )
    }
    return () => {
      stale = true
    }
  }, [open])
  const words = searchable(query.trim())
  const label = models.find(([id]) => id === model)?.[1] || model || t('Model')
  const Icon = providerIcon(ai.provider)
  // What the list shows: the models of the provider shown, or those of every provider that match the search.
  const groups = useMemo(() => {
    const of = (id: Provider) => {
      const listed = id === ai.provider ? (lists[id] ?? models) : (lists[id] ?? [])
      return words === '' ? listed : listed.filter(([mid, name]) => searchable(`${mid} ${name}`).includes(words))
    }
    if (words === '') return [{ id: shown, models: of(shown) }]
    return providersHere()
      .filter(({ id }) => setUp(id, ai))
      .map(({ id }) => ({ id, models: of(id) }))
      .filter((g) => g.models.length > 0)
  }, [words, shown, lists, models, ai.provider])
  return (
    <>
      <button
        ref={button}
        type="button"
        className="assistant-model"
        title={`${nameOf(ai.provider)} · ${label}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={busy}
        onClick={() => {
          if (closing.current) return
          setOpen(!open)
        }}
      >
        <Icon className="assistant-model-provider" size={12} aria-hidden />
        {/* The model's name is cut when the row is short, never the effort. */}
        <span className="select-value">{label}</span>
        {thinking && effort !== 'default' && <span className="assistant-model-effort">{t(EFFORT_WORD[effort])}</span>}
        <ChevronDown className="select-chevron" size={12} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div ref={card} className={`assistant-model-card ${FLOATING}`} role="dialog" aria-label={t('Model')} style={style}>
            <label className="model-search">
              <Search size={14} aria-hidden />
              <input autoFocus value={query} placeholder={t('Search the models…')} aria-label={t('Search the models…')} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <div className="model-body">
              <div className="model-rail" role="tablist" aria-label={t('Provider')}>
                {providersHere()
                  .filter(({ id }) => setUp(id, ai))
                  .map(({ id, icon: RailIcon }) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={words === '' && shown === id}
                    className={`${words === '' && shown === id ? 'active' : ''}${id === ai.provider ? ' in-use' : ''}`}
                    title={nameOf(id)}
                    onClick={() => {
                      setQuery('')
                      setShown(id)
                    }}
                  >
                    <RailIcon size={16} aria-hidden />
                  </button>
                ))}
                <button
                  type="button"
                  className="model-rail-add"
                  title={t('Switch on another service')}
                  aria-label={t('Switch on another service')}
                  onClick={() => {
                    close()
                    openSetUp()
                  }}
                >
                  <Plus size={16} aria-hidden />
                </button>
              </div>
              <div className="assistant-model-list" role="listbox" aria-label={t('Model')}>
                {groups.length === 0 && <p className="hint model-none">{t('Nothing matches.')}</p>}
                {groups.map((group) => {
                  return (
                    <div key={group.id} className="model-group">
                      <div className="model-provider">{nameOf(group.id)}</div>
                      {lists[group.id] === undefined && group.id !== ai.provider && <p className="hint model-missing">{t('Looking for its models…')}</p>}
                      {group.models.map(([id, name]) => {
                        const chosen = group.id === ai.provider && id === model
                        return (
                          <button
                            key={id}
                            type="button"
                            role="option"
                            aria-selected={chosen}
                            className={chosen ? 'active' : undefined}
                            onClick={() => {
                              if (!chosen) chooseModel(group.id, id)
                              close()
                            }}
                          >
                            <span className="assistant-model-name">{name || t('Model')}</span>
                            {chosen && <Check size={14} aria-hidden />}
                          </button>
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            </div>
            {/* Always shown, greyed where the provider takes no effort: a row that came and went was confusing (the owner's choice). */}
            <div className={`assistant-effort${thinking ? '' : ' off'}`} title={thinking ? undefined : t('This provider takes no thinking effort: it decides itself.')}>
              {/* The level chosen; while it is Auto, which the button beside says, what the row is for. */}
              <span className="assistant-effort-word">{effort === 'default' || !thinking ? t('Thinking') : t(EFFORT_WORD[effort])}</span>
              <EffortSlider value={thinking ? effort : 'default'} onChange={setEffort} disabled={!thinking} />
              <button type="button" disabled={!thinking} className={`assistant-effort-auto${effort === 'default' || !thinking ? ' active' : ''}`} aria-pressed={effort === 'default' || !thinking} title={t('The model decides')} onClick={() => setEffort('default')}>
                {t('Auto')}
              </button>
            </div>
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
function EffortSlider(props: { value: ReasoningEffort; onChange: (level: ReasoningEffort) => void; disabled?: boolean }) {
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
        disabled={props.disabled}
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
