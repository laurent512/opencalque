import { platform } from './platform'

/**
 * The web app keeps itself for use with no network: the browser offers to install it as an app,
 * in a window of its own, and it then opens and draws offline from the copy it keeps
 * (`scripts/service-worker.mjs`, which the build writes as sw.js). The desktop app has its files on
 * disk and needs none of this; nor does a development server, whose files change all the time.
 */
export function keepForOffline(): void {
  if (platform.desktop || !import.meta.env.PROD || !('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Not kept for offline use (a private window, a browser that refuses it): it works online as before.
    })
  })
}
