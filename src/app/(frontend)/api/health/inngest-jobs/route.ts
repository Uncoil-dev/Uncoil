import { checkInngestRegistration } from "@/lib/inngest-registration";

export const dynamic = "force-dynamic";

/**
 * Says whether every background job in this build is registered with the Inngest server.
 * The scheduled "Inngest jobs registered" workflow reads it after deploys.
 */
export async function GET() {
  const result = await checkInngestRegistration();
  return Response.json(
    { ...result, checkedAt: new Date().toISOString() },
    { status: result.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
