"use client";

import { useEffect, useState } from "react";

const RELEASES_URL = "https://github.com/Uncoil-dev/Uncoil/releases";

/** Release page for a vX.Y.Z tag; empty or malformed values give null. */
export function appVersionHref(version: string | undefined | null): string | null {
  return version && /^v\d+\.\d+\.\d+$/.test(version) ? `${RELEASES_URL}/tag/${version}` : null;
}

/**
 * The newest GitHub release plus a Beta tag. Starts from the version baked in at build time,
 * then asks /api/version (cached five minutes) so a new release shows without a redeploy.
 */
export function AppVersionLink({
  version: built = process.env.NEXT_PUBLIC_UNCOIL_VERSION,
  tone = "dark",
}: {
  version?: string;
  tone?: "dark" | "night";
}) {
  const [version, setVersion] = useState<string | undefined>(built);
  useEffect(() => {
    let live = true;
    fetch("/api/version")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { version?: string | null } | null) => {
        if (live && d?.version) setVersion(d.version);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const href = appVersionHref(version);
  if (!href) return null;
  const dark = tone === "dark";
  return (
    <span className="inline-flex items-center gap-2">
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        title="Release notes on GitHub"
        className={
          dark
            ? "font-mono text-[11px] !text-[#6f6f6f] outline-none transition-colors hover:!text-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-white/55"
            : "hover:text-[#eceae3] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#eceae3]/55"
        }
      >
        {version}
      </a>
      <span
        title="Uncoil is in beta"
        className={`bg-[#f4d44d] px-1 font-mono text-[9px] uppercase leading-[14px] tracking-[0.11em] text-black`}
      >
        Beta
      </span>
    </span>
  );
}
