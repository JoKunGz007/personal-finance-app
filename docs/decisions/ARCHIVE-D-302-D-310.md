# Private Ledger decision log — archive, D-302 … D-310

D-302 … D-310 relocated from `DECISIONS.md` on 2026-12-22, unchanged, when that file reached 97% of
its budget (the twenty-fourth boundary, D-319). Every entry here is settled and shipped, or is the
twenty-third boundary's own record (D-307), superseded by D-319. Append-only still applies:
a decision superseding one of these goes in `DECISIONS.md` and references it here.

## D-310 — The ledger runs the categoriser once per visit, not on every load; imports still run it on the server (supersedes D-245's every-open wording)

- Date: 2026-10-25
- Status: **Built and live** (`eb59a01`). On production, opening the ledger and pressing Reload twice made 3 loads and 1 `POST /api/v1/transactions/auto-categorised`.
- **Why.** `finance-investigator` read the path: `autoCategorise` (`lib/server/auto-categorise.ts:185`) reads every transaction, every category, the auto-excluded list and about 17 match-source queries on each run, and writes nothing when nothing changed (no audit event, no sequence bump). The ledger started it on every `load()` (mount, Reload, a cash entry, the sign-in retry and its own reload after a write), about 1.8 s of function time each, nearly always for nothing. It never blocked the screen.
- **Rule.** `categorisedThisVisit` (`app/transactions-view.tsx`) gates the request; a failed request clears it, so the next load retries. A remount (a new visit) runs it again. An import still runs it after `auto_exclude_internal_transfers` (`lib/server/confirm-import.ts`).
- **Cost accepted.** An owner category change, a new match or a deploy that changes the keyword rules is applied on the next visit, not the next Reload; the rows stay uncategorised meanwhile.
- **Refused:** a server-side skip keyed on (`mutation_sequences.sequence`, build id), because it needs a stored marker (a new table kept out of backups) and a missed bump would leave rows silently uncategorised; browser storage, because the privacy guard forbids it on ledger surfaces.
- **Correction to D-245.** D-245 says the auto-exclusion also runs on ledger open. The ledger only reads it (`GET /api/v1/transactions/auto-excluded`); detection runs after an import or a manual POST.
- Evidence: `tests/auto-categorise-wiring.test.ts` asserts the guard and the failure reset (red-proved by removing the guard); full Vitest 2,039 passed / 115 skipped (Docker down).

## D-309 — A mailbox statement is fetched and flagged on one IMAP login, the route allows 300 s, and every step and IMAP command is logged by name and milliseconds only

- Date: 2026-10-25
- Status: **Built and live** (`8f64a42`, `05d8c44`, `d707ae8`; `eb59a01` tried and `8e55702` removed `noDelay`). PLAN Open item 11 holds the measurements.
- **Trigger.** A Sync's `POST /api/v1/imports/mailbox/statement` was killed at `maxDuration` 60 (Vercel 504) and the rest showed as waiting. The statement had been committed; the next Sync answered "already in the ledger".
- **Measured.** A Gmail IMAP login takes about 2 s or 13–18 s. Per command (`imapCommandLogger`): before AUTHENTICATE every step is about 190 ms; from AUTHENTICATE on, every command on that socket is about 195 ms, 0.5–1.3 s, or 3.5–12 s, in runs. Same socket, so the slowness is Gmail's account backend, not the network. The PDF read is 0.1–0.6 s; the categoriser about 1.8 s. `noDelay` on the socket left the 190 ms floor unchanged, so it is server time and was removed.
- **Rules.** `maxDuration = 300` (Fluid compute is on, Hobby allows 300 s). The route keeps the download's login, releases only the INBOX lock through decrypt and confirm, and flags on the same login (`markFetchedOnSession`); it signs in again only when that login has dropped or refused the store. An `error` listener stops an idle connection's timeout from crashing the function. Steps log through `logMailSyncStep` (`lib/server/mail-sync-log.ts`); `imapCommandLogger` keeps only the tag and a verb from a fixed list, never the line.
- **Refused:** a reconnect on a slow AUTHENTICATE (slow draws came in runs, so a second login is likely slow too); a `pdf-read` lap (the privacy guard holds `readStatementPdf` to one hand-off). **Left:** one login for the whole Sync (listing plus every statement), the remaining lever.
- Evidence: `tests/statement-mailbox-session.test.ts` (step timer `onLap`, four `markFetchedOnSession` cases, two `imapCommandLogger` cases incl. no mail words; each red-proved); on production two import-mode calls on a stored statement answered `duplicate`, `flagged: true`, with no `flag-open` step.

## D-308 — "From the mailbox" shows Source · Status · Details on desktop and checklist rows on phone, from one grid list (Open item 10)

- Date: 2026-10-24
- Status: **Built** (UI only: no route, stored value or migration changes). The owner chose the layout on 2026-10-24 from four variants mocked on the production Inbox: C (three columns with a status) on desktop and D (checklist rows) on phone, with D using C's colours.
- **One markup, two layouts.** `SyncTable` (`app/inbox-bench.tsx`) renders `ul.sync-table`. On desktop it is a grid (`max-content max-content 1fr`) with each `li` and its body set to `display: contents`, under a header row hidden from assistive technology. At `max-width: 700px` each row becomes a two-column grid: a mark, then the source and details inline, with further detail lines as blocks below. It is not a `<table>`, because the global table rules (900px floor, fixed cell height, the ≤700px card layout) would all apply to one.
- **Status rule.** `sourceStatus` is a pure function of a source line: waiting, running, done, failed, or check. A finish with an error, a failed source and a statements total with an error are Failed. A held statement, or one left for the device import, is Check. An error outranks a held statement. On phone the status word stays in the accessible tree, visually hidden, and the mark is `aria-hidden`.
- **Colours.** Done uses `color-mix(in srgb, var(--grab) 70%, var(--navy))`, because raw `--grab` is about 2.3:1 on the light paper. Check mixes `--saffron` the same way, Failed uses `--red` and Waiting uses `--muted`. Details stay in the body text colour, and error lines stay red.
- **Review fix.** `/code-review` found that `.cash-bench .status { margin: 0 }` outranked the phone rule that spaces later detail lines, so an error line sat flush on phone. The rule is now scoped under `.sync-table`. Accepted without change: `display: contents` on `li` can drop list semantics in some engines (PLAN prescribed the pattern), and the phone status copies `.sr-only`'s declarations because a class cannot apply per breakpoint.
- Evidence: `tests/inbox-bench.test.ts` adds 3 `sourceStatus` cases (one red-proved by removing the error-first line) and 2 `SyncTable` render cases. The agent checked the shipped component, rendered with the real `app/globals.css` into a static page, in the browser pane at 1200px and at the mobile preset, in the light and `night` themes. Docker was down, so the page was not checked inside the running app.

## D-307 — The twenty-third boundary moves D-288 … D-301, before D-308, because the file had reached 97% of its budget

- Date: 2026-10-24
- Status: **Done.** D-288 … D-301 relocated unchanged to [`docs/decisions/ARCHIVE-D-288-D-301.md`](ARCHIVE-D-288-D-301.md); their index bullets moved to that file's Archived section. One link target changed, rebased to the archive's folder. Supersedes D-300 as the latest boundary.
- **Why now.** The owner asked for it before the next decision, because `DECISIONS.md` was at 97% of its 120,000-byte budget.
- **Where the argument ends.** D-288 … D-291 are the mail-label, candidate-bound, duplicate-marker and read-retry work; D-292 … D-301 are the whole architecture queue, which D-301 closed (with D-300, the previous boundary, inside it). D-302 onward is the current leftovers and the intermittent-500 work, and it stays. D-141 and D-158 stay again: their answers (D-288, D-289) moved, and the archive index points to both.

## D-306 — A failed mailbox Sync request logs one value-free line, and the browser names "could not reach the server" apart from "the server answered N" (Open item 9)

- Date: 2026-10-24
- Status: **Built and pushed** (the owner asked for both halves). Logging and wording only: what Sync reads, stores and flags is unchanged.
- **Why.** A production Sync run showed Grab "The mailbox could not be read." and the 7-Eleven "could not be opened" message, and nothing was left to diagnose it with. The Sync routes logged nothing on failure. The Grab sentence was the browser's fallback, so it read the same whether nothing answered at all or Vercel answered with a timeout or crash page.
- **Server.** `logMailSyncFailure` (`lib/server/mail-sync-log.ts`) writes `mail sync failed { route, stage, status, code }`. It runs on every answer of 500 or more, and every caught exception, in `deliveries/sync`, `receipts/sync`, `imports/mailbox` and `imports/mailbox/statement`. The stages are `config`, `open`, `read` and `store`. `code` is the error's `code` or `name` only when it is a plain token of up to 40 characters, else null. The message is never logged, because an IMAP reply can quote the account address. Owner-auth refusals, 4xx input answers and a statement's own 404/413 are answers, not faults, and are not logged.
- **Browser.** `describeSyncFailure` (`lib/wire.ts`) words a failed mailbox request. It is used by the Grab and 7-Eleven loops, the statement listing and the per-statement POST.
  - Nothing answered, or a 2xx was not JSON: "The server could not be reached, so the mailbox was not read."
  - A failing status with no reason from the route: "The server answered 504, so …"
  - A route that refused in its own words: shown as is.
  - The callers pass the sentinel `NO_ROUTE_TEXT` as their fallback, so no `ledgerRequest` result shape changed. The per-statement transport sentence no longer says "It will be tried again next time".
- **Agent fix in review.** The helper first lived in `lib/browser/mail-sync.ts`, which `inbox-statement-client.ts` imports and which imports it back. The agent moved it to `lib/wire.ts`, which removed that circular import.
- **Watch.** On the next Sync failure, read the request log status and the `mail sync failed` line: a 504 with no line means a platform timeout, and `open` with a code names the IMAP fault.
- Evidence: `tests/mail-sync-log.test.ts` (7: code sanitiser; route tests for Grab open and read failures and the listing, and that a fake address in a message never reaches the log; a 403 logs nothing) and `tests/describe-sync-failure.test.ts` (6). Red-proved: against the HEAD files, 3 of 7 and 5 of 6 fail. The `receipts/sync` and per-statement routes use the same helper but have no route test of their own. The `pnpm verify` result is recorded in `PLAN.md`.

## D-305 — A PGRST303 refusal is resent once for any method, and PostgREST's message is logged for PGRST3xx codes (Open item 1: the 500 recurred under D-303 with a fresh token)

- Date: 2026-10-24
- Status: **Built and pushed** (`97d846b`; the owner said to proceed with the proposed fix). About a minute after the push, three owner GETs on production answered 200; which deployment served them was not checked. Server fetch and logging only: no route contract, RPC, migration or stored-value change. Supplements D-303 and does not supersede it: D-303's floor stays, but its stated cause is now doubtful.
- **Evidence against D-303's cause.** On production 2026-10-24, with D-303 live, the browser pane's first `GET /api/v1/shopee` after a long idle answered 500. The Vercel runtime log read `PGRST303` on `shopee_monthly_summary` only, and three immediate retries answered 200. That RPC runs in one `Promise.all` with eight paged reads on the same client (`lib/server/shopee.ts:157`), and none of them logged a failure. Every call in a request takes its token from one in-memory session, read in the installed `@supabase/ssr` and `supabase-js` by `finance-investigator` and checked against `shopee.ts` by the agent. So the siblings passed with the same token. After a long idle `getUser()` refreshes successfully: a failed refresh gives a 401, not a 500. So the token had about an hour left and the 30 s floor could not apply. D-303's own incident has the same shape: one label out of several. PGRST303 is PostgREST's code for any JWT claim failure, not only expiry. The real cause is unknown (clock skew on a just-minted token is one guess), because the log held only the code.
- **Fix.**
  - `retryingFetch` (`lib/server/retry-fetch.ts`) sends a request once more when the answer is a 401 whose JSON body has `code: "PGRST303"`. This applies to every method, writes included. PostgREST validates the JWT before it opens a transaction, so that refusal means no SQL ran. The second answer is returned whatever it is: there is never a third send. The GET/HEAD rule for a 5xx or a network failure is unchanged.
  - `authErrorMessage` (`lib/server/row-cap.ts`) adds PostgREST's message, cut to 120 characters, to the `readAll failed` log line. It applies to PGRST3xx codes only, in `readAll` and in the Shopee summary log. Those messages are fixed auth texts that quote no row values. Every other message stays unlogged.
- **Left, on purpose.** A resend after a real expiry fails the same way, which is harmless. A `Request` with a stream body could not be resent; supabase-js sends string bodies.
- **Watch.** On the next 500, the log line now carries the message. "JWT expired" would put D-303's cause back in play; "JWT issued at future" or similar would point to clock skew.
- Evidence: `tests/retry-fetch.test.ts` (+6: a GET and a POST resent once, never a third send, no resend on PGRST301 or a non-JSON 401, no resend after an abort) and `tests/row-cap.test.ts` (+1: the message is logged for PGRST303 and not for `42501`). Red-proved: against the HEAD `retry-fetch.ts`, 4 of the new tests fail. The `pnpm verify` result is recorded in `PLAN.md`.

## D-304 — Large-file pass and leftovers (Open item 8): eleven fixes and test sets; the import-session reducer and the ride-total bigint are refused

- Date: 2026-10-24
- Status: **Built, pushed and live** (`c1369f0`; the owner granted commit and push). On production 2026-10-24, read-only: Shopee and `/ledger` load with no alert. No migration, RPC or stored-value change. One route contract widens (C1).
- **Pass.** `finance-investigator` read the eight 800+ line files two at a time; findings were ranked with Open item 8 (b). Each fix below was built by a subagent and red-proved unless noted.
- **Fixes (A).**
  - A1 `app/notification-card-capture.tsx`: changing the channel empties the typed form, so a card can no longer be submitted on one signal with boxes pre-filled for the other channel.
  - A2 `lib/delivery-grab.ts`: `readAmount` wraps `parseThb`, so a malformed amount is a `MALFORMED_LINE` refusal of that receipt instead of a throw that aborted the whole Grab Sync batch.
  - A3 Dates format with `timeZone: "Asia/Bangkok"`: four formatters in `app/ledger-shared.ts`, two in `app/import-bench.tsx`, `shortDay` in `app/statistics-calendar.tsx` (now exported). See the GOTCHAS trap on `Intl.DateTimeFormat` without `timeZone`.
  - A4 `lib/backup-contract.ts`: delivery, ride, LINE MAN and Shopee money columns restate their SQL sign CHECKs through `nonNegativeMinorUnitStringSchema` / `positiveMinorUnitStringSchema` (new in `lib/money.ts`).
- **Tests only (B).** B1 seven statement-layout refusal and era tests (existing branches, so no red-proof) and a comment fix at `lib/statement-layout.ts:576`; B2 39 backup row-rule tests; B3 Grab refusal tests.
- **Leftovers (C, D).**
  - C1 (D-283 leftover): `POST /api/v1/imports/existing` takes `{ payload }` and returns `{ existing, existingCount }` from `count_existing_import_rows`; the confirm route returns `linkedRows`; the review notice and status line use them (`lib/existing-rows.ts`). No migration: the count RPC already existed. Per-row tags stay exact-fingerprint, so tags can be fewer than the count; the notice says so (`/code-review` fix).
  - C2 `app/import-bench.tsx`: `discardLoadedStatement` bumps `parseRun`, so a slow parse can no longer overwrite a later synthetic or batch statement.
  - C3 `applyReportingChange` (`lib/ledger-view.ts`), used by `app/transactions-view.tsx`; the browser copies matched the server, so no defect.
  - C4 One month-name date matcher, `MONTH_NAME_DATE` in `lib/slip-ocr.ts`, also serves `lib/notification-card-prefill.ts` (the card gains multi-dash and trailing-mark tolerance).
  - C5 `lib/import-review.ts` (`statementTotals`, `movedRowIndexes`, `pageCountOf`) out of the bench.
  - D Render tests for both statistics panels; `removeInboxObject` inlined.
  - Shopee "Not saved" moves to a fixed bottom bar with Dismiss (`.save-toast`): the owner chose variant C of four mocked on the production page.
- **Refused.**
  - The import-session reducer (D-292 candidate 3): with C2 the reset is already one helper, so a reducer adds structure without removing a copy.
  - Ride totals via bigint (`lib/delivery-match.ts:310`): candidates are JS numbers already and the comparison is exact.
  - Hand-written fetches moved onto `ledgerRequest`, and the copied crop/date/total loops: identical, not drifted.
  - Grab `receiptSentAt` `Z` form: nothing slices it.
- **Left open.** An era plausibility bound in `resolveStatementEra`: it needs a clock, and a clock-free bound is a design choice of low value. Card money leading zeros: already fail-closed.
- Evidence: new tests `tests/notification-card-capture.test.tsx`, `tests/bangkok-date-format.test.ts`, `tests/backup-row-rules.test.ts`, `tests/existing-rows.test.ts`, `tests/import-confirm-linked.test.ts`, `tests/import-bench-stale-parse.test.tsx`, `tests/import-review.test.ts`, `tests/delivery-statistics-panel.test.tsx`, `tests/receipt-statistics-panel.test.tsx`, plus additions to the Grab, statement-layout, ledger-view, prefill, slip-ocr, import-route and Shopee bench suites. `/code-review` (high) over the whole diff: 6 findings, 1 fixed (notice vs tags). The `pnpm verify` result is recorded in `PLAN.md`.

## D-303 — A token about to expire after `getUser()` is refused before any read, and the browser retries a GET once (Open item 1: the intermittent 500 was PGRST303)

- Date: 2026-10-24
- Status: **Built, pushed and live** (`1ae6011`; the owner said "go ahead" to the fix). On production 2026-10-24, read-only: Shopee loaded with no alert, and five owner GETs answered 200 with no `Retry-After` on a healthy session. The renewing 503 itself was not provoked on production. Auth path only: no RPC, migration or stored-value change.
- **Cause, from the log.** The owner's Chrome read the Vercel runtime log for the 500 recorded in D-302. The one error line was `readAll failed`, label `shopee_refunds`, code `PGRST303` (PostgREST: JWT expired). It was not a timeout and not a network fault. In the installed auth-js (2.110.8), a session refreshes only when less than 90 s are left. A failed refresh keeps the old still-valid token and caches the failure for 60 s per refresh token, and supabase-js re-reads that session for every PostgREST call. So `strongOwnerClient`'s `getUser()` passed, and a later paged read arrived after `exp`. The agent checked those library lines itself after `finance-investigator` reported them. What made the refresh fail is not known: no auth log was read.
- **Fix.**
  - `strongOwnerClient` (`lib/server/supabase.ts`) calls `getSession()` after `getUser()`. That call makes no network refresh; it reads the state `getUser()` left. If the token has under 30 s left, it answers 503 `SESSION_RENEWING` before any owner check or read.
  - Under 30 s left after `getUser()` only happens when a refresh failed, because a successful refresh leaves about an hour. A session with no readable expiry is not refused here, and the owner checks still decide.
  - `routeError` adds `Retry-After: 1` to that message only. The other 503s mean "not configured" and stay unmarked.
  - `ledgerRequest` (`lib/wire.ts`) retries a GET once on a 503 that carries a `Retry-After` of 1–5 s, by when the browser's own client has normally renewed the cookies. It never retries a write. Nothing has run when this 503 is answered, so the retry is safe.
- **Rejected.** Retrying on PGRST303 after `refreshSession()` on the same client: the 60 s cooldown hands back the cached failure. A Next `proxy.ts` that refreshes first: it would run the same keep-the-old-token logic on every request and touch CSP and headers.
- **Left, on purpose.**
  - A token with 30–90 s left and a failed refresh still goes through. A route that runs longer than that can still reach PGRST303.
  - A local clock that lags the auth container by about an hour would refuse every request (`finance-reviewer`, local dev only).
  - A 503 with `Retry-After` from the platform also gets the one GET retry.
- Evidence:
  - Tests: `tests/owner-session-floor.test.ts` (4: 29 s refused, 31 s passes, no expiry passes, `Retry-After` only on the renewing 503) and `tests/wire.test.ts` (+4: one GET retry, no second retry, no write resend, no retry without `Retry-After`). Red-proved: against the HEAD `supabase.ts` and `wire.ts`, 4 of the new tests fail.
  - `finance-reviewer`: no high-severity findings; fail-closed preserved; every caller answers through `routeError`.
  - The `pnpm verify` result is recorded in `PLAN.md`.

## D-302 — A refused Shopee save reads "Not saved", and the two statistics panels load through `useBenchList` (Open item 7 leftovers)

- Date: 2026-10-23
- Status: **Built, pushed and live** (`1caefda`). On production 2026-10-23, read-only: Shopee, the `/orders` statistics and the `/receipts` statistics loaded with no alert. A double Reload on the order statistics sent one request (the second press met a disabled button), and the tables stayed intact. No write was attempted. Front end only: no route, RPC, migration or stored-value change.
- **Defect (low).** `act` in `app/shopee-bench.tsx` set the write's refusal into the hook's `error` after the reload, so a refused match or link (a 409 clash included) appeared under "Not loaded" although the list had loaded.
- **Fix.** Shopee keeps the refusal in its own `saveError`, shown under **"Not saved"**, the heading categories and the ledger already use for a refused write. That made it a wording precedent, not a visual choice, so no variants were rendered. `act` clears it before each write and sets it before the reload, and Reload clears it too. `useBenchList`'s `error` is now the load's alone: `setError` left its return, since Shopee was its only caller. `setBusy` stays for `act`.
- **Statistics panels.** `app/delivery-statistics.tsx` and `app/receipt-statistics.tsx` load through `useBenchList`, which gives them the stale-answer guard. They need it: each reloads when a Sync, a LINE MAN save or a receipt save bumps its counter, and that reload can overlap the arrival load. Every message, sign-in text, reload trigger and disabled rule is unchanged.
- **Small cleanups.** `removeQueuedFile` (`lib/browser/inbox-slip.ts`) is now the one Inbox removal that both `releaseInboxSlip` and the import bench's statement removal word. `readCardDirection` stays exported: about a dozen assertions in `tests/notification-card-ocr.test.ts` exercise it, so dropping it would mean deleting coverage.
- **Observed, not caused by this change.** The first `GET /api/v1/shopee` after the deploy answered 500 ("could not be loaded in full"), and every retry answered 200. That is Open item 1's intermittent 500; the agent could not read the Vercel logs (the dashboard was signed out in the browser pane).
- Evidence: `tests/shopee-bench.test.tsx` (2 tests; red-proved: against the HEAD hook and bench, the refused-link test fails and shows "Not loaded"). `/code-review` (high) found nothing blocking: three minor findings (the alert sits at the top of the page, the panels have no render test, and a one-line wrapper could be inlined). `pnpm verify` green (lint 0 errors, tsc, docs, build). Vitest: 1,904 passed and 115 skipped of 2,019, because Docker was not running, so the DB-backed tests skipped; this diff touches no server or SQL.
