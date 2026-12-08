"use client";

import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { RecoveredBadge, recoveredTries } from "./recovered-badge";

/** Shows "Recovered" in the trace header when the stored run summary completed after failed tries. */
export function RunRecoveredBadge({ projectId, runId }: { projectId: string; runId: string }) {
  const run = useQuery(api.agentRuns.getByRunIdForViewer, { projectId: projectId as Id<"projects">, runId });
  return <RecoveredBadge tries={recoveredTries(run)} tone="dark" />;
}
