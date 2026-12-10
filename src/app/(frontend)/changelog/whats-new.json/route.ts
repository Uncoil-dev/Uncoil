import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseReleaseLog } from "@/lib/changelog-feed";
import { buildChapters } from "@/components/marketing/changelog/changelog-data";
import { whatsNewItems } from "@/lib/whats-new";

export const dynamic = "force-static";

export async function GET() {
  const source = readFileSync(resolve(process.cwd(), "docs/releases.md"), "utf8");
  return Response.json(whatsNewItems(buildChapters(parseReleaseLog(source))), {
    headers: { "Cache-Control": "public, max-age=3600, s-maxage=3600" },
  });
}
