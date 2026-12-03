import type { Metadata } from "next";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { DemoCta } from "@/components/dashboard/demo-cta";
import { DemoUpgradeLinks } from "@/components/dashboard/demo-upgrade-links";
import { DEMO_PROJECT_ID } from "@/lib/demo/demo-config";
import { noIndex } from "@/lib/seo";

export const metadata: Metadata = { ...noIndex, title: "Demo project" };

/** The real dashboard shell and sidebar, pointed at the read-only sample project. */
export default function DemoProjectLayout({ children }: { children: React.ReactNode }) {
  return (
    <DashboardShell preview previewProjectId={DEMO_PROJECT_ID} previewProjectName="Support agent (demo)" demo>
      <div className="pb-14 [&>div>header]:pl-11">{children}</div>
      <DemoCta>
        <DemoUpgradeLinks />
      </DemoCta>
    </DashboardShell>
  );
}
