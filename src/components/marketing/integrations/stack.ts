import type { ArtName } from "@/components/marketing/home/rounds/stack-art";

// Shared with the browser: no guide content here, only groups and the matcher. The tiles
// themselves are built on the server in tiles.ts, so guide snippets never reach the client bundle.

/** The groups the stack finder sorts tools into, each with its own pixel icon. */
export const GROUPS = [
  { id: "frameworks", label: "Agent frameworks", art: "agent" },
  { id: "models", label: "Model providers", art: "model" },
  { id: "standards", label: "SDKs and standards", art: "spans" },
  { id: "alerts", label: "Alerts", art: "bell" },
  { id: "coding", label: "Coding agents", art: "terminal" },
] as const satisfies readonly { id: string; label: string; art: ArtName }[];

export type GroupId = (typeof GROUPS)[number]["id"];
export type Tile = { name: string; href: string; group: GroupId };

/** Case- and punctuation-blind match, so "nextjs", "next.js" and "Next" all find Next.js. */
const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export function matches(tile: Tile, query: string, group: GroupId | "all") {
  if (group !== "all" && tile.group !== group) return false;
  const q = fold(query);
  return !q || fold(tile.name).includes(q);
}
