import { defineConfig } from '@playwright/test';

const PORT = 4173;

/**
 * WebGL runs on SwiftShader (software), the same locally and in CI.
 * Locally, PW_CHROMIUM_PATH points at an existing Chromium so nothing is downloaded;
 * @playwright/test is pinned to the release whose Chromium build matches it (1208).
 */
const chromiumArgs = [
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
];
const executablePath = process.env['PW_CHROMIUM_PATH'];

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  forbidOnly: Boolean(process.env['CI']),
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}/qr-tree/`,
    browserName: 'chromium',
    launchOptions: {
      args: chromiumArgs,
      ...(executablePath ? { executablePath } : {}),
    },
  },
  projects: [
    {
      name: 'desktop-1440',
      testIgnore: /fallback\.spec\.ts/,
      use: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
    },
    {
      name: 'mobile-360',
      testIgnore: /fallback\.spec\.ts/,
      use: {
        // The design measures the phone layout at 360 x 800 (stage 360 x 522).
        viewport: { width: 360, height: 800 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      name: 'no-webgl',
      testMatch: /fallback\.spec\.ts/,
      use: {
        viewport: { width: 360, height: 740 },
        deviceScaleFactor: 2,
        launchOptions: {
          args: ['--disable-webgl', '--disable-webgl2', '--disable-3d-apis'],
          ...(executablePath ? { executablePath } : {}),
        },
      },
    },
  ],
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${PORT}/qr-tree/`,
    reuseExistingServer: !process.env['CI'],
    timeout: 180_000,
  },
});
