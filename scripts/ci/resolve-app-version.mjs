#!/usr/bin/env node
// Prints NEXT_PUBLIC_UNCOIL_VERSION=<tag> for the build, so the app can show
// which GitHub release it was built from. Picks the newest published release
// whose tag is at or behind the commit being built; without a commit it takes
// the newest release. Any failure prints an empty value and exits 0, so a
// GitHub outage never breaks a deploy.
const REPO = "Uncoil-dev/Uncoil";

async function getJson(url, fetchImpl) {
  const res = await fetchImpl(url, { headers: { accept: "application/vnd.github+json", "user-agent": "uncoil-build" } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

export async function resolveAppVersion({ commit, fetchImpl = fetch } = {}) {
  try {
    const releases = (await getJson(`https://api.github.com/repos/${REPO}/releases?per_page=10`, fetchImpl)).filter(
      (r) => !r.draft && !r.prerelease && /^v\d+\.\d+\.\d+$/.test(r.tag_name),
    );
    if (!commit) return releases[0]?.tag_name ?? "";
    for (const release of releases) {
      const cmp = await getJson(
        `https://api.github.com/repos/${REPO}/compare/${release.tag_name}...${commit}`,
        fetchImpl,
      );
      if (cmp.status === "ahead" || cmp.status === "identical") return release.tag_name;
    }
    return "";
  } catch {
    return "";
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const version = await resolveAppVersion({ commit: process.env.SOURCE_COMMIT?.trim() || undefined });
  console.log(`NEXT_PUBLIC_UNCOIL_VERSION=${version}`);
}
