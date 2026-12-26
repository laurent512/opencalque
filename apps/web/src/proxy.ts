import { t } from './i18n'
import { platform } from './platform'
import { usePrefs, type Prefs } from './prefs'
import { toast } from './windows'

/**
 * Tells the desktop app the proxy the user typed in Preferences › AI, at start and whenever it
 * changes. The browser has no proxy to set: there this does nothing.
 */
export async function applyProxy(address: string = usePrefs.getState().ai.proxy): Promise<void> {
  if (!platform.setProxy) return
  const ok = await platform.setProxy(address)
  // The app keeps the network as it was and says so: the address was not one it can use.
  if (!ok) toast(t('The proxy address was not understood. Use http://host:port or socks5://host:port.'))
}

/** Called once, before the first render. */
export function startProxy(): void {
  if (!platform.setProxy) return
  let last = usePrefs.getState().ai.proxy
  // Empty is what the app starts with (the system's proxy): setting it again would only cut the
  // connections already open.
  if (last !== '') void applyProxy(last)
  usePrefs.subscribe((now: Prefs) => {
    if (now.ai.proxy === last) return
    last = now.ai.proxy
    void applyProxy(last)
  })
}
