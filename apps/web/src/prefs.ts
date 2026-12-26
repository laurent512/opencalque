import { create } from 'zustand'
import type { SecretStore } from './platform'
import type { DeclarativeExtension, PaperSeries, PdfColours, SnapKind } from '@opencalque/core'
import { msg } from './i18n'
import type { PdfQuality } from './pdfQuality'
import type { Surroundings } from './surroundings'
import { readScrollPref, readWheelSpeed, type ScrollPref } from './canvas/wheel'
import { TOOLBAR_DEFAULT, type SavedToolbar, type ToolbarLayout } from './toolbar'

/** How much the Assistant may change without asking (`ai/applyMode.ts`): kept here, which loads without the core. */
export type ApplyMode = 'now' | 'approve'
export const APPLY_MODES: readonly ApplyMode[] = ['now', 'approve']

/**
 * Settings that belong to the person using the app, not to a drawing. They are kept in the
 * browser's local storage (per browser profile, or per desktop install).
 */
export interface Prefs {
  /** A language code, or 'auto' to follow the system. */
  language: string
  /** How the interface looks: 'system' follows the light or dark setting of the computer. */
  theme: 'system' | 'light' | 'dark'
  /** In the dark theme, draw the drawing light on dark too. Off, the drawing keeps its paper colours. */
  darkCanvas: boolean
  /** The unit lengths are shown and typed in. Drawings are stored in millimetres whatever it is. */
  unit: 'mm' | 'cm' | 'm' | 'in' | 'ft' | 'ft-in'
  /** With feet and inches: the fraction of an inch lengths are rounded to, as its lower number (16 for sixteenths). */
  fraction: number
  /** The mark between the whole and the decimals of a number: 'auto' writes it as the language does (a comma in French, a point in English). */
  decimal: 'auto' | '.' | ','
  /** The standard sheets a paper being drawn is offered: ISO (A4, A3…), or the US ARCH or ANSI sizes. Any of them can be chosen for a paper drawn. */
  paperSeries: PaperSeries
  /** Save a drawing to its file by itself a moment after each change. */
  autosave: boolean
  /** Offer a new drawing, a file or the example in a window when the app starts. */
  showWelcome: boolean
  /** Desktop app: look for a newer version when the app starts, and download it where it can install it. */
  checkUpdates: boolean
  showGrid: boolean
  /** The floating toolbar at the foot of the drawing: put away, its arrow stays and brings it back. */
  showToolbar: boolean
  snapToGrid: boolean
  snapToObjects: boolean
  /** The kinds of object snap switched off (View › Snapping): the others are offered while snapping to objects is on. */
  snapsOff: SnapKind[]
  /** Ortho (F8): what is drawn, moved or dragged goes only level or upright, along whichever the pointer has gone further. */
  ortho: boolean
  /** What is moved lines up with what is on other sheets too, not only on its own (`lineUp`). */
  alignAcrossSheets: boolean
  /** The pointer holds to the other levels drawn faint under the level shown, as to what is on it (`surroundings`, `ofOtherLevel`). */
  snapToOtherLevels: boolean
  /** Show how far the one object selected stands from the walls around it, as dimensions to type into. */
  showClearances: boolean
  /** Whether the 3D stands a dimension line beside the building, with the slabs, ceilings and voids of its levels, to change them there (`LevelLadder`): on by default (the owner's choice). */
  showLevelHeights: boolean
  /** Put a room, with its name and area, in each space walls close as they are drawn (`roomsAfterEdit`). */
  autoRooms: boolean
  /** The performance monitor open (`PerfMonitor.tsx`), and what the app does measured meanwhile. */
  perfMonitor: boolean
  /** While editing inside a group: the rest of the drawing shown faded around it, to see and snap to, or not shown. */
  editGroups: Surroundings
  /** The same, while editing a component gone into by one of its placements. */
  editComponents: Surroundings
  /** Desktop app: let agents on this computer work on the open drawing. Off until the person turns it on. */
  agentBridge: boolean
  /** How the Components panel shows them: one per line, or as pictures side by side. */
  componentsView: 'list' | 'grid'
  /** The sections of the Properties panel folded under their headings, by title. */
  foldedSections: string[]
  /** In the Properties panel, a width or height typed changes the other in proportion. */
  keepProportions: boolean
  /** The radius typed for Fillet is a share of the largest that fits at each corner, in percent, rather than a length. */
  filletPercent: boolean
  /**
   * How the Dimension tool goes on once a dimension is placed: it stops ('single'); it chains the
   * next on the first one's line, a click for each ('line'); or it chains each from where the last
   * ended, its own end and its own line, so that a chain can turn a corner ('corners').
   */
  dimensionMode: 'single' | 'line' | 'corners'
  /** Whether the Room divider tool draws straight dividers, one after the other, or one curving through the points clicked. */
  dividerShape: 'straight' | 'curved'
  /** Whether the Curved line tool draws a curve through the points clicked, or one they pull, as CAD programs draw a spline by its control points (`smooth` true or 'spline'). */
  curveKind: 'through' | 'pulled'
  /** Whether exports and prints carry the marks drawn on the plan to work with (the eyes of viewpoints, the lines of views): the export window's Viewpoints and view lines. */
  exportMarks: boolean
  /** How sharp the pictures of an exported PDF are (`PDF_QUALITIES`): its lines and texts are drawn the same at every one. */
  pdfQuality: PdfQuality
  /** How an exported PDF prints its colours: as they are, in greys, or its lines and texts black and its fills grey. */
  pdfColours: PdfColours
  /** Whether several sheets exported as PDF go in one file, or in one file each (handed over together, in a .zip). */
  pdfFiles: 'one' | 'each'
  /**
   * Viewpoints (`panels/properties/viewpoint.tsx`): how their views are drawn (lines on white,
   * shaded, or a depth map), and what the description given with a picture asks of the photograph
   * (the shape of the picture is its frame's): a style among those offered (`preset`, an id of
   * `perspective/wishes.ts`, '' for none), the person's own words (`style`), and a light (`light`).
   */
  perspective: { look: 'lines' | 'clay' | 'depth'; preset: string; style: string; light: string }
  /**
   * What the person scrolls over the drawing with, a mouse (its wheel zooms) or a trackpad (two
   * fingers move the view), or 'auto' to tell them apart by their events (`canvas/wheel.ts`). A
   * pinch or Ctrl with the wheel zoom whichever it is. Stored as `scroll`, read by `readScrollPref`.
   */
  scroll: ScrollPref
  /** How far a notch of a mouse's wheel zooms or moves the view, a multiple of what it did before there was a choice (`WHEEL_SPEEDS`). */
  wheelSpeed: number
  /** What the floating toolbar holds, from left to right (`toolbar.ts`): buttons, a tool or a list of tools each, and separators. */
  toolbar: ToolbarLayout
  /** Toolbars saved under a name in Preferences › Toolbar, to switch between. */
  savedToolbars: SavedToolbar[]
  extensions: {
    /** Declarative extensions the user installed, by id. They are data, so they are stored whole. */
    installed: Record<string, DeclarativeExtension>
    /** Ids of extensions that are present but switched off, including the built-in one. */
    disabled: string[]
  }
  /** Address of an extra warehouse catalog on the web, or '' for none. */
  catalogUrl: string
  /** Whether the assistant's cursor shows on the drawing while it works, with what it drafts appearing as it reaches it (View menu). */
  assistantWork: boolean
  ai: {
    /** The service in use, whose model the composer's picker chose. 'test' is the pretend model of the dev server (`apps/web/devModel.ts`), offered in dev only. */
    provider: AiProvider
    /** The services switched on besides it (Preferences › AI), whose models the picker offers (the owner's choice: Preferences turn services on, the picker chooses). */
    on: AiProvider[]
    /** Each provider keeps its own settings, so switching never sends one provider's key to another. */
    anthropic: { apiKey: string; model: string }
    /** The Claude Code CLI installed on this computer (desktop app only). An empty model means the CLI's default. */
    claudeCli: { model: string }
    /** A model running on this computer through Ollama. */
    ollama: { model: string; baseUrl: string }
    /** Any other service that speaks the OpenAI chat-completions protocol. */
    compatible: { apiKey: string; model: string; baseUrl: string }
    /** The pretend model of the dev server: 'thinker' or 'quick'. */
    test: { model: string }
    /**
     * How hard the models of an OpenAI chat-completions service think, sent as `reasoning_effort`:
     * 'none' asks for no thinking, 'default' sends nothing (the service's own default). For Ollama
     * and compatible services; Anthropic uses its own effort (CLAUDE_FEATURES).
     */
    reasoningEffort: ReasoningEffort
    /**
     * When what the assistant and its experts change reaches the drawing (`ai/applyMode.ts`): at
     * once ('now', the owner's choice for the default: each turn is undone from its foot), or once
     * the person approves its proposal ('approve'). 'auto', approving the safe ones, was taken out:
     * read from an older store, it gives the default.
     */
    apply: ApplyMode
    /** Whether the Assistant brings in its experts (`ai/experts.ts`); without them it works alone, as before. */
    team: boolean
    /** The colour of each speaker the person changed, by its id: the pastels of `ai/experts.ts` otherwise. */
    colors: Record<string, string>
    /** What the person wrote in place of a speaker's instructions (`tradeBrief` in `ai/experts.ts`), by its id. */
    briefs: Record<string, string>
    /** The experts the person left out of the team: the Assistant does not bring them in, and they are not offered. */
    expertsOff: string[]
    /** "Economical coordinator": the Assistant routes and sums up with a smaller model of the same provider, the experts keeping the one chosen (Claude only). */
    thrifty: boolean
    /**
     * Desktop only: the proxy the app's network goes through, as typed (`http://127.0.0.1:7890`,
     * `socks5://127.0.0.1:1080`). Empty follows the proxy of the system.
     */
    proxy: string
  }
  /** Whether the notes the experts leave on the plan stay shown after their cards are decided. */
  expertNotes: boolean
}

/** The services the Assistant can go through. */
export type AiProvider = 'anthropic' | 'claude-cli' | 'ollama' | 'compatible' | 'test'
export const AI_PROVIDERS: AiProvider[] = ['anthropic', 'claude-cli', 'ollama', 'compatible', 'test']

/** The thinking levels an OpenAI-compatible service can be asked for (`reasoning_effort`). 'default' sends nothing. */
export type ReasoningEffort = 'default' | 'none' | 'low' | 'medium' | 'high'
export const REASONING_EFFORTS: ReasoningEffort[] = ['default', 'none', 'low', 'medium', 'high']

export const CLAUDE_MODELS: [string, string][] = [
  ['claude-opus-5-5', 'Claude Opus 5.5'],
  ['claude-sonnet-5-5', msg('Claude Sonnet 5.5 (faster, cheaper)')],
  ['claude-haiku-5-5', msg('Claude Haiku 5.5 (fastest, cheapest)')],
  ['claude-fable-5-1', msg('Claude Fable 5.1 (most capable)')],
]

/**
 * The unit a first start begins with: feet and inches where plans are drawn in them (the region of
 * the system's language is the United States, Liberia or Myanmar), millimetres everywhere else.
 * It is a guess, shown in the welcome window to be corrected; once chosen, the unit is kept.
 */
function usualUnit(): Prefs['unit'] {
  // The first language the system lists says where it is: "en-US", "es-US".
  const first = typeof navigator === 'undefined' ? '' : (navigator.language ?? '')
  return /[-_](US|LR|MM)$/i.test(first) ? 'ft-in' : 'mm'
}

const DEFAULTS: Prefs = {
  language: 'auto',
  // A dev server starts light (the owner's choice): each worktree serves on its own port, with
  // preferences of its own, and would otherwise follow the system's dark setting every time.
  // 'development' is the dev servers' mode only: tests run in 'test', builds in 'production'.
  theme: import.meta.env.MODE === 'development' ? 'light' : 'system',
  darkCanvas: true,
  unit: usualUnit(),
  fraction: 16,
  decimal: 'auto',
  paperSeries: 'ISO',
  autosave: true,
  showWelcome: true,
  checkUpdates: true,
  showGrid: true,
  showToolbar: true,
  snapToGrid: true,
  snapToObjects: true,
  snapsOff: [],
  ortho: false,
  alignAcrossSheets: false,
  snapToOtherLevels: true,
  showClearances: true,
  showLevelHeights: true,
  autoRooms: true,
  perfMonitor: false,
  editGroups: 'faded',
  editComponents: 'alone',
  agentBridge: false,
  componentsView: 'list',
  foldedSections: [],
  keepProportions: false,
  filletPercent: true,
  dimensionMode: 'corners',
  dividerShape: 'straight',
  curveKind: 'through',
  exportMarks: false,
  pdfQuality: 'high',
  pdfColours: 'colour',
  pdfFiles: 'one',
  perspective: { look: 'clay', preset: '', style: '', light: '' },
  scroll: 'auto',
  wheelSpeed: 1,
  toolbar: TOOLBAR_DEFAULT,
  savedToolbars: [],
  extensions: { installed: {}, disabled: [] },
  catalogUrl: '',
  assistantWork: true,
  ai: {
    provider: 'anthropic',
    on: [],
    anthropic: { apiKey: '', model: 'claude-opus-5-5' },
    claudeCli: { model: '' },
    ollama: { model: '', baseUrl: 'http://localhost:11434/v1' },
    compatible: { apiKey: '', model: '', baseUrl: 'https://api.openai.com/v1' },
    test: { model: 'thinker' },
    reasoningEffort: 'default',
    apply: 'now',
    team: true,
    colors: {},
    briefs: {},
    expertsOff: [],
    thrifty: false,
    proxy: '',
  },
  expertNotes: false,
}

const STORAGE_KEY = 'opencalque.prefs'

/** Longest instructions the person may give a speaker, in characters. */
export const BRIEF_LENGTH = 8000
/** The providers whose settings hold a key, kept in the system's keychain where there is one (`keepKeysIn`). */
const KEYED = ['anthropic', 'compatible'] as const

/** Where the keys are kept once `keepKeysIn` has been given a keychain: then never written with the other preferences. */
let keychain: SecretStore | null = null
const PROVIDERS = ['anthropic', 'claudeCli', 'ollama', 'compatible', 'test'] as const

/** Whether the unit was chosen, rather than guessed from the system's language (`usualUnit`): once chosen, it is kept. */
let unitChosen = false

function load(): Prefs {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    // Before there were three ways, one at a time was a yes or no: no meant single.
    if ('dimensionChain' in stored) {
      if (stored.dimensionChain === false && stored.dimensionMode === undefined) stored.dimensionMode = 'single'
      delete stored.dimensionChain
    }
    unitChosen = stored.unit !== undefined
    const ai = { ...DEFAULTS.ai, ...stored.ai }
    for (const key of PROVIDERS) ai[key] = { ...DEFAULTS.ai[key], ...ai[key] }
    // The dev server's pretend model is not there in a build.
    if (ai.provider === 'test' && !import.meta.env.DEV) ai.provider = DEFAULTS.ai.provider
    if (!AI_PROVIDERS.includes(ai.provider)) ai.provider = DEFAULTS.ai.provider
    ai.on = Array.isArray(ai.on) ? [...new Set(ai.on.filter((id: unknown): id is AiProvider => AI_PROVIDERS.includes(id as AiProvider) && id !== ai.provider && (id !== 'test' || import.meta.env.DEV)))] : []
    // Sent to the service as it is: only a level it can be asked for.
    if (!REASONING_EFFORTS.includes(ai.reasoningEffort)) ai.reasoningEffort = DEFAULTS.ai.reasoningEffort
    if (!APPLY_MODES.includes(ai.apply)) ai.apply = DEFAULTS.ai.apply
    if (typeof ai.team !== 'boolean') ai.team = DEFAULTS.ai.team
    if (typeof ai.thrifty !== 'boolean') ai.thrifty = DEFAULTS.ai.thrifty
    // Colours as `#rrggbb`, nothing else: they are painted as they are.
    ai.colors = Object.fromEntries(Object.entries(ai.colors && typeof ai.colors === 'object' ? ai.colors : {}).filter(([, c]) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)))
    // Texts, capped: they are sent to the model at the start of each conversation.
    ai.briefs = Object.fromEntries(Object.entries(ai.briefs && typeof ai.briefs === 'object' ? ai.briefs : {}).filter(([, b]) => typeof b === 'string' && b.trim() !== '').map(([id, b]) => [id, (b as string).slice(0, BRIEF_LENGTH)]))
    ai.expertsOff = Array.isArray(ai.expertsOff) ? [...new Set(ai.expertsOff.filter((id: unknown): id is string => typeof id === 'string'))] : []
    return { ...DEFAULTS, ...stored, ai, extensions: { ...DEFAULTS.extensions, ...stored.extensions }, perspective: { ...DEFAULTS.perspective, ...stored.perspective }, scroll: readScrollPref(stored.scroll), wheelSpeed: readWheelSpeed(stored.wheelSpeed), snapsOff: readSnapsOff(stored.snapsOff) }
  } catch {
    return DEFAULTS
  }
}

/**
 * The kinds of snap switched off, as stored: names, each once. One this version does not know
 * switches nothing off, and is dropped when a kind is next switched (`toggleSnap`). Only types are
 * taken from the core here, which the preferences load without.
 */
const readSnapsOff = (value: unknown): SnapKind[] => (Array.isArray(value) ? [...new Set(value.filter((kind): kind is SnapKind => typeof kind === 'string'))] : [])

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** What of `value` differs from `fallback`, key by key: what is the same is left out. */
function differing<T extends object>(value: T, fallback: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([key, v]) => !same(v, (fallback as Record<string, unknown>)[key]))) as Partial<T>
}

/**
 * What is written to storage: only what differs from the defaults, the settings of each AI
 * provider one by one. A default changed in a later version (a newer model, a setting turned on)
 * then reaches everyone who never chose otherwise, where storing every setting would keep the old
 * defaults for good as soon as one setting was changed. The unit is kept once chosen.
 */
export function storedPrefs(prefs: Prefs): Record<string, unknown> {
  const out: Record<string, unknown> = differing(prefs, DEFAULTS)
  if (unitChosen) out.unit = prefs.unit
  const ai: Record<string, unknown> = {
    ...(prefs.ai.provider === DEFAULTS.ai.provider ? {} : { provider: prefs.ai.provider }),
    ...(prefs.ai.reasoningEffort === DEFAULTS.ai.reasoningEffort ? {} : { reasoningEffort: prefs.ai.reasoningEffort }),
    ...(prefs.ai.apply === DEFAULTS.ai.apply ? {} : { apply: prefs.ai.apply }),
    ...(prefs.ai.team === DEFAULTS.ai.team ? {} : { team: prefs.ai.team }),
    ...(Object.keys(prefs.ai.colors).length === 0 ? {} : { colors: prefs.ai.colors }),
    ...(Object.keys(prefs.ai.briefs).length === 0 ? {} : { briefs: prefs.ai.briefs }),
    ...(prefs.ai.expertsOff.length === 0 ? {} : { expertsOff: prefs.ai.expertsOff }),
    ...(prefs.ai.on.length === 0 ? {} : { on: prefs.ai.on }),
    ...(prefs.ai.thrifty === DEFAULTS.ai.thrifty ? {} : { thrifty: prefs.ai.thrifty }),
    ...(prefs.ai.proxy === DEFAULTS.ai.proxy ? {} : { proxy: prefs.ai.proxy }),
  }
  for (const key of PROVIDERS) {
    const own = differing(prefs.ai[key], DEFAULTS.ai[key])
    if (Object.keys(own).length > 0) ai[key] = own
  }
  // In a keychain, a key is not written with the rest in plain text.
  if (keychain) for (const key of KEYED) if (ai[key]) delete (ai[key] as Record<string, unknown>).apiKey
  for (const key of KEYED) if (ai[key] && Object.keys(ai[key] as object).length === 0) delete ai[key]
  delete out.ai
  if (Object.keys(ai).length > 0) out.ai = ai
  delete out.extensions
  const extensions = differing(prefs.extensions, DEFAULTS.extensions)
  if (Object.keys(extensions).length > 0) out.extensions = extensions
  return out
}

export const usePrefs = create<Prefs>(() => load())

export function setPrefs(patch: Partial<Prefs>): void {
  if (patch.unit !== undefined) unitChosen = true
  const before = usePrefs.getState().ai
  usePrefs.setState(patch)
  const after = usePrefs.getState().ai
  if (keychain) for (const key of KEYED) if (after[key].apiKey !== before[key].apiKey) void keychain.set(key, after[key].apiKey)
  write()
}

function write(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(storedPrefs(usePrefs.getState())))
  } catch {
    // Storage can be unavailable (private windows); the change then lasts for this session.
  }
}

/**
 * Keeps the keys of the assistant's services in `store`, the desktop app's keychain, from now on:
 * those it holds are read into the preferences, and those still written with the preferences (by a
 * version before, or a computer that could not encrypt them then) are moved into it and taken out of
 * them. Where the store cannot encrypt, nothing changes. Called once, at start.
 */
export async function keepKeysIn(store: SecretStore): Promise<void> {
  if (!(await store.available())) return
  const ai = { ...usePrefs.getState().ai }
  for (const key of KEYED) {
    const kept = await store.get(key)
    if (kept) ai[key] = { ...ai[key], apiKey: kept } as never
    else if (ai[key].apiKey) await store.set(key, ai[key].apiKey)
  }
  keychain = store
  usePrefs.setState({ ai })
  write()
}

export function setAiPrefs(patch: Partial<Prefs['ai']>): void {
  setPrefs({ ai: { ...usePrefs.getState().ai, ...patch } })
}
