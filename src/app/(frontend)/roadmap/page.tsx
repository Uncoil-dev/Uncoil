import { breadcrumbJsonLd, jsonLdString, pageMetadata } from "@/lib/seo";
import { PageHeader } from "@/components/marketing/page-header";
import { SteppingStonesScene } from "@/components/marketing/reference/scenes";
import { HeaderAction } from "@/components/marketing/company/blocks";
import { RoadmapBoard, RoadmapRequests, RoadmapRules } from "@/components/marketing/company/roadmap-sections";
import { IDEAS_BOARD_URL } from "@/lib/community";

export const metadata = pageMetadata({ title: "Uncoil roadmap", description: "A transparent view of what Uncoil has shipped, what is in progress, and what is planned for AI agent observability.", path: "/roadmap" });

export default function RoadmapPage() {
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Roadmap", path: "/roadmap" }])) }} />
      <PageHeader
        eyebrow="Trajectory / 2026 onward"
        title="The work, with its uncertainty intact."
        lede="What works now, what is moving, and what still depends on evidence from real agent teams. Direction is public. Dates stay evidence-led."
        image="/images/company/roadmap-steps.png"
        scene={<SteppingStonesScene />}
      >
        <HeaderAction href="/changelog">See what shipped</HeaderAction>
        <HeaderAction href={IDEAS_BOARD_URL} kind="secondary">Request a feature</HeaderAction>
      </PageHeader>
      <RoadmapBoard />
      <RoadmapRules />
      <RoadmapRequests />
    </div>
  );
}
