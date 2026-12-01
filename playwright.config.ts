// Playwright (plan.md section 4, B11, B19, B25, B47): Chromium only, against the e2e
// server of scripts/e2e-server.mts (PGlite + `next start` in the test sign-in mode) on the
// existing build, so `npm run build` runs first (it is the command before it in the check).
import { defineConfig, devices } from '@playwright/test'

const PORT = 3100

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure' },
  // The dishes, groups, days and settings are shared by the whole shop: dishes.spec.ts and then
  // days.spec.ts run one after the other in their own projects, each file in order, while every
  // other file runs in parallel as before (B74).
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      testIgnore: [/dishes\.spec\.ts/, /days\.spec\.ts/, /buildings\.spec\.ts/, /menu\.spec\.ts/, /interface\.spec\.ts/, /order\.spec\.ts/],
    },
    { name: 'dishes', use: { ...devices['Desktop Chrome'] }, testMatch: /dishes\.spec\.ts/ },
    { name: 'days', use: { ...devices['Desktop Chrome'] }, testMatch: /days\.spec\.ts/, dependencies: ['dishes'] },
    // Approved buildings show in every customer's list, so buildings.spec.ts runs after the others (B76).
    { name: 'buildings', use: { ...devices['Desktop Chrome'] }, testMatch: /buildings\.spec\.ts/, dependencies: ['chromium', 'days'] },
    // The customer's screens change the shared default cutoff and base price, and approve a building, so menu.spec.ts runs last (B79).
    { name: 'menu', use: { ...devices['Desktop Chrome'] }, testMatch: /menu\.spec\.ts/, dependencies: ['buildings'] },
    // The loading frame and the dimmed Save save the shared settings, rules, a day and a building, so interface.spec.ts runs after all (CN-86).
    { name: 'interface', use: { ...devices['Desktop Chrome'] }, testMatch: /interface\.spec\.ts/, dependencies: ['menu'] },
    // Carts and orders (PR M3-1, B83): the setup sets the minimum of every other group to 0 and
    // orders block "Stop selling" on their dishes, so order.spec.ts runs after every other file.
    { name: 'order', use: { ...devices['Desktop Chrome'] }, testMatch: /order\.spec\.ts/, dependencies: ['interface'] },
  ],
  webServer: {
    // The script imports a .ts file of src/; the package has no "type", so Node warns once.
    command: 'node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/e2e-server.mts',
    url: `http://127.0.0.1:${PORT}/test/session`,
    // TZ=UTC: the server runs in UTC, as on Vercel, so the tests check that the app's days are Vietnam's (AC223, B74).
    env: { E2E_APP_PORT: String(PORT), TZ: 'UTC' },
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
