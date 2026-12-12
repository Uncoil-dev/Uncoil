export type SidebarLeaf = { title: string; href: string; external?: boolean; badge?: "New" };

/** Links under Observe. Costs needs a real project or the demo; the playground has no costs page. */
export function observeLeaves({
  liveProject,
  demo,
  synthetic,
  showSessions,
  href,
}: {
  liveProject: boolean;
  demo: boolean;
  synthetic: boolean;
  showSessions: boolean;
  href: (view: string) => string;
}): SidebarLeaf[] {
  return [
    { title: "Tracing", href: href("tracing") },
    ...(liveProject || demo ? [{ title: "Topics", href: href("topics") }] : []),
    ...(liveProject ? [{ title: "Failures", href: href("failures"), badge: "New" as const }] : []),
    ...(liveProject ? [{ title: "Steps", href: href("steps") }] : []),
    ...(liveProject || demo ? [{ title: "Costs", href: href("costs") }] : []),
    ...(liveProject ? [{ title: "Coding agents", href: href("coding-agents") }] : []),
    ...(synthetic || demo ? [{ title: "Explore", href: href("explore") }] : []),
    ...(showSessions ? [{ title: "Sessions", href: href("sessions") }] : []),
    { title: "Users", href: href("users") },
    { title: "Alerts", href: href("alerts"), badge: "New" as const },
  ];
}

/**
 * Until a project's key has sent its first run, every page past Tracing would be empty, so the menu
 * keeps only Tracing. The rest returns on its own once data arrives.
 */
export function trimForFirstRun(leaves: SidebarLeaf[], hasFirstRun: boolean): SidebarLeaf[] {
  return hasFirstRun ? leaves : leaves.filter((leaf) => leaf.title === "Tracing");
}

const VISITOR_LOCKED = new Set(["account", "project", "manage", "help"]);

/** In the demo shown inside a marketing page, sidebar parts that lead away from the sample project stay visible but can't be clicked. */
export function lockedForVisitors({ demo, framed, part }: { demo: boolean; framed: boolean; part: string }) {
  return demo && framed && VISITOR_LOCKED.has(part);
}
