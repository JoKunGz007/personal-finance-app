import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// D-327: every mailbox route answers a failed open through `mailboxOpenFailed`, so the sentence and
// the log line cannot drift apart. Errors are invented; the fake address stands for the account
// address an IMAP error can quote.
const ADDRESS = "owner@example.test";
const SENTENCE = "The statement mailbox could not be opened. Check that the app password is current and that IMAP is enabled for that account.";

const state = vi.hoisted(() => ({ opens: 0 }));

vi.mock("@/lib/server/supabase", () => ({
  noStoreHeaders: { "Content-Type": "application/json" },
  routeError: (message: string, status: number) => Response.json({ error: message }, { status }),
  strongOwnerClient: async () => ({ ok: true, supabase: {} })
}));
vi.mock("@/lib/server/statement-mailbox-session", () => ({
  mailboxConfig: () => ({ ok: true, config: { senders: [] } }),
  openMailbox: async () => {
    state.opens += 1;
    throw Object.assign(new Error(`Invalid credentials for ${ADDRESS}`), { code: "AuthenticationFailed" });
  }
}));

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  state.opens = 0;
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { logged.mockRestore(); });

const attachment = "http://x.test/api/v1/imports/mailbox/attachment?uid=7&part=2";
const handlers: [string, string, () => Promise<Response>][] = [
  ["deliveries/sync", "POST", async () => (await import("@/app/api/v1/deliveries/sync/route")).POST()],
  ["receipts/sync", "POST", async () => (await import("@/app/api/v1/receipts/sync/route")).POST()],
  ["imports/mailbox", "GET", async () =>
    (await import("@/app/api/v1/imports/mailbox/route")).GET(new Request("http://x.test/api/v1/imports/mailbox"))],
  ["imports/mailbox/statement", "POST", async () =>
    (await import("@/app/api/v1/imports/mailbox/statement/route")).POST(new Request(
      "http://x.test/api/v1/imports/mailbox/statement",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ uid: 7, part: "2", mode: "read" }) }
    ))],
  ["imports/mailbox/attachment", "GET", async () =>
    (await import("@/app/api/v1/imports/mailbox/attachment/route")).GET(new Request(attachment))],
  ["imports/mailbox/attachment", "POST", async () =>
    (await import("@/app/api/v1/imports/mailbox/attachment/route")).POST(new Request(attachment, { method: "POST" }))]
];

describe("a mailbox that does not open", () => {
  it.each(handlers)("%s %s answers 502 with the fixed sentence and logs one value-free line", async (route, _method, call) => {
    const response = await call();

    expect(state.opens).toBe(1);
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: SENTENCE });
    expect(logged.mock.calls).toEqual([["mail sync failed", { route, stage: "open", status: 502, code: "AuthenticationFailed" }]]);
  });

  // Only a request's own open is counted. The statement route also hands `markFetchedOnSession` a
  // callback that reopens a dropped session; that failure is not this answer.
  it("every route that opens the mailbox uses the shared answer, once per open", () => {
    const root = join(process.cwd(), "app", "api");
    const sources = readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith("route.ts"))
      .map((file) => ({ file, text: readFileSync(join(root, file), "utf8") }))
      .filter(({ text }) => /\bawait openMailbox\(/u.test(text));

    const count = (text: string, call: RegExp) => [...text.matchAll(call)].length;
    expect(sources.reduce((sum, { text }) => sum + count(text, /\bawait openMailbox\(/gu), 0)).toBe(handlers.length);
    for (const { file, text } of sources) {
      expect(count(text, /\bmailboxOpenFailed\(/gu), file).toBe(count(text, /\bawait openMailbox\(/gu));
    }
  });
});
