import { anonServerClient } from "@/lib/server/supabase";

/** PostgreSQL's own "insufficient privilege": the database was reached and answered. */
const PERMISSION_DENIED = "42501";

/**
 * One database request, so Supabase does not pause the free project after a quiet week (D-322).
 *
 * The caller has no session, and `anon` holds no table grant (migration 018), so the expected answer
 * is a refusal **from PostgreSQL**, which proves the database ran. Nothing read is ever returned.
 * Any other error (a paused project has no DNS record) means the database was not reached.
 */
export async function touchDatabase(): Promise<boolean> {
  try {
    const client = anonServerClient();
    if (!client) return false;
    const { error } = await client.from("ledger_owners").select("owner_id").limit(1).abortSignal(AbortSignal.timeout(20_000));
    if (!error || error.code === PERMISSION_DENIED) return true;
    console.error("keep-alive: the database did not answer", { code: error.code || "none" });
  } catch {
    console.error("keep-alive: the database could not be reached");
  }
  return false;
}
