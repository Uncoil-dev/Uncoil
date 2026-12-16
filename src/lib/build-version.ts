/** True when the server runs a different build than the tab loaded. Unknown ids never prompt. */
export function isNewBuild(loaded: string | undefined, deployed: unknown): boolean {
  return Boolean(loaded) && typeof deployed === "string" && deployed !== "" && deployed !== loaded;
}

/** True for the errors a browser raises when a script chunk of an older build no longer exists on the server. */
export function isChunkLoadFailure(reason: unknown): boolean {
  const text = reason instanceof Error ? `${reason.name} ${reason.message}` : typeof reason === "string" ? reason : "";
  return /ChunkLoadError|Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i.test(text);
}
