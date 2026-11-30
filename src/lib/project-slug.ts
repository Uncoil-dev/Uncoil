const MAX_SLUG_BASE_LENGTH = 48;

/** Turns a project name into the readable part of its slug; a random suffix is added by the caller. */
export function projectSlugBase(name: string) {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, MAX_SLUG_BASE_LENGTH)
    .replace(/^-+|-+$/g, "");

  return slug || "project";
}
