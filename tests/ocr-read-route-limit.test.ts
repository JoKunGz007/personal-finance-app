import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VISION_MONTHLY_LIMIT } from "@/lib/vision-ocr";

// How the OCR route answers the monthly Vision limit (D-316, migration 066). The database client and
// Vision are stubs; `tests/notification-card-routes.test.ts` covers the route against a real session.
const state = vi.hoisted(() => ({
  rpcCalls: [] as { name: string; args: unknown }[],
  rpc: { data: null as unknown, error: null as unknown }
}));

vi.mock("@/lib/server/supabase", () => ({
  noStoreHeaders: { "Cache-Control": "no-store" },
  routeError: (message: string, status: number) => Response.json({ error: message }, { status }),
  strongOwnerClient: async () => ({
    ok: true,
    supabase: {
      rpc: async (name: string, args?: unknown) => { state.rpcCalls.push({ name, args }); return state.rpc; }
    }
  })
}));

const fetchStub = vi.fn<typeof fetch>();

async function read() {
  const { POST } = await import("@/app/api/v1/ocr/read/route");
  const response = await POST(new Request("http://x.test/api/v1/ocr/read", {
    method: "POST", headers: { "content-type": "image/png" }, body: new Uint8Array([1, 2, 3])
  }));
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  state.rpcCalls = [];
  state.rpc = { data: 1, error: null };
  fetchStub.mockReset().mockRejectedValue(new Error("invented network failure"));
  vi.stubGlobal("fetch", fetchStub);
  vi.stubEnv("GOOGLE_VISION_KEY", "test-key-not-a-real-one");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("POST /api/v1/ocr/read and the monthly limit", () => {
  it("claims one unit at the app's limit, then calls Vision", async () => {
    expect((await read()).status).toBe(503);
    expect(state.rpcCalls).toEqual([{ name: "claim_vision_call", args: { p_limit: VISION_MONTHLY_LIMIT } }]);
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("answers 429 naming the limit when no unit is left, and sends nothing", async () => {
    state.rpc = { data: 0, error: null };
    const { status, body } = await read();
    expect(status).toBe(429);
    expect(body.error).toContain(`${VISION_MONTHLY_LIMIT} reads`);
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it.each([
    ["the claim errors", { data: null, error: { message: "invented" } }],
    ["the claim errors but carries a count", { data: 5, error: { message: "invented" } }]
  ])("answers 503 when %s, and sends nothing", async (_label, answer) => {
    state.rpc = answer;
    const { status, body } = await read();
    expect(status).toBe(503);
    expect(body.error).toContain("could not be checked");
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("treats a claim that answers no count as used up, never as granted", async () => {
    state.rpc = { data: null, error: null };
    expect((await read()).status).toBe(429);
    expect(fetchStub).not.toHaveBeenCalled();
  });
});
