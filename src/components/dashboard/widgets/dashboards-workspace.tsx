"use client";

import { DashboardsBoard } from "./dashboards-board";
import { useConvexBoards } from "./board-store";
import { useProjectAccess } from "../project-access";

export function DashboardsWorkspace({ projectId, initialDashboard }: { projectId: string; initialDashboard?: string }) {
  const store = useConvexBoards(projectId, useProjectAccess(projectId));
  return <DashboardsBoard projectId={projectId} store={store} initialDashboard={initialDashboard} basePath={`/dashboard/${projectId}`} />;
}
