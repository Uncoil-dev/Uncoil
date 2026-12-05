import { breadcrumbJsonLd, jsonLdString, pageMetadata } from "@/lib/seo";
import { PageHeader } from "@/components/marketing/page-header";
import { SeedlingScene } from "@/components/marketing/growth/scenes";
import { StartupsPrograms } from "@/components/marketing/startups/startups-programs";
import { StartupsPlans } from "@/components/marketing/startups/startups-plans";
import { StartupsSteps } from "@/components/marketing/startups/startups-steps";
import { APPLY_HREF } from "@/components/marketing/startups/startups-data";
import { HeaderAction } from "@/components/marketing/company/blocks";

export const metadata = pageMetadata({
  title: "Uncoil for startups, students and open source",
  description: "Discounted Uncoil plans for early-stage startups, students and educators, and open-source projects that run AI agents.",
  path: "/startups",
});

export default function StartupsPage() {
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(breadcrumbJsonLd([{ name: "Uncoil", path: "/" }, { name: "Startups", path: "/startups" }])) }} />
      <PageHeader eyebrow="Startups, students, open source" title="Pay less while you build." lede="Uncoil is free for 10,000 spans a month. When you need Pro or Team, these plans keep the price low while your agent is young." scene={<SeedlingScene />}>
        <div className="mt-8 flex flex-wrap gap-3">
          <HeaderAction href={APPLY_HREF}>Apply by email</HeaderAction>
          <HeaderAction href="/pricing" kind="secondary">See plans</HeaderAction>
        </div>
      </PageHeader>
      <StartupsPrograms />
      <StartupsPlans />
      <StartupsSteps />
    </div>
  );
}
