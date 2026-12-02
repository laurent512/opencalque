import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { csp } from './csp'

export default defineConfig({
  // Relative asset paths, so the build can be hosted under any URL and loaded from disk by the desktop shell.
  base: './',
  plugins: [react(), csp()],
  // The sun's shade is worked out in a worker of the app's own modules (`shade.worker.ts`).
  worker: { format: 'es' },
})
