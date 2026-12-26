import { expect, test } from 'vitest'
import { proxyConfig, PROXY_BYPASS } from './proxy'

test('the proxy typed becomes the proxy the network session takes, or the system one when left empty', () => {
  expect(proxyConfig('')).toEqual({ mode: 'system' })
  expect(proxyConfig('   ')).toEqual({ mode: 'system' })
  expect(proxyConfig('http://127.0.0.1:7897')).toEqual({ mode: 'fixed_servers', proxyRules: 'http://127.0.0.1:7897', proxyBypassRules: PROXY_BYPASS })
  expect(proxyConfig('127.0.0.1:7897')).toEqual({ mode: 'fixed_servers', proxyRules: 'http://127.0.0.1:7897', proxyBypassRules: PROXY_BYPASS })
  expect(proxyConfig('socks5://127.0.0.1:1080')).toEqual({ mode: 'fixed_servers', proxyRules: 'socks5://127.0.0.1:1080', proxyBypassRules: PROXY_BYPASS })
  expect(proxyConfig('socks://proxy.local:1080')).toEqual({ mode: 'fixed_servers', proxyRules: 'socks5://proxy.local:1080', proxyBypassRules: PROXY_BYPASS })
  expect(proxyConfig('http://user:pass@proxy.local:8080')).toEqual({ mode: 'fixed_servers', proxyRules: 'http://proxy.local:8080', proxyBypassRules: PROXY_BYPASS })
  expect(() => proxyConfig('ftp://proxy:21')).toThrow()
  expect(() => proxyConfig('http://proxy.local')).toThrow()
  expect(() => proxyConfig('nonsense')).toThrow()
})
