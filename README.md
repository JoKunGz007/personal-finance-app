# Private Ledger

A local-first, single-owner Krungthai statement ledger. PDF bytes and document passwords stay inside a dedicated browser worker; authoritative money uses signed `bigint` minor units and explicit `THB` everywhere.

Portable backups use schema version 2. Snapshot export and restore are database-locked and manifest-bound; all 64-bit integers cross JSON boundaries as canonical decimal strings.
The browser's synthetic `.pldemo` download is an encrypted preview only, not a restorable backup. Pre-release schema-version 1 artifacts are intentionally unsupported because no real-data stage has been authorized.

## Local prerequisites

- Node.js 24 LTS
- Corepack with pnpm 11
- Docker Desktop with the Linux engine running

```powershell
corepack enable
pnpm install
pnpm supabase:start
pnpm supabase:reset
pnpm dev
```

Copy `.env.example` to `.env.local` and use only the values printed by the local Supabase CLI. Do not store a statement password in any environment file; remove legacy `*_STATEMENT_PASSWORD` variables if they exist locally.

## Verification

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm supabase:test
pnpm build
pnpm test:e2e
```

The browser tests use invented transaction data from `lib/synthetic.ts`. `private-statements/` and `shared-statements/` are both ignored, and neither may ever be used as a fixture source — see `docs/FIXTURE_POLICY.md`.

No hosted Supabase project, Vercel project, deployment, commit, or push is part of the local stage. Hosted work begins only after a clean `supabase db reset` and all local acceptance checks pass.

## Continuous integration

`.github/workflows/ci.yml` runs on every push and pull request, on a GitHub Ubuntu runner:

1. Install dependencies (`pnpm install --frozen-lockfile`).
2. `pnpm lint` and `pnpm typecheck`.
3. Start a throwaway local Supabase stack in Docker; it applies every migration and loads `supabase/seed.sql`.
4. `pnpm supabase:test`: the pgTAP database tests (security rules, append-only tables, money functions).
5. `pnpm test`: the Vitest unit and integration tests.
6. `pnpm test:smoke`: a small Playwright suite in a real Chromium browser.

CI uses no secrets and never touches the hosted project: the only keys in it are the Supabase CLI's public local defaults. If a step fails, the Playwright report and traces are kept as a run artifact for 7 days.

### Running the Playwright smoke tests locally

With Docker running:

```powershell
pnpm supabase:start
pnpm exec playwright install chromium
pnpm test:smoke
```

`playwright.smoke.config.ts` builds the app pinned to the local stack (port 3300) and runs `tests/smoke/smoke.spec.ts`: the ledger loads, the server refuses a signed-out request, a recorded cash payment appears as a row, and the withdrawals total moves by exactly that amount. Each test wipes the synthetic owner's data first, so runs repeat. `pnpm exec playwright show-report` opens the last report.

## Project continuity

Agents and maintainers should begin with:

- `SPEC.md` for current scope and acceptance requirements.
- `PLAN.md` for verified status and next actions.
- `DECISIONS.md` for durable choices and rationale.
- `GOTCHAS.md` for recurring traps and their verification.

`CLAUDE.md` requires these files to be updated whenever substantive work changes their content.
