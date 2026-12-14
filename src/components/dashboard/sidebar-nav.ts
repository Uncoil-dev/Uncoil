export type SidebarLeaf = { title: string; href: string; external?: boolean; badge?: "New" };

/** Links under Observe. Costs needs a real project or the demo; the playground has no costs page. */
export function observeLeaves({
  liveProject,
  demo,
  synthetic,
  href,
}: {
  liveProject: boolean;
  demo: boolean;
  synthetic: boolean;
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
    { title: "Sessions", href: href("sessions") },
    { title: "Users", href: href("users") },
    { title: "Alerts", href: href("alerts"), badge: "New" as const },
  ];
}

const VISITOR_LOCKED = new Set(["account", "project", "manage", "help"]);

/** In the demo shown inside a marketing page, sidebar parts that lead away from the sample project stay visible but can't be clicked. */
export function lockedForVisitors({ demo, framed, part }: { demo: boolean; framed: boolean; part: string }) {
  return demo && framed && VISITOR_LOCKED.has(part);
}

/** Which edges of a scroll box have hidden content, so the sidebar can fade only those edges. */
export function scrollFades({ scrollTop, scrollHeight, clientHeight }: { scrollTop: number; scrollHeight: number; clientHeight: number }) {
  return { top: scrollTop > 1, bottom: scrollHeight - clientHeight - scrollTop > 1 };
}
