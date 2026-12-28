import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ answer: vi.fn(), configured: true }));

vi.mock("@/lib/server/supabase", () => ({
  noStoreHeaders: { "Cache-Control": "no-store", "Content-Type": "application/json" },
  anonServerClient: () => state.configured
    ? { from: () => ({ select: () => ({ limit: () => ({ abortSignal: state.answer }) }) }) }
    : null
}));

const get = async () => {
  const { GET } = await import("@/app/api/v1/keep-alive/route");
  const response = await GET();
  return { status: response.status, body: await response.json(), cache: response.headers.get("cache-control") };
};

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  state.configured = true;
  state.answer.mockReset();
  logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { logged.mockRestore(); });

describe("GET /api/v1/keep-alive", () => {
  it("counts PostgreSQL's own refusal as an answer", async () => {
    state.answer.mockResolvedValue({ data: null, error: { code: "42501", message: "permission denied" } });
    expect(await get()).toEqual({ status: 200, body: { ok: true }, cache: "no-store" });
    expect(state.answer).toHaveBeenCalledTimes(1);
  });

  it("never returns what a read gave", async () => {
    state.answer.mockResolvedValue({ data: [{ owner_id: "invented" }], error: null });
    expect((await get()).body).toEqual({ ok: true });
  });

  it("answers 503 and logs when the project is unreachable or another error comes back", async () => {
    state.answer.mockResolvedValueOnce({ data: null, error: { code: "", message: "TypeError: fetch failed" } });
    expect(await get()).toMatchObject({ status: 503, body: { ok: false } });
    state.answer.mockRejectedValueOnce(new Error("timed out"));
    expect(await get()).toMatchObject({ status: 503, body: { ok: false } });
    expect(logged).toHaveBeenCalledTimes(2);
  });

  it("answers 503 when Supabase is not configured", async () => {
    state.configured = false;
    expect((await get()).status).toBe(503);
  });

  it("is what every cron calls, each at most once a day (the Hobby limit)", () => {
    const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
    expect(crons).toHaveLength(3);
    expect(new Set(crons.map((cron) => cron.schedule)).size).toBe(3);
    for (const cron of crons) {
      expect(existsSync(`app${cron.path}/route.ts`)).toBe(true);
      expect(cron.schedule).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/u);
    }
  });
});
