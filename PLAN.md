# Private Ledger execution plan

Last verified: 2026-12-29

## Current checkpoint

**The review's small items are built — 2026-12-29** (D-327; the former Open items 17 and 18, and the wording half of 16). The import review's sentence now says "date, amount and balance". `tests/receipt-window-drift.test.ts` holds the 120 minutes in `fill_receipt_time` to `RECEIPT_MATCH_WINDOW_MINUTES`. All six mailbox handlers answer a failed open through `lib/server/mailbox-open-failure.ts`, so the attachment route's GET and POST now log it too; `tests/mailbox-open-failure.test.ts` fails when a route that opens the mailbox does not use it. No migration. "Load transactions" also gets the full row on phones (`1d5d5ce`): at 375 px its label wrapped past the button's fixed height; measured on a static page with the real stylesheet, not yet seen on the live site.

**Statement gaps in Coverage are live — 2026-12-29** (D-326, migration 069 on hosted, `5d55daf` deployed, CI green). Coverage warns when two stored statements' balances do not join and notes days no statement covers when they do. Before the push the hosted sequence and the last export were both 1444, and the dry run named only 069. On the live Inbox, Coverage shows one muted KBANK note and no warning, in Chrome at desktop width and in the browser pane at 375 px (no overflow); the coverage read took 0.6 s. The warning itself has not been seen on real data, because every stored join matches.

**Held Inbox images no longer cost a Vision call on every open — 2026-12-29** (D-325, `a7734b7`, deployed). On the live Inbox in Chrome the first open on the new build made 3 `/api/v1/ocr/read` calls and remembered all three held images; the second made none and showed the same reasons. The memory is per device and per build, so another device, or a new deployment, reads them once more. Local gate: Vitest 2,208 passed / 116 skipped (Docker down), types, lint and docs clean; CI green on `a7734b7`.

**The twice-stored KBANK row is settled — 2026-12-28** (D-324, `35828d6`). Migration 068 is on hosted (export verified at sequence 1443 = last exported, dry run named only 068): a re-printed row with no time links to its stored copy. The later copy is marked as a duplicate in the live ledger (sequence 1444, exported 2026-12-29); the first copy still counts. The new rule is proved by local tests; no overlapping statement has been imported on hosted since.

**Next:**
1. Confirm the keep-alive (D-322) over time: a scheduled run was seen on 2026-12-29 at 00:57 Bangkok (`vercel-cron`, 200). Done when Supabase stays up through a quiet week.
2. Read the CI run and the deployment of the work above.
3. Open item 16's migration waits for the next change to the linking rule.

Checkpoint paragraphs of 2026-10-21 … 2026-12-28 are in [`docs/archive/PLAN-2026-12-29.md`](docs/archive/PLAN-2026-12-29.md). Older ones, finished tasks, the resolved review blockers, completed hardening and the discharged authorization gates are in [`docs/archive/PLAN-2026-10-17.md`](docs/archive/PLAN-2026-10-17.md), unchanged. Finished tasks keep their numbers there, so "`PLAN.md` task N" for a finished task resolves in that file.

## Open

1. **Intermittent 500s (`PGRST303`)** — guarded (D-303, D-305), cause not known. On the next such 500, read the Vercel log within the hour: the line now carries PostgREST's message. Done when that message names the cause.
2. The owner links the 6 SPayLater repayment rows on `/orders?view=shopee` (D-276).
3. The owner decides on "Libron (book figures)" now that it reaches amounts (D-284).
4. Check the `PL Imported` Gmail label appears after the next imported statement (D-288).
5. **Auto-categorisation leftovers** — the owner will go through these with the agent later. Measured on hosted 2026-10-21 (read-only): 769 of 1,716 included rows have no category; only 2 rows are owner-settled, so the history step has almost nothing to learn from. Candidates: owner labels one row each for an SCB merchant-QR shop (54 rows), `CP(THAILAND)` (15) and a person-named juice shop (15); decisions on `SIPS TRUE MONEY` at non-round amounts (70, D-249), KTB `tr to ewalletid` (56, Wallet top-up?), `LINE PAY` + LINE MAN QR (14, Delivery?); code options: strip KTB's `~ future amount … tran:` suffix from the history key (17 rows), let history learn from matched rows. Should stay manual: person transfers (~186), KTB `tr fr -`, `-billerid`, `รายการผ่าน INTERNET`.
6. Task 25 below.
14. **Watch a failed mailbox Sync** (item 9 in the archive; D-306). Done when the next failure's `mail sync failed` line and request status are read.
15. **Statement confirm time** (item 11 in the archive). `confirm-rpc` on a new statement is not measured. Done when its `mail sync step` line is read after the next import.
16. **Import review row tags** (D-327 #1). With the next migration on the linking rule: `count_existing_import_rows` returns matched row positions, tags and count both use it, and D-324's claimed-list gap is fixed in the same migration.
19. **Seen in the review, read in code and not reproduced** (D-327). (a) A new statement PDF whose rows are all stored is flagged as fetched but its mail date is not recorded, so Coverage's last statement mail can stay older. (b) The Krungthai reader accepts a row with no time without a warning; whether a real statement loses a time line is unknown. (c) The Inbox compares the sentences "Nothing was imported." and `NOT_YET` as text, so rewording them changes behaviour.

Items 17 and 18 (D-327) are finished; the checkpoint says what was built. Items 7–13 of the earlier list are finished. Their bodies, and the code's "PLAN Open item N" citations, resolve in [`docs/archive/PLAN-2026-12-29.md`](docs/archive/PLAN-2026-12-29.md).

**Open leftovers**, each one line, from archived entries:
- Google sign-in completing inside the iOS home-screen app has not been seen; the owner reports.
- `fill_receipt_time` (D-317) has not run on real data: hosted held no `receipt.time_filled` event on 2026-12-29. The 2x crop re-read is measured on 1 real image.
- From D-316's review, skipped: `vision_calls_this_month()` has no caller; the claim is a fifth positional argument; a failed call still spends a unit.
- Three Inbox images wait on purpose: 2 pages of an order shared with เป๋าตัง, 1 7-Eleven receipt without `R#` (D-320). Ask the owner before deleting them.
- The blank-time re-print rule (D-324) has not met an overlapping statement on hosted.
- The LINE MAN orders imported in December 2026 were checked for sums and a bank row of the same amount, not against their screenshots. Two stored orders keep icon text in the payment method (wording only).
- The "Rows missing" warning (D-326) has been seen only in tests: every stored statement joins up.
- KTB's "Requested now: up to now" rule (D-313) is unmeasured. The Sync table's Waiting, Running, Failed and Check states were seen only on a static render (D-308).

## Next local tasks

25. **Automatic categorisation by local LLM — research first.** Automatic categorising already runs without an LLM: own transfers, the app's matches, the owner's history, then keyword rules (D-245, D-249), marked "auto" until reviewed. An LLM step is not planned; if one is added, it needs its own research in the local-llm repo first (the handoff there is on hold). The original scope is in the archive.

## Later authorization gates

None open; the three past gates are discharged and archived. Standing rules are in `CLAUDE.md` § Authorizations.

## Working constraints

Each rule has one home:

- What may be read, and what never becomes a fixture, a doc line or a commit: `CLAUDE.md` § Safety and `docs/FIXTURE_POLICY.md`.
- Commits, pushes, deploys, hosted resources and passwords: `CLAUDE.md` § Authorizations.
- Which Supabase project is which, what `.env.local` can aim a build at, and why `pnpm supabase:reset` cannot be guarded: `docs/LOCAL_DEV.md` § Three Supabase projects and § This machine.

The committed `playwright.config.ts` pins no Supabase target; the other three configs and the local uncommitted copy do. The earlier wording of this section is in [`docs/archive/PLAN-2026-12-29.md`](docs/archive/PLAN-2026-12-29.md).
