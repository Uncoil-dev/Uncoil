import type { Tag } from "@markdoc/markdoc";
import { slugifyBlogHeading } from "@/lib/markdoc-blog";

export type Part = { id: string; title: string; words: number };

function text(node: unknown): string {
  if (typeof node === "string") return node;
  if (!node || typeof node !== "object") return "";
  const n = node as { children?: unknown[]; attributes?: Record<string, unknown> };
  return (n.children ?? []).map(text).join(" ");
}

/** Words per top-level part of the article, split at its second-level headings. */
export function articleParts(content: Tag): Part[] {
  const parts: Part[] = [];
  for (const child of content.children ?? []) {
    const node = child as Tag;
    if (node && typeof node === "object" && node.name === "h2") {
      const title = text(node).replace(/\s+/g, " ").trim();
      parts.push({ id: (node.attributes?.id as string) || slugifyBlogHeading(title), title, words: 0 });
    } else if (parts.length) {
      parts[parts.length - 1].words += text(node).split(/\s+/).filter(Boolean).length;
    }
  }
  return parts;
}
