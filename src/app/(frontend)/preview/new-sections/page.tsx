import type { Metadata } from "next";
import { GroupsSection } from "@/components/marketing/home/new-sections/groups-section";
import { GuardSection } from "@/components/marketing/home/new-sections/guard-section";
import { PriceSection } from "@/components/marketing/home/new-sections/price-section";
import { Bento, FaqDark, FixHandoff, PlatformDiagram, ProofRail, QuestionTabs, RunWalk, Setup3, TraceDeepDive } from "@/components/marketing/home/versions/sections";
import { noIndex } from "@/lib/seo";

export const metadata: Metadata = { title: "New sections (preview)", ...noIndex };

/** Unlisted review page: every trial homepage section shown on its own before any of them goes on the homepage. */
export default function NewSectionsPreview() {
  return (
    <main id="main-content" className="min-h-screen bg-[#090909]">
      <ProofRail />
      <QuestionTabs />
      <PlatformDiagram />
      <Bento />
      <TraceDeepDive />
      <RunWalk />
      <FixHandoff />
      <GuardSection />
      <GroupsSection />
      <PriceSection />
      <Setup3 />
      <FaqDark />
    </main>
  );
}
