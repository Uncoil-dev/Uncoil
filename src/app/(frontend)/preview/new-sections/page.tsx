import type { Metadata } from "next";
import { getLiveFacts } from "@/components/marketing/home/sections7/live";
import { SectionsPreview } from "@/components/marketing/home/sections7/preview";
import { noIndex } from "@/lib/seo";

export const metadata: Metadata = { title: "New sections (preview)", ...noIndex };

/** Unlisted review page: the trial homepage sections shown under the current hero before any of them goes on the homepage. */
export default async function NewSectionsPreview() {
  const live = await getLiveFacts();
  return (
    <main id="main-content" className="min-h-screen bg-[#090909]">
      <SectionsPreview live={live} />
    </main>
  );
}
