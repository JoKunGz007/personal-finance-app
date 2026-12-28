import { describe, expect, it } from "vitest";
import {
  DEFAULT_COVERAGE_WARN_DAYS, coverageAge, coverageAgeDays, coverageTone, describeStatementGap, formatDayMonth, formatDayRange, formatInstantDay, formatInstantDayTime, formatWallTime, relativeAge, requestNowReach
} from "@/lib/coverage";

describe("coverageAge (calendar dates, invented values)", () => {
  it("counts today, one day and N days", () => {
    expect(coverageAge("2026-03-14", "2026-03-14")).toBe("today");
    expect(coverageAge("2026-03-13", "2026-03-14")).toBe("1 day");
    expect(coverageAge("2026-03-06", "2026-03-14")).toBe("8 days");
    expect(coverageAge("2026-03-15", "2026-03-14")).toBe("today");
  });
  it("crosses month, year and leap boundaries", () => {
    expect(coverageAge("2026-02-28", "2026-03-01")).toBe("1 day");
    expect(coverageAge("2024-02-28", "2024-03-01")).toBe("2 days");
    expect(coverageAge("2025-12-31", "2026-01-01")).toBe("1 day");
    expect(coverageAge("2025-12-25", "2026-01-02")).toBe("8 days");
  });
});

describe("statement gaps", () => {
  it("prints a range with one year, two years when they differ, and one day once", () => {
    expect(formatDayRange("2026-10-28", "2026-11-03")).toBe("28 Oct – 3 Nov 2026");
    expect(formatDayRange("2025-12-28", "2026-01-03")).toBe("28 Dec 2025 – 3 Jan 2026");
    expect(formatDayRange("2026-11-03", "2026-11-03")).toBe("3 Nov 2026");
  });
  it("asks for a statement only when rows are known to be missing", () => {
    expect(describeStatementGap({ kind: "missing", fromDate: "2026-10-28", toDate: "2026-11-03" })).toBe("Rows missing: request a statement for 28 Oct – 3 Nov 2026");
    expect(describeStatementGap({ kind: "unchanged", fromDate: "2026-10-28", toDate: "2026-11-03" })).toBe("No statement for 28 Oct – 3 Nov 2026, balance unchanged");
  });
});

describe("coverageTone", () => {
  it("is done at the warning days and check one day beyond (7 and 35)", () => {
    expect(coverageTone(coverageAgeDays("2026-03-07", "2026-03-14"), 7)).toBe("done");
    expect(coverageTone(coverageAgeDays("2026-03-06", "2026-03-14"), 7)).toBe("check");
    expect(coverageTone(35, 35)).toBe("done");
    expect(coverageTone(36, 35)).toBe("check");
    expect(coverageTone(0, 1)).toBe("done");
  });
  it("defaults to 35 days", () => {
    expect(DEFAULT_COVERAGE_WARN_DAYS).toBe(35);
  });
});

describe("statement-local formatting reads the string, not Date", () => {
  it("formats the day and the time", () => {
    expect(formatDayMonth("2026-03-13")).toBe("13 Mar");
    expect(formatDayMonth("2026-03-06")).toBe("6 Mar");
    expect(formatWallTime("21:40:00")).toBe("21:40");
  });
});

describe("instants are read in Bangkok", () => {
  it("moves a late-UTC instant to the next Bangkok day", () => {
    expect(formatInstantDayTime("2026-03-13T18:30:00Z")).toBe("14 Mar 01:30");
    expect(formatInstantDay("2026-03-13T18:30:00Z")).toBe("14 Mar");
  });
  it("words the age", () => {
    const now = new Date("2026-03-14T09:30:00Z");
    expect(relativeAge("2026-03-14T09:29:30Z", now)).toBe("just now");
    expect(relativeAge("2026-03-14T09:29:00Z", now)).toBe("1 minute ago");
    expect(relativeAge("2026-03-14T09:00:00Z", now)).toBe("30 minutes ago");
    expect(relativeAge("2026-03-14T06:30:00Z", now)).toBe("3 hours ago");
    expect(relativeAge("2026-03-12T09:30:00Z", now)).toBe("2 days ago");
  });
});

describe("requestNowReach", () => {
  it("ends KBANK and SCB the day before, across a month and a year boundary", () => {
    expect(requestNowReach("KBANK", "2026-03-01")).toBe("Requested now: up to end of 28 Feb");
    expect(requestNowReach("SCB", "2027-01-01")).toBe("Requested now: up to 31 Dec ~23:00");
  });
  it("runs KTB to the request and says nothing without a bank", () => {
    expect(requestNowReach("KTB", "2026-03-14")).toBe("Requested now: up to now");
    expect(requestNowReach(null, "2026-03-14")).toBeNull();
  });
});
