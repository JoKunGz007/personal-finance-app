# Private Ledger

Status: current, checked 2026-12-29

A private, single-owner ledger built from Krungthai, SCB and KBANK statements, with slips, receipts and delivery orders attached. On `/import` the PDF and its password stay inside a dedicated browser worker; a statement dropped on the Inbox or read from the mailbox is opened on the server with a password held in its environment (D-237). Authoritative money uses signed `bigint` minor units and explicit `THB` everywhere.

Portable backups are written at schema version 16, and versions 2 to 16 restore (`lib/backup-contract.ts`). Snapshot export and restore are database-locked and manifest-bound; all 64-bit integers cross JSON boundaries as canonical decimal strings.
The browser's synthetic `.pldemo` download is an encrypted preview only, not a restorable backup. Pre-release schema-version 1 artifacts are unsupported.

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

Copy `.env.example` to `.env.local` and use only the values printed by the local Supabase CLI. Do not store a statement password in any local environment file. The hosted app reads `STATEMENT_PASSWORD_KTB` and `STATEMENT_PASSWORD_KBANK_SCB` from Vercel, where only the owner sets them.

## Verification

```powershell
pnpm verify
pnpm supabase:test
pnpm exec playwright test --config=playwright.isolated.config.ts
pnpm exec playwright test --config=playwright.owner.config.ts
```

`pnpm verify` runs lint, typecheck, `check:docs`, the tests and the build. The order when a migration is new, and why `pnpm test:e2e` is not used, are in `docs/LOCAL_DEV.md` § Validation order.

The browser tests use invented transaction data from `lib/synthetic.ts`. `private-statements/` and `shared-statements/` are both ignored, and neither may ever be used as a fixture source — see `docs/FIXTURE_POLICY.md`.

The real ledger is a hosted Supabase project served by an app on Vercel, and every push to `main` deploys it. Hosted changes need the owner's authorization (`CLAUDE.md`).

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
