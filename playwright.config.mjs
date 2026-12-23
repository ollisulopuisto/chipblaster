import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

// The tests run against the built site, as it is published. `npm run test:browser` builds it first.
const PORT = 4199;
const local = '/opt/pw-browsers/chromium';
export default defineConfig({
  testDir: 'test/browser',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  // No retries: a test that passes only now and then has to be mended.
  retries: 0,
  fullyParallel: true,
  workers: 2,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1280, height: 1100 },
    launchOptions: {
      ...(existsSync(local) ? { executablePath: local } : {}),
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
    },
  },
  webServer: { command: `npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`, url: `http://127.0.0.1:${PORT}`, reuseExistingServer: false },
});
