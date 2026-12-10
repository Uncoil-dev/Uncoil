"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { NewProjectButton, NewProjectTile, planLabel, ProjectTile, WorkspaceHeader } from "./workspace-tiles";
import { api } from "../../../convex/_generated/api";
import { DomainJoinOffer } from "./domain-join";

export function OrganizationWorkspace() {
  const [organizationName, setOrganizationName] = useState("");
  const [organizationNotice, setOrganizationNotice] = useState("");
  const { data: organizations, isPending } = authClient.useListOrganizations();
  const { data: activeOrganization } = authClient.useActiveOrganization();
  const projects = useQuery(api.projects.getProjectsByUserOrOrg, {});

  async function createOrganization() {
    const name = organizationName.trim();
    if (!name) return;
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const result = await authClient.organization.create({ name, slug });
    if (result.error) return setOrganizationNotice(result.error.message || "Could not create workspace.");
    if (result.data) await authClient.organization.setActive({ organizationId: result.data.id });
    setOrganizationName("");
    setOrganizationNotice("Workspace created and selected.");
  }

  if (isPending) return <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B93A1]">Loading workspaces…</div>;

  const name = activeOrganization?.name ?? "Personal";
  const line = activeOrganization ? "Projects here are shared with the workspace members." : "Only you can see it. Invite someone to make it a team.";
  const plan = projects?.[0]?.planTier;

  return <div className="space-y-4">
    <WorkspaceHeader name={name} line={line} projects={projects?.length ?? "…"} people={activeOrganization?.members?.length ?? 1} plan={planLabel(plan)} action={<NewProjectButton />} />
    <DomainJoinOffer />
    {organizationNotice ? <p className="font-mono text-[11px] text-[#8B93A1]" role="status">{organizationNotice}</p> : null}
    {organizations?.length ? <div className="flex flex-wrap items-center gap-2">{organizations.map((organization) => <button type="button" key={organization.id} onClick={() => void authClient.organization.setActive({ organizationId: organization.id })} className={`border px-3 py-2 font-mono text-[10px] uppercase tracking-[0.16em] ${activeOrganization?.id === organization.id ? "border-[#F4D44D] text-[#F4D44D]" : "border-[#262C35] text-[#8B93A1] hover:text-[#E6E9EE]"}`}>{organization.name}</button>)}{activeOrganization ? <Link href="/dashboard/organization-settings" className="border border-[#262C35] px-3 py-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B93A1] hover:border-[#F4D44D] hover:text-[#E6E9EE]">Organization settings</Link> : null}</div> : null}
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{(projects ?? []).map((project) => <ProjectTile key={project._id} name={project.name} plan={project.planTier} href={`/dashboard/${project._id}`} />)}<NewProjectTile /></div>
    <label className="flex flex-col gap-3 border border-[#262C35] bg-[#0E1115] p-4 sm:flex-row sm:items-center sm:justify-between"><span className="text-[12px] text-[#8B93A1]">Need a second workspace for a client or team?</span><span className="flex gap-2"><input value={organizationName} onChange={(event) => setOrganizationName(event.target.value)} placeholder="Workspace name" aria-label="Workspace name" className="min-w-0 flex-1 border border-[#262C35] bg-[#0B0D10] px-3 py-2 font-mono text-[11px] text-[#E6E9EE] outline-none focus:border-[#F4D44D]" /><button type="button" onClick={() => void createOrganization()} disabled={!organizationName.trim()} className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#F4D44D] disabled:opacity-40">Create workspace →</button></span></label>
  </div>;
}
