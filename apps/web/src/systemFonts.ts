import { useSyncExternalStore } from 'react'

/*
 * The fonts installed on this computer, offered after the four families a text can always be set
 * in. Chromium lists them (`queryLocalFonts`: the desktop app, Chrome and Edge, which ask the
 * person first); other browsers cannot, and keep the four. They are asked for the first time a list
 * of fonts is opened, since the browser asks only in answer to a click.
 *
 * A text set in one is drawn in it on the canvas and named in SVG exports; a PDF prints it in the
 * standard font nearest to it (`fontFor` in core's pdf.ts), and a computer that does not have it
 * draws it in its own sans-serif.
 */

/** What `queryLocalFonts` gives of each face of a font installed. */
interface LocalFace {
  family: string
}

/** More than any computer has: the list comes from the system, and is capped where it is turned into options. */
const MOST_FAMILIES = 5000

let families: string[] = []
let asked = false
const listeners = new Set<() => void>()

const query = (): (() => Promise<LocalFace[]>) | undefined => {
  const fn = (globalThis as { queryLocalFonts?: () => Promise<LocalFace[]> }).queryLocalFonts
  return typeof fn === 'function' ? fn.bind(globalThis) : undefined
}

/** Asks for the fonts of this computer, once; a refusal leaves the four families. */
export function askSystemFonts(): void {
  const list = query()
  if (asked || !list) return
  asked = true
  list()
    .then((faces) => {
      const names = new Set<string>()
      for (const face of faces) if (face.family && !face.family.startsWith('.')) names.add(face.family)
      families = [...names].sort((a, b) => a.localeCompare(b)).slice(0, MOST_FAMILIES)
      for (const listener of listeners) listener()
    })
    .catch(() => {})
}

/**
 * Asks at once where the person has already let the app list them (always in the desktop app), so
 * that a list of fonts opens with them in it; elsewhere they wait for the list to be opened.
 */
export function askSystemFontsIfAllowed(): void {
  if (asked || !query()) return
  navigator.permissions
    ?.query({ name: 'local-fonts' as PermissionName })
    .then((status) => status.state === 'granted' && askSystemFonts())
    .catch(() => {})
}

/** The families of the fonts installed, by name; none until `askSystemFonts` has had its answer. */
export const useSystemFonts = (): string[] =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => families,
  )

/** The CSS font family a text keeps for a font installed: its name in quotes. */
export const familyValue = (name: string): string => `"${name.replace(/["\\]/g, '\\$&')}"`

/** The name of a font a text keeps as `familyValue` made it, or what it keeps as it is (a list from a DXF). */
export function familyName(value: string): string {
  const quoted = /^"((?:[^"\\]|\\.)*)"$/.exec(value.trim())
  return quoted ? quoted[1].replace(/\\(.)/g, '$1') : value
}
