import { useSyncExternalStore } from 'react'

/*
 * The fonts installed on this computer, by the browser's Local Font Access API
 * (`queryLocalFonts`). The desktop app is allowed it without asking; a browser asks the person
 * once, the first time they choose to see them, and remembers it. Where the API is missing
 * (Firefox, Safari) the list stays empty and only the generic fonts are offered.
 *
 * A system font is stored as a CSS family with a generic fallback (`"Name", sans-serif`), so that
 * a drawing opened on a computer without it is still drawn, in the plain font.
 */

type LocalFont = { family: string }
type FontQuery = () => Promise<LocalFont[]>

/** Most families a computer is listed with: a value from the system that drives a list. */
const MOST_FAMILIES = 2000

let families: string[] = []
let state: 'unknown' | 'asking' | 'loaded' | 'refused' = 'unknown'
const listeners = new Set<() => void>()
/** What `useSystemFonts` gives, made again at each change so that React sees it changed. */
let snapshot = { families, askable: typeof (globalThis as { queryLocalFonts?: unknown }).queryLocalFonts === 'function' }
const changed = () => {
  snapshot = { families, askable: canListFonts() && state === 'unknown' }
  listeners.forEach((listener) => listener())
}

const query = (): FontQuery | undefined => (globalThis as { queryLocalFonts?: FontQuery }).queryLocalFonts

/** Whether this browser can list the fonts of the computer at all. */
export const canListFonts = () => typeof query() === 'function'

async function load() {
  const ask = query()
  if (!ask || state === 'asking' || state === 'loaded') return
  state = 'asking'
  changed()
  try {
    const found = new Set<string>()
    for (const font of await ask()) {
      if (found.size >= MOST_FAMILIES) break
      if (font.family) found.add(font.family)
    }
    families = [...found].sort((a, b) => a.localeCompare(b))
    state = 'loaded'
  } catch {
    // Refused, or not allowed here (a page in a frame): the generic fonts are still there.
    state = 'refused'
  }
  changed()
}

/**
 * Lists the fonts if that needs no question (the desktop app, or a browser told yes before);
 * otherwise waits for `askForFonts`, which must come from a click.
 */
async function loadIfAllowed() {
  if (!canListFonts() || state !== 'unknown') return
  try {
    const permission = await navigator.permissions?.query({ name: 'local-fonts' as PermissionName })
    if (permission?.state === 'granted') return load()
  } catch {
    // A browser that does not know the permission's name: only a click lists them.
  }
}

/** Lists the fonts of the computer, asking the person where the browser does: call it from a click. */
export const askForFonts = () => void load()

/** The families installed on this computer, sorted; empty until listed. And whether a click is still needed to list them. */
export function useSystemFonts(): { families: string[]; askable: boolean } {
  return useSyncExternalStore(subscribe, () => snapshot)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  void loadIfAllowed()
  return () => void listeners.delete(listener)
}

/** The value stored for a family of the computer. */
export const fontValue = (family: string) => `"${family.replace(/["\\]/g, '')}", sans-serif`

/** The family a stored value names first, unquoted: how a font of the computer is listed. */
export const familyOf = (value: string) => (value.split(',')[0] ?? '').trim().replace(/^["']|["']$/g, '')
