import type { Metadata } from "next";
import { GroupsSection } from "@/components/marketing/home/new-sections/groups-section";
import { GuardSection } from "@/components/marketing/home/new-sections/guard-section";
import { PriceSection } from "@/components/marketing/home/new-sections/price-section";
import { noIndex } from "@/lib/seo";

export const metadata: Metadata = { title: "New sections (preview)", ...noIndex };

/** Unlisted review page: three trial homepage sections shown on their own before any of them goes on the homepage. */
export default function NewSectionsPreview() {
  return (
    <main id="main-content" className="min-h-screen bg-[#090909]">
      <GuardSection />
      <GroupsSection />
      <PriceSection />
    </main>
  );
}
