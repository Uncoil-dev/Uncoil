"use client";

import { LayoutGrid, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useParams } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { cn } from "@/lib/utils";
import { DEMO_BASE_PATH } from "@/lib/demo/demo-config";
import { useSampleProjectHidden } from "@/lib/demo/sample-project-state";
import { useProjectsOverview } from "@/hooks/use-projects-overview";
import { MANY_PROJECTS, menuProjects, menuState, type OverviewRange, type ProjectsOverview } from "@/lib/projects-overview";
import { SidebarField } from "./sidebar-field";
import { WorkspaceField } from "./workspace-switcher";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";

import { writeLocalStorage } from "@/lib/safe-storage";

const LAST_PROJECT_STORAGE_KEY = "uncoil.lastProjectId";
export const ALL_PROJECTS_HREF = "/dashboard/projects";

type SwitcherProject = { _id: string; name: string };
const TONE = { bad: "!text-[#ff8a8a]", good: "!text-[#5be3a0]", dim: "!text-[#9a9a9a]" };
const rowClass = "relative flex h-8 w-full cursor-pointer items-center gap-2 px-2.5 py-0 font-mono text-[12px] normal-case !text-[#dedede] outline-none hover:bg-[#1f1f1f] hover:!text-white focus:bg-[#1f1f1f] focus:!text-white max-[700px]:h-10";
const currentClass = "bg-[#1f1f1f] font-semibold !text-white before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-[#f4d44d]";

/** One line of the list: an item of the open menu, or a plain link when the list stands open in the sidebar. */
function Row({ menu, href, current = false, onPick, children }: { menu: boolean; href: string; current?: boolean; onPick: () => void; children: ReactNode }) {
  const look = cn(rowClass, current && currentClass);
  const link = <Link href={href} onClick={onPick} aria-current={current ? "page" : undefined} className={menu ? undefined : look}>{children}</Link>;
  // The item merges its own look with this one, so the classes go on it and not on the link inside.
  return menu ? <DropdownMenuItem asChild className={look}>{link}</DropdownMenuItem> : link;
}

function Line({ menu }: { menu: boolean }) {
  return menu ? <DropdownMenuSeparator className="mx-0 my-1.5 bg-white/15" /> : <hr className="my-1.5 border-t border-white/15" />;
}

/** All projects, then every project by name with its state in words, then New project. */
function ProjectList({ menu, projects, loading, overview, currentProjectId, onAllProjects, showSample, onPick }: {
  menu: boolean;
  projects: SwitcherProject[];
  loading: boolean;
  overview: ProjectsOverview | undefined;
  currentProjectId?: string;
  onAllProjects: boolean;
  showSample: boolean;
  onPick: (projectId?: string) => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const numbers = useMemo(() => new Map((overview?.projects ?? []).map((item) => [item.projectId, item])), [overview]);
  const { failing, rest } = menuProjects(projects, numbers, query);

  function onFindKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") return;
    // The menu jumps to items by letter, which would take the focus away while typing.
    event.stopPropagation();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      list.current?.querySelector<HTMLElement>("a")?.focus();
    }
    const first = failing[0] ?? rest[0];
    if (event.key === "Enter" && query.trim() && first) { onPick(first._id); router.push(`/dashboard/${first._id}`); }
  }

  const row = (project: SwitcherProject) => {
    const state = overview ? menuState(numbers.get(project._id), overview.now) : null;
    return (
      <Row key={project._id} menu={menu} href={`/dashboard/${project._id}`} current={project._id === currentProjectId} onPick={() => onPick(project._id)}>
        <span className="min-w-0 flex-1 truncate" title={project.name}>{project.name}</span>
        {state ? <span className={cn("shrink-0 text-[11px] font-normal", TONE[state.tone])}>{state.text}</span> : null}
      </Row>
    );
  };

  return (
    <>
      {projects.length >= MANY_PROJECTS ? (
        <label className="mx-2 mb-2 mt-0.5 flex h-[30px] items-center gap-2 border border-white/30 bg-[#0b0b0b] px-2 focus-within:border-[#f4d44d] max-[700px]:h-10">
          <Search className="size-[13px] shrink-0 text-[#9a9a9a]" aria-hidden />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={onFindKey} placeholder="Type a name" aria-label="Find a project by name"
            className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-white outline-none placeholder:text-[#9a9a9a] max-[700px]:text-[16px]" />
        </label>
      ) : null}
      <Row menu={menu} href={ALL_PROJECTS_HREF} current={onAllProjects} onPick={() => onPick()}>
        <LayoutGrid className="!size-[15px] shrink-0" aria-hidden />
        <span>All projects</span>
      </Row>
      <Line menu={menu} />
      <div ref={list} className={cn("overflow-y-auto", menu ? "max-h-[50vh]" : "max-h-[max(8rem,calc(100dvh-460px))]")}>
        {projects.length === 0 && !loading ? <p className="px-2.5 py-1.5 font-mono text-[12px] !text-[#9a9a9a]">No projects yet. Use New project below to start.</p> : null}
        {projects.length > 0 && !failing.length && !rest.length ? <p className="px-2.5 py-1.5 font-mono text-[12px] !text-[#9a9a9a]">No project with that name.</p> : null}
        {failing.map(row)}
        {failing.length && rest.length ? <Line menu={menu} /> : null}
        {rest.map(row)}
        {showSample && !query.trim() ? (
          <Row menu={menu} href={DEMO_BASE_PATH} onPick={() => onPick()}>
            <span className="min-w-0 flex-1 truncate !text-[#9a9a9a]">Sample project</span>
            <span className="shrink-0 text-[11px] !text-[#9a9a9a]">view only</span>
          </Row>
        ) : null}
      </div>
      <Line menu={menu} />
      <Row menu={menu} href="/onboarding/project" onPick={() => onPick()}>
        <Plus className="!size-[15px] shrink-0" aria-hidden />
        <span>New project</span>
      </Row>
    </>
  );
}

export function ProjectSwitcher({
  isCollapsed = false,
  previewProjectName,
  synthetic = false,
  standing = false,
  range = null,
}: {
  isCollapsed?: boolean;
  previewProjectName?: string;
  synthetic?: boolean;
  /** On the All projects page the list stands open in the sidebar. */
  standing?: boolean;
  /** The time picked on the All projects page, so the menu and the page show the same counts. */
  range?: OverviewRange | null;
}) {
  const router = useRouter();
  const params = useParams();
  const currentProjectId = params?.projectId as string | undefined;
  const [open, setOpen] = useState(false);
  const [folded, setFolded] = useState<boolean | null>(null);
  const [sampleHidden, setSampleHidden] = useSampleProjectHidden();

  const projectsResult = useQuery(api.projects.getProjectsByUserOrOrg, synthetic ? "skip" : undefined);
  const projects = useMemo(() => projectsResult ?? [], [projectsResult]);
  const inline = standing && !isCollapsed && !synthetic;
  // Without a project there is nothing to list, so it stays closed until someone opens it.
  const isFolded = folded ?? projects.length === 0;
  const shownInline = inline && !isFolded;
  const { data: overview } = useProjectsOverview(projects.map((project) => project._id), range, !synthetic && (open || shownInline));

  const selectedProject = projects.find((project) => project._id === currentProjectId) ?? null;
  // Pages outside a project (the project list, workspace settings) show the whole workspace, not the name of one project.
  const showsAll = !previewProjectName && !selectedProject && projects.length > 0;
  const label = previewProjectName ?? selectedProject?.name ?? (showsAll ? "All projects" : projectsResult || synthetic ? "No projects" : "Loading…");

  function onPick(projectId?: string) {
    setOpen(false);
    if (projectId) writeLocalStorage(LAST_PROJECT_STORAGE_KEY, projectId);
  }

  useEffect(() => {
    function openProjectSwitcher() { setOpen(true); setFolded(false); }
    window.addEventListener("uncoil:open-project-switcher", openProjectSwitcher);
    return () => window.removeEventListener("uncoil:open-project-switcher", openProjectSwitcher);
  }, []);

  const list = (menu: boolean) => (
    <ProjectList menu={menu} projects={projects} loading={!projectsResult} overview={overview} currentProjectId={currentProjectId} onAllProjects={standing} showSample={!sampleHidden} onPick={onPick} />
  );

  if (inline) {
    return (
      <div>
        <WorkspaceField />
        <SidebarField label="Project" value={label} aria-expanded={shownInline} data-state={shownInline ? "open" : "closed"} onClick={() => setFolded(!isFolded)} className="-mt-px" />
        {shownInline ? <nav aria-label="Projects" className="border border-t-0 border-white/40 bg-[#111] py-1.5 shadow-[5px_5px_0_#000]">{list(false)}</nav> : null}
      </div>
    );
  }

  return (
    <div className="w-full">
      {isCollapsed || synthetic ? null : <WorkspaceField />}
      <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
        <DropdownMenuTrigger asChild>
          {isCollapsed ? (
            <button type="button" aria-label={`Switch project. Current: ${label}`} title={label} className="flex size-10 items-center justify-center border border-white/15 bg-[#141414] font-mono text-[13px] font-semibold uppercase !text-[#f4d44d] outline-none transition-colors hover:border-white/40 focus-visible:border-white/60">
              {showsAll ? <LayoutGrid className="size-4" aria-hidden /> : label.slice(0, 1)}
            </button>
          ) : (
            <SidebarField label="Project" value={label} aria-label={`Switch project. Current: ${label}`} className="-mt-px" />
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          side={isCollapsed ? "right" : "bottom"}
          sideOffset={isCollapsed ? 12 : -1}
          collisionPadding={8}
          className={cn("max-h-[80vh] overflow-y-auto border-white/40 bg-[#111] px-0 py-1.5 shadow-[5px_5px_0_#000]", isCollapsed || synthetic ? "w-64" : "w-[var(--radix-dropdown-menu-trigger-width)]")}
        >
          {synthetic ? (
            <>
              <DropdownMenuLabel>Projects</DropdownMenuLabel>
              <DropdownMenuItem disabled>Sample project · view only</DropdownMenuItem>
              <DropdownMenuItem onClick={() => router.push("/dashboard")}>My projects</DropdownMenuItem>
              <DropdownMenuItem onClick={() => { setSampleHidden(true); router.push("/dashboard"); }}>Hide sample project</DropdownMenuItem>
              <DropdownMenuItem onClick={() => window.location.assign("https://www.uncoil.dev/cloud")}>Build a real project</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => router.push("/onboarding/project")} className="gap-2.5 normal-case">
                <Plus className="size-4" />
                <span>New project</span>
              </DropdownMenuItem>
            </>
          ) : list(true)}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
