/** The region whose address this is, however it is spelled (capitals, port, path, http, trailing dot), or undefined for a custom host. */
export function regionOfHost<R extends string>(host: string, regionHosts: Record<R, string>): R | undefined {
  const name = (url: string) => {
    try { return new URL(url).hostname.replace(/\.$/, ""); } catch { return undefined; }
  };
  const wanted = name(host);
  return wanted === undefined ? undefined : (Object.keys(regionHosts) as R[]).find((region) => name(regionHosts[region]) === wanted);
}
