// Writes dist/sw.js, which keeps the web app for use with no network (`src/offline.ts` registers it).
// Run after `vite build`. It names the files of the build, so a new build is a new worker, which
// the browser takes at the next start; the copies kept of the build before are then thrown away.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = fileURLToPath(new URL('../dist', import.meta.url))

/** What is kept at once: the editor and what it loads, but not a file over 5 MB (the fonts of Chinese, Japanese and Korean for PDFs, of 7 to 13 MB), which is kept the first time it is used. */
const AT_ONCE = 5 * 1024 * 1024

const files = []
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path)
    else files.push(relative(dist, path).split('\\').join('/'))
  }
}
walk(join(dist, 'assets'))
const kept = ['./', 'index.html', 'icon.svg', 'icon-512.png', 'manifest.webmanifest', ...files.filter((file) => statSync(join(dist, file)).size <= AT_ONCE)].map((file) => (file === './' ? file : `./${file}`))

const hash = createHash('sha256')
for (const file of kept) if (file !== './') hash.update(file).update(readFileSync(join(dist, file)))
const version = hash.digest('hex').slice(0, 12)

const worker = `// Written by scripts/service-worker.mjs at each build: do not edit.
const CACHE = 'opencalque-${version}'
const KEPT = ${JSON.stringify(kept)}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(KEPT)).then(() => self.skipWaiting()))
})

// The copies kept of an earlier build are thrown away once this one is in use.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('opencalque-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  // The page itself from the network when there is one, so that a new version comes with the next
  // start; the copy kept when there is none.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          if (response.ok) caches.open(CACHE).then((cache) => cache.put('./', copy))
          return response
        })
        .catch(() => caches.match('./').then((kept) => kept || caches.match('./index.html'))),
    )
    return
  }
  // The files of the build never change under a name: the copy kept, else fetched once and kept.
  // Kept for a request without an Origin, a module script's request (which has one) is still that file.
  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.match(request, { ignoreVary: true }).then(
        (kept) =>
          kept ||
          fetch(request).then((response) => {
            const copy = response.clone()
            if (response.ok) caches.open(CACHE).then((cache) => cache.put(request, copy))
            return response
          }),
      ),
    )
    return
  }
  event.respondWith(fetch(request).catch(() => caches.match(request, { ignoreVary: true }).then((kept) => kept || Response.error())))
})
`
writeFileSync(join(dist, 'sw.js'), worker)
console.log(`sw.js: ${kept.length} files kept at once (build ${version})`)
