/** Address-safe slug for a new workspace. A short random tail keeps two workspaces with the same name from clashing. */
export function workspaceSlug(name: string, tail = Math.random().toString(36).slice(2, 6)): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${base || "workspace"}-${tail}`;
}
