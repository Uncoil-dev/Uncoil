export type LiveFacts = { release: string; date: string; stars: number | null };

/** The latest release and star count of the public repository, or null when GitHub cannot be reached. */
export async function getLiveFacts(): Promise<LiveFacts | null> {
  try {
    const opts = { headers: { Accept: "application/vnd.github+json" }, next: { revalidate: 3600 } };
    const [rel, repo] = await Promise.all([
      fetch("https://api.github.com/repos/Uncoil-dev/Uncoil/releases/latest", opts),
      fetch("https://api.github.com/repos/Uncoil-dev/Uncoil", opts),
    ]);
    if (!rel.ok) return null;
    const r = (await rel.json()) as { tag_name?: string; published_at?: string };
    if (!r.tag_name || !r.published_at) return null;
    const stars = repo.ok ? ((await repo.json()) as { stargazers_count?: number }).stargazers_count ?? null : null;
    return { release: r.tag_name, date: new Date(r.published_at).toISOString().slice(0, 10), stars };
  } catch {
    return null;
  }
}
