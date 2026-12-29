"use client";

import type { ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { AccountBlocks } from "@/components/dashboard/account/account-settings";
import { ApiKeysManager } from "@/components/dashboard/api-keys-manager";
import { OrganizationSettings } from "@/components/dashboard/organization-settings";
import { DeleteProject, ProjectDataControls } from "@/components/dashboard/project-data-controls";
import { ProjectGeneral } from "@/components/dashboard/project-general-panel";
import { ProjectPrivacyControls } from "@/components/dashboard/project-privacy-controls";
import { ProjectWorkspacePanel } from "@/components/dashboard/project-workspace-panel";
import { SpendGuardSettings } from "@/components/dashboard/spend-guard-settings";
import { UncoilAuditLogs } from "@/components/dashboard/uncoil-audit-logs";
import { UncoilIntegrations } from "@/components/dashboard/uncoil-integrations";
import { UncoilLlmConnections } from "@/components/dashboard/uncoil-llm-connections";
import { UncoilMcpCli } from "@/components/dashboard/uncoil-mcp-cli";
import { UncoilModelDefinitions } from "@/components/dashboard/uncoil-model-definitions";
import { authClient } from "@/lib/auth-client";
import { settingsPage, settingsPageFor, type SettingsPageId } from "@/lib/settings-pages";
import { BillingAndUsage } from "./billing-and-usage";
import { SettingsLoading, SettingsPageFrame } from "./settings-ui";

/** Every settings page that has a project in its address. */
export function ProjectSettingsPage({ projectId, showFounding }: { projectId: string; showFounding: boolean }) {
  const page = settingsPageFor(useSearchParams().get("tab"));
  const project = useQuery(api.projects.getProject, { projectId: projectId as Id<"projects"> });
  const { data: session } = authClient.useSession();
  const { data: active } = authClient.useActiveOrganization();
  const { title, group } = settingsPage(page);
  const workspaceId = project?.clerkOrgId ?? null;
  const inOpenWorkspace = Boolean(workspaceId) && active?.id === workspaceId;
  const about = group === "you" ? session?.user.name || session?.user.email : page === "members" && inOpenWorkspace ? active?.name : project?.name;

  const content: Record<SettingsPageId, () => ReactNode> = {
    general: () => <><ProjectGeneral projectId={projectId} project={project!} workspace={workspaceId ? (inOpenWorkspace ? active!.name : "its workspace") : null} /><DeleteProject projectId={projectId} projectName={project!.name} /></>,
    "api-keys": () => <ApiKeysManager projectId={projectId} />,
    integrations: () => <><UncoilIntegrations projectId={projectId} /><UncoilMcpCli projectId={projectId} /></>,
    ai: () => <UncoilLlmConnections projectId={projectId} />,
    "model-prices": () => <UncoilModelDefinitions projectId={projectId} />,
    "spend-guard": () => <SpendGuardSettings projectId={projectId} />,
    data: () => <><ProjectPrivacyControls projectId={projectId} /><ProjectDataControls projectId={projectId} /></>,
    "audit-log": () => <UncoilAuditLogs projectId={projectId} />,
    // A team's people belong to the workspace that is open. A project of another workspace, or a personal one, says how to get there.
    members: () => (inOpenWorkspace ? <OrganizationSettings /> : <ProjectWorkspacePanel projectId={projectId} projectName={project!.name} workspaceId={workspaceId} />),
    account: () => <AccountBlocks />,
    billing: () => <BillingAndUsage projectId={projectId} projectName={project!.name} showFounding={showFounding} />,
  };

  return (
    <SettingsPageFrame title={title} about={about || undefined} menuHref={`/dashboard/${projectId}/settings`}>
      {project ? <div key={`${projectId}-${page}`} className="contents">{content[page]()}</div> : <SettingsLoading />}
    </SettingsPageFrame>
  );
}
