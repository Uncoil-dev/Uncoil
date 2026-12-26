"use client";

import { Plus, Settings2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { authClient } from "@/lib/auth-client";
import { workspaceSlug } from "@/lib/workspace-slug";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarField } from "./sidebar-field";

/** The workspaces the viewer can switch between. Everyone has Personal; `hasTeams` is true once they belong to a team workspace too. */
export function useWorkspaces() {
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

/** Name field and button that make a team workspace and switch to it. */
export function NewWorkspaceForm({ onDone, autoFocus = false }: { onDone?: () => void; autoFocus?: boolean }) {
  const { pick } = useWorkspaces();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function create() {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await authClient.organization.create({ name: trimmed, slug: workspaceSlug(trimmed) });
      if (result.error || !result.data) return setError(result.error?.message || "Could not create the workspace.");
      setName("");
      onDone?.();
      await pick(result.data.id);
    } catch {
      setError("Could not create the workspace. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="flex flex-col gap-1.5" onSubmit={(event) => { event.preventDefault(); void create(); }}>
      <input
        autoFocus={autoFocus}
        value={name}
        onChange={(event) => setName(event.target.value)}
        // Inside a menu, letters would jump between its items. Escape still closes it.
        onKeyDown={(event) => { if (event.key !== "Escape") event.stopPropagation(); }}
        placeholder="Workspace name"
        aria-label="Workspace name"
        className="min-w-0 border border-white/15 bg-[#0b0b0b] px-2 py-1.5 font-mono text-[12px] text-white outline-none focus:border-[#f4d44d] max-[700px]:text-[16px]"
      />
      {error ? <p role="alert" className="text-[11px] text-[#ff8a8a]">{error}</p> : null}
      <button type="submit" disabled={!name.trim() || busy} className="self-start bg-[#f4d44d] px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] !text-[#090909] disabled:opacity-40">Create workspace</button>
    </form>
  );
}

const item = "h-9 gap-2 px-2.5 font-mono text-[12px] normal-case";

/** The workspace field above the project field, for people in a team: the other workspaces, its settings and a new one. */
export function WorkspaceField() {
  const { rows, active, current, hasTeams, pick, router } = useWorkspaces();
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState(false);
  if (!hasTeams) return null;
  const members = active?.members?.length;
  const change = (next: boolean) => { setOpen(next); setCreating(false); };

  return (
    <DropdownMenu open={open} onOpenChange={change} modal={false}>
      <DropdownMenuTrigger asChild>
        <SidebarField label="Workspace" value={current} aria-label={`Switch workspace. Current: ${current}`} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={-1} collisionPadding={8} className="max-h-[70vh] w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto border-white/40 bg-[#111] px-0 py-1.5 shadow-[5px_5px_0_#000]">
        {rows.map((row) => {
          const isCurrent = (active?.id ?? null) === row.id;
          const note = !row.id ? "only you" : isCurrent && members ? `${members} member${members === 1 ? "" : "s"}` : "team";
          return (
            <DropdownMenuItem key={row.id ?? "personal"} onClick={() => void pick(row.id)} aria-current={isCurrent ? "true" : undefined}
              className={cn(item, "relative", isCurrent && "bg-[#1f1f1f] font-semibold before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-[#f4d44d]")}>
              <span className="min-w-0 flex-1 truncate">{row.name}</span>
              <span className="shrink-0 text-[11px] font-normal !text-[#9a9a9a]">{note}</span>
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator className="mx-0 my-1.5 bg-white/15" />
        <DropdownMenuItem onClick={() => router.push(active ? "/dashboard/organization-settings" : "/dashboard/account")} className={item}>
          <Settings2 className="!size-[15px]" aria-hidden />
          <span>{active ? "Workspace settings" : "Account settings"}</span>
        </DropdownMenuItem>
        {creating ? (
          <div className="p-2"><NewWorkspaceForm autoFocus onDone={() => change(false)} /></div>
        ) : (
          <DropdownMenuItem onSelect={(event) => { event.preventDefault(); setCreating(true); }} className={item}>
            <Plus className="!size-[15px]" aria-hidden />
            <span>New workspace</span>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
