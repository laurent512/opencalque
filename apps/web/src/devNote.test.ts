import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import { expect, test, vi } from 'vitest'
import { devNote } from '../devNote'

test('serves the chosen note as plain text, including edits outside the web app', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'opencalque-note-'))
  const file = join(folder, 'what to try.md')
  vi.stubEnv('OPENCALQUE_DEV_NOTE', file)
  const server = await createServer({ configFile: false, root: folder, plugins: [devNote()], server: { host: '127.0.0.1', port: 0 } })
  try {
    await writeFile(file, '# Try this\n- Draw a wall')
    await server.listen()
    const url = new URL('/__dev-note', server.resolvedUrls!.local[0])
    const response = await fetch(url)
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(await response.text()).toBe('# Try this\n- Draw a wall')
    await writeFile(file, '# Updated\n<script>plain text</script>')
    expect(await (await fetch(url)).text()).toBe('# Updated\n<script>plain text</script>')
    await rm(file)
    expect((await fetch(url)).status).toBe(404)
  } finally {
    await server.close()
    vi.unstubAllEnvs()
    await rm(folder, { recursive: true, force: true })
  }
})
