import { serializeDocument } from '@opencalque/core'
import { t } from './i18n'
import { platform } from './platform'
import { usePrefs } from './prefs'
import { forFile, isDirty, useStore } from './store'
import { savedAside, useTabs } from './tabs'
import { toast } from './windows'
import { keepViewPictures } from './perspective/keep'

/** How long the drawing must have been left alone before it is saved, in milliseconds. */
const DELAY = 2000

let timer: ReturnType<typeof setTimeout> | undefined
/** Set after a failure so that it is reported once, not every few seconds. */
let failing = false

/** Whether changes to the drawing that is open are being saved by themselves. */
export function autosaves(file = useStore.getState().file): boolean {
  // Only a drawing that already has a place to be written to: a path, or a file the browser may write.
  return usePrefs.getState().autosave && Boolean(file?.token)
}

async function save(): Promise<void> {
  await saveAside()
  const was = useStore.getState()
  if (!autosaves(was.file) || was.base || was.doc === was.saved) return
  // Its 3D views as they are now, for what reads the file without drawing them (`keepViewPictures`).
  await keepViewPictures()
  const { doc, file, base } = useStore.getState()
  if (file !== was.file || base) return
  try {
    const stored = await platform.save(serializeDocument(forFile(doc)), file!.name, file!.token)
    // The drawing may have been changed, or another one opened, while this one was being written.
    if (stored && useStore.getState().file === file) useStore.setState({ saved: doc })
    failing = false
  } catch (error) {
    if (!failing) toast(t('The drawing could not be saved automatically: {reason}', { reason: (error as Error).message }))
    failing = true
  }
}

/** Saves the drawings of the tabs not shown that were changed since they were saved: put aside within the moment autosaving waits. */
async function saveAside(): Promise<void> {
  for (const [tab, kept] of Object.entries(useTabs.getState().parked)) {
    if (!autosaves(kept.file) || kept.doc === kept.saved) continue
    try {
      if (await platform.save(serializeDocument(forFile(kept.doc, kept)), kept.file!.name, kept.file!.token)) savedAside(tab, kept.doc)
    } catch (error) {
      if (!failing) toast(t('The drawing could not be saved automatically: {reason}', { reason: (error as Error).message }))
      failing = true
    }
  }
}

/**
 * Saves the drawing to its file a moment after each change, when the setting is on. A drawing that
 * was never saved has no file yet and is left alone until it is saved once. Returns a function
 * that stops it.
 */
export function startAutosave(): () => void {
  const check = () => {
    clearTimeout(timer)
    const s = useStore.getState()
    // Not in the middle of a gesture or of typing a text: what is on screen then is only a preview.
    const aside = Object.values(useTabs.getState().parked).some((kept) => autosaves(kept.file) && isDirty(kept))
    if (!s.base && !s.editingText && ((autosaves(s.file) && isDirty(s)) || aside)) timer = setTimeout(save, DELAY)
  }
  const stops = [useStore.subscribe(check), usePrefs.subscribe(check), useTabs.subscribe(check)]
  return () => {
    clearTimeout(timer)
    for (const stop of stops) stop()
  }
}
