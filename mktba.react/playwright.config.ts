import { randomBytes } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

// E2E smoke against a real API and a throwaway PostgreSQL database (see README, "E2E").
// The API applies migrations at startup; e2e/setup.mjs registers the admin and seeds content.
const isCI = !!process.env.CI;
const API_URL = 'http://localhost:5172';
const APP_URL = 'http://localhost:5173';
const DB_CONNECTION =
  process.env.E2E_DB_CONNECTION ??
  'Host=localhost;Port=5432;Database=mktba_e2e;Username=mktba;Password=mktba_dev';
// A fresh key per run: tokens only have to outlive one test run.
const JWT_SIGNING_KEY = process.env.E2E_JWT_SIGNING_KEY ?? randomBytes(48).toString('base64');

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: isCI,
  retries: 0,
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: APP_URL,
    locale: 'ru-RU',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /global\.setup\.ts/ },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['setup'],
      testMatch: /.*\.spec\.ts/,
    },
  ],
  webServer: [
    {
      // In CI the solution is already built in Release.
      command: `dotnet run --project ../Mktba.Api --no-launch-profile ${isCI ? '--configuration Release --no-build ' : ''}-- --urls ${API_URL} --environment Development`,
      url: `${API_URL}/auth/status`,
      env: {
        ConnectionStrings__DefaultConnection: DB_CONNECTION,
        Auth__JwtSigningKey: JWT_SIGNING_KEY,
        // Every test logs in from 127.0.0.1; keep the per-IP auth limit out of the way.
        RateLimiting__Auth__PermitLimit: '1000',
        // A developer's appsettings.local.json may hold a real GitHub App key: e2e never files issues.
        Feedback__GitHub__Enabled: 'false',
        // Nor does it ping IndexNow, whatever the local settings hold.
        IndexNow__Enabled: 'false',
        // Nor does it ask an AI provider: the AI assistant (E-17, #147) answers with its fake.
        Admin__Ai__UseFake: 'true',
        // Nor does it send email: notifications (V-09, #125) go to the log.
        Email__Smtp__Enabled: 'false',
        // Sign-up and reset requests (U-05, #126) come from 127.0.0.1 too.
        RateLimiting__AccountEmail__PermitLimit: '1000',
        // Comments (C-01, #127) come from 127.0.0.1 too.
        RateLimiting__Comments__PermitLimit: '1000',
        // Feedback (F-02, #67; F-04, #163) comes from 127.0.0.1 too, from more than one spec.
        RateLimiting__Feedback__PermitLimit: '1000',
      },
      // Never reuse an API that is already running: it may point at a database with real data.
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: 'npm run dev -- --port 5173 --strictPort',
      // Test tokens for the webmaster verification tags (O-12, #61); crawler.spec checks them.
      // No cache of the admin's site settings (A-08, #149): site-settings.spec sees a save at once.
      env: { YANDEX_VERIFICATION: 'e2e-yandex-token', GOOGLE_SITE_VERIFICATION: 'e2e-google-token', SITE_SETTINGS_CACHE_SECONDS: '0' },
      url: APP_URL,
      reuseExistingServer: !isCI,
      timeout: 60_000,
    },
  ],
});
