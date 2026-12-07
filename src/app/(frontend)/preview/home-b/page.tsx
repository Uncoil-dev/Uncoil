import type { Metadata } from "next";
import { HomeB } from "@/components/marketing/home/versions/pages";
import { noIndex } from "@/lib/seo";

export const metadata: Metadata = { title: "Homepage version B (preview)", ...noIndex };

/** Unlisted review page: the current hero with a trial set of sections below it. */
export default function Page() {
  return (
    <main id="main-content" className="min-h-screen bg-[#090909]">
      <HomeB />
    </main>
  );
}
