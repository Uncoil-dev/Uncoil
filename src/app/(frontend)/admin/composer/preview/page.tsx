import type { Metadata } from "next";
import { NavigationSystemExplorations } from "@/components/marketing/navigation-system-explorations";
import { requireLibraryAccess } from "@/lib/library-access";

export const metadata: Metadata = {
  title: "Homepage preview — Uncoil",
  description: "A full Uncoil homepage built from the Future 19 visual system, for internal review.",
  robots: { index: false, follow: false, nocache: true },
};

export default async function HomepageComposerPreviewPage() {
  await requireLibraryAccess("/admin/composer/preview");
  return (
    <div className="min-h-screen overflow-x-hidden bg-[#eceae3] pt-[54px] text-black">
      <main>
        <NavigationSystemExplorations
          showIntroduction={false}
          showSectionLabels={false}
          showFooter={false}
        />
      </main>
    </div>
  );
}
