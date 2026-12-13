"use client";

import { Check, ChevronsUpDown, Plus, Settings2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useQuery } from "convex/react";
import { authClient } from "@/lib/auth-client";
import { api } from "../../../convex/_generated/api";
import { planLabel } from "./workspace-tiles";
import { workspaceSlug } from "@/lib/workspace-slug";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** Sidebar menu above the project picker: which workspace the projects belong to, its settings, and a new one. */
export function WorkspaceSwitcher() {
  const router = useRouter();
  const { data: organizations } = authClient.useListOrganizations();
  const { data: active } = authClient.useActiveOrganization();
  const projects = useQuery(api.projects.getProjectsByUserOrOrg, {});
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  const current = active?.name ?? "Personal";
  const plan = planLabel(projects?.[0]?.planTier);

  async function pick(organizationId: string | null) {
    setOpen(false);
    await authClient.organization.setActive({ organizationId });
    router.push("/dashboard/projects");
  }

  async function create() {
    const trimmed = name.trim();
    if (!trimmed) return;
    const result = await authClient.organization.create({ name: trimmed, slug: workspaceSlug(trimmed) });
    if (result.error || !result.data) return setError(result.error?.message || "Could not create the workspace.");
    setName("");
    setCreating(false);
    await pick(result.data.id);
  }

  const rows: { id: string | null; name: string }[] = [{ id: null, name: "Personal" }, ...(organizations ?? []).map((item) => ({ id: item.id, name: item.name }))];

  return (
    <DropdownMenu open={open} onOpenChange={(next) => { setOpen(next); if (!next) { setCreating(false); setError(""); } }} modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Switch workspace. Current: ${current}`}
          className="flex h-7 w-full items-center gap-2 px-1 font-mono text-[12px] !text-[#b4b4b4] outline-none transition-colors hover:!text-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-white/55"
        >
          <span className="truncate">{current}</span>
          <span className="shrink-0 border border-white/20 px-1 text-[9px] uppercase tracking-[0.14em] !text-[#8d8d8d]">{plan}</span>
          <ChevronsUpDown className="ml-auto size-3.5 shrink-0 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} collisionPadding={8} className="w-72 max-h-[70vh] overflow-y-auto">
        <DropdownMenuLabel className="text-[10px] uppercase tracking-wider !text-[#8d8d8d]">Workspaces</DropdownMenuLabel>
        {rows.map((row) => {
          const isCurrent = (active?.id ?? null) === row.id;
          return (
            <DropdownMenuItem key={row.id ?? "personal"} onClick={() => void pick(row.id)} className="gap-2 normal-case">
              <span aria-hidden className={`flex size-5 shrink-0 items-center justify-center text-[11px] font-semibold !text-[#090909] ${isCurrent ? "bg-[#f4d44d]" : "bg-[#dedede]"}`}>{row.name.charAt(0).toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px]">{row.name}</span>
                <span className="block text-[10px] uppercase opacity-55">{row.id ? "Shared with members" : "Only you"}{isCurrent && projects ? ` · ${projects.length} projects` : ""}</span>
              </span>
              {isCurrent ? <Check className="size-3.5 shrink-0 text-[#f4d44d]" /> : null}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push(active ? "/dashboard/organization-settings" : "/dashboard/account")}>
          <Settings2 className="size-4" />
          <span>{active ? "Workspace settings" : "Account settings"}</span>
        </DropdownMenuItem>
        {creating ? (
          <form className="flex flex-col gap-1.5 p-2" onSubmit={(event) => { event.preventDefault(); void create(); }}>
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => event.stopPropagation()}
              placeholder="Workspace name"
              aria-label="Workspace name"
              className="min-w-0 border border-white/15 bg-[#0b0b0b] px-2 py-1.5 font-mono text-[12px] text-white outline-none focus:border-[#f4d44d]"
            />
            {error ? <p role="alert" className="text-[11px] text-[#f4d44d]">{error}</p> : null}
            <button type="submit" disabled={!name.trim()} className="self-start bg-[#f4d44d] px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#090909] disabled:opacity-40">Create workspace</button>
          </form>
        ) : (
          <DropdownMenuItem onSelect={(event) => { event.preventDefault(); setCreating(true); }}>
            <Plus className="size-4" />
            <span>New workspace</span>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
