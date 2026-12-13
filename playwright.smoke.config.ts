import { defineConfig, devices } from "@playwright/test";

// The small smoke suite that CI runs (`tests/smoke/`). It needs the local Supabase stack
// (`pnpm supabase:start`) and signs in as the synthetic owner from `supabase/seed.sql`.
//
// Everything the build could reach is pinned below to the local stack's fixed defaults, so a
// run never builds against `.env.local` (which names the real ledger) and never calls a
// third party. None of these values is a secret: they are the Supabase CLI's published
// local defaults.
const PORT = 3300;

export default defineConfig({
  testDir: "./tests/smoke",
  // One worker: the tests share one seeded owner and each one wipes that owner's data first.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  // A GitHub runner is slower than a laptop; one test signs in and records two payments.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "retain-on-failure" },
  webServer: {
    command: `pnpm build && pnpm exec next start --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      NEXT_PUBLIC_ALLOW_DEV_OWNER_SESSION: "1",
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH",
      OWNER_GOOGLE_EMAIL: "synthetic.owner@example.invalid",
      GOOGLE_VISION_KEY: "",
      STATEMENT_MAILBOX_USER: "",
      STATEMENT_MAILBOX_APP_PASSWORD: "",
      STATEMENT_MAILBOX_SENDERS: ""
    }
  },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"] } }]
});
