/**
 * The proxy of the desktop app's network, from the address typed in Preferences › AI: an HTTP or
 * SOCKS5 proxy (`http://127.0.0.1:7890`, `socks5://127.0.0.1:1080`), a bare `host:port` taken as
 * HTTP, or empty, which follows the proxy of the system. Local addresses (the dev server, Ollama)
 * are always reached directly.
 */
export type ProxyConfig = { mode: 'system' } | { mode: 'fixed_servers'; proxyRules: string; proxyBypassRules: string }

/** Local addresses that never go through the proxy: the dev server, a model on this computer. */
export const PROXY_BYPASS = 'localhost;127.0.0.1;[::1];<local>'

export function proxyConfig(value: string): ProxyConfig {
  const text = value.trim()
  if (text === '') return { mode: 'system' }
  // A bare host:port is an HTTP proxy, as in most programs.
  const typed = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`
  const url = new URL(typed)
  const protocol = url.protocol.slice(0, -1).toLowerCase()
  const scheme = protocol === 'socks' || protocol === 'socks5' || protocol === 'socks5h' ? 'socks5' : protocol === 'http' || protocol === 'https' ? 'http' : null
  if (!scheme || !url.hostname || !url.port) throw new Error('Not a proxy address')
  return { mode: 'fixed_servers', proxyRules: `${scheme}://${url.host}`, proxyBypassRules: PROXY_BYPASS }
}
