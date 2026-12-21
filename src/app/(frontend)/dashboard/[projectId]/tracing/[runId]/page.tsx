import { TracingExplorer } from "@/components/dashboard/tracing/tracing-explorer";

// A pasted link can carry a stray "%" that is not valid percent-encoding, and decodeURIComponent throws on it; keep the raw text then.
function traceIdFromPath(runId: string) {
  try {
    return decodeURIComponent(runId).trim().slice(0, 200);
  } catch {
    return runId.trim().slice(0, 200);
  }
}

export default async function TracingDetailPage({ params }: { params: Promise<{ projectId: string; runId: string }> }) {
  const { projectId, runId } = await params;
  // A shared trace link opens the trace list with that trace's panel open, over the last 90 days, so an older trace still shows its row.
  return <TracingExplorer key={projectId} projectId={projectId} initialQuery={{ range: "90d", trace: traceIdFromPath(runId) }} />;
}
