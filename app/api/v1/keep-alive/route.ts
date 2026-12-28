import { touchDatabase } from "@/lib/server/keep-alive";
import { noStoreHeaders } from "@/lib/server/supabase";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * Called by the Vercel crons in `vercel.json` (D-322). Deliberately public: it takes no input, returns
 * only whether the database answered, and does nothing the publishable key does not already allow.
 */
export async function GET() {
  const ok = await touchDatabase();
  return Response.json({ ok }, { status: ok ? 200 : 503, headers: noStoreHeaders });
}
