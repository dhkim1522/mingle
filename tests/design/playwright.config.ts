import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  outputDir: '../../test-results/ui',
  retries: 0,
  workers: 3,
  timeout: 90000,
  expect: { timeout: 6000 },
  use: {
    actionTimeout: 6000,
    baseURL: 'http://127.0.0.1:49833',
    viewport: { width: 1440, height: 956 },
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node ../../scripts/preview.mjs',
    env: { MINGLE_PREVIEW_PORT: '49833' },
    url: 'http://127.0.0.1:49833/',
    timeout: 15000,
  },
})
