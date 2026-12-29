import type { DeliverySyncReport } from "@/lib/deliveries";
import { syncDeliveryMail } from "@/lib/server/delivery-mailbox";
import { orderStore, rideStore } from "@/lib/server/delivery-store";
import { logMailSyncFailure } from "@/lib/server/mail-sync-log";
import { mailboxOpenFailed } from "@/lib/server/mailbox-open-failure";
import { mailboxConfig, openMailbox } from "@/lib/server/statement-mailbox-session";
import { noStoreHeaders, routeError, strongOwnerClient } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
// Node, not edge: this opens a TLS socket to an IMAP server.
export const runtime = "nodejs";
// A backfill bundle is about a hundred receipts in one message; one request reads until the budget
// below and reports `truncated`, and the page asks again. The budget is checked only between
// messages, so it leaves room under `maxDuration` for one whole bundle — its download and up to a
// hundred captures — started just before the budget runs out.
export const maxDuration = 60;
const READ_BUDGET_MS = 20_000;

/**
 * Reads Grab e-receipts out of the statement mailbox and stores each new order and ride (PLAN
 * task 58 parts 1 and 5). The server reads the email — the owner's choice (D-218) — so the page sends nothing and
 * gets back counts only.
 *
 * Same gate as statement Sync: `strongOwnerClient()`, and every write goes through
 * `capture_deliveries` or `capture_rides` (migration 041), which call `capture_delivery` or
 * `capture_ride` per document, under the owner's own session (`lib/server/delivery-store.ts`).
 */
export async function POST() {
  const started = Date.now();
  const auth = await strongOwnerClient();
  if (!auth.ok) return routeError(auth.message, auth.status);

  // Senders are statement sync's filter; this reads Grab mail by content, so it does not need them.
  const settings = mailboxConfig({ requireSenders: false });
  if (!settings.ok) {
    if (settings.status >= 500) logMailSyncFailure("deliveries/sync", "config", settings.status);
    return routeError(settings.message, settings.status);
  }

  let session;
  try {
    session = await openMailbox(settings.config);
  } catch (error) {
    return mailboxOpenFailed("deliveries/sync", error);
  }

  try {
    const report: DeliverySyncReport = await syncDeliveryMail(session.client, { orders: orderStore(auth.supabase), rides: rideStore(auth.supabase) }, started + READ_BUDGET_MS);
    return Response.json(report, { headers: noStoreHeaders });
  } catch (error) {
    logMailSyncFailure("deliveries/sync", "read", 502, error);
    return routeError("The mailbox was opened but its e-receipts could not be read.", 502);
  } finally {
    await session.release();
  }
}
