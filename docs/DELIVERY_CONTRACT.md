# Food delivery order contract

Status: current, checked 2026-12-29

Last measured: 2026-09-23, against the owner's real GrabFood and LINE MAN orders in the gitignored
`receipts_sample/food_delivery/` and two Grab e-receipt emails read in the owner's signed-in
mailbox, under an explicit owner request to look at them. Read in the session only.

What a GrabFood and a LINE MAN order prints, in each form it can be obtained in, and which form
this app reads. Companion to `RECEIPT_CONTRACT.md`; **same rule: label wordings and layout are
format knowledge and are recorded here; dish names, amounts, booking and order numbers, card
digits, promo codes, restaurant names, names, phone numbers and addresses are values and are
not.** Nothing in this file came from a fixture, and nothing in it may become one.

This file is format knowledge only. The design that consumes it is `PLAN.md` task 58 (finished; in `docs/archive/PLAN-2026-10-17.md`).

## The finding that decides the design

**An order is never money in this app**, for the same reason a 7-Eleven receipt is not
(`RECEIPT_CONTRACT.md`): the card or bank payment is already a ledger row. An order itemizes it.

**Except that an order's total is not always what the owner paid.** An order paid under the
government co-payment scheme (Thais Help Thais, 60/40, settled through เป๋าตัง) prints the
**whole food price as a discount** and a total of ฿0. The owner's own share appears on neither
the email nor the screenshot, and no card is charged, though the email still names the card.
(The app works the owner's cost out separately: D-224, `lib/delivery-cost.ts`.)
So a ฿0 total must be read as "paid outside the platform", never as a free meal, and must never
be matched to a card row.

## GrabFood: two forms, and email is the one read

| | E-receipt email | In-app order page (screenshots) |
| --- | --- | --- |
| Arrives | automatically, one per order, subject "Your Grab E-Receipt" | only if the owner screenshots it |
| Booking ID | yes | first screenshot only |
| Dishes, options, quantities, prices | yes, options as indented lines | yes, across screenshots |
| Food subtotal, delivery fee, each discount, total | yes | yes, second screenshot |
| Discount **names** | some only as promo codes | readable names |
| Payment | card brand and last four digits | card logo only |
| Time | when the email was sent (after delivery) | when the order was placed |
| Owner's address, phone, rider details | **no**, only the owner's saved label for the destination | **yes**: address, rider name, photo and plate, note to rider |

**The email is the form this app reads.** One email is one whole order, it needs no OCR, and it
carries none of the personal details the screenshots do. Its only loss is a readable name for
some discounts, including the co-payment scheme, which the email shows only as a promo code. The
code seen did not encode the scheme's split, so **no split may be inferred from a code**.

**The screenshots cannot be joined safely.** The second screenshot, which holds the money,
carries only the date and time in its header: no booking ID. Two orders the same evening, or one
missing screenshot, would attach a total to the wrong order.

**Rides come from the same sender in a different template**: subject "Your Grab E-Receipt", body
headed "E-Receipt/Abbreviated Tax Invoice" with the ride type ("Standard Bike", "Saver Bike").
Read since D-222; the layout is below. Dine Out, GrabMart, GrabExpress and late-delivery mails are
read too and stored as orders with a `service` (D-247, `classifyGrabReceipt` in `lib/delivery-grab.ts`);
their layouts are not written up here. The same mailbox also carries "Sorry your order was cancelled" and GrabCoins
promotions, which are not receipts.

## LINE MAN: two forms, and no email

LINE MAN sends no food receipt by email and has no setting for it; its help centre says only a
short receipt is issued, delivered through the **LINE MAN Notice** account in LINE.

| | LINE MAN Notice (in LINE) | In-app order page (screenshots) |
| --- | --- | --- |
| Order number | top of the first screenshot and in the tax-invoice footer of the last | first screenshot only |
| Dishes and options | **no** | yes |
| Food subtotal, total, payment method | yes | yes |
| Delivery fee | **after discounts only** | gross, with each discount on its own line |
| Owner's name, address, phone | name and address | name, phone, both addresses, note to rider |

**The order page is the form this app reads**, because the owner wants the dishes. It prints
everything the Notice does and more. It is read through Google Cloud Vision, on a paid account since
2026-11-18 and limited by the app to 800 reads a month (D-316).

Its second screenshot has no order number and no date, so the join is made safe by rules rather
than by a key: the screenshots of one order are picked together, the first must show the order
number and date, dishes must sum to the food line, food plus fee minus each discount must equal
the total, and the second screenshot's opening lines must overlap the first's closing ones.

## What is never stored

The owner's name, phone number, delivery and restaurant addresses, notes to the rider, and every
rider detail (name, photo, vehicle, plate). Dropped by the reader before anything is sent or
written, as the 7-Eleven taxpayer block is (`RECEIPT_CONTRACT.md`).

## The GrabFood e-receipt's layout, measured 2026-09-23

Measured over all 114 real food receipts in the four backfill bundles by `scripts/measure-grab-mail.ts`, as masked line shapes and counts only (D-219). Read on the server by `lib/delivery-grab.ts`.

- **Every label and every amount is its own line** once the HTML is flattened: `ค่าอาหาร` on one line, `฿ 250` on the next. A dish is `1x`, its name, its price, then zero or more priceless option lines (0 to 11 measured).
- **The total is printed twice**: `รวม` under the heading, and again after the discounts. They must agree.
- The date line reads `dd Mon yy HH:MM +0700` and is the email's send time.
- `รหัสการจอง`, `สถานที่เริ่มต้นการเดินทาง:` and `รูปแบบการชำระเงิน:` each carry their value on the next line. The destination and the name on the receipt sit between them under their own labels and are never read.
- After `ค่าจัดส่ง`, each line is a **discount printed with a minus sign** (`- ฿ n`; rides print `฿ -n`) or, on 2 receipts, a **charge printed without one**. A discount's name can itself contain a baht figure, so only an amount-only line is an amount.
- **A GrabCoins redemption is not printed on the e-receipt.** One receipt's lines do not reach its printed total, and the Grab app's order page shows the missing deduction as GrabCoins. The reader stores such an order with an `unprinted` line sized to the gap, only when both printed totals agree and more was taken off than printed (D-219).
- Rides use the "E-Receipt/Abbreviated Tax Invoice" template; see the ride layout below.

## Matching a GrabFood order to the ledger, measured 2026-09-24

Measured over the 100 paid orders against the hosted ledger, counts and lags only (D-220). Applied by `lib/delivery-match.ts` over `public.delivery_ledger_candidates()` (migration 033).

- **The card row comes before the e-receipt**, because the email is sent after delivery: 89 rows 0–35 minutes before, one at 100, none after. The window is 120 minutes before the send time, the owner's choice.
- **Every matched row's bank description names `GRAB`**, so the automatic rule requires it; a manual link does not. Since D-229 an unnamed KBANK card spend qualifies too. Dine Out and GrabExpress have their own windows (`lib/delivery-match.ts`, D-247).
- The amount is the email's printed total, negated, to the minor unit, including on the `unprinted` order.
- An order with no row is normal: one paid with another card, or one older than the first imported statement.
- Grab ride payments are `GRAB` rows too. Orders and rides are proposed together, so a row both want is ambiguous, and the database never links one row to both (D-222).

## The Grab ride e-receipt's layout, measured 2026-09-24

Measured over all 276 real ride receipts in the four backfill bundles by `scripts/measure-grab-mail.ts` (`--rides`, `--rides-detail`, `--rides-parse`), as labels and counts only (D-222). Read on the server by `parseGrabRide` in `lib/delivery-grab.ts`; 276 of 276 read.

- **The heading, then the ride type** on the next line: 10 values, all Latin text, for example "Saver Bike", "GrabBike (Win)" and "Standard | Van".
- **`Picked up on D Month YYYY`**, with the full English month name and no time. There is no `+0700` send-time line.
- **`Booking ID: A-…`**, then `Total Paid` and its amount, then the rating, `Compliments for driver`, and the driver's name. **The reader never reads those three.**
- **`Breakdown`**: label and amount pairs, then `Total Paid` and its amount. The labels seen are `Fare`, `Platform Fee` (printed `฿ N*`, with a VAT asterisk), and optionally `Promo`, `GrabCoins` and `Toll`. Promo and GrabCoins print negative, and a toll prints positive. On 2 rides a GrabCoins amount prints bare (`-99`, with no baht sign).
- **`Passenger`**, the passenger's name (never read), `Profile`, `PERSONAL`, `Paid by`, the card's last four, and the amount paid. Optional marketing lines follow, until `Got an issue…`.
- **`Your Trip`**, then `X.XX km • N mins` (once `N hour N min`), eight `⋮`, and then the pickup place, pickup time, drop-off place and drop-off time. Times look like `8:05PM`. Then `Grab Thailand`.
- **Money checks, all 276**: fare + platform fee + charges − discounts = the bottom total = the top total = the amount paid.
- **Stored**: the ride type, both places and both times (the owner's reversal of the never-store rule, for ride places only), distance, duration, the last four, and the breakdown. The drop-off takes the pickup date, plus one day when its time is earlier on the clock.

## Matching a Grab ride to the ledger, measured 2026-09-24

Measured over the 276 stored rides against the hosted ledger, counts and lags only (D-222). Applied by `lib/delivery-match.ts` over `public.ride_ledger_candidates()` (migration 035).

- **Grab charges at booking.** Of 183 rides with a `GRAB` row of the exact total within three days, 176 landed 1–15 minutes before pickup, 2 at 16–30 before, 2 within 15 after, and 2 over two hours before (booked ahead). The window is 30 minutes before pickup to 15 after, the owner's choice.
- Inside that window no ride had two rows, no row was wanted by two rides, and none fell in an order's window.
- Of the 93 rides with no row, 53 predate the first SCB statement. The other 40 were first put down to another card; measured again on 2026-09-25 (43 rides inside statement coverage), 34 were charged twice, 6 were overcharged and refunded, and 3 were an unnamed KBANK card row. A ride no single row paid now matches **two** rows when exactly one pair fits: a second charge up to 60 minutes after pickup, or a `POS REFUND` within 7 days (D-229, migration 039).

## The LINE MAN order page's layout, measured 2026-09-24

Measured over 7 real orders, 2 screenshots each, read once through the app's own Vision call (D-223). Read on the device by `lib/delivery-lineman.ts`; 7 of 7 read.

- **Screenshot 1**: `Order No. LMF-YYMMDD-N…`, then the restaurant (one or two lines, sometimes ending `>` or `(...`), then the **order time** as `12 SEP 26 21:00`. The order number's date must equal the printed date. Then the status, the tip box, the owner's name, phone, both addresses and the note to the rider — **never read** — then `Menu`, sometimes a dish cut off at the screen's edge, and `Reorder`.
- **Screenshot 2** opens part-way through the owner's block, then `Menu`, then the dishes: `[qty] name ฿ price` (the quantity `1` is sometimes dropped by OCR), then priceless option lines. Then `Food`, `Delivery fee`, each discount as `name - ฿ n`, one `Pay … with …` line, `Total`, and the payment method.
- **Vision's quirks**: the baht sign reads `$`, `฿` or `B`; `Total` can carry a stray glyph (`Total ? $ 203.00`); Thai words come back spaced apart. The title's back arrow reads `<`, `>` or nothing; the K PLUS icon can read as `K +` before the method and is dropped.
- **The join**: a later screenshot must repeat one of the two lines above `Menu`, and any complete priced dish the earlier one showed must reappear, priced the same. Two orders to the same address share those lines, so one order per pick and the owner's check were the safety; the Inbox tells such orders apart by the phone's status-bar clock (D-236).
- **Split payment** (2 of 7): `Pay delivery fee with mobile banking ฿ n` or `… with LINE Pay`, under a larger total, with the food paid through เป๋าตัง. The `Pay …` amount is the order's charged amount, and the only part matched to the ledger.
- **Matching**: the lag is read from the order time, on the charged amount (migration 036). Automatic since 2026-09-25: the row names `LINE PAY` or `LINE MAN` and falls 5 minutes before to 30 after the order time (6 of 7 stored orders had exactly one row, 0–1 minutes after).

### The December 2026 page (D-320)

- The order time (`D MON YY, HH:MM`) is pinned under the title on **every** screenshot, above `Order No`. The restaurant's lines end at `Call restaurant`.
- Dishes can print whole baht, after a struck-through old price; the fee can read `Low-cost delivery`. No `Pay … with …` line is printed.
- **Charged**: with one `Payment Method`, the total. With เป๋าตัง in the payment the page prints no split and the order is refused.
- **The join**: both pages must pin the same time; repeated dishes and the sums are checked as before.
