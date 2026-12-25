import { LatePaymentNotice } from "@/components/dashboard/late-payment-notice";
import { UpgradeBanner } from "@/components/dashboard/upgrade-banner";
import { ProjectRouteGate } from "@/components/dashboard/project-route-gate";
import { earlyTracesScript } from "@/components/dashboard/tracing/early-traces";

export default async function ProjectDashboardLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  // Runs while the HTML parses and starts the Tracing list request before the gate below has finished.
  // It sits outside the gate because the gate renders nothing of the page on the server; on other pages it exits at once.
  const earlyTraces = earlyTracesScript(projectId);

  return (
    <>
      {earlyTraces ? <script dangerouslySetInnerHTML={{ __html: earlyTraces }} /> : null}
      <ProjectRouteGate projectId={projectId}>
        <LatePaymentNotice projectId={projectId} />
        <UpgradeBanner projectId={projectId} />
        {children}
      </ProjectRouteGate>
    </>
  );
}
