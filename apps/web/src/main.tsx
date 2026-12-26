import './migrate'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { blankDocument, followNumbers } from './actions'
import { App } from './App'
import { Guard } from './Guard'
import { setLanguage } from './i18n'
import { platform } from './platform'
import { keepKeysIn, usePrefs } from './prefs'
import { loadExtensions, registry, useExtensions } from './extensions'
import { loadDocument } from './store'
import { startTheme } from './theme'
import { startProxy } from './proxy'
import { startScrollbars } from './scrollbars'
import { startAgentBridge } from './ai/bridge'
import { startUpdates } from './updates'
import { keepForOffline } from './offline'
import { noteUncaughtErrors } from './feedback/errors'
import './styles.css'

// The language is known only now, so the first empty drawing is made here, with its page and
// layer named in it.
noteUncaughtErrors()
loadExtensions()
setLanguage(usePrefs.getState().language, registry.translations)
startTheme()
startProxy()
// Before the app, so that the thumbs hear a press before the menus do (`scrollbars.ts`).
startScrollbars()
startUpdates()
keepForOffline()
startAgentBridge()
if (platform.secrets) void keepKeysIn(platform.secrets)
loadDocument(blankDocument(), null)
// A handle on the editor for scripts and agents (`debug.ts`): in the dev server, or when asked for.
if (import.meta.env.DEV || localStorage.getItem('opencalque.debug') === '1') void import('./debug').then((debug) => debug.installDebugHandle())
// The drawing open writes its numbers as the user reads them, the unit chosen in the welcome window or later (`followNumbers`).
usePrefs.subscribe((now, before) => {
  if (now.unit !== before.unit || now.decimal !== before.decimal || now.language !== before.language) followNumbers()
})

/** Rebuilds the whole interface when the language or the unit changes; drawing and settings live outside it. */
function Root() {
  const language = usePrefs((p) => p.language)
  const unit = usePrefs((p) => p.unit)
  const fraction = usePrefs((p) => p.fraction)
  // Extensions bring their own translations, so the language is set again when they change.
  useExtensions((s) => s.version)
  setLanguage(language, registry.translations)
  return <App key={`${language} ${unit} ${fraction}`} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Guard>
      <Root />
    </Guard>
  </StrictMode>,
)
