import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CoverageTable, type CoverageRowView, SourceLine, SyncTable, describeLastSync, sourceStatus } from "@/app/inbox-bench";
import { EMPTY_STATEMENT_TOTAL } from "@/lib/browser/mail-sync";
import { REVIEW_LINK_LABEL } from "@/lib/inbox-drain";

describe("the Bank statements line (D-260)", () => {
  const total = {
    ...EMPTY_STATEMENT_TOTAL,
    captured: 1,
    notes: ["s4.pdf: 12 new rows imported, 30 already in the ledger."],
    held: [
      { uid: 5, part: "2", name: "s5.pdf", reason: "This statement needs a look before it is saved.", code: "warnings", reviewHref: "/import?mailbox=5%3A2" },
      { uid: 6, part: "2", name: "s6.pdf", reason: "None of the stored statement passwords opens this PDF.", code: "locked", reviewHref: null }
    ]
  };
  const html = renderToStaticMarkup(createElement(SourceLine, { line: { state: "statements", total } }));

  it("shows the review control as a button with the review address", () => {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const links = [...doc.querySelectorAll("a")].filter((a) => a.textContent === REVIEW_LINK_LABEL);
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute("href")).toBe("/import?mailbox=5%3A2");
    expect(links[0]!.classList.contains("secondary-button")).toBe(true);
    expect(links[0]!.parentElement!.classList.contains("slip-actions")).toBe(true);
  });

  it("shows each overlap sentence and each held reason", () => {
    expect(html).toContain("s4.pdf: 12 new rows imported, 30 already in the ledger.");
    expect(html).toContain("s5.pdf: This statement needs a look before it is saved.");
    expect(html).toContain("s6.pdf: None of the stored statement passwords opens this PDF.");
  });
});

describe("sourceStatus (PLAN Open item 10)", () => {
  const held = { uid: 5, part: "2", name: "s5.pdf", reason: "Needs a look.", code: "warnings", reviewHref: "/import?mailbox=5%3A2" } as const;
  const statements = (overrides: Partial<typeof EMPTY_STATEMENT_TOTAL>) =>
    sourceStatus({ state: "statements", total: { ...EMPTY_STATEMENT_TOTAL, ...overrides } });

  it("names waiting, running and a clean finish", () => {
    expect(sourceStatus({ state: "waiting" })).toBe("waiting");
    expect(sourceStatus({ state: "running", note: "Reading the mailbox…" })).toBe("running");
    expect(sourceStatus({ state: "done", note: "2 new orders.", error: null })).toBe("done");
    expect(sourceStatus({ state: "done", note: "", error: null })).toBe("done");
  });

  it("calls a finish with an error, a failed source and a statements error Failed", () => {
    expect(sourceStatus({ state: "done", note: "1 new order.", error: "The server answered 504." })).toBe("failed");
    expect(sourceStatus({ state: "failed", error: "Could not be reached." })).toBe("failed");
    expect(statements({ error: "Stopped." })).toBe("failed");
    expect(statements({ error: "Stopped.", held: [held], remaining: 2 })).toBe("failed");
  });

  it("asks for a check when a statement is held or left for the device", () => {
    expect(statements({ captured: 1 })).toBe("done");
    expect(statements({})).toBe("done");
    expect(statements({ held: [held] })).toBe("check");
    expect(statements({ remaining: 1 })).toBe("check");
    expect(statements({ more: true })).toBe("check");
  });
});

describe("SyncTable (PLAN Open item 10)", () => {
  const html = renderToStaticMarkup(createElement(SyncTable, { lines: [
    { state: "done", note: "No new mail.", error: null },
    { state: "failed", error: "Could not be reached." },
    { state: "statements", total: { ...EMPTY_STATEMENT_TOTAL, remaining: 1 } }
  ] }));
  const doc = new DOMParser().parseFromString(html, "text/html");
  const rows = [...doc.querySelectorAll("li.sync-row")];

  it("hides the header row from assistive technology", () => {
    expect(doc.querySelector("li.sync-head")!.getAttribute("aria-hidden")).toBe("true");
  });

  it("gives each source its status class, hidden mark and status word", () => {
    expect(rows.map((row) => row.className)).toEqual(["sync-row sync-done", "sync-row sync-failed", "sync-row sync-check"]);
    expect(rows.map((row) => row.querySelector(".sync-mark")!.textContent)).toEqual(["✓", "✕", "!"]);
    expect(rows.every((row) => row.querySelector(".sync-mark")!.getAttribute("aria-hidden") === "true")).toBe(true);
    expect(rows.map((row) => row.querySelector(".sync-status")!.textContent)).toEqual(["Done", "Failed", "Check"]);
    expect(rows[1]!.querySelector('.sync-details [role="alert"]')!.textContent).toBe("Could not be reached.");
  });
});

describe("the Coverage table", () => {
  const rows: CoverageRowView[] = [
    { accountId: "a", name: "Everyday account", bankCode: null, newestDate: "2026-03-13", newestTime: "21:40:00", lastStatementMailAt: "2026-03-11T05:00:00Z", warnAfterDays: 7, gaps: [] },
    { accountId: "b", name: "Savings account", bankCode: null, newestDate: "2026-03-06", newestTime: null, lastStatementMailAt: null, warnAfterDays: 7, gaps: [] },
    { accountId: "c", name: "Credit card", bankCode: null, newestDate: null, newestTime: null, lastStatementMailAt: null, warnAfterDays: 1, gaps: [] },
    { accountId: "d", name: "Old card", bankCode: null, newestDate: "2026-03-06", newestTime: null, lastStatementMailAt: null, warnAfterDays: 35, gaps: [] },
    { accountId: "e", name: "Bank K", bankCode: "KBANK", newestDate: "2026-03-10", newestTime: null, lastStatementMailAt: null, warnAfterDays: 35, gaps: [] },
    { accountId: "f", name: "Bank S", bankCode: "SCB", newestDate: "2026-03-10", newestTime: null, lastStatementMailAt: null, warnAfterDays: 35, gaps: [] },
    { accountId: "g", name: "Bank T", bankCode: "KTB", newestDate: "2026-03-10", newestTime: null, lastStatementMailAt: null, warnAfterDays: 35, gaps: [] },
    { accountId: "h", name: "Gappy", bankCode: null, newestDate: "2026-03-13", newestTime: null, lastStatementMailAt: null, warnAfterDays: 35, gaps: [
      { kind: "unchanged", fromDate: "2025-12-28", toDate: "2026-01-03" }, { kind: "missing", fromDate: "2026-02-01", toDate: "2026-02-04" }
    ] },
    { accountId: "i", name: "Quiet", bankCode: null, newestDate: "2026-03-13", newestTime: null, lastStatementMailAt: null, warnAfterDays: 35, gaps: [
      { kind: "unchanged", fromDate: "2026-02-01", toDate: "2026-02-04" }
    ] },
    { accountId: "j", name: "Rowless", bankCode: null, newestDate: null, newestTime: null, lastStatementMailAt: null, warnAfterDays: 35, gaps: [
      { kind: "missing", fromDate: "2026-02-01", toDate: "2026-02-04" }
    ] }
  ];
  const doc = new DOMParser().parseFromString(renderToStaticMarkup(createElement(CoverageTable, { rows, today: "2026-03-14" })), "text/html");
  const items = [...doc.querySelectorAll("li.sync-row")];

  it("prints newest row with time and age, and the statement mail day", () => {
    expect(items[0]!.className).toBe("sync-row sync-done");
    expect(items[0]!.querySelector(".sync-status")!.textContent).toBe("13 Mar 21:40 · 1 day");
    expect(items[0]!.querySelector(".sync-details")!.textContent).toBe("Last mail 11 MarWarns after 7 days");
    expect(items[0]!.querySelector(".sync-mark")!.textContent).toBe("✓");
  });
  it("flags an old account without a time and shows a dash for no mail", () => {
    expect(items[1]!.className).toBe("sync-row sync-check");
    expect(items[1]!.querySelector(".sync-status")!.textContent).toBe("6 Mar · 8 days");
    expect(items[1]!.querySelector(".sync-details")!.textContent).toBe("Last mail —Warns after 7 days");
    expect(items[1]!.querySelector(".sync-mark")!.textContent).toBe("!");
  });
  it("flags only when the age passes the account's own warning days", () => {
    expect(items[3]!.className).toBe("sync-row sync-done");
    expect(items[3]!.querySelector(".sync-mark")!.textContent).toBe("✓");
    expect(items[3]!.querySelector(".sync-status")!.textContent).toBe("6 Mar · 8 days");
    expect(items[3]!.querySelector(".sync-details")!.textContent).toBe("Last mail —Warns after 35 days");
  });
  it("says 1 day in the singular", () => {
    expect(items[2]!.querySelector(".sync-details")!.textContent).toBe("Last mail —Warns after 1 day");
  });
  it("marks an account with no rows as waiting", () => {
    expect(items[2]!.className).toBe("sync-row sync-waiting");
    expect(items[2]!.querySelector(".sync-status")!.textContent).toBe("No rows yet");
    expect(items[2]!.querySelector(".sync-mark")!.textContent).toBe("·");
  });
  it("says how far a statement requested now would reach, per bank", () => {
    const reach = (index: number) => items[index]!.querySelector(".coverage-reach")?.textContent;
    expect(reach(0)).toBeUndefined();
    expect(reach(4)).toBe("Requested now: up to end of 13 Mar");
    expect(reach(5)).toBe("Requested now: up to 13 Mar ~23:00");
    expect(reach(6)).toBe("Requested now: up to now");
  });
  it("flags a fresh account with missing rows and lists every gap", () => {
    expect(items[7]!.className).toBe("sync-row sync-check");
    expect(items[7]!.querySelector(".sync-mark")!.textContent).toBe("!");
    expect(items[7]!.querySelector(".coverage-gap-missing")!.textContent).toBe("Rows missing: request a statement for 1 Feb – 4 Feb 2026");
    expect(items[7]!.querySelector(".coverage-gap-unchanged")!.textContent).toBe("No statement for 28 Dec 2025 – 3 Jan 2026, balance unchanged");
  });
  it("flags missing rows even when no statement of the account has a row", () => {
    expect(items[9]!.className).toBe("sync-row sync-check");
    expect(items[9]!.querySelector(".sync-status")!.textContent).toBe("No rows yet");
  });
  it("notes an unchanged balance without flagging the account", () => {
    expect(items[8]!.className).toBe("sync-row sync-done");
    expect(items[8]!.querySelector(".coverage-gap-unchanged")!.textContent).toBe("No statement for 1 Feb – 4 Feb 2026, balance unchanged");
    expect(items[8]!.querySelector(".coverage-gap-missing")).toBeNull();
    expect(items[0]!.querySelector("[class^=coverage-gap]")).toBeNull();
  });
  it("words the last Sync line", () => {
    const now = new Date("2026-03-14T09:30:00Z");
    expect(describeLastSync(null, now)).toBe("No mail Sync recorded yet");
    expect(describeLastSync({ finishedAt: "2026-03-14T02:30:00Z", complete: true }, now)).toBe("Last mail Sync 14 Mar 09:30 · 7 hours ago");
    expect(describeLastSync({ finishedAt: "2026-03-14T02:30:00Z", complete: false }, now)).toContain(" · some sources failed");
  });
});
