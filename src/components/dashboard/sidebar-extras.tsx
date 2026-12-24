"use client";

import { Check, Pin, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { cn } from "@/lib/utils";

const EVENT = "uncoil:sidebar-extras";
const pinsKey = (projectId: string) => `uncoil.sidebar.pins.${projectId}`;
const recentsKey = (projectId: string) => `uncoil.sidebar.recents.${projectId || "none"}`;
const setupKey = (projectId: string) => `uncoil.sidebar.setupDismissed.${projectId}`;

function read(key: string) {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function write(key: string, value: string) {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

function useStored(key: string) {
  return useSyncExternalStore(subscribe, () => read(key), () => "");
}

/** Pinned page links (href + title), remembered per project in this browser. */
export type Pin = { href: string; title: string };

function parsePins(raw: string): Pin[] {
  try {
    const list = JSON.parse(raw || "[]");
    if (!Array.isArray(list)) return [];
    return list.filter((p): p is Pin => typeof p?.href === "string" && typeof p?.title === "string").slice(0, 8);
  } catch {
    return [];
  }
}

export function usePins(projectId: string) {
  const raw = useStored(pinsKey(projectId));
  const pins = parsePins(raw);
  function toggle(pin: Pin) {
    const next = pins.some((p) => p.href === pin.href) ? pins.filter((p) => p.href !== pin.href) : [...pins, pin].slice(-8);
    write(pinsKey(projectId), next.length ? JSON.stringify(next) : "");
  }
  return { pins, toggle, isPinned: (href: string) => pins.some((p) => p.href === href) };
}

/** The pages visited most recently in this project, newest first, remembered in this browser. */
export type Recent = { href: string; title: string; section: string };
const MAX_RECENTS = 5;

function parseRecents(raw: string): Recent[] {
  try {
    const list = JSON.parse(raw || "[]");
    if (!Array.isArray(list)) return [];
    return list
      .filter((r): r is Recent => typeof r?.href === "string" && typeof r?.title === "string" && typeof r?.section === "string")
      .slice(0, MAX_RECENTS);
  } catch {
    return [];
  }
}

export function useRecents(projectId: string) {
  const raw = useStored(recentsKey(projectId));
  const recents = parseRecents(raw);
  return { recents };
}

/** Puts a page at the top of the project's recents; reads storage fresh so callers never act on stale lists. */
export function recordRecent(projectId: string, entry: Recent) {
  const current = parseRecents(read(recentsKey(projectId)));
  if (current[0]?.href === entry.href) return;
  const next = [entry, ...current.filter((r) => r.href !== entry.href)].slice(0, MAX_RECENTS);
  write(recentsKey(projectId), JSON.stringify(next));
}

const closedSectionsKey = "uncoil.sidebar.closedSections";

/** Sidebar groups the person folded shut, remembered in this browser. */
export function useClosedSections() {
  const raw = useStored(closedSectionsKey);
  let closed: string[] = [];
  try {
    const list = JSON.parse(raw || "[]");
    if (Array.isArray(list)) closed = list.filter((id): id is string => typeof id === "string");
  } catch {}
  function toggle(id: string) {
    const current = (() => {
      try {
        const list = JSON.parse(read(closedSectionsKey) || "[]");
        return Array.isArray(list) ? (list as string[]) : [];
      } catch {
        return [];
      }
    })();
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    write(closedSectionsKey, next.length ? JSON.stringify(next) : "");
  }
  return { closed, toggle };
}

const sectionLabel = "px-4 pb-1 pt-3 font-mono text-[10px] uppercase tracking-[0.08em] text-white/35";
const rowClass =
  "relative flex h-8 items-center gap-2 px-4 font-mono text-[12px] !text-[#a0a0a0] outline-none transition-colors hover:!bg-[#181818] hover:!text-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-white/55";

export function PinButton({ pinned, title, onToggle }: { pinned: boolean; title: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-label={pinned ? `Unpin ${title}` : `Pin ${title}`}
      aria-pressed={pinned}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle();
      }}
      className={cn(
        "absolute right-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-white/55",
        pinned ? "!text-[#f4d44d]" : "!text-white/40 opacity-0 hover:!text-white focus-visible:opacity-100 group-hover/row:opacity-100",
      )}
    >
      <Pin className={cn("size-3.5", pinned && "fill-current")} />
    </button>
  );
}

export function PinnedSection({
  pins,
  pathname,
  onToggle,
  onNavClick,
}: {
  pins: Pin[];
  pathname: string;
  onToggle: (pin: Pin) => void;
  onNavClick: () => void;
}) {
  if (!pins.length) return null;
  return (
    <div className="pb-1">
      <div className={sectionLabel}>Pinned</div>
      {pins.map((pin) => (
        <div key={pin.href} className="group/row relative">
          <Link
            href={pin.href}
            onClick={onNavClick}
            aria-current={pathname === pin.href.split("?")[0] ? "page" : undefined}
            className={cn(rowClass, "pr-9", pathname === pin.href.split("?")[0] && "!bg-[#1c1c1c] !text-white")}
          >
            <span className="truncate">{pin.title}</span>
          </Link>
          <PinButton pinned title={pin.title} onToggle={() => onToggle(pin)} />
        </div>
      ))}
    </div>
  );
}

type SavedView = { _id: string; name: string; target: "traces" | "steps"; shared: boolean };

/** Loads the project's saved views once per project; null while loading or when unavailable. */
export function useSavedViews(projectId: string, enabled: boolean) {
  const [state, setState] = useState<{ projectId: string; views: SavedView[] } | null>(null);
  useEffect(() => {
    if (!enabled || !projectId) return;
    const controller = new AbortController();
    fetch(`/api/projects/${encodeURIComponent(projectId)}/saved-views`, { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<SavedView[]>) : null))
      .then((views) => {
        if (views && !controller.signal.aborted) setState({ projectId, views });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [projectId, enabled]);
  return state && state.projectId === projectId ? state.views : null;
}

export function SavedViewsSection({
  views,
  projectId,
  onNavClick,
}: {
  views: SavedView[];
  projectId: string;
  onNavClick: () => void;
}) {
  if (!views.length) return null;
  return (
    <div className="pb-1">
      <div className={sectionLabel}>Saved views</div>
      {views.slice(0, 5).map((view) => (
        <Link
          key={view._id}
          href={`/dashboard/${projectId}/${view.target === "traces" ? "tracing" : "steps"}?savedView=${encodeURIComponent(view._id)}`}
          onClick={onNavClick}
          className={rowClass}
        >
          <span className="truncate">{view.name}</span>
          <span className="ml-auto shrink-0 text-[10px] text-white/30">{view.shared ? "team" : view.target === "steps" ? "steps" : ""}</span>
        </Link>
      ))}
    </div>
  );
}

const failedSeenKey = (projectId: string) => `uncoil.sidebar.failedRunSeen.${projectId}`;

/** Ticks "Find what broke" in the first-5-minutes box. Called when a failed run is opened, however the person got there. */
export function markFailedRunSeen(projectId: string) {
  if (read(failedSeenKey(projectId)) !== "1") write(failedSeenKey(projectId), "1");
}

/**
 * Tracing keeps its filters and open run in its own state and only reads the address when it loads. A link to
 * another view of the page someone is already on would change the address and leave the old run open, so load it.
 */
export function loadIfSamePage(event: { preventDefault: () => void }, href: string, location: Pick<Location, "href" | "pathname" | "assign">) {
  if (new URL(href, location.href).pathname !== location.pathname) return;
  event.preventDefault();
  location.assign(href);
}

export function FinishSetupCard({
  projectId,
  tracingHref,
  alertsHref,
  onNavClick,
}: {
  projectId: string;
  tracingHref: string;
  alertsHref: string;
  onNavClick: () => void;
}) {
  const project = useQuery(api.projects.getProjectById, projectId ? { projectId: projectId as Id<"projects"> } : "skip");
  const hasAlert = useQuery(api.alertRules.hasAny, projectId ? { projectId: projectId as Id<"projects"> } : "skip");
  if (!project) return null;
  return (
    <FinishSetupView
      projectId={projectId}
      hasKey={Boolean(project.apiKeyCreatedAt) && project.apiKeyStatus !== "revoked"}
      hasTrace={Boolean(project.apiKeyLastUsedAt)}
      hasAlert={Boolean(hasAlert)}
      tracingHref={tracingHref}
      alertsHref={alertsHref}
      onNavClick={onNavClick}
    />
  );
}

/**
 * The first five minutes in Uncoil as four steps, each one part of the everyday loop: connect,
 * see a run, find what broke, get told next time. The next step to do says what it gives you.
 */
export function FinishSetupView({
  projectId,
  hasKey,
  hasTrace,
  hasAlert,
  tracingHref,
  alertsHref,
  onNavClick,
}: {
  projectId: string;
  hasKey: boolean;
  hasTrace: boolean;
  hasAlert: boolean;
  tracingHref: string;
  alertsHref: string;
  onNavClick: () => void;
}) {
  const dismissed = useStored(setupKey(projectId)) === "1";
  const failedSeen = useStored(failedSeenKey(projectId)) === "1";
  if (dismissed) return null;
  const errorsHref = `${tracingHref}${tracingHref.includes("?") ? "&" : "?"}status=error`;
  const steps = [
    { id: "connect", label: "Connect your agent", why: "One prompt in Claude Code or Cursor does it.", done: hasKey || hasTrace, href: `/dashboard/${projectId}/quickstart` },
    { id: "run", label: "See your first run", why: "Every step, what it cost and how long it took.", done: hasTrace, href: tracingHref },
    { id: "broke", label: "Find what broke", why: "Failed runs open on the step that failed, with a fix to hand to your agent.", done: failedSeen, href: hasTrace ? errorsHref : "/demo/project/tracing?status=error" },
    { id: "alert", label: "Get told next time", why: "An alert when runs fail or spend jumps.", done: hasAlert, href: alertsHref },
  ];
  const doneCount = steps.filter((step) => step.done).length;
  if (doneCount === steps.length) return null;
  const next = steps.find((step) => !step.done);
  return (
    <div className="mx-3 mb-2 mt-1 border border-white/10 bg-[#141414]">
      <div className="flex items-center justify-between px-3 pt-2.5">
        <span className="font-mono text-[11px] font-semibold text-white">Your first 5 minutes</span>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] text-white/40">
            {doneCount}/{steps.length}
          </span>
          <button
            type="button"
            aria-label="Hide your first 5 minutes"
            onClick={() => write(setupKey(projectId), "1")}
            className="!text-white/40 outline-none hover:!text-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-white/55"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>
      <div className="mx-3 mt-2 flex h-1 gap-0.5" aria-hidden>
        {steps.map((step) => (
          <span key={step.id} className={cn("flex-1", step.done ? "bg-[#f4d44d]" : "bg-white/10")} />
        ))}
      </div>
      <ul className="py-1.5">
        {steps.map((step) => {
          const isNext = step === next;
          return (
            <li key={step.id}>
              <Link
                href={step.href}
                onClick={(event) => {
                  if (step.id === "broke") write(failedSeenKey(projectId), "1");
                  loadIfSamePage(event, step.href, window.location);
                  onNavClick();
                }}
                className={cn(
                  "flex items-start gap-2 px-3 py-1.5 font-mono text-[11px] outline-none hover:!bg-[#1c1c1c] focus-visible:outline focus-visible:outline-1 focus-visible:outline-white/55",
                  step.done ? "!text-white/35 line-through" : isNext ? "!text-white" : "!text-[#d0d0d0]",
                )}
              >
                <span className={cn("mt-px flex size-3.5 shrink-0 items-center justify-center border", step.done ? "border-[#f4d44d] bg-[#f4d44d] !text-[#090909]" : isNext ? "border-[#f4d44d]" : "border-white/30")}>
                  {step.done ? <Check className="size-2.5" strokeWidth={3} /> : null}
                </span>
                <span>
                  {step.label}
                  {isNext ? <span className="mt-0.5 block font-sans text-[11px] leading-4 !text-white/55 no-underline">{step.why}</span> : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
