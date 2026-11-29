import { defineConfig, devices } from '@playwright/test'

/**
 * Tests of the editor as people use it: the production web build, served as opencalque.com serves
 * it (with its Content-Security-Policy), driven in Chromium with real clicks and keys. Run with
 * `pnpm e2e`, which builds first. The desktop shell adds only file dialogs and a window around
 * the same page; `pnpm smoke` drives it.
 */
export default defineConfig({
  testDir: 'e2e',
  // Not *.test.ts, which Vitest runs.
  testMatch: '*.e2e.ts',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', grepInvert: /@clipboard/, use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 900 } } },
    // The tests that paste from the system clipboard, which every browser of the run shares: alone,
    // after the others and one after the other, or a picture another test put there is pasted instead.
    { name: 'clipboard', grep: /@clipboard/, dependencies: ['chromium'], fullyParallel: false, use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 900 } } },
  ],
  webServer: {
    command: 'pnpm --filter @opencalque/web preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
  },
})
