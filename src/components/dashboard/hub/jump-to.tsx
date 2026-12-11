"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

const LAST_PROJECT_STORAGE_KEY = "uncoil.lastProjectId";

type HubProject = { _id: string; name: string };

export type JumpTile = { key: string; label: string; hint: string; href: string };

/** The project the shortcuts point at: the last one opened if it is still in the list, else the first. */
export function pickProject(projects: readonly HubProject[], lastId: string | null): HubProject | null {
  return projects.find((p) => p._id === lastId) ?? projects[0] ?? null;
}

/** Docs always work; billing and invites belong to a project, so they appear once there is one. */
export function jumpTiles(project: HubProject | null): JumpTile[] {
  const tiles: JumpTile[] = [{ key: "docs", label: "Docs", hint: "Setup guides and the SDK reference", href: "/docs" }];
  if (project) {
    const base = `/dashboard/${encodeURIComponent(project._id)}`;
    tiles.push(
      { key: "billing", label: "Billing & plan", hint: `Usage and plan for ${project.name}`, href: `${base}/billing` },
      { key: "invite", label: "Invite your team", hint: `Add people to ${project.name}`, href: `${base}/settings?tab=members` },
    );
  }
  return tiles;
}

const subscribeNothing = () => () => {};

function readLastProjectId(): string | null {
  try {
    return window.localStorage.getItem(LAST_PROJECT_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function JumpTo({ projects }: { projects: HubProject[] }) {
  const lastId = useSyncExternalStore(subscribeNothing, readLastProjectId, () => null);
  const tiles = jumpTiles(pickProject(projects, lastId));

  return (
    <section aria-labelledby="hub-jump-to" className="border border-[#1F242C] bg-[#0E1115] p-4">
      <h2 id="hub-jump-to" className="mb-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[#6B7380]">
        Jump to
      </h2>
      <div className="grid gap-2 sm:grid-cols-3">
        {tiles.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            className="group border border-[#1F242C] bg-[#111418] px-3 py-2.5 transition-colors hover:border-[#F4D44D] focus-visible:border-[#F4D44D] focus-visible:outline-none"
          >
            <span className="flex items-center justify-between text-[13px] text-[#E6E9EE]">
              {t.label}
              <span aria-hidden className="font-mono text-[#6B7380] transition-colors group-hover:text-[#F4D44D]">→</span>
            </span>
            <span className="mt-0.5 block text-[12px] text-[#8B93A1]">{t.hint}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
