import { logMailSyncFailure } from "@/lib/server/mail-sync-log";
import { routeError } from "@/lib/server/supabase";

/**
 * The one answer every mailbox route gives when `openMailbox` throws: a log line and a fixed 502 (D-327).
 *
 * **The underlying message is deliberately not passed through.** `imapflow` puts the mailbox address
 * into its authentication errors, and this response reaches a browser, a devtools network panel and
 * anything that captures one. The remedy the owner needs is the same for every cause anyway.
 */
export function mailboxOpenFailed(route: string, error: unknown): Response {
  logMailSyncFailure(route, "open", 502, error);
  return routeError(
    "The statement mailbox could not be opened. Check that the app password is current and that IMAP is enabled for that account.",
    502
  );
}
