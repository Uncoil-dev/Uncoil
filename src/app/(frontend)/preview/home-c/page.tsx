import type { Metadata } from "next";
import { HomeC } from "@/components/marketing/home/versions/pages";
import { noIndex } from "@/lib/seo";

export const metadata: Metadata = { title: "Homepage version C (preview)", ...noIndex };

/** Unlisted review page: the current hero with a trial set of sections below it. */
export default function Page() {
  return (
    <main id="main-content" className="min-h-screen bg-[#090909]">
      <HomeC />
    </main>
  );
}
