import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  timeout: 70_000,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:5173',
    channel: 'chromium',
    viewport: { width: 1100, height: 620 },
    launchOptions: { args: ['--enable-unsafe-webgpu', '--disable-dawn-features=disallow_unsafe_apis'] },
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: true,
  },
});
