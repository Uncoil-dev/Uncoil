// The build this server is running. Open tabs compare it with the build they loaded
// (see src/components/update-prompt.tsx) to know when to offer a refresh.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ id: process.env.NEXT_PUBLIC_BUILD_ID ?? "" }, { headers: { "Cache-Control": "no-store" } });
}
