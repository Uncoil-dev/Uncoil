"use client";

import { Check, Plus, Settings2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { workspaceSlug } from "@/lib/workspace-slug";
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";

const menuLabel = "text-[10px] uppercase tracking-wider !text-[#9a9a9a]";

/** The workspaces the viewer can switch between. Everyone has Personal; `hasTeams` is true once they belong to a team workspace too. */
function useWorkspaces() {
  const router = useRouter();
  const { data: organizations } = authClient.useListOrganizations();
  const { data: active } = authClient.useActiveOrganization();
  const rows: { id: string | null; name: string }[] = [{ id: null, name: "Personal" }, ...(organizations ?? []).map((item) => ({ id: item.id, name: item.name }))];

  async function pick(organizationId: string | null) {
    await authClient.organization.setActive({ organizationId });
    router.push("/dashboard/projects");
  }

  return { rows, active, current: active?.name ?? "Personal", hasTeams: rows.length > 1, pick, router };
}

/** Small workspace name above the project name in the project picker, shown only to people with more than one workspace. */
export function WorkspaceLine() {
  const { current, hasTeams } = useWorkspaces();
  if (!hasTeams) return null;
  return <span className="block truncate text-[10px] leading-tight !text-[#9a9a9a]">{current}</span>;
}

/** Workspace part of the project picker menu: the list and its settings for people in teams, and New workspace for everyone. */
export function WorkspaceMenuItems({ onDone }: { onDone: () => void }) {
  const { rows, active, hasTeams, pick, router } = useWorkspaces();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  async function create() {
    const trimmed = name.trim();
    if (!trimmed) return;
    const result = await authClient.organization.create({ name: trimmed, slug: workspaceSlug(trimmed) });
    if (result.error || !result.data) return setError(result.error?.message || "Could not create the workspace.");
    setName("");
    setCreating(false);
    onDone();
    await pick(result.data.id);
  }

  return (
    <>
      <DropdownMenuSeparator />
      {hasTeams ? (
        <>
          <DropdownMenuLabel className={menuLabel}>Workspace</DropdownMenuLabel>
          {rows.map((row) => {
            const isCurrent = (active?.id ?? null) === row.id;
            return (
              <DropdownMenuItem key={row.id ?? "personal"} onClick={() => void pick(row.id)} className="gap-2 normal-case">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px]">{row.name}</span>
                  <span className="block text-[10px] uppercase !text-[#9a9a9a]">{row.id ? "Shared with members" : "Only you"}</span>
                </span>
                {isCurrent ? <Check className="size-3.5 shrink-0 text-[#f4d44d]" aria-label="Current workspace" /> : null}
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuItem onClick={() => router.push(active ? "/dashboard/organization-settings" : "/dashboard/account")}>
            <Settings2 className="size-4" />
            <span>{active ? "Workspace settings" : "Account settings"}</span>
          </DropdownMenuItem>
        </>
      ) : null}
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
          {error ? <p role="alert" className="text-[11px] text-[#eceae3]">{error}</p> : null}
          <button type="submit" disabled={!name.trim()} className="self-start bg-[#f4d44d] px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#090909] disabled:opacity-40">Create workspace</button>
        </form>
      ) : (
        <DropdownMenuItem onSelect={(event) => { event.preventDefault(); setCreating(true); }}>
          <Plus className="size-4" />
          <span>New workspace</span>
        </DropdownMenuItem>
      )}
    </>
  );
}
