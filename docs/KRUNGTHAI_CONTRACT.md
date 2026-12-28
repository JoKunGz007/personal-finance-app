# Krungthai layout contract

Status: current, checked 2026-12-29

## Supported signature

Contract version `krungthai-layout-v1` requires a first-page Krungthai/กรุงไทย bank signature and every column anchor listed in § Geometry. A recognizable bank logo without all anchors is not sufficient.

Required statement metadata: account mapping (bank, type, last four only), period, explicit THB currency, and every row's source index and page/row provenance. Opening and closing balances are read when printed; real statements do not print them in the frame, so they are derived from the first and last rows (D-026).

## Row rules

Dates must be real calendar dates. Money is parsed from plain decimal text into signed minor units without floating point. A regular row has one component. The recognized interest/tax compound row has one positive interest deposit and one negative tax withdrawal whose sum is the movement.

The parser rejects wrong passwords, unknown layouts, missing metadata, unsupported currencies, invalid money/dates, ambiguous same-statement duplicates, and unknown compound rows. It preserves Thai source text after NFKC normalization for identity/search without translating it.

## Reconciliation

Rows reconcile from the opening balance in order. A known printed interest/tax ordering anomaly creates a warning and a visible resynchronization point; later rows continue from the printed balance. Rows of one date printed out of balance order are reordered, with an `out-of-order-run` warning, only when exactly one ordering reproduces every printed balance (D-055). Other unexplained blockers prevent confirmation.

## Geometry

The transaction grid is read by `lib/krungthai-layout.ts` against approved synthetic fixtures (`tests/fixtures/krungthai-layout-v1.ts`). Columns are located from a heading line that must carry all seven anchors: `Date/Time` (one column), `Transaction`, `Description/Cheque No.`, `Withdrawal`, `Deposit`, `Balance`, and the channel or branch, each in English or Thai. Each column owns the horizontal band from its own anchor to the next, and a run belongs to the band its **midpoint** falls in, because the money columns are right-aligned (D-030). Rows are grouped by printed line. The time prints on its own line under the date and is merged into the date cell (D-026); any other following line with no date is a wrapped detail line of the row above. Withdrawals print unsigned and are stored negative.

The frame is read from label/value pairs printed above the grid on page one: account type, account number, period, an explicit THB marker, and the opening and closing balances when a statement prints them. Each value is whatever is printed to the right of its label on the same line. The account number is reduced to its **last four digits at the point of extraction**, so no full account number is ever carried past the parser. The period end year anchors every two-digit year in the statement, including its own start date, so a statement reads identically regardless of when it is parsed.

Every failure is a typed code and no row is guessed: `UNSUPPORTED_LAYOUT` (no bank signature), `MISSING_COLUMN_ANCHOR` (a page without a complete heading line), `AMBIGUOUS_ROW_GEOMETRY`, `INVALID_ROW_CONTENT` (unreadable date/time/money, impossible calendar date, no amount in either money column, an unknown compound row, or no rows at all), `MISSING_FRAME_FIELD`, `INVALID_FRAME_CONTENT` (unreadable or inverted period, unparsable balances), `UNSUPPORTED_CURRENCY` (the frame does not state THB), `CLOSING_BALANCE_MISMATCH` (only when a closing balance is printed: the final row disagrees with it), and `SUMMARY_MISMATCH` (the rows disagree with the last page's printed `Total Withdrawal`, `Total Deposit` or `Total Page`; D-033). That summary block is the only check that catches a dropped first row; a statement that prints none is accepted with `crossChecked: false` (D-042).

The fixture geometry is **invented**, per `docs/FIXTURE_POLICY.md`. The layout itself is confirmed: on 2026-07-25 a real statement's column headings, frame labels, date format and English summary wording were read, and all 233 of its rows parsed over 12 pages (`SPEC.md`, D-024 … D-033). The Thai summary wordings are still unverified guesses.

Binding an extracted statement to a ledger account is outside the parser: it reads the account type and last four digits, and `lib/statement-binding.ts` with the owner's choice on `/import`, or the server's single-match rule for the Inbox (D-237), decides the account.
