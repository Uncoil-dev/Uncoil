import type { ConvexReactClient } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import type { SettingsPageId } from "@/lib/settings-pages";

/** How long a page's data stays loaded after the pointer was on its menu row. Coming back within this time shows it at once. */
const KEEP_MS = 60_000;

/**
 * Starts loading what a settings page reads, before it opens. Each call must match the page's own useQuery, name and
 * arguments, or the page loads it again. A query left out here only means a short placeholder on that page.
 */
export function warmSettingsPage(convex: Pick<ConvexReactClient, "prewarmQuery">, page: SettingsPageId, project: { _id: string; clerkOrgId?: string | null }) {
  const projectId = project._id as Id<"projects">;
  const extendSubscriptionFor = KEEP_MS;
  const args = { projectId };
  const pages: Record<SettingsPageId, () => void> = {
    general: () => {},
    account: () => {},
    "api-keys": () => convex.prewarmQuery({ query: api.projects.getProjectById, args, extendSubscriptionFor }),
    integrations: () => convex.prewarmQuery({ query: api.projects.getProjectById, args, extendSubscriptionFor }),
    ai: () => {
      convex.prewarmQuery({ query: api.llmConnections.list, args, extendSubscriptionFor });
      convex.prewarmQuery({ query: api.aiChecks.hostedAi, args, extendSubscriptionFor });
      convex.prewarmQuery({ query: api.projects.getProjectById, args, extendSubscriptionFor });
    },
    "model-prices": () => convex.prewarmQuery({ query: api.modelDefinitions.get, args, extendSubscriptionFor }),
    "spend-guard": () => {
      convex.prewarmQuery({ query: api.guardHalts.forProject, args, extendSubscriptionFor });
      convex.prewarmQuery({ query: api.agentRuns.getRecentRunsByProject, args, extendSubscriptionFor });
    },
    data: () => convex.prewarmQuery({ query: api.projects.getProjectSettings, args, extendSubscriptionFor }),
    "audit-log": () => convex.prewarmQuery({ query: api.auditLogs.listByProject, args: { projectId, limit: 100 }, extendSubscriptionFor }),
    members: () => {
      if (project.clerkOrgId) convex.prewarmQuery({ query: api.billing.getMySeatLimit, args: {}, extendSubscriptionFor });
      else convex.prewarmQuery({ query: api.projectMoves.targets, args, extendSubscriptionFor });
    },
    billing: () => {
      convex.prewarmQuery({ query: api.billing.getMyPlan, args: {}, extendSubscriptionFor });
      convex.prewarmQuery({ query: api.billing.getMyUsage, args: {}, extendSubscriptionFor });
      convex.prewarmQuery({ query: api.keptRuns.keptRunUsage, args, extendSubscriptionFor });
      convex.prewarmQuery({ query: api.aiChecks.summary, args, extendSubscriptionFor });
    },
  };
  pages[page]();
}
