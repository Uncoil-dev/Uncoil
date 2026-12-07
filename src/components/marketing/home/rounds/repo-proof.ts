// Real numbers for the proof strip: stars and the latest releases of the public repository, read
// from the GitHub API and cached for an hour. When GitHub cannot be reached the strip leaves the
// numbers out instead of showing made-up ones.

export const REPO_URL = "https://github.com/Uncoil-dev/Uncoil";

export type Release = { tag: string; date: string; changes: number; url: string };
export type RepoProof = { stars: number | null; releases: Release[] };

type ApiRelease = { tag_name: string; published_at: string; body: string | null; html_url: string; draft?: boolean };

/** "Dec 6" for an ISO time, in UTC so the server and the browser agree. */
export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** One release per published entry, with the number of pull requests its notes list. */
export function toReleases(list: readonly ApiRelease[]): Release[] {
  return list
    .filter((r) => !r.draft && r.published_at)
    .map((r) => ({ tag: r.tag_name, date: shortDate(r.published_at), changes: (r.body ?? "").split("\n").filter((l) => /^\* .+ in https:\/\/github\.com\/.+\/pull\/\d+/.test(l.trim())).length, url: r.html_url }));
}

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/Uncoil-dev/Uncoil${path}`, { headers: { Accept: "application/vnd.github+json" }, next: { revalidate: 3600 } });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export async function loadRepoProof(): Promise<RepoProof> {
  const [repo, releases] = await Promise.all([getJson<{ stargazers_count: number }>(""), getJson<ApiRelease[]>("/releases?per_page=6")]);
  return { stars: repo?.stargazers_count ?? null, releases: releases ? toReleases(releases) : [] };
}
