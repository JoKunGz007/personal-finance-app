import { describe, expect, it } from "vitest";
import { assembleImportPayload } from "@/lib/import-assembly";
import type { PageText } from "@/lib/masked-diagnostics";
import { readStatement } from "@/lib/read-statement";
import { importPayloadSchema } from "@/lib/statement";
import { LAYOUTS, SCB_LAYOUT, SCB_PLAIN_LAYOUT, extractStatement, matchLayout } from "@/lib/statement-layout";
import { validStatement as krungthaiStatement } from "./fixtures/krungthai-layout-v1";
import {
  SCB_PLAIN_ROW_PITCH, buildKbankPage, buildScbPage, kbankStatement, scbPlainStatement, scbStatement
} from "./fixtures/statement-layouts";

// Geometry reading for scb-layout-v1 and kbank-layout-v1. The fixtures are invented
// (docs/FIXTURE_POLICY.md): the structure comes from masked dumps of real statements
// (D-035), no coordinate does, and the money columns are placed deliberately closer
// together than a real statement prints them.

function expectFailure(result: ReturnType<typeof extractStatement>, code: string): string {
  expect(result.ok, `expected a failure with code ${code}`).toBe(false);
  if (result.ok) throw new Error("unreachable");
  expect(result.code).toBe(code);
  return result.message;
}

describe("scb-layout-v1", () => {
  it("reads a two-page statement, and reads its credit as a deposit", () => {
    const result = extractStatement(scbStatement);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.message);

    expect(result.frame).toEqual({
      bankCode: "SCB",
      contractVersion: "scb-layout-v1",
      accountType: null,
      accountLastFour: "7890",
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
      openingBalance: "500000",
      closingBalance: "500000",
      currency: "THB",
      // The opening is printed, so unlike Krungthai it is never derived; the closing is
      // not, so it comes from the last row.
      balancesPrinted: false,
      crossChecked: true
    });

    expect(result.rows).toHaveLength(3);
    // This is the assertion the whole layout turns on. The middle row's figure sits in
    // the right-hand money sub-column, and reading it as a withdrawal — which is what the
    // first draft of docs/SCB_CONTRACT.md would have produced — inverts a real
    // transaction while parsing perfectly cleanly (D-039).
    expect(result.rows.map((row) => row.components[0]!.kind)).toEqual(["withdrawal", "deposit", "withdrawal"]);
    expect(result.rows.map((row) => row.components[0]!.amount.minor)).toEqual(["-25050", "100000", "-74950"]);
    expect(result.rows.map((row) => row.postBalance.minor)).toEqual(["474950", "574950", "500000"]);
  });

  it("reports whether the rows were checked against the statement's own totals", () => {
    const checked = extractStatement(scbStatement);
    if (!checked.ok) throw new Error(checked.message);
    expect(checked.frame.crossChecked).toBe(true);

    // The same statement with no summary block still reads — that tolerance is deliberate
    // (D-033), because not every layout prints one — but nothing then confirms the rows
    // against the bank's arithmetic, and the frame has to say so. Before D-042 the two
    // outcomes were indistinguishable at the point of confirming.
    const unchecked = extractStatement([
      scbStatement[0]!,
      buildScbPage([
        { dateTime: "09/01/26 12:00", code: "P3", channel: "POS", debit: "749.50", balance: "5,000.00", description: "Synthetic purchase" }
      ], { frame: null, carryForward: "5,749.50", totals: null })
    ]);
    if (!unchecked.ok) throw new Error(unchecked.message);
    expect(unchecked.frame.crossChecked).toBe(false);
    expect(unchecked.rows).toHaveLength(3);
  });

  it("does not call a partially readable summary block a cross-check", () => {
    // One direction's total present and the other absent confirms part of the parse.
    // Reporting that as cross-checked would overstate it by exactly the amount that matters.
    const partial = extractStatement([
      scbStatement[0]!,
      buildScbPage([
        { dateTime: "09/01/26 12:00", code: "P3", channel: "POS", debit: "749.50", balance: "5,000.00", description: "Synthetic purchase" }
      ], { frame: null, carryForward: "5,749.50", totals: { creditTotal: null, debitCount: null, creditCount: null } })
    ]);
    if (!partial.ok) throw new Error(partial.message);
    expect(partial.frame.crossChecked).toBe(false);
  });

  it("splits the combined date-and-time run", () => {
    const result = extractStatement(scbStatement);
    if (!result.ok) throw new Error(result.message);
    expect(result.rows[0]!.sourceDate).toBe("2026-01-02");
    expect(result.rows[0]!.sourceTime).toBe("09:15");
    expect(result.rows[0]!.provenance.parserFields).toMatchObject({
      contractVersion: "scb-layout-v1",
      printedDateTime: "02/01/26 09:15"
    });
  });

  it("maps the channel, code and DESC text to distinct row fields", () => {
    const result = extractStatement(scbStatement);
    if (!result.ok) throw new Error(result.message);
    expect(result.rows[0]).toMatchObject({
      transactionLabel: "ENET",
      // Every SCB row carries a continuation line, and its value joins the description it
      // is printed under. On a real statement that value is frequently `-`, and it is kept
      // rather than dropped: deciding a printed run means nothing is a judgement about
      // content, and the description feeds the row fingerprint.
      description: "Synthetic outbound transfer -",
      reference: "E1",
      branch: null
    });
    // The repeated `DESC :` marker is a layout literal and never reaches a field.
    expect(result.rows[2]!.description).toBe("Synthetic market purchase Synthetic note");
    expect(result.rows[2]!.description).not.toContain("DESC");
  });

  it("refuses a figure printed in the wrong money sub-column", () => {
    // The balance chain still says deposit, so the arithmetic reads it correctly — but the
    // figure is right-aligned on the debit column, and geometry and arithmetic disagreeing
    // is exactly what must never be resolved by picking one.
    const pages: PageText[] = [
      buildScbPage([
        { dateTime: "02/01/26 09:15", code: "E1", channel: "ENET", debit: "250.50", balance: "4,749.50", description: "Synthetic outbound" },
        { dateTime: "05/01/26 18:42", code: "C2", channel: "ECOM", credit: "1,000.00", balance: "5,749.50", description: "Synthetic inbound", misfiled: true }
      ], { carryForward: "5,000.00", totals: { debitCount: "1", debitTotal: "250.50", creditCount: "1", creditTotal: "1,000.00" } })
    ];
    const message = expectFailure(extractStatement(pages), "AMBIGUOUS_ROW_GEOMETRY");
    expect(message).toMatch(/same column/u);
  });

  it("fails closed when a page carries a balance forward that does not match", () => {
    const pages: PageText[] = [
      scbStatement[0]!,
      buildScbPage([
        { dateTime: "09/01/26 12:00", code: "P3", channel: "POS", debit: "749.50", balance: "5,000.00", description: "Synthetic purchase" }
      ], { frame: null, carryForward: "9,999.99", totals: {} })
    ];
    const message = expectFailure(extractStatement(pages), "CARRY_FORWARD_MISMATCH");
    // The gap is reported as a shape, never as a figure.
    expect(message).not.toMatch(/\d/u.source === "" ? /$^/u : /\d[\d,]*\.\d\d/u);
  });

  it("fails closed when the balance moves by an amount the row does not state", () => {
    const pages: PageText[] = [
      buildScbPage([
        { dateTime: "02/01/26 09:15", code: "E1", channel: "ENET", debit: "250.50", balance: "4,000.00", description: "Synthetic outbound" }
      ], { carryForward: "5,000.00" })
    ];
    expectFailure(extractStatement(pages), "AMBIGUOUS_ROW_DIRECTION");
  });

  it("cross-checks the rows against the printed counts and totals", () => {
    const wrongCount: PageText[] = [
      scbStatement[0]!,
      buildScbPage([
        { dateTime: "09/01/26 12:00", code: "P3", channel: "POS", debit: "749.50", balance: "5,000.00", description: "Synthetic purchase" }
      ], { frame: null, carryForward: "5,749.50", totals: { debitCount: "7" } })
    ];
    expect(expectFailure(extractStatement(wrongCount), "SUMMARY_MISMATCH")).toMatch(/counts 7 withdrawal rows/u);

    const wrongTotal: PageText[] = [
      scbStatement[0]!,
      buildScbPage([
        { dateTime: "09/01/26 12:00", code: "P3", channel: "POS", debit: "749.50", balance: "5,000.00", description: "Synthetic purchase" }
      ], { frame: null, carryForward: "5,749.50", totals: { debitTotal: "1,200.00" } })
    ];
    const message = expectFailure(extractStatement(wrongTotal), "SUMMARY_MISMATCH");
    expect(message).toMatch(/the gap is [^\d]*d/u);
  });

  it("refuses a brought-forward balance printed below a transaction", () => {
    // Rebasing the chain on a carry-forward that is not the opening would silently change
    // every direction after it.
    const page = [...buildScbPage([
      { dateTime: "02/01/26 09:15", code: "E1", channel: "ENET", debit: "250.50", balance: "4,749.50", description: "Synthetic outbound" }
    ], { carryForward: null })];
    page.push({ str: "ยอดยกมา (Balance Brought Forward)", x: 70, y: 400 });
    page.push({ str: "4,749.50", x: 420, y: 400, width: 40 });
    expectFailure(extractStatement([page]), "MISSING_FRAME_FIELD");
  });

  it("refuses a statement whose frame prints no period", () => {
    expectFailure(extractStatement([buildScbPage([], { frame: { period: null } })]), "MISSING_FRAME_FIELD");
  });

  it("refuses an unreadable account number without echoing it", () => {
    const message = expectFailure(
      extractStatement([buildScbPage([], { frame: { accountNumber: "not-an-account" } })]),
      "INVALID_FRAME_CONTENT"
    );
    expect(message).not.toContain("not-an-account");
    expect(message).toMatch(/shape xxx-xx-xxxxxxx/u);
  });

  it("refuses a row that prints a zero amount", () => {
    const pages: PageText[] = [
      buildScbPage([
        { dateTime: "02/01/26 09:15", code: "E1", channel: "ENET", debit: "0.00", balance: "5,000.00", description: "Synthetic zero" }
      ], { carryForward: "5,000.00" })
    ];
    expect(expectFailure(extractStatement(pages), "INVALID_ROW_CONTENT")).toMatch(/zero amount/u);
  });

  it("resolves a Buddhist four-digit period into Gregorian row dates", () => {
    const pages: PageText[] = [
      buildScbPage([
        { dateTime: "02/01/69 09:15", code: "E1", channel: "ENET", debit: "250.50", balance: "4,749.50", description: "Synthetic outbound" }
      ], { frame: { period: "01/01/2569 - 31/01/2569" }, carryForward: "5,000.00" })
    ];
    const result = extractStatement(pages);
    if (!result.ok) throw new Error(result.message);
    // A four-digit year cannot be ambiguous across the 543-year gap, so this is a
    // determination rather than the inference that produced D-031.
    expect(result.frame.periodStart).toBe("2026-01-01");
    expect(result.rows[0]!.sourceDate).toBe("2026-01-02");
  });

  it("refuses a row dated outside the statement period", () => {
    const pages: PageText[] = [
      buildScbPage([
        { dateTime: "02/06/26 09:15", code: "E1", channel: "ENET", debit: "250.50", balance: "4,749.50", description: "Synthetic outbound" }
      ], { carryForward: "5,000.00" })
    ];
    expect(expectFailure(extractStatement(pages), "INVALID_ROW_CONTENT")).toMatch(/outside the statement period/u);
  });
});

describe("scb-layout-v1, plain print template (D-314)", () => {
  it("reads one-line rows, every field as invented", () => {
    const result = extractStatement(scbPlainStatement);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.message);

    expect(result.frame).toMatchObject({
      bankCode: "SCB",
      contractVersion: "scb-layout-v1",
      openingBalance: "500000",
      closingBalance: "500000",
      crossChecked: true
    });
    expect(result.rows.map((row) => row.sourceDate)).toEqual(["2026-01-02", "2026-01-05", "2026-01-09"]);
    expect(result.rows.map((row) => row.sourceTime)).toEqual(["09:15", "18:42", "12:00"]);
    expect(result.rows.map((row) => row.reference)).toEqual(["E1", "C2", "P3"]);
    expect(result.rows.map((row) => row.transactionLabel)).toEqual(["ENET", "ECOM", "POS"]);
    expect(result.rows.map((row) => row.description)).toEqual([
      "Synthetic plain transfer out", "Synthetic plain transfer in", "Synthetic plain purchase"
    ]);
    expect(result.rows.map((row) => row.components[0]!.kind)).toEqual(["withdrawal", "deposit", "withdrawal"]);
    expect(result.rows.map((row) => row.components[0]!.amount.minor)).toEqual(["-25050", "100000", "-74950"]);
    expect(result.rows.map((row) => row.postBalance.minor)).toEqual(["474950", "574950", "500000"]);
  });

  it("does not merge a next row into the row above at a pitch within the tolerance", () => {
    expect(SCB_PLAIN_ROW_PITCH).toBeLessThanOrEqual(SCB_LAYOUT.detailTolerance);
    const result = extractStatement(scbPlainStatement);
    if (!result.ok) throw new Error(result.message);
    expect(result.rows).toHaveLength(3);
    expect(result.rows[0]!.description).not.toContain("2026");
  });

  it("dispatches each heading set to exactly one descriptor", () => {
    expect(matchLayout(scbPlainStatement)).toBe(SCB_PLAIN_LAYOUT);
    expect(matchLayout(scbStatement)).toBe(SCB_LAYOUT);
    expect(LAYOUTS.filter((layout) => layout === SCB_PLAIN_LAYOUT)).toHaveLength(1);
    expect(LAYOUTS.filter((layout) => layout === SCB_LAYOUT)).toHaveLength(1);
  });

  it("fails closed on a row with no description, as the v1 template does", () => {
    const row = { dateTime: "02/01/26 09:15", code: "E1", channel: "ENET", debit: "250.50", balance: "4,749.50", description: "" };
    const plain = extractStatement([buildScbPage([row], { carryForward: "5,000.00", template: "plain", rowPitch: SCB_PLAIN_ROW_PITCH })]);
    expect(plain.ok).toBe(false);
    // v1 with the description run omitted entirely (marker kept) fails the same way.
    const v1Page = buildScbPage([row], { carryForward: "5,000.00" }).filter((item) => item.y !== 641 && item.str !== "");
    const v1 = extractStatement([v1Page]);
    expect(v1.ok).toBe(false);
    if (plain.ok || v1.ok) throw new Error("unreachable");
    expect(plain.code).toBe(v1.code);
  });
});

describe("kbank-layout-v1", () => {
  it("reads a two-page statement across a three-line heading block", () => {
    const result = extractStatement(kbankStatement);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.message);

    expect(result.frame).toMatchObject({
      bankCode: "KBANK",
      contractVersion: "kbank-layout-v1",
      accountLastFour: "7890",
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
      openingBalance: "80000",
      // Printed in the frame, so unlike SCB it is not derived from the last row.
      closingBalance: "0",
      balancesPrinted: true
    });

    expect(result.rows).toHaveLength(3);
    expect(result.rows.map((row) => row.components[0]!.kind)).toEqual(["deposit", "withdrawal", "withdrawal"]);
    expect(result.rows.map((row) => row.components[0]!.amount.minor)).toEqual(["120000", "-50000", "-150000"]);
  });

  it("reads date and time as two runs, separated by a hyphen", () => {
    const result = extractStatement(kbankStatement);
    if (!result.ok) throw new Error(result.message);
    expect(result.rows[0]!.sourceDate).toBe("2026-01-02");
    expect(result.rows[0]!.sourceTime).toBe("09:15");
    expect(result.rows[0]!.provenance.parserFields).toMatchObject({ printedDateTime: "02-01-26 09:15" });
  });

  // The second column is headed "time / effective date" (D-323): a row prints one or the other.
  const effectiveDateStatement = (date: string, time: string | null, description = "Synthetic interest"): PageText[] => [
    buildKbankPage([
      { date: "05-01-26", time: "18:42", description: "Cash Withdrawal", withdrawal: "500.00", balance: "300.00", channel: "ATM Synthetic" },
      { date, time, description, deposit: "1.00", balance: "301.00" }
    ], { frame: { endingBalance: "301.00" }, carryForward: "800.00" })
  ];

  it.each([
    ["one run", "31-01-26 30-01-26", null],
    ["two runs", "31-01-26", "30-01-26"]
  ])("reads an effective date printed in place of the time, as %s", (_, date, time) => {
    const result = extractStatement(effectiveDateStatement(date, time));
    if (!result.ok) throw new Error(result.message);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[1]).toMatchObject({
      sourceDate: "2026-01-31",
      sourceTime: null,
      effectiveDate: "2026-01-30",
      transactionLabel: "Synthetic interest",
      components: [{ kind: "deposit", amount: { minor: "100", currency: "THB" } }]
    });
    expect(result.rows[1]!.provenance.parserFields).toMatchObject({ printedDateTime: "31-01-26 30-01-26" });
    // A row that prints a time took effect on its own date.
    expect(result.rows[0]).toMatchObject({ sourceDate: "2026-01-05", sourceTime: "18:42", effectiveDate: "2026-01-05" });
  });

  it("reads an effective date in the year before the row's own", () => {
    const result = extractStatement(effectiveDateStatement("06-01-26 31-12-25", null));
    if (!result.ok) throw new Error(result.message);
    expect(result.rows[1]).toMatchObject({ sourceDate: "2026-01-06", effectiveDate: "2025-12-31" });
  });

  it("refuses an effective date that is not a real calendar date", () => {
    expect(expectFailure(extractStatement(effectiveDateStatement("31-01-26 31-02-26", null)), "INVALID_ROW_CONTENT"))
      .toMatch(/effective date is not a real calendar date/u);
  });

  it.each([
    ["neither a time nor an effective date", "31-01-26", null],
    ["both an effective date and a time", "31-01-26 30-01-26", "18:42"]
  ])("refuses a row printing %s", (_, date, time) => {
    const result = extractStatement(effectiveDateStatement(date, time));
    expect(expectFailure(result, "INVALID_ROW_CONTENT")).toMatch(/row grammar/u);
  });

  it("maps the descriptions, channel and details columns to distinct row fields", () => {
    const result = extractStatement(kbankStatement);
    if (!result.ok) throw new Error(result.message);
    expect(result.rows[0]).toMatchObject({
      transactionLabel: "Transfer Deposit",
      description: "Synthetic inbound",
      reference: null,
      branch: "K PLUS"
    });
    expect(result.rows[2]!.description).toBe("Synthetic payment Synthetic wrapped detail");
  });

  it("does not read the Beginning Balance line as a transaction", () => {
    const result = extractStatement(kbankStatement);
    if (!result.ok) throw new Error(result.message);
    // It leads with a date exactly as a transaction does; only its label distinguishes it,
    // and it is printed at the top of every page.
    expect(result.rows.every((row) => row.transactionLabel !== "Beginning Balance")).toBe(true);
    expect(result.rows).toHaveLength(3);
  });

  it("reads the summary block from the top of page one", () => {
    const result = extractStatement(kbankStatement);
    // Its counts are embedded in the label runs and its amounts sit in a column of their
    // own — a cross-check written for either of the other two layouts reads nothing here.
    expect(result.ok).toBe(true);

    // Two withdrawals and one deposit, so both embedded counts agree and only the
    // printed withdrawal total is wrong.
    const pages: PageText[] = [
      buildKbankPage([
        { date: "02-01-26", time: "09:15", description: "Transfer Deposit", deposit: "1,200.00", balance: "2,000.00" },
        { date: "05-01-26", time: "18:42", description: "Cash Withdrawal", withdrawal: "500.00", balance: "1,500.00" },
        { date: "09-01-26", time: "12:00", description: "Payment", withdrawal: "1,500.00", balance: "0.00" }
      ], { carryForward: "800.00", totals: { withdrawal: "9,999.00" } })
    ];
    expect(expectFailure(extractStatement(pages), "SUMMARY_MISMATCH")).toMatch(/withdrawal total/u);
  });

  it("refuses a figure printed in the wrong money sub-column", () => {
    const pages: PageText[] = [
      buildKbankPage([
        { date: "02-01-26", time: "09:15", description: "Transfer Deposit", deposit: "1,200.00", balance: "2,000.00" },
        { date: "05-01-26", time: "18:42", description: "Cash Withdrawal", withdrawal: "500.00", balance: "1,500.00", misfiled: true }
      ], { carryForward: "800.00", totals: null })
    ];
    expectFailure(extractStatement(pages), "AMBIGUOUS_ROW_GEOMETRY");
  });

  it("refuses a statement whose heading block does not state the currency", () => {
    // KBANK prints `(THB)` on the lower heading line, which is separable from the anchors.
    // SCB cannot reproduce this case: its marker is inside the required `Balance/Baht`
    // anchor, so a statement that reads at all has stated its currency.
    const pages: PageText[] = [
      buildKbankPage([
        { date: "02-01-26", time: "09:15", description: "Transfer Deposit", deposit: "1,200.00", balance: "2,000.00" }
      ], { carryForward: "800.00", currencyMarker: null, totals: null })
    ];
    expectFailure(extractStatement(pages), "UNSUPPORTED_CURRENCY");
  });
});

describe("refusals reachable only through the public entry point (Open item 8, B1)", () => {
  const scbRow = { dateTime: "02/01/26 09:15", code: "E1", channel: "ENET", debit: "250.50", balance: "4,749.50", description: "Synthetic outbound" };

  it("refuses a KBANK closing balance that disagrees with the last row's balance", () => {
    // The three rows chain 800.00 -> 2,000.00 -> 1,500.00 -> 0.00 and agree with the default
    // totals, so the printed closing balance is the only thing wrong.
    const pages: PageText[] = [
      buildKbankPage([
        { date: "02-01-26", time: "09:15", description: "Transfer Deposit", deposit: "1,200.00", balance: "2,000.00" },
        { date: "05-01-26", time: "18:42", description: "Cash Withdrawal", withdrawal: "500.00", balance: "1,500.00" },
        { date: "09-01-26", time: "12:00", description: "Payment", withdrawal: "1,500.00", balance: "0.00" }
      ], { frame: { endingBalance: "1.00" }, carryForward: "800.00", totals: {} })
    ];
    expect(expectFailure(extractStatement(pages), "CLOSING_BALANCE_MISMATCH"))
      .toBe("The final row balance does not match the printed closing balance.");
  });

  it("refuses an amount printed with a sign rather than reading its direction from it", () => {
    const pages: PageText[] = [buildScbPage([{ ...scbRow, debit: "-250.50" }], { carryForward: "5,000.00" })];
    expect(expectFailure(extractStatement(pages), "INVALID_ROW_CONTENT")).toMatch(/printed with a sign/u);
  });

  it("refuses a wrapped line that carries a figure instead of folding it into the row above", () => {
    // On the continuation line (650 - 9), beside its `DESC :` marker.
    const page: PageText = [
      ...buildScbPage([scbRow], { carryForward: "5,000.00" }),
      { str: "12.00", x: 480, y: 641, width: 20 }
    ];
    expect(expectFailure(extractStatement([page]), "AMBIGUOUS_ROW_GEOMETRY"))
      .toMatch(/a wrapped line carries a figure, so it is not a continuation/u);
  });

  it("refuses a period that starts after it ends", () => {
    const pages: PageText[] = [buildScbPage([], { frame: { period: "31/01/2026 - 01/01/2026" }, carryForward: "5,000.00" })];
    expect(expectFailure(extractStatement(pages), "INVALID_FRAME_CONTENT")).toBe("The statement period starts after it ends.");
  });

  it("refuses a frame that prints two period ranges", () => {
    const page: PageText = [
      ...buildScbPage([scbRow], { carryForward: "5,000.00" }),
      { str: "วันที่", x: 420, y: 760 },
      { str: "01/02/2026 - 28/02/2026", x: 500, y: 760 }
    ];
    expect(expectFailure(extractStatement([page]), "INVALID_FRAME_CONTENT")).toMatch(/2 period-shaped date ranges/u);
  });

  it("refuses a row date that is not a real calendar date", () => {
    const pages: PageText[] = [buildScbPage([{ ...scbRow, dateTime: "31/02/26 09:15" }], { carryForward: "5,000.00" })];
    expect(expectFailure(extractStatement(pages), "INVALID_ROW_CONTENT")).toMatch(/not a real calendar date/u);
  });

  it("reads both a Buddhist and a Gregorian four-digit period year", () => {
    const buddhist = extractStatement([
      buildScbPage([{ ...scbRow, dateTime: "02/01/69 09:15" }], { frame: { period: "01/01/2569 - 31/01/2569" }, carryForward: "5,000.00" })
    ]);
    const gregorian = extractStatement([
      buildScbPage([scbRow], { frame: { period: "01/01/2026 - 31/01/2026" }, carryForward: "5,000.00" })
    ]);
    if (!buddhist.ok) throw new Error(buddhist.message);
    if (!gregorian.ok) throw new Error(gregorian.message);
    expect(buddhist.frame.periodEnd).toBe("2026-01-31");
    expect(gregorian.frame.periodEnd).toBe("2026-01-31");
    expect(buddhist.rows[0]!.provenance.parserFields).toMatchObject({ era: "buddhist" });
    expect(gregorian.rows[0]!.provenance.parserFields).toMatchObject({ era: "gregorian" });
  });
});

describe("empty statements (no transactions, zero totals)", () => {
  const zeroTotals = { debitTotal: "0.00", creditTotal: "0.00", debitCount: "0", creditCount: "0" };

  it("reads a heading, a frame and zero totals with no rows as an empty statement", () => {
    const result = readStatement([buildScbPage([], { footer: false, totals: zeroTotals })]);
    expect(result.ok).toBe(false);
    if (result.ok || result.code !== "EMPTY_STATEMENT") throw new Error(`expected EMPTY_STATEMENT, got ${result.ok ? "ok" : result.code}`);
    expect(result.message).toBe("This statement has no transactions; nothing to import.");
    expect(result.empty).toEqual({
      bankCode: "SCB", contractVersion: "scb-layout-v1", accountLastFour: "7890",
      periodStart: "2026-01-01", periodEnd: "2026-01-31"
    });
  });

  it("refuses an empty grid whose totals are missing", () => {
    expectFailure(extractStatement([buildScbPage([], { footer: false, totals: null })]), "INVALID_ROW_CONTENT");
  });

  it("refuses an empty grid whose totals are only partly printed", () => {
    expectFailure(
      extractStatement([buildScbPage([], { footer: false, totals: { ...zeroTotals, creditTotal: null } })]),
      "INVALID_ROW_CONTENT"
    );
  });

  it("refuses an empty grid whose printed total is not zero", () => {
    expectFailure(
      extractStatement([buildScbPage([], { footer: false, totals: { ...zeroTotals, debitTotal: "5.00" } })]),
      "INVALID_ROW_CONTENT"
    );
    expectFailure(
      extractStatement([buildScbPage([], { footer: false, totals: { ...zeroTotals, creditCount: "1" } })]),
      "INVALID_ROW_CONTENT"
    );
  });

  it("refuses an empty grid that carries a stray figure, even with zero totals", () => {
    const page: PageText = [...buildScbPage([], { footer: false, totals: zeroTotals }), { str: "12.00", x: 220, y: 600, width: 20 }];
    expectFailure(extractStatement([page]), "INVALID_ROW_CONTENT");
  });

  it("refuses an empty grid with a brought-forward line, even with zero totals", () => {
    expectFailure(
      extractStatement([buildScbPage([], { footer: false, carryForward: "5,000.00", totals: zeroTotals })]),
      "INVALID_ROW_CONTENT"
    );
  });

  it("is strict about digits: any grid line printing one, even page furniture, is not an empty grid", () => {
    expectFailure(extractStatement([buildScbPage([], { footer: true, totals: zeroTotals })]), "INVALID_ROW_CONTENT");
  });
});

describe("kbank-layout-v1, Thai-language print", () => {
  const rows = {
    first: [
      { date: "02-01-26", time: "09:15", description: "Transfer Deposit", deposit: "1,200.00", balance: "2,000.00", channel: "K PLUS", details: "Synthetic inbound" },
      { date: "05-01-26", time: "18:42", description: "Cash Withdrawal", withdrawal: "500.00", balance: "1,500.00", channel: "ATM Synthetic", details: "Synthetic cash" }
    ],
    second: [
      { date: "09-01-26", time: "12:00", description: "Payment", withdrawal: "1,500.00", balance: "0.00", channel: "K PLUS", details: "Synthetic payment", detail: "Synthetic wrapped detail" }
    ]
  };
  const thaiStatement: PageText[] = [
    buildKbankPage(rows.first, { frame: { endingBalance: "0.00" }, carryForward: "800.00", totals: {}, language: "th" }),
    buildKbankPage(rows.second, { frame: null, carryForward: "1,500.00", language: "th" })
  ];

  it("reads to the same frame and rows as the English print", () => {
    const english = extractStatement(kbankStatement);
    const thai = readStatement(thaiStatement);
    if (!english.ok) throw new Error(english.message);
    if (!thai.ok) throw new Error(thai.message);
    expect(thai.frame).toEqual(english.frame);
    expect(thai.frame.crossChecked).toBe(true);
    expect(thai.rows).toEqual(english.rows);
  });

  it("matches Thai wordings whose combining marks pdf.js dropped or reordered", () => {
    const english = extractStatement(kbankStatement);
    if (!english.ok) throw new Error(english.message);
    const dropped = thaiStatement.map((page) => page.map((item) => ({ ...item, str: item.str.replace(/[่-๋]/gu, "") })));
    const reordered = thaiStatement.map((page) => page.map((item) => ({ ...item, str: item.str.replace(/(ี)(่)/gu, "$2$1") })));
    for (const pages of [dropped, reordered]) {
      const result = readStatement(pages);
      if (!result.ok) throw new Error(result.message);
      expect(result.frame).toEqual(english.frame);
      expect(result.rows).toEqual(english.rows);
    }
  });

  it("cross-checks against the Thai summary labels", () => {
    const pages: PageText[] = [
      buildKbankPage([
        { date: "02-01-26", time: "09:15", description: "Transfer Deposit", deposit: "1,200.00", balance: "2,000.00" },
        { date: "05-01-26", time: "18:42", description: "Cash Withdrawal", withdrawal: "500.00", balance: "1,500.00" },
        { date: "09-01-26", time: "12:00", description: "Payment", withdrawal: "1,500.00", balance: "0.00" }
      ], { carryForward: "800.00", totals: { withdrawal: "9,999.00" }, language: "th" })
    ];
    expect(expectFailure(extractStatement(pages), "SUMMARY_MISMATCH")).toMatch(/withdrawal total/u);
  });

  it("does not read the Thai brought-forward line as a transaction", () => {
    const result = extractStatement(thaiStatement);
    if (!result.ok) throw new Error(result.message);
    expect(result.frame.openingBalance).toBe("80000");
    expect(result.rows).toHaveLength(3);
  });
});

describe("layout dispatch", () => {
  it("routes each fixture to the reader that matches its headings", () => {
    const scb = readStatement(scbStatement);
    const kbank = readStatement(kbankStatement);
    const krungthai = readStatement(krungthaiStatement);
    for (const result of [scb, kbank, krungthai]) {
      expect(result.ok, result.ok ? "" : result.message).toBe(true);
    }
    if (!scb.ok || !kbank.ok || !krungthai.ok) throw new Error("unreachable");
    expect([scb.frame.bankCode, kbank.frame.bankCode, krungthai.frame.bankCode]).toEqual(["SCB", "KBANK", "KTB"]);
  });

  it("keeps a KBANK statement whose rows name another bank on the KBANK reader", () => {
    // Both real KBANK statements print `Internet/Mobile SCB` as an ordinary channel, so a
    // bank-name signature would route every one of them to the SCB reader. A bank's name
    // appearing on another bank's statement is what a transfer is (D-039).
    const pages: PageText[] = [
      buildKbankPage([
        { date: "02-01-26", time: "09:15", description: "Transfer Deposit", deposit: "1,200.00", balance: "2,000.00", channel: "Internet/Mobile SCB" }
      ], { carryForward: "800.00", totals: { withdrawal: null, deposit: "1,200.00" } })
    ];
    const result = readStatement(pages);
    if (!result.ok) throw new Error(result.message);
    expect(result.frame.bankCode).toBe("KBANK");
    expect(result.rows[0]!.branch).toBe("Internet/Mobile SCB");
  });

  it("keeps an SCB statement whose rows name Krungthai on the SCB reader", () => {
    const pages: PageText[] = [
      buildScbPage([
        { dateTime: "02/01/26 09:15", code: "E1", channel: "ENET", debit: "250.50", balance: "4,749.50", description: "Transfer to Krungthai account" }
      ], { carryForward: "5,000.00", totals: { debitCount: "1", debitTotal: "250.50", creditCount: "0", creditTotal: "0.00" } })
    ];
    const result = readStatement(pages);
    if (!result.ok) throw new Error(result.message);
    expect(result.frame.bankCode).toBe("SCB");
  });

  it("refuses a document carrying no supported layout's headings", () => {
    const page: PageText = [
      { str: "ANZ", x: 40, y: 700 },
      { str: "EXIM", x: 140, y: 700 },
      { str: "MIZUHO", x: 240, y: 700 }
    ];
    const result = readStatement([page]);
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.code).toBe("UNSUPPORTED_LAYOUT");
    // A bank-abbreviation glossary sat in the KBANK folder and briefly looked like proof
    // that the layout was unreadable. It has no heading line, so it is refused rather than
    // attempted (docs/KBANK_CONTRACT.md).
    expect(result.message).not.toMatch(/Krungthai/u);
  });
});

describe("the import contract carries the layout that produced it", () => {
  const target = { accountId: "11111111-2222-4333-8444-555555555556", bankCode: "SCB", lastFour: "7890", currency: "THB" };

  it("assembles an SCB statement under its own contract version", () => {
    const read = extractStatement(scbStatement);
    if (!read.ok) throw new Error(read.message);
    const assembled = assembleImportPayload(read.frame, read.rows, target);
    expect(assembled.ok, assembled.ok ? "" : assembled.message).toBe(true);
    if (!assembled.ok) throw new Error("unreachable");
    expect(assembled.payload.contractVersion).toBe("scb-layout-v1");
    expect(assembled.payload.bankCode).toBe("SCB");
  });

  it("rejects a payload pairing one bank with another layout's contract version", () => {
    const read = extractStatement(scbStatement);
    if (!read.ok) throw new Error(read.message);
    const assembled = assembleImportPayload(read.frame, read.rows, target);
    if (!assembled.ok) throw new Error("unreachable");
    // The bank code is hashed into every row fingerprint, so an unpinned pair would let a
    // payload change what its fingerprints mean while still validating.
    const tampered = { ...assembled.payload, bankCode: "KTB" as const };
    const parsed = importPayloadSchema.safeParse(tampered);
    expect(parsed.success).toBe(false);
    if (parsed.success) throw new Error("unreachable");
    expect(JSON.stringify(parsed.error.issues)).toMatch(/does not read this bank's layout/u);
  });
});
