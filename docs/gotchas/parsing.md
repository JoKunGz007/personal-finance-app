# Private Ledger gotchas — Statement and slip parsing

Split out of `GOTCHAS.md` on 2026-08-25 (D-149), unchanged. **18 traps.**

`GOTCHAS.md` keeps the index across every section and is still the way in — it lists every
trap in this file, so a reader finds the one that applies without loading any body. Add a trap
here and add its title to that index; `pnpm check:docs --strict` fails if the two disagree.

Each trap states the symptom, cause, prevention, and verification. What a date on a `Verify:`
line means, and what a backfilled `Dated <date> from <sha>` clause does not, is explained at
the top of `GOTCHAS.md`.


## Deposit plus withdrawal is not sufficient anomaly evidence

- Symptom: an arbitrary balance mismatch is silently accepted and used to reset the running balance.
- Cause: classification based only on the component pair.
- Avoid: require `provenance.parserFields.anomaly = "interest-tax-order"` at both TypeScript and SQL boundaries.
- Verify: the unmarked compound-row tests remain blocking. Dated 2026-07-24 from `9203a87`, the commit that introduced the `interest-tax-order` marker at both boundaries (D-007).

## pdf.js needs its worker handed over explicitly, and pointing at the package path backfires

- Symptom: every PDF fails identically with `PDF_PARSE_FAILED / Error` — a bare `Error`, not one of pdf.js's named exceptions — no matter what the file contains. Setting `GlobalWorkerOptions.workerSrc` to `pdfjs-dist/build/pdf.worker.mjs` then changes the symptom to a status line of `undefined (undefined)`.
- Cause: with `GlobalWorkerOptions` unconfigured, pdf.js falls back to loading its worker module inline and throws before reading any page. Setting `workerSrc` to a package path does not help under Turbopack: the module is bundled into the parser worker's own chunk, executes in that global scope, replaces `self.onmessage`, and posts pdf.js's internal protocol messages straight to the main thread — so the UI renders pdf.js's message shape instead of the parser's.
- Avoid: give pdf.js a real `Worker` through `GlobalWorkerOptions.workerPort`, built from a dedicated entry module (`workers/pdf.worker.entry.ts`) with `new URL("./pdf.worker.entry.ts", import.meta.url)`. That is the same relative-URL form the app already uses for the parser worker, and it emits a separate chunk, so the two never share a scope or a channel.
- Verify: `tests/e2e/parser.spec.ts` parses a generated PDF in a real browser. Both of its tests fail with `PDF_PARSE_FAILED / Error` on the pre-fix worker, which is the red proof; no unit test can catch this, because none of them run pdf.js. Dated 2026-07-25 from `6c1e536`, which added `tests/e2e/parser.spec.ts` together with the `workerPort` fix (D-023).

## A frame label that equals a column heading moves the grid header

- Symptom: one frame field reports `MISSING_FRAME_FIELD … (label not found)` while other frame fields on lines printed *higher up the page* read correctly. The column anchors all matched, so the failure looks like a wording problem in the one field.
- Cause: `extractStatement` resolves `headerY` from the first line containing *any* column anchor, while `findColumns` requires all seven on one line. A real statement prints `Branch` as a frame label above the grid, which matches the `branch` column anchor, so `headerY` lands on that frame line. `extractFrame` then filters `frameLines` to `y > headerY + LINE_TOLERANCE` and silently drops every frame line below it — the fields printed above the stray match survive, which is what makes it read as a per-field problem.
- Avoid: take `headerY` from the line `findColumns` actually matched — it returns its `y` alongside the columns — rather than from the first anchor hit anywhere. Do not special-case the colliding word; any frame label equal to a column heading (`Branch`, `Balance`, `Transaction` …) reproduces this. Fixed 2026-07-25, D-028.
- Verify: the fixtures print a `Branch` frame label between `Account Type` and `Account Number`, and `tests/krungthai-layout.test.ts` ("finds the grid header even when a frame label matches a column heading") asserts that printed order as well as the resulting suffix — the order is what makes the failure partial and therefore misleading. Restoring the any-anchor search fails 26 of the 32 layout tests with the real statement's exact message.
- Related trap: a fixture whose frame is a flat list of labels cannot reproduce this at all. Adding a frame label to `FRAME_LABEL_STOPS` without also printing it in the fixture leaves the same class of bug undetectable.

## The summary block sits inside the row region, so it can be eaten by the last transaction

- Symptom: the final row of a statement carries extra text in its cells, or fails with an unreadable date/time cell whose shape has trailing words and digits — but only on statements whose last page ends tightly.
- Cause: `Total Page` / `Total Withdrawal` / `Total Deposit` are printed below the grid heading, which is exactly the region the row scanner walks. They carry no date, so they fall through to the continuation branch, and a block printed within `DETAIL_TOLERANCE` of the last row is merged into it.
- Avoid: match `SUMMARY_LABELS` in the row loop and end the current row there. Distance alone is not a guard — it works on the one statement measured (33 units of clearance) and silently does not on a tighter one.
- Verify: `tests/krungthai-layout.test.ts` ("never absorbs a summary line into the last row, even printed close to it") shifts the block to within `DETAIL_TOLERANCE` and still expects one clean row. Dated 2026-07-25 from `cfa24d8`, the commit that introduced `SUMMARY_LABELS` with the printed-totals cross-check (D-033).

## A right-aligned number's left edge is not inside its own column

- Symptom: a statement reads correctly for hundreds of rows, then one row fails with two amounts joined in one money cell and the next cell empty — `deposit[ddd.dd dd,ddd.dd] balance[]`. The trigger is a *magnitude*, not a row type: it appears the first time a figure gets wide enough.
- Cause: money and branch columns are right-aligned while text columns are left-aligned, so a wider figure starts further left. Banding by left edge therefore drifts one column left as magnitudes grow. Measured on a real statement: the balance column is right-aligned to ~518 with a digit width of 4, so `d,ddd.dd` starts at 491 but `dd,ddd.dd` starts at 487 — under the 489 boundary. The margin was 2 units, and a 7-digit branch code sat exactly on its boundary with none.
- Avoid: band by the run's **midpoint**, using the `width` pdf.js reports (`centreOf` in `lib/krungthai-layout.ts`). A midpoint moves half a glyph per extra character where a left edge moves a whole one. Do not widen the left-edge tolerance instead — that only moves the magnitude at which it breaks.
- Verify: `tests/krungthai-layout.test.ts` ("assigns a right-aligned amount by its midpoint") starts a `dd,ddd.dd` balance left of its anchor with its midpoint inside. Restoring the left-edge rule fails it with the real statement's exact shape. Note the worker must keep forwarding `item.width`; drop it and fixtures still pass on their estimate while real statements regress. Dated 2026-07-25 from `bbc2a1f`, the commit that introduced `centreOf` (D-030).

## A two-digit year on a Thai statement belongs to either calendar, and guessing wrong is silent

- Symptom: the statement parses, every row reads, nothing fails closed — and the dates are 43 years off. A period shows as `1983-07-01` when the file says July 2026.
- Cause: `2500 + 26 - 543 = 1983`. A Thai-language statement dates 2026 as `69` (Buddhist 2569); an English-language one dates it `26`. Assuming either calendar unconditionally shifts every date in the file by 543 years, and because rows anchor on the period-end year, the whole import shifts together and stays internally consistent — so reconciliation, balances and fingerprints all still agree.
- Avoid: determine the era once from the period end via `resolveStatementEra`, then apply it to every date. The two readings are always exactly 543 years apart, so a plausibility window narrower than that admits at most one — that makes it arithmetic rather than a heuristic. Fail closed when neither reading is plausible; never fall back to a default calendar.
- Verify: `tests/domain.test.ts` walks all 100 two-digit years and asserts the ambiguous branch is unreachable (Gregorian admits 06–27, Buddhist 49–70, disjoint). `tests/krungthai-layout.test.ts` reads a Gregorian statement as 2026 and a Buddhist one as 2026. **This class cannot be caught by a fail-closed check** — only by asserting a resolved date against an independently known one, which is why the bind screen prints the period. Dated 2026-07-25 from `bbc2a1f`, the commit that introduced `resolveStatementEra` (D-031).

## A frame label's value runs into the next field on the same line

- Symptom: the account's last four digits are wrong but plausible — no error, no failed check, just the wrong account bound to an import.
- Cause: frame lines carry several label/value pairs (`Account Number … 1234567890 … Branch Code … 555`). Reading everything to the right of a label concatenates the following field's digits, and `digits.slice(-4)` then takes them from the wrong field.
- Avoid: stop a label's value at the next item matching any known frame label — `FRAME_LABEL_STOPS` in `lib/krungthai-layout.ts`, which lists the fields that are printed but not read as well as the ones that are. Add new frame labels there, not only to `FRAME_LABELS`.
- Verify: `tests/krungthai-layout.test.ts` prints `Branch Code 555` on the account-number line and asserts the suffix is `7890`, never `5555`. Dated 2026-07-25 from `0da3b15`, the commit that introduced `FRAME_LABEL_STOPS` (D-026).

## An anchored label pattern rejects padded whitespace you cannot see

- Symptom: one frame field reports as missing while its neighbours on the same printed line read correctly, and every diagnostic shows the label spelled exactly as the pattern expects.
- Cause: `^…$` against the raw run, where the label is printed with padded or non-standard internal spacing (`Account  Number`). NFKC folds a non-breaking space to a normal one but does not collapse runs of them, and neither a rendered page nor a copied diagnostic shows the difference.
- Avoid: collapse internal whitespace before matching a label (`str.replace(/\s+/gu, " ").trim()`), and do not abandon the search when a label occurrence carries no value — the same wording can appear as a bare heading above the pair that actually holds the value.
- Verify: `tests/krungthai-layout.test.ts` rewrites the label to `Account  Number` and still expects a successful read. Dated 2026-07-25 from `0da3b15`, the same frame-contract commit as the trap above (D-026).

## A dense digit-free line is a transaction row as often as it is a heading

- Symptom: a masked dump's label section lists real merchant or counterparty names beside the column headings.
- Cause: judging "this is a heading" by density. A real SCB statement prints every transaction as `<code> | DESC : | <merchant>` — three short digit-free items, which is exactly the shape a heading row has. Judging by position instead does not fix it: rows sit on a fixed pitch, so the same `y` recurs on every page and a frequent counterparty lands in the same slot twice.
- Avoid: drop the whole line if any item on it carries a digit. A transaction row always has a date or an amount; a heading row never does. Keep the same-position-across-pages rule as a second filter, not the first (D-038).
- Verify: `tests/privacy.test.ts` "never reports a transaction row, however heading-shaped it looks" — and note its fixture includes the date and amounts, because an earlier version omitted them and passed against a rule that did not hold. Dated 2026-07-26 from `ff54d4d`, the commit that made the masker's rule structural rather than density-based (D-038).

## A bank's name appears on other banks' statements

- Symptom: every KBANK statement is routed to the SCB reader and fails on a column anchor, or an SCB statement is routed to the Krungthai reader.
- Cause: identifying a layout by the bank's name on page one. Both real KBANK statements print `Internet/Mobile SCB` as an ordinary channel on transfer rows, because that is what a transfer is. Worse, a masked dump masks every letter, so the name a statement actually prints is not knowable from one — the signature would be a guess that the only available evidence cannot check.
- Avoid: identify a layout by its **heading anchor set** appearing in full on one line. It is unique per bank, present on every page, and a transaction description cannot forge it (D-039). Krungthai keeps its name signature because it is proven against a real statement, and is tried only after the heading sets fail.
- Verify: `tests/statement-layout.test.ts` "keeps a KBANK statement whose rows name another bank on the KBANK reader" and "keeps an SCB statement whose rows name Krungthai on the SCB reader". Dated 2026-07-26 from `192798f`, the commit that added `lib/statement-layout.ts` and its heading-anchor signatures (D-039).

## Heading x positions do not bound the data columns, except on the layout you wrote them for

- Symptom: a reader ported from one bank to another misfiles most of a row — short descriptions land in the time column, descriptions land under the balance heading — while the heading anchors all match.
- Cause: assuming a column's heading sits above its data. On Krungthai it does, which is why midpoint banding works there. On SCB the description runs print far left of `Description/Note`, under `Balance/Baht`; on KBANK short descriptions print left of `Descriptions`, inside the time column's band. Nothing requires a bank to align the two.
- Avoid: for a new layout, read the row as an ordered **grammar** — the runs before the money, the money, the runs after — and identify each field by its kind and position in that sequence. Use geometry only where it carries information nothing else does (D-039). Do not generalize a working reader onto a second layout before seeing the second layout's dump.
- Verify: `tests/statement-layout.test.ts` "maps the channel, code and DESC text to distinct row fields" and its KBANK counterpart. Dated 2026-07-26 from `192798f`, the same commit that added the second and third readers (D-039).

## A fixture that supplies its own run widths cannot test right-edge geometry

- Symptom: the unit suite is green on a layout whose money columns are separated by right edge, and the browser reads the same statement with both columns merged — or with a smear that grows with the length of each figure.
- Cause: `TextItem.width` is optional, so a hand-written fixture asserts the width instead of measuring it. pdf.js reports the *rendered* width. If the fixture assumes a different per-character advance than the PDF generator emits, every right edge lands somewhere else, off by the difference times the character count — so short figures look fine and long ones do not.
- Avoid: take the fixture's glyph advance from the generator (`SYNTHETIC_GLYPH_ADVANCE` in `tests/fixtures/synthetic-pdf.ts`) rather than choosing one, and put the layout through a real PDF in the browser suite. This is the same gap as D-027: a green unit suite that never ran pdf.js.
- Verify: `tests/e2e/statement-pdf.spec.ts` reads generated SCB and KBANK PDFs through the real worker; the KBANK fixture places its two money columns twice `COLUMN_EDGE_TOLERANCE` apart and no more, so any drift merges them and the read fails closed. Dated 2026-07-26 from `192798f`, which added both `SYNTHETIC_GLYPH_ADVANCE` and `tests/e2e/statement-pdf.spec.ts`.

## A layout has one row date separator, not one date separator

- Symptom: every statement of a layout reports a missing statement period, while its rows parse.
- Cause: threading the row separator through to the frame. KBANK prints its rows as `dd-dd-dd` and its period as `dd/dd/dddd - dd/dd/dddd`, on the same document.
- Avoid: match the frame's period on either separator, requiring both of its dates to use the same one, and keep the row separator to rows.
- Verify: the KBANK fixtures print hyphen rows and a slash period, and `tests/statement-layout.test.ts` reads both. Dated 2026-07-26 from `192798f`, the commit that added the KBANK fixtures printing hyphen rows and a slash period.

## A Thai slip QR does not always decode at native screenshot resolution

- Symptom: `cv2.QRCodeDetector().detectAndDecode()` returns an empty string for some slips while others from the same bank decode from the same folder. It looks like those slips carry no QR.
- Cause: the QR occupies only 0.17–0.26 of image width on a screenshot 1,000–1,300 px wide, which puts the module size near the decoder's limit once JPEG compression has been applied. `detect()` still finds the finder pattern, so "no QR present" and "QR present but unreadable" are different failures that look identical to a caller checking only the payload.
- Avoid: on an empty payload, retry at 2x cubic upscale before concluding anything. Three of the 23 sample slips need it and all three then decode (D-053). Distinguish the two cases with `detect()` rather than inferring absence.
- Verify: `detect()` returning `True` while `detectAndDecode()` returns `""` is the signature of the recoverable case; the same image at `fx=2, fy=2` returns a 64-character payload. Dated 2026-07-28 from D-053, the measurement of all 23 real samples that found the three needing a 2x upscale.

## A cross-checked statement can still fail the balance chain

- Symptom: a statement reads cleanly, reports `crossChecked` true, and is then refused at `assembleImportPayload` with `BALANCE_RECONCILIATION_FAILED` — "Unexplained balance gaps block confirmation."
- Cause: the two checks are independent and answer different questions. D-033's cross-check compares the reader's per-direction counts and totals against the summary block the statement prints, which a dropped *component* need not disturb if the row still exists and the totals still sum. `reconcileRows` walks row by row asserting `previous + movement == printed balance`, which a dropped component breaks immediately. A statement can satisfy the aggregate and fail the sequence.
- Avoid: read `crossChecked` as "the bank's own totals agree", not as "this statement will import". Check blockers separately before assuming a document is importable — `reconcileRows(frame.openingBalance, rows).blockers` answers it without writing anything.
- Verify: `KRUNGTHAI-01` on 2026-07-29 — cross-checked true, 3 blockers among 233 rows, all on page 10 (D-054). Every other statement in that batch had zero blockers, so this is a property of one document rather than of the check.

## A payload that carries the repaired data reconciles clean, so the surface that should report the repair reports nothing

- Symptom: every test passes, the function under test demonstrably emits a warning, and the screen shows none. The owner asks "where do I see the warning?" and the answer is nowhere.
- Cause: `assembleImportPayload` submits rows in applied order (D-055), and on a successful bind `app/import-bench.tsx` replaces the parsed statement with that payload. The review table then re-reconciles a payload whose rows already chain, so it correctly finds nothing to report. The repair had happened; the evidence of it had been consumed by the repair itself.
- Avoid: when a function both fixes something and reports it, the report has to travel with the fixed artifact rather than be re-derived from it. `AssemblyResult` now carries `warnings` alongside `payload` for exactly this reason. More generally: if a claim is "X is surfaced to the owner", the test has to assert it at the surface — `tests/import-assembly.test.ts` asserts assembly hands the warning back, because a `lib/reconcile.ts` test asserting the warning exists passed throughout while the screen stayed blank.
- Related trap in the same shape: the warning cited printed row numbers (206–209) that no screen displays, so even once rendered it could not be checked against the table. It now names the date and points at the balance column, which is what the owner can actually read.
- Verify: 2026-07-29. Reproduced by loading `KRUNGTHAI-01` and searching the review page for "reordered" — 0 matches before the fix, 2 after (banner and badge), with the badged row being the interest posting printed first on its date and applied last.

## A WebAssembly decoder resolves its binary next to the bundled chunk, so it 404s and fails silently

- Symptom: a decoder that works perfectly in a scratch harness returns nothing at all inside the app. No exception, no console error the page surfaces, no CSP violation — the capture form simply never appears, as though the image contained no QR.
- Cause: `zxing-wasm` locates `zxing_reader.wasm` relative to its own module URL. Bundled by Next.js that URL is `/_next/static/chunks/…`, where no such file exists. The fetch 404s inside the module's initialisation and the failure surfaces as an empty result rather than a throw, which reads exactly like "this image has no barcode".
- Avoid: serve the binary from your own origin and say so explicitly — `prepareZXingModule({ overrides: { locateFile: … } })` pointing at a copy in `public/`, put there at build time by `scripts/copy-zxing-wasm.mjs` (`prebuild`). Do not reach for a CDN; `default-src 'self'` is deliberate. Do not commit the binary either — copying from `node_modules` keeps it pinned to the installed version.
- The generalisation worth keeping: when a WASM-backed library "works in a test script and not in the app", suspect asset resolution before suspecting the CSP. The bundler moved the module; the asset did not move with it.
- **The second half of the same lesson, inherited on 2026-08-19 from a trap retired with tesseract.js** (D-129): a library that **composes** an asset name at runtime — from a directory plus feature detection, rather than being told the file — keeps a second, invisible copy of your build's file list. tesseract.js did that with `corePath` and asked for a 3.9 MB single-file variant the copy script never produced, 404ing on a name that appeared nowhere in the repository. **Name the exact file, or make a test compare the two lists.** A path given as a directory is a decision handed to the library; a path ending in the file name is one the build still owns.
- Verify: 2026-07-30. Five owner-session specs failed with the form never rendering, and passed once `locateFile` pointed at `/zxing_reader.wasm`. `public/zxing_reader.wasm` is gitignored and present after any `pnpm build`.

## pdf.js `hasEOL` is not a row boundary, and a reader tested on measured text never met it

- Symptom: a receipt reader whose tests all pass refuses the real full invoice with `MISSING_FIELD`, or reads it with an item missing and fails its net check.
- Cause: splitting `getTextContent` items on `hasEOL` alone. A wrapped item name ends its run with `hasEOL`, the tail follows on a lower baseline, and the same row's amounts arrive *after* the tail — one printed row becomes three lines. Right-aligned labels (`เลขที่`, the invoice's `วันที่`) share the baseline of whatever is printed at the left of their row, so a start-anchored label never matches. The reader's tests were written against text measured with a different extractor, so they never saw pdf.js's join.
- Avoid: group items by baseline, keeping pdf.js order inside a row (`lib/receipt-pdf.ts`) — never sort by x, which is what reorders Thai marks. Anchor labels on structure that survives sharing a row (the end of the line, a required letter). And run the reader end to end on the real document through the **same** extraction the app uses before calling it done.
- Verify: 2026-09-23 (D-209). The real full invoice refused on the `hasEOL` join and read complete on the baseline join; the three regression tests in `tests/receipt-pdf.test.ts` and `tests/receipt-text.test.ts` fail on the old join and anchors.

## One printed row reads differently in two screenshots, so an exact-text overlap joins nothing

- Symptom: every multi-screenshot receipt is refused as "these screenshots do not overlap", though they plainly do.
- Cause: OCR is not deterministic across images of the same text. The same row came back with a stray `.` or a moved space in its second screenshot, and the row clipped at a screenshot's edge reads as garbage (`ก(a)`). Exact comparison of the overlapping lines found no overlap on any of eight real pairs.
- Avoid: compare the overlap on what the checksum reads — a priced row's quantity and amount (`lib/receipt-screenshot.ts` `lineKey`) — allow one clipped edge row per seam, and let the receipt's own checksums, not the join, say whether the stitch is whole. Keys that coarse can join a wrong order on a coincidence, so read every order and keep the best, never the first.
- Verify: 2026-09-23 (D-210, count corrected in D-211). 8 of 8 real pairs join and read complete; `tests/receipt-screenshot.test.ts` fails when `lineKey` compares text or the edge drop is removed.

## Gmail's IMAP `SUBJECT` search matches whole words, so a hyphenated subject word finds nothing

- Symptom: a mailbox search for `{ subject: "E-Receipt" }` returns zero messages from a mailbox that plainly holds the mail, and so does Gmail's own `X-GM-RAW "subject:e-receipt"`. Nothing errors; the fetcher reports an empty mailbox.
- Cause: Gmail answers IMAP `SEARCH SUBJECT` with its own word-based index, not RFC 3501's substring match. `E-Receipt` does not match `e-receipts` (the backfill bundles' subject), and the search also failed on the forwards' subject in the probe that found this.
- Avoid: search for a whole word that every candidate's subject carries — `Grab` — and let the content decide what is a receipt (`lib/server/delivery-mailbox.ts` `DELIVERY_SEARCH`). When a search returns nothing, probe with several single-word searches and counts before trusting "empty".
- Verify: 2026-09-23 (D-219), measured against the real statement mailbox by `scripts/measure-grab-mail.ts --probe`: `E-Receipt` 0 hits in INBOX and All Mail, `Grab` 4 (the four bundles), counts only.

## A Grab ride's card is charged at booking, so a window keyed on the drop-off matches almost nothing

- Symptom: rides stored with correct times, and nearly every ride reads "no ledger row" although a `GRAB` row of its exact total sits minutes away.
- Cause: the assumption that a ride is charged when it ends. It is charged when it is booked: the card row lands before the pickup, so its lag from the drop-off is the trip's length plus the booking lead, and a window around the drop-off misses it.
- Avoid: measure the lag against **every** time the document carries (pickup and drop-off here, send time for food) before choosing the anchor, and choose the window from the measured distribution with the owner (D-220's method). Key the candidate read on the anchor the measurement picked (`ride_ledger_candidates()`, migration 035).
- Verify: 2026-09-24 (D-222), counts only on hosted: against the drop-off, 179 of 183 rows landed 1–60 minutes before it, 3 earlier still and 1 within 5 minutes after; against the pickup, 176 landed 1–15 minutes before it. Live after 035: 181 matched, 0 ambiguous.

## A done-flag set while a reader skipped a kind hides that kind from the reader that follows

- Symptom: a new reader for something the Sync used to skip (Grab rides) is built and deployed, and the Sync still reads none of it.
- Cause: the Sync flags a message done once every receipt in it is resolved, and "a ride, skipped" counted as resolved. Every bundle holding rides was already flagged, so it is never opened again.
- Avoid: when a reader starts reading what it used to skip, change the done-flag (`DELIVERY_FLAG`, `PLDelivery` → `PLGrab` in `lib/server/delivery-mailbox.ts`) so every message is read once more. Already-stored documents come back as `alreadyStored`, so the re-read is harmless. **It happened again with D-247**: an all-`other` message also counts as resolved, so the Dine Out, GrabMart, GrabExpress and late-delivery readers needed `PLGrab` → `PLGrab2`.
- Verify: 2026-09-24 (D-222): the harness reported 4 of 4 messages flagged `PLDelivery` and 0 flagged `PLGrab` before the deploy. The first live Sync then read all 4 and stored 276 rides, with 114 orders already stored. 2026-10-06 (D-247): after `PLGrab2` the live Sync re-read everything and stored the 12 new-service orders; rides and earlier orders all came back already stored.

## Gmail's "Forward as attachment" on a conversation attaches one message, not the thread

- Symptom: a backfill bundle built from a Gmail search arrives with fewer receipts than were ticked; the missing ones were in threads ("Grab, no-reply 3"), and a different receipt from the same thread came instead.
- Cause: with conversation view on, ticking a row selects the conversation, and Forward as attachment attached one message of it (the latest, here a ride receipt), not the receipt the search matched.
- Avoid: turn conversation view off (Settings → General) before building a bundle, so each row is one message; give the bundle a subject with the separate word `Grab` (the whole-word search above).
- Verify: 2026-10-06 (D-246): a bundle of 8 ticked rows reached the mailbox holding 2 of its 6 Dine Out receipts and 4 ride receipts in place of the other 4; resent with conversation view off, the missing 4 arrived (`scripts/measure-grab-mail.ts --mart`, counts only).

## A Grab receipt's heading does not say which service it is

- Symptom: a GrabExpress receipt is counted among the rides, and Thai Dine Out receipts are found by no "Dine Out" search.
- Cause: `classifyGrabReceipt` keys on headings. GrabExpress prints the ride template's `E-Receipt/Abbreviated Tax Invoice`, so it is classified `ride`; GrabMart and Dine Out print neither heading (`other`), and the Thai Dine Out receipt names itself only as `ส่วนลดสำหรับทานที่ร้าน`.
- Avoid: classify on the service name as well as the heading (GrabExpress, GrabMart, the Dine Out wording in both languages), and check a new reader against every kind in the mailbox, not only the one it targets. When it starts reading kinds it used to skip, change the done-flag (above).
- Verify: 2026-10-06 (D-246), the harness's `--mart` grouping: GrabExpress `(read as ride)`, GrabMart and 6 Dine Out `(read as other)`.

## An SCB slip's payee icon is read as text in many shapes

- Symptom: stored SCB payees begin with junk: `3 `, `฿3 `, `29 `, `E3) `, `(E) `, `(B 3) `, `EX) `, `฿ER 3 `, `true move `, `EG dtac `.
- Cause: SCB draws a merchant, bank or wallet logo left of the payee, and Vision reads it as a short word, often split into pieces with no space flag between them (`E3` + `)`). Each later batch showed a new shape; D-253's text list (`E`, `EX`, `E )`) caught only the first.
- Avoid: `withoutScbIcon` (`lib/slip-ocr.ts`) joins engine words up to each space flag and drops leading words with at most one letter, an `E`/`EX`/`EG` icon with or without `)`, a word opening with `฿`, or an operator logo word (lower-case `true`/`move`/`money`/`dtac`), while a name remains. A glued icon (`EPH CAPITAL`) is not caught. Check every new batch's payees for a leading short word before trusting them.
- Verify: 2026-10-07 (D-255): 0 junk-led payees among the then 102 stored payees after the owner's correction snippet; the two stored before their fix (`EX) …`, `฿ER 3 …`) were corrected by the same snippet the same day (D-256), and a re-run found 0; red-proofs in `tests/slip-ocr.test.ts`.

## An SCB bill-payment slip may print no QR, so the Inbox cannot import it

- Symptom: an SCB slip sits in the Inbox as "Not imported automatically yet."
- Cause: some SCB bill payments (merchant reference lines, sometimes a fee line) print no verification QR; the Inbox recognises a slip by its QR, which is also its dedup identity (D-236).
- Avoid: enter it by hand on `/slips`, or design a no-QR path keyed on the printed reference before relying on Inbox capture for those payees.
- Verify: 2026-10-07 (D-255): 7 such images parked in the queue during the SCB backfill (ADVANCED MPAY, MOL Payment2 among them).

## A Krungthai bill payment prints no payee label

- Symptom: Krungthai slips captured with a blank payee, or a payee beginning `e `.
- Cause: only a Krungthai transfer prints `ไปยัง`; a bill payment prints the biller's name straight under the sender's masked account. A transfer's payee bank logo reads as `e`, and a long name wraps onto a second line.
- Avoid: `ktbPayee` (`lib/slip-ocr.ts`) reads by layout — the lines under `ไปยัง` up to the bank line above the next masked account, or the line after the sender's masked account when there is no label. Measure new shapes with `scripts/measure-slip-words.ts`.
- Verify: 2026-10-07 (D-256): 9/9 local Krungthai slips; red-proofs in `tests/slip-ocr.test.ts`. After the full re-send (D-257), 5 of 105 stored Krungthai payees were still blank or one letter, so shapes outside those 9 remain.

## Vision reads a Krungthai slip's printed 6 as 5, and the window hides it only by coincidence

- Symptom: Krungthai slips land in the Inbox as "date … outside the range" or "no line reads as a date" while the image plainly prints `2569` or `2568`.
- Cause: on a whole-slip read Vision returns the year with its 6 as 5 (`2559`, `2558`). The slip window (today − 10 years … tomorrow) refuses most of these only because the misread is exactly 10 years; a 17-character Krungthai reference carries no date to cross-check (D-059).
- Avoid: never "correct" a 5 to a 6. A four-digit year whose 5↔6 swap is also in the window is refused (`DATE_YEAR_DOUBTFUL`); an out-of-range year is read again from its own box, padded 12 px and enlarged ×3, and the result must pass the same rules (`classifySlipRereadingYear`, `lib/browser/year-reread.ts`). The `/slips` batch page does not re-read.
- Verify: 2026-10-07 (D-257): crop read 10/10 on real queued slips; two live `/inbox` opens captured all 9 distinct misread slips with their printed dates; red-proofs in `tests/slip-ocr.test.ts`, `tests/inbox-drain.test.ts`.

## The same bank row does not always give the same fingerprint: a re-printed statement words it differently

- Symptom: two ledger rows in one account with the same date, minute, amount and post balance, from two statements whose periods overlap. Both count in Statistics.
- Cause: `rowFingerprint` (`lib/canonical.ts`) hashes the printed label, description and branch. KBank prints one row differently in its English and Thai statements (D-238), and wraps Details differently from one statement to the next, so a re-print hashes new and the old `on conflict do nothing` inserted it.
- Avoid: never treat an exact-fingerprint match as the only test of "already stored". `confirm_import` (migration 054, D-265) also links on identity facts — account, date, a non-empty time, post balance, ordered components — claimed once per batch; since migration 068 (D-324) a row with a blank time links too, on its effective date. The Inbox pre-count shares the function (`private.existing_source_row`, migration 059). Any new "is this row stored?" check must use it.
- Verify: 2026-10-11. A hosted scan for same account, date, time, amount and post balance found 4 pairs, each from overlapping imports; `tests/import-confirm-e2e.test.ts` links a re-worded row and fails without 054.

## KBank-style `Direct Debit … SHOPEEPAY` rows are ordinary ShopeePay bank debits, not SPayLater repayments

- Symptom: on `/orders?view=shopee`, bank-debit orders show "Not matched" while a same-amount, same-minute row is listed as a SPayLater repayment.
- Cause: one bank labels a ShopeePay bank-debit payment `Direct Debit` with a "To … SHOPEEPAY" description; D-270 had read that wording as a repayment, which removed the row from the matchable outflows.
- Avoid: no wording marks a repayment; `proposeShopeeMatches` (`lib/shopee-match.ts`) lists repayments only among leftover ShopeePay outflows on day 7–13 of the month, after order matching (D-276). Before treating any wording as a repayment, count its rows that equal an order within the minute.
- Verify: 2026-10-11 (D-273): 5 of 5 such rows on hosted equalled one bank-debit order each; red-proof in `tests/shopee-match.test.ts`.

## A Krungthai statement's period end is the requested range, not what it covers

- Symptom: comparing a KTB statement's closing balance with the opening of the statement whose period starts the next day never matches (35 of 35 pairs on hosted), which reads like missing rows or a misread balance.
- Cause: KTB prints the date range the owner asked for. Requested mid-period, the statement stops at the request, 3–21 days before its printed `period_end`. Each statement is internally exact (opening + rows = closing = balance after the last row, 14 of 14); the rows between two "back-to-back" statements came from other, overlapping ones.
- Avoid: for KTB, use the newest row (or the mail arrival time) as coverage, never `import_batches.period_end`. SCB's and KBANK's period end is the day before the request, so it is coverage there, except that SCB leaves out rows after about 23:00 on that day when requested the next day (PLAN Open item 12).
- Verify: 2026-10-25 (hosted, read-only): every pair's balance difference equalled exactly the ledger rows between the two statements; only 2 claimed KTB days were covered by no statement, and neither held a row.

## Vision misreads one 7-Eleven screen-header time digit that it reads correctly on an enlarged crop

- Symptom: a 7-Eleven app-screenshot receipt whose receipt number and date agree with its `R#`/`TID#` lines is refused because the screen-header time differs from the `R#` time by one digit (a "1" read as "7").
- Cause: Vision's full-image read of the header font; the same word cropped (fixed 12 px pad) and enlarged 2x or 3x reads correctly. A misread in the minutes' last digit leaves two times 6 minutes apart, so a ledger lag window of 0–120 minutes cannot always tell them apart.
- Avoid: a time-only disagreement is `TIME_DISPUTED`, never `MISMATCH`; the caller re-reads the header time box at 2x through `resolveHeaderTime` (`lib/browser/header-time.ts`, shared by the Inbox and the receipts bench). Equal to `R#` keeps the time; anything else captures a blank time with both candidates; a transport failure saves nothing. Number or date disagreeing still refuses.
- Verify: 2026-11-19 (D-317), 1 real image, value-free harness: full read header ≠ `R#`; 2x and 3x header crops both equal `R#`; `R#` crops unchanged. 5 direct Vision calls, uncounted in `vision_call_months`.

## A screenshot receipt with a blank time is refused unless it carries two time candidates

- Symptom: a 7-Eleven screenshot captured with `purchasedAtTime: null` fails at `POST /api/v1/receipts` with "A screenshot receipt always prints purchasedAtTime".
- Cause: `receiptCaptureSchema.superRefine` (`lib/receipts.ts`) holds each form to the fields it prints. Since D-317 a screenshot may be time-less only with a top-level `timeCandidates` (2 distinct `HH:MM`); `capture_receipt` (migration 067) refuses candidates on any other form or with a time. The database alone still accepts a blank time without candidates; only the schema refuses it.
- Avoid: send the candidates `readScreenshotReceipt` returns (`timeCandidates`, beside `value`) with every blank-time capture. They live in the `receipt.capture`/`receipt.merge` audit `detail` (D-097: no new column), read newest-first by `fill_receipt_time`.
- Verify: 2026-11-19. The `tests/receipts.test.ts` null-time tests fail against the old schema and pass on `38e6706`; pgTAP `043_receipt_time_candidates.sql` 40/40.

## A screenshot `MISMATCH` and a LINE MAN `NOT_AN_ORDER` each used to cover several different refusals

- Symptom: an image the app can read is refused with a sentence that names the wrong cause, or with the generic "not yet" (`NOT_YET`), and is remembered as "unrecognised" so it is not retried until a new build.
- Cause: before D-317, `readScreenshotReceipt`'s `MISMATCH` covered page-to-page and header-vs-`R#` disagreement in number, date and time alike; `readLinemanPage` returned `NOT_AN_ORDER` for a real order page with no order time or no restaurant, and `recogniseImage` maps `NOT_AN_ORDER` to `NOT_YET`. LINE MAN also began printing `D MON YY, HH:MM` (a comma after the year), which the old `ORDER_TIME` refused.
- Avoid: give a refusal its own code when the remedy differs. Now: `TIME_DISPUTED` for a time-only disagreement; `MALFORMED_LINE` for the two LINE MAN cases, remembered as `{kind:"refused", reason, build}` so the real sentence shows on later opens without a Vision unit until a new build. Page-to-page sameness is store, number and date only.
- Verify: 2026-11-19 (D-317). Each change's new tests fail against the old code.

## LINE MAN's December 2026 order page pins the time above the order number and prints no `Pay` line

- Symptom: a LINE MAN first page is refused with "The first screenshot shows no order time.", and its later pages wait on "Pick the top of the order page first …". Fixing the time alone would still stop at "No payment line was found."
- Cause: around 2026-12 the order page moved the order-time line (`D MON YY, HH:MM`, still matched by `ORDER_TIME`) into a pinned header between `Order details` and the `Order No` line; `readLinemanPage` (`lib/delivery-lineman.ts`) searches only after `Order No`, and takes the restaurant up to the time line. After `Total` the page now prints `วิธีการชำระ (ค่าอาหาร / ค่าจัดส่ง)` and a `เป๋าตัง <method>` line with no amounts, so `readLinemanOrder` finds no `Pay … with …` line. The two lines above `Menu` are now the same on every page of every order, so the overlap rule joins pages of different orders without refusing.
- Avoid: fixed by D-320: pages that pin a time join only on the same pinned time, the restaurant ends at `Call restaurant`, and one `Payment Method` charges the total. A payment shared with เป๋าตัง is refused, because the page prints no split. Variants seen by eye on one page of 2026-12: `Low-cost delivery` instead of `Delivery fee`, dish prices in whole baht (`฿n`, no decimals) and a struck-through old price before the real one. `linemanLine` removes the space before `฿`, which sits in the Thai Unicode block, so a rule cannot require that space.
- Verify: 2026-12-05 over 4 real pages for the layout; 2026-12-25 on real pages: 2 orders imported from the live Inbox, and on 2 more pages Vision printed the struck-through price as `$ old $ new`, which the reader handles.

## Vision reads the LINE MAN back arrow as `>`, and a bank icon as `K +` or `38`

- Symptom: a LINE MAN second page waits as "Not imported automatically yet." while its first page asks for "the screenshot showing the Food line and the Total"; or a stored order's payment method reads `K + K PLUS` or `38 SCB EASY`.
- Cause: the title line came back as `> Order details`, and `HEADING` in `lib/delivery-lineman.ts` accepted only `<`, so the page was `NOT_AN_ORDER`. Other pages of the same layout read `<` or no arrow. The icon beside the method was returned as words.
- Avoid: `HEADING` takes `<` or `>`, and the icon's words are stripped from the method. When a page of a known layout is `NOT_AN_ORDER`, read Vision's title line first.
- Verify: 2026-12-25, Vision's words for 2 real held pages; red-proved in `tests/delivery-lineman.test.ts`. The SCB EASY icon was seen as `38` on 2026-12-28. One stored order of each keeps the old wording.

## A KBANK row can print two dates and no time, and one such row held the whole statement

- Symptom: Sync said "This PDF could not be read as a statement." for a KBANK file while other KBANK files of the same template imported. The server's `read` mode answered `unreadable` / `INVALID_ROW_CONTENT`.
- Cause: the second column is headed "time / effective date" and one row printed the effective date, in a single run with the row's date (`dd-dd-dd dd-dd-dd`). The grammar required a time.
- Avoid: fixed by D-323: the first date is the row's, the second its effective date, the time is blank. To diagnose any held mailbox statement without real values, post `mode: "read"` for the code and `mode: "dump"` for the masked layout to `/api/v1/imports/mailbox/statement` from the signed-in page; neither writes anything. The signed-in browser can download the locked PDF from `/api/v1/imports/mailbox/attachment?uid=…&part=…`; the owner types its password into `scripts/repassword-pdfs.py`.
- Verify: 2026-12-28, the November file read through `readStatementPdf`: 9 rows, 1 with a blank time, cross-checked.

## A bank row with no time is stored twice when two statements word it differently

- Symptom: Sync of two overlapping KBANK statements reports one more new row than is missing; the ledger holds two rows with the same date, amount and balance and no time.
- Cause: the prints word the row differently, so the fingerprints differ, and the identity match behind it (D-265) runs only when the row has a source time (`private.existing_source_row`, migration 059, and the same rule in `confirm_import`). D-323 made such KBANK rows readable without extending that rule.
- Avoid: before accepting a layout that leaves a field blank, check every rule that keys on that field, the import linking first. Fixed by migration 068 (D-324, on hosted since 2026-12-28); a row already stored twice is marked as a duplicate (D-290).
- Verify: 2026-12-28, hosted, counts only: 2 blank-time KBANK rows with 1 date, 1 effective date, 1 balance, 2 labels and 2 fingerprints.

## A 7-Eleven app receipt can end at `TID#` with no `R#` line

- Symptom: a 7-Eleven screenshot whose bottom is in the image is refused with "The bottom of this receipt (the payment, TID# and R# lines) is not in the screenshots."
- Cause: the receipt prints no `R#` line; `parseReceiptText` (`lib/receipt-text.ts`) refuses with `MISSING_FIELD` ("No receipt number was found"), and `readScreenshotReceipt` (`lib/receipt-screenshot.ts`) reports every `MISSING_FIELD` as a missing bottom.
- Avoid: fixed by D-320: still refused, with a sentence that names the missing `R#` line. The header number is not used, because nothing would cross-check it.
- Verify: 2026-12-05, one real image (value-free): no `R#`-shaped text in Vision's raw output; the only waiting 7-Eleven image; 0 hosted `receipts` rows with its store code and number.
