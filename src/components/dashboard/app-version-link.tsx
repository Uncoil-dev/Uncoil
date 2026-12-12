const RELEASES_URL = "https://github.com/Uncoil-dev/Uncoil/releases";

/** Version number shown in the sidebar footer; empty or malformed values render nothing. */
export function appVersionHref(version: string | undefined): string | null {
  return version && /^v\d+\.\d+\.\d+$/.test(version) ? `${RELEASES_URL}/tag/${version}` : null;
}

/** The deployed release, linked to its GitHub release page. The value is baked in at build time. */
export function AppVersionLink({ version = process.env.NEXT_PUBLIC_UNCOIL_VERSION }: { version?: string }) {
  const href = appVersionHref(version);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      title="Release notes on GitHub"
      className="font-mono text-[11px] !text-[#6f6f6f] outline-none transition-colors hover:!text-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-white/55"
    >
      {version}
    </a>
  );
}
