import { defineConfig } from 'vitest/config'

/** `pnpm test:derived`: every test, with the core's databases checking each result they give (packages/core/test/check-derived.ts). */
export default defineConfig({ test: { setupFiles: ['./packages/core/test/check-derived.ts'] } })
