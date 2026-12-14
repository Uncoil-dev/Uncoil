import { pageMetadata } from "@/lib/seo";
import { getDocs } from "@/lib/markdoc-docs";
import { toDockLinks } from "@/lib/docs-search";
import { DocsShelf, DocsStart, DocsTop } from "@/components/docs/docs-front";
import { DocsFind } from "@/components/docs/docs-find";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { GRID, GRID_RICH } from "@/components/marketing/home/paper";

export const metadata = pageMetadata({ title: "Uncoil docs: trace AI agents in minutes", description: "Trace AI agents with the TypeScript or Python SDK, OpenTelemetry, or one prompt pasted into Claude Code, Cursor or Codex. See every run, tool call and cost.", path: "/docs" });

const INK = { backgroundColor: "#090909" };

/**
 * The /docs front page, top to bottom: three ways to start, a big search, every guide by area,
 * and a closing strip to start free or hand the docs to a coding agent.
 */
export default function DocsRootPage() {
  const docs = getDocs();
  const links = toDockLinks(docs);
  return (
    <div className="overflow-x-clip bg-[#eceae3] text-[#090909]">
      <DocsTop count={links.length} />
      <SeamBand from={GRID_RICH} to={INK} kind="dissolve" seed={7} />
      <DocsFind links={links} />
      <SeamBand from={INK} to={GRID} kind="stairs" seed={3} />
      <DocsShelf docs={links} />
      <SeamBand from={GRID} to={INK} kind="scan" seed={9} />
      <DocsStart />
    </div>
  );
}
