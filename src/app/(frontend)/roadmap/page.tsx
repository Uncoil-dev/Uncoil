import { breadcrumbJsonLd, jsonLdString, pageMetadata } from "@/lib/seo";
import { integrations } from "@/lib/integrations-list";
import { plans } from "@/lib/pricing-plans";
import { redactString } from "@/lib/redaction";
import { roadmapStages } from "@/components/marketing/company/roadmap-data";
import { GRAIN, GRID, INK_GRID, PaperGround } from "@/components/marketing/home/paper";
import { SeamBand } from "@/components/marketing/home/seam-band";
import { RoadmapHero } from "@/components/marketing/roadmap/roadmap-hero";
import { RoadmapNext, type NextItem } from "@/components/marketing/roadmap/roadmap-next";
import { RoadmapRules } from "@/components/marketing/roadmap/roadmap-rules";
import { RoadmapShipped } from "@/components/marketing/roadmap/roadmap-shipped";
import { RoadmapAsk } from "@/components/marketing/roadmap/roadmap-ask";

export const metadata = pageMetadata({ title: "Uncoil roadmap", description: "A transparent view of what Uncoil has shipped, what is in progress, and what is planned for AI agent observability.", path: "/roadmap" });

const INK = { backgroundColor: "#090909" };
const SAMPLE = "Refund for ana@example.com, card 4242 4242 4242 4242";
const EVAL = `import { Eval, includes } from "@uncoil.dev/sdk";

await Eval("support answers", {
  data: [{ input: "Refund window?", expected: "30 days" }],
  task: (question) => answerQuestion(question),
  scores: [includes],
  baseline: "eval-main.json",
});`;

/** The work in progress, each with the part you can already use, taken from the product's own data. */
function nextItems(): NextItem[] {
  const [adapters, privacy, limits, ci] = roadmapStages[1].items;
  return [
    { name: adapters, kind: "chips", chips: integrations.map((i) => i.name), today: `${integrations.length} SDKs, frameworks and alert channels work now. More providers and frameworks are being added.`, href: "/integrations", link: "See every integration" },
    { name: privacy, kind: "before-after", before: SAMPLE, after: redactString(SAMPLE), today: "Emails, phone numbers, cards, API keys and SSNs are masked in inputs and outputs before they are stored, with a switch for each rule in every project. In error texts, API keys and passwords are masked. Finer retention settings are being added.", href: "/security", link: "How your data is kept" },
    { name: limits, kind: "rows", head: ["Plan", "Spans a month", "History", "Members"], rows: plans.map((p) => [p.name, p.spans, p.retention, p.members]), today: "Every plan's limits are public, and the Billing page shows the spans you have used this month. A page that reports each limit as you approach it is being built.", href: "/pricing", link: "Compare plans" },
    { name: ci, kind: "code", file: "evals/support.eval.ts", code: EVAL, today: "The SDK's Eval runner fails a CI build when answers get worse. It goes out with the next SDK release.", href: "/docs", link: "Read the docs" },
  ];
}

/**
 * The roadmap, built from the homepage's parts. Each section answers one question: what are you
 * building next, what ships soon, how do things move up, what came off the list, and can I ask
 * for something.
 */
export default function RoadmapPage() {
  return (
    <div className="overflow-x-clip bg-[#eceae3]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Roadmap", path: "/roadmap" }])) }} />
      <PaperGround marks="roadTop" rich>
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
        <RoadmapHero />
      </PaperGround>
      <PaperGround marks="roadNext">
        <RoadmapNext items={nextItems()} />
      </PaperGround>
      <PaperGround marks="roadRules">
        <RoadmapRules />
      </PaperGround>
      <SeamBand from={GRID} to={INK} kind="stairs" seed={11} />
      <RoadmapShipped />
      <SeamBand from={INK} to={GRID} kind="dissolve" seed={12} />
      <PaperGround marks="roadAsk">
        <RoadmapAsk />
      </PaperGround>
      <SeamBand from={GRID} to={INK_GRID} kind="scan" seed={13} />
    </div>
  );
}
