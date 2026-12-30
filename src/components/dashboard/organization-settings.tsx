"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { authClient } from "@/lib/auth-client";
import { api } from "../../../convex/_generated/api";
import { ProjectMembers } from "@/components/dashboard/project-members";
import { NewWorkspaceForm } from "@/components/dashboard/workspace-switcher";
import { SettingsBlock, SettingsLoading, SettingsPageFrame, SettingsRow, settingsButton } from "@/components/dashboard/settings/settings-ui";
import { useSettingsProject } from "@/components/dashboard/settings/use-settings-project";
import { DomainJoinSetting } from "./domain-join";
import { LeaveWorkspace } from "./leave-workspace";
import { SamlLink, SamlSetting } from "./saml-sso";

/** The open workspace: its people, who may join, company sign-in and the way out. Without one open, the workspaces to pick from or a new one. */
export function OrganizationSettings() {
  const { data: organization, isPending } = authClient.useActiveOrganization();
  const { data: organizations } = authClient.useListOrganizations();
  const seats = useQuery(api.billing.getMySeatLimit, organization ? {} : "skip");

  if (isPending) return <SettingsLoading />;
  if (!organization) return <>
    {organizations?.length ? <SettingsBlock title="Your workspaces" text="Open one to see its people.">
      {organizations.map((item) => <SettingsRow key={item.id} name={item.name}><button type="button" className={settingsButton} onClick={() => void authClient.organization.setActive({ organizationId: item.id })}>Open</button></SettingsRow>)}
    </SettingsBlock> : null}
    <SettingsBlock title="New workspace" text="A shared place for a team or client, with its own projects and people."><div className="p-4"><NewWorkspaceForm /></div></SettingsBlock>
  </>;

  return <>
    <ProjectMembers seatLimit={seats?.limit} />
    <DomainJoinSetting organizationId={organization.id} />
    <SamlSetting organizationId={organization.id} />
    <SamlLink organizationId={organization.id} />
    <p className="text-[13px] leading-5 text-[#8B93A1]">To bring in a personal project of yours, switch to Personal, open the project and go to Settings, then Members. <Link href="/dashboard/projects" className="!text-[#E6E9EE] underline underline-offset-4">All projects</Link></p>
    <LeaveWorkspace workspace={organization} />
  </>;
}

/** Members outside a project's address, for people who open it from the workspace menu. */
export function OrganizationSettingsPage() {
  const { data: organization } = authClient.useActiveOrganization();
  const { projectId } = useSettingsProject();
  return (
    <SettingsPageFrame title="Members" about={organization?.name ?? "Personal"} menuHref={projectId ? `/dashboard/${projectId}/settings` : "/dashboard"}>
      <OrganizationSettings />
    </SettingsPageFrame>
  );
}
