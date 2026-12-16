import { NextResponse } from "next/server";
import { fetchLatestReleaseTag } from "@/lib/latest-release";

/** The newest GitHub release tag, so the site shows a new version without a redeploy. */
export async function GET() {
  const version = await fetchLatestReleaseTag();
  return NextResponse.json(
    { version },
    { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600" } },
  );
}
