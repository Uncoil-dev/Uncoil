"use client";

import { useSyncExternalStore } from "react";
import { useConvex } from "convex/react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, LogOut, Plus } from "lucide-react";
import { DashboardCommandMenu } from "@/components/dashboard/dashboard-command-menu";
import { SidebarField } from "@/components/dashboard/sidebar-field";
import { SIDEBAR_WIDTH, fadeMask, rowActive, rowClass, rowIdle, useScrollFades } from "@/components/dashboard/sidebar-look";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth-client";
import { signOutFromMenu } from "@/lib/sign-out";
import { SETTINGS_BACK_KEY, SETTINGS_PAGES, backToAppHref, settingsHref, settingsPageAt, type SettingsGroup } from "@/lib/settings-pages";
import { cn } from "@/lib/utils";
import { warmSettingsPage } from "./settings-queries";
import { useSettingsProject } from "./use-settings-project";

const never = () => () => undefined;

function readBack() {
  try {
    return window.sessionStorage.getItem(SETTINGS_BACK_KEY);
  } catch {
    return null;
  }
}

/**
 * The menu of every settings page. It takes the place of the dashboard menu, scrolls on its own, and is a full page of
 * its own on phones (`fullPage`), where picking a row opens that page.
 */
export function SettingsSidebar({ fullPage }: { fullPage: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const convex = useConvex();
  const tab = useSearchParams().get("tab");
  const page = settingsPageAt(pathname, tab);
  const { projects, project, projectId } = useSettingsProject();
  const { data: session } = authClient.useSession();
  const { data: active } = authClient.useActiveOrganization();
  const saved = useSyncExternalStore(never, readBack, () => null);
  const { fades, ref } = useScrollFades();
  const person = session?.user.name || session?.user.email || "";
  const noProject = projects?.length === 0;
  const about: Record<SettingsGroup, string> = { project: "", workspace: active?.name ?? "Personal", you: person };
  const groups: { id: SettingsGroup; label: string }[] = [
    ...(noProject ? [] : [{ id: "project" as const, label: "Project" }]),
    { id: "workspace", label: "Workspace" },
    { id: "you", label: "You" },
  ];
  const row = "mx-2 max-[700px]:h-11 max-[700px]:text-[14px]";

  return (
    <aside
      className={cn("uncoil-shell-sidebar uncoil-settings-menu fixed inset-y-0 left-0 z-30 flex flex-col overflow-hidden border-r border-white/10 bg-[#0b0b0b] text-white", fullPage && "is-mobile-open")}
      style={{ width: SIDEBAR_WIDTH }}
    >
      <DashboardCommandMenu projectId={projectId ?? undefined} showTrigger={false} />
      <div className="shrink-0 space-y-2 px-0 pb-2 pt-3">
        <Link href={backToAppHref(saved, projectId, projects?.map((item) => item._id) ?? [])} className={cn(rowClass, rowIdle, row)}>
          <ArrowLeft className="size-4 shrink-0" strokeWidth={1.7} aria-hidden /> Back to app
        </Link>
        <div className="px-3">
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <SidebarField label="Project" value={project?.name ?? (projects ? (noProject ? "No project yet" : "Pick a project") : "Loading…")} aria-label={`Settings for project: ${project?.name ?? "none"}`} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={-1} collisionPadding={8} className="max-h-[70vh] w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto border-white/40 bg-[#111] px-0 py-1.5 shadow-[5px_5px_0_#000]">
              {projects?.map((item) => (
                <DropdownMenuItem key={item._id} asChild className="h-8 px-2.5 font-mono text-[12px] normal-case max-[700px]:h-11">
                  <Link href={settingsHref(item._id, page && page !== "account" ? page : "general")} aria-current={item._id === projectId ? "true" : undefined} className={cn("relative", item._id === projectId && rowActive)}>
                    <span className="min-w-0 truncate">{item.name}</span>
                  </Link>
                </DropdownMenuItem>
              ))}
              {projects?.length ? <DropdownMenuSeparator className="mx-0 my-1.5 bg-white/15" /> : null}
              <DropdownMenuItem asChild className="h-8 gap-2 px-2.5 font-mono text-[12px] normal-case max-[700px]:h-11">
                <Link href="/onboarding/project"><Plus className="!size-[15px]" aria-hidden /> New project</Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <nav ref={ref} style={fadeMask(fades)} aria-label="Settings" className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3 scrollbar-hide">
        {groups.map((group) => (
          <div key={group.id} role="group" aria-label={group.label} className="pt-2">
            <p className="flex h-7 items-center gap-1.5 px-[18px] font-mono text-[11px] !text-[#8d8d8d]">
              <span className="shrink-0">{group.label}</span>
              {about[group.id] ? <span className="min-w-0 truncate !text-[#6f6f6f]">{about[group.id]}</span> : null}
            </p>
            {SETTINGS_PAGES.filter((item) => item.group === group.id).map((item) => {
              const on = item.id === page;
              const href = settingsHref(projectId, item.id);
              const warm = () => { if (project) warmSettingsPage(convex, item.id, project); };
              return (
                <Link
                  key={item.id}
                  ref={on ? (node) => node?.scrollIntoView?.({ block: "nearest" }) : undefined}
                  href={href}
                  onPointerEnter={warm}
                  onFocus={warm}
                  onNavigate={(event) => {
                    if (href.split("?")[0] !== pathname) return;
                    // The page is already here with all its parts, so only the address changes. Asking the server again would make the switch wait.
                    event.preventDefault();
                    warm();
                    if (!on || fullPage) window.history.pushState(null, "", href);
                    document.querySelector("main")?.scrollTo(0, 0);
                  }}
                  aria-current={on ? "page" : undefined}
                  // The plain settings address shows General on computers. On phones it is this menu, where nothing is picked yet.
                  className={cn(rowClass, row, on ? rowActive : rowIdle, on && fullPage && "max-[700px]:!bg-transparent max-[700px]:font-normal max-[700px]:before:hidden")}
                >
                  {item.title}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="shrink-0 border-t border-white/10 py-2">
        <button type="button" onClick={() => void signOutFromMenu(authClient, router.push)} className={cn(rowClass, rowIdle, row, "w-[calc(100%-1rem)]")}>
          <LogOut className="size-4 shrink-0" strokeWidth={1.7} aria-hidden /> Sign out
        </button>
      </div>
    </aside>
  );
}
