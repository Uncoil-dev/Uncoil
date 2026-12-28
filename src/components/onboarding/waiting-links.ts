/** A support mailto whose subject and body carry the project id and region, so support can look it up at once. */
export function supportMailto(projectId: string, regionName: string): string {
  const subject = "Uncoil setup help: no traces yet";
  const body = `Project ID: ${projectId || "unknown"}\nRegion: ${regionName}\n\nI have not seen my first trace yet. What I tried:\n`;
  return `mailto:support@uncoil.dev?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
