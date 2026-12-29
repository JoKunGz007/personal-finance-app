import { describe, expect, it } from "vitest";
import { RECEIPT_MATCH_WINDOW_MINUTES } from "@/lib/receipt-match";
import { newestFunctionBody } from "./helpers/migration-source";

// D-327: `fill_receipt_time` picks a receipt's time by the automatic rule's window, written in SQL,
// and `lib/receipt-match.ts` decides the match with its own constant. If the two differ, a time is
// filled that the matcher then refuses, or a good one is not filled. Same kind of guard as D-299.

describe("receipt time window: SQL agrees with lib/receipt-match.ts", () => {
  it.each(["a", "b"])("fill_receipt_time bounds candidate %s at exactly the match window", (candidate) => {
    const { body } = newestFunctionBody("fill_receipt_time");
    const bound = new RegExp(`v_fits_${candidate} := v_lag_${candidate} between 0 and (\\d+);`, "u").exec(body);
    if (!bound) throw new Error(`fill_receipt_time no longer has the candidate ${candidate} bound this test reads.`);
    expect(Number(bound[1])).toBe(RECEIPT_MATCH_WINDOW_MINUTES);
  });
});
