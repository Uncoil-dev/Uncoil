import { checkInngestRegistration, type RegistrationCheck } from "@/lib/inngest-registration";

export const dynamic = "force-dynamic";

// The route is public, so repeat hits within this window reuse one answer instead of each
// calling the Inngest server.
const CACHE_MS = 30_000;
let cached: { at: number; result: Promise<RegistrationCheck> } | undefined;

/**
 * Says whether every background job in this build is registered with the Inngest server.
 * The scheduled "Inngest jobs registered" workflow reads it after deploys.
 */
export async function GET() {
  if (!cached || Date.now() - cached.at > CACHE_MS) cached = { at: Date.now(), result: checkInngestRegistration() };
  const result = await cached.result;
  return Response.json(
    { ...result, checkedAt: new Date(cached.at).toISOString() },
    { status: result.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
