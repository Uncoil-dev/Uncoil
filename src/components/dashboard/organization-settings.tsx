"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { Building2, FolderKanban } from "lucide-react";
import { WorkspaceTile } from "./workspace-tiles";
import { authClient } from "@/lib/auth-client";
import { api } from "../../../convex/_generated/api";
import { card, eyebrow } from "./settings-kit";
import { ProjectMembers } from "@/components/dashboard/project-members";
import { DomainJoinSetting } from "./domain-join";
import { SamlLink, SamlSetting } from "./saml-sso";

export function OrganizationSettings() {
  const { data: organization, isPending } = authClient.useActiveOrganization();
  const { data: organizations } = authClient.useListOrganizations();
  const projects = useQuery(api.projects.getProjectsByUserOrOrg, {});
  const seats = useQuery(api.billing.getMySeatLimit, {});

  if (isPending) return <div className={`${card} p-6 ${eyebrow}`}>Loading organization…</div>;
  if (!organization) return <div className="space-y-4">
    <p className="text-[13px] text-[#8B93A1]">{organizations?.length ? "Pick a workspace to manage its identity, projects and members." : "No workspace is selected. Create or choose one from the workspace menu at the top of the sidebar."}</p>
    {organizations?.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{organizations.map((item) => <WorkspaceTile key={item.id} name={item.name} onSelect={() => void authClient.organization.setActive({ organizationId: item.id })} />)}</div> : <Link href="/dashboard/projects" className="inline-flex bg-[#F4D44D] px-4 py-3 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#0B0D10] shadow-[3px_3px_0_#8a7620]">Go to projects</Link>}
  </div>;

  return <div className="space-y-6">
    <section className={`${card} relative p-6`}>
      <div className="flex items-start gap-4"><div className="flex size-12 items-center justify-center border border-[#F4D44D] bg-[#F4D44D] text-[#0B0D10]"><Building2 className="size-5" /></div><div><p className={eyebrow}>Active organization</p><h2 className="mt-2 font-pixel text-4xl tracking-[-0.05em] text-[#E6E9EE]">{organization.name}</h2><p className="mt-2 font-mono text-[10px] text-[#8B93A1]">{organization.slug}</p></div></div>
    </section>
    <section className={`${card} p-6`}><div className="mb-5 flex items-center justify-between"><div><p className={eyebrow}>Workspace projects</p><h2 className="mt-2 font-mono text-[14px] uppercase tracking-widest text-[#E6E9EE]">Project access</h2></div><span className="font-mono text-[10px] text-[#8B93A1]">{projects?.length ?? "…"} projects</span></div><div className="grid gap-2 md:grid-cols-2">{(projects ?? []).map((project) => <Link key={project._id} href={`/dashboard/${project._id}`} className="flex items-center gap-3 border border-[#262C35] bg-[#0B0D10] p-3 transition-colors hover:border-[#F4D44D]"><FolderKanban className="size-4 text-[#8B93A1]" /><span><strong className="block font-mono text-[11px] uppercase tracking-widest text-[#E6E9EE]">{project.name}</strong><small className="text-[10px] text-[#8B93A1]">Open project dashboard</small></span></Link>)}</div><p className="mt-4 text-[13px] text-[#8B93A1]">To bring in a personal project of yours, switch to Personal, open the project and go to Settings, then Members.</p></section>
    <section className={`${card} p-6`}><p className={`mb-5 ${eyebrow}`}>Organization members</p><ProjectMembers decor={false} seatLimit={seats?.limit} /></section>
    <DomainJoinSetting organizationId={organization.id} />
    <SamlSetting organizationId={organization.id} />
    <SamlLink organizationId={organization.id} />
  </div>;
}
