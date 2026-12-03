"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { Building2, FolderKanban } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { api } from "../../../convex/_generated/api";
import { card, eyebrow } from "./settings-kit";
import { PageScene } from "@/components/dashboard/page-scenes";
import { ProjectMembers } from "@/components/dashboard/project-members";

export function OrganizationSettings() {
  const { data: organization, isPending } = authClient.useActiveOrganization();
  const projects = useQuery(api.projects.getProjectsByUserOrOrg, {});

  if (isPending) return <div className={`${card} p-6 ${eyebrow}`}>Loading organization…</div>;
  if (!organization) return <div className={`${card} p-6 text-sm text-[#8B93A1]`}>Select an organization from the workspace switcher to manage its settings.</div>;

  return <div className="space-y-6">
    <section className={`${card} relative p-6`}>
      <PageScene kind="org" className="absolute right-6 top-6 hidden xl:block" />
      <div className="flex items-start gap-4"><div className="flex size-12 items-center justify-center border border-[#F4D44D] bg-[#F4D44D] text-[#0B0D10]"><Building2 className="size-5" /></div><div><p className={eyebrow}>Active organization</p><h2 className="mt-2 font-pixel text-4xl tracking-[-0.05em] text-[#E6E9EE]">{organization.name}</h2><p className="mt-2 font-mono text-[10px] text-[#8B93A1]">{organization.slug}</p></div></div>
    </section>
    <section className={`${card} p-6`}><div className="mb-5 flex items-center justify-between"><div><p className={eyebrow}>Workspace projects</p><h2 className="mt-2 font-mono text-[14px] uppercase tracking-widest text-[#E6E9EE]">Project access</h2></div><span className="font-mono text-[10px] text-[#8B93A1]">{projects?.length ?? "…"} projects</span></div><div className="grid gap-2 md:grid-cols-2">{(projects ?? []).map((project) => <Link key={project._id} href={`/dashboard/${project._id}`} className="flex items-center gap-3 border border-[#262C35] bg-[#0B0D10] p-3 transition-colors hover:border-[#F4D44D]"><FolderKanban className="size-4 text-[#8B93A1]" /><span><strong className="block font-mono text-[11px] uppercase tracking-widest text-[#E6E9EE]">{project.name}</strong><small className="text-[10px] text-[#8B93A1]">Open project dashboard</small></span></Link>)}</div></section>
    <section className={`${card} p-6`}><p className={`mb-5 ${eyebrow}`}>Organization members</p><ProjectMembers decor={false} /></section>
  </div>;
}
