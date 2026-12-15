const LATEST_RELEASE_URL = "https://api.github.com/repos/Uncoil-dev/Uncoil/releases/latest";

/** Returns the tag of a published release such as "v0.21.0", or null for anything else. */
export function parseReleaseTag(payload: unknown): string | null {
  const tag = (payload as { tag_name?: unknown } | null)?.tag_name;
  return typeof tag === "string" && /^v\d+\.\d+\.\d+$/.test(tag) ? tag : null;
}

/** Newest published GitHub release, cached for five minutes. Null when GitHub is unreachable. */
export async function fetchLatestReleaseTag(fetchImpl: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await fetchImpl(LATEST_RELEASE_URL, {
      headers: { accept: "application/vnd.github+json", "user-agent": "uncoil-site" },
      next: { revalidate: 300 },
    });
    return res.ok ? parseReleaseTag(await res.json()) : null;
  } catch {
    return null;
  }
}
