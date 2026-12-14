import fs from "node:fs";
import path from "node:path";
import Markdoc, { type Node, type Tag } from "@markdoc/markdoc";
import { parse as parseYaml } from "yaml";

export type DocContentType = "reference" | "quickstart" | "guide" | "faq" | "self-hosting";
export type DocHeading = { id: string; title: string; level: 2 | 3 };
export type DocArticle = {
  slug: string;
  title: string;
  description: string;
  section: string;
  order: number;
  content: Tag;
  body: string;
  bodyText: string;
  headings: DocHeading[];
  contentType: DocContentType;
  canonicalUrl: string;
  lastUpdated?: string;
  sdkVersion?: string;
  apiVersion?: string;
  noindex: boolean;
  relatedDocs: string[];
  prerequisites: string[];
};
const directory = path.join(process.cwd(), "content", "docs");
const canonicalOrigin = "https://www.uncoil.dev";

function slugify(value: string) {
  return value.toLowerCase().trim().replace(/[^a-z0-9\s-]/g, "").replace(/\s+/g, "-").replace(/-+/g, "-");
}

function nodeText(node: Node): string {
  return node.type === "text" || node.type === "code" ? String(node.attributes.content ?? "") : Array.from(node.children).map(nodeText).join("");
}

function asString(data: Record<string, unknown>, key: string, filename: string) {
  const value = data[key];
  if (value !== undefined && (typeof value !== "string" || !value)) throw new Error(`${filename}: ${key} must be a non-empty string`);
  return value as string | undefined;
}

function asStringArray(data: Record<string, unknown>, key: string, filename: string) {
  const value = data[key];
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item)) throw new Error(`${filename}: ${key} must be an array of strings`);
  return value as string[];
}

/** Summary for a doc whose frontmatter has no description: the first prose paragraph, cut at a word boundary. */
function descriptionFromBody(body: string) {
  const paragraph = body.replace(/```[\s\S]*?```/g, "").split(/\n\s*\n/).map((block) => block.trim()).find((block) => block && !/^(#|\{%|[-*>|]|\d+\.)/.test(block));
  const text = (paragraph ?? "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*_]/g, "").replace(/\s+/g, " ").trim();
  if (text.length <= 155) return text;
  return `${text.slice(0, 155).replace(/\s+\S*$/, "")}...`;
}

function readArticle(filename: string): DocArticle {
  return parseDocSource(filename, fs.readFileSync(path.join(directory, filename), "utf8"));
}

export function parseDocSource(filename: string, source: string): DocArticle {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/);
  if (!match) throw new Error(`${filename}: expected Markdoc frontmatter`);
  const data = parseYaml(match[1]) as Record<string, unknown>;
  for (const field of ["slug", "title", "section"]) if (typeof data[field] !== "string" || !data[field]) throw new Error(`${filename}: missing ${field}`);
  const contentType = data.contentType === undefined ? "reference" : data.contentType;
  if (!["reference", "quickstart", "guide", "faq", "self-hosting"].includes(String(contentType))) throw new Error(`${filename}: invalid contentType`);
  if (data.order !== undefined && (typeof data.order !== "number" || !Number.isFinite(data.order))) throw new Error(`${filename}: order must be a finite number`);
  if (data.noindex !== undefined && typeof data.noindex !== "boolean") throw new Error(`${filename}: noindex must be boolean`);
  const description = asString(data, "description", filename) ?? descriptionFromBody(match[2].trim());
  if (!description) throw new Error(`${filename}: missing description and no body text to summarise`);
  const lastUpdated = asString(data, "lastUpdated", filename);
  const sdkVersion = asString(data, "sdkVersion", filename);
  const apiVersion = asString(data, "apiVersion", filename);
  const relatedDocs = asStringArray(data, "relatedDocs", filename);
  const prerequisites = asStringArray(data, "prerequisites", filename);
  const ast = Markdoc.parse(match[2].trim());
  const errors = Markdoc.validate(ast);
  if (errors.length) throw new Error(`${filename}: invalid Markdoc`);
  const body = match[2].trim();
  const headings: DocHeading[] = [];
  const usedHeadingIds = new Map<string, number>();
  for (const node of ast.walk()) {
    if (node.type !== "heading") continue;
    const level = node.attributes.level;
    if (level !== 2 && level !== 3) continue;
    const title = nodeText(node).trim();
    const baseId = slugify(title) || "section";
    const count = (usedHeadingIds.get(baseId) ?? 0) + 1;
    usedHeadingIds.set(baseId, count);
    const id = count === 1 ? baseId : `${baseId}-${count}`;
    headings.push({ title, level, id });
    node.attributes.id = id;
  }
  const content = Markdoc.transform(ast);
  if (!Markdoc.Tag.isTag(content)) throw new Error(`${filename}: invalid document root`);
  const bodyText = body.replace(/```[\s\S]*?```/g, " ").replace(/[`*_>#\[\]{}()]/g, " ").replace(/\s+/g, " ").trim();
  return { slug: data.slug as string, title: data.title as string, description, section: data.section as string, order: typeof data.order === "number" ? data.order : 0, content, body, bodyText, headings, contentType: contentType as DocContentType, canonicalUrl: `${canonicalOrigin}/docs/${data.slug as string}`, lastUpdated, sdkVersion, apiVersion, noindex: data.noindex === true, relatedDocs, prerequisites };
}

let cache: DocArticle[] | undefined;
export function getDocs() {
  if (!cache) {
    const articles = fs.readdirSync(directory).filter((name) => name.endsWith(".mdoc")).map(readArticle);
    // Reading order matches the sidebar: sections by their lowest order, then guides by order inside each section.
    const sectionRank = new Map<string, number>();
    for (const doc of articles) sectionRank.set(doc.section, Math.min(sectionRank.get(doc.section) ?? Infinity, doc.order));
    const docs = articles.sort((a, b) => sectionRank.get(a.section)! - sectionRank.get(b.section)! || a.section.localeCompare(b.section) || a.order - b.order || a.title.localeCompare(b.title));
    const slugs = new Set<string>();
    for (const doc of docs) { if (slugs.has(doc.slug)) throw new Error(`Duplicate documentation slug: ${doc.slug}`); slugs.add(doc.slug); }
    cache = docs;
  }
  return cache;
}
export function getDoc(slug: string) { return getDocs().find((doc) => doc.slug === slug) ?? null; }
/** Resolves a catch-all route's segments; only a single segment names a doc, so /docs/<slug>/anything is a 404. */
export function getDocBySegments(segments: string[] | undefined) { return segments?.length === 1 ? getDoc(segments[0]) : null; }
type DocNavItem = Pick<DocArticle, "slug" | "noindex">;
/** Previous and next guides in reading order, skipping noindex pages so crawlable pages never link to them. */
export function getAdjacentDocs<T extends DocNavItem>(docs: T[], slug: string): { previous: T | null; next: T | null } {
  const index = docs.findIndex((doc) => doc.slug === slug);
  if (index === -1) return { previous: null, next: null };
  const visible = (doc: T) => !doc.noindex;
  return {
    previous: docs.slice(0, index).reverse().find(visible) ?? null,
    next: docs.slice(index + 1).find(visible) ?? null,
  };
}
/** Guides listed in the docs sidebar. Noindex guides stay out so every crawlable page does not link to them; the open guide is always listed. */
export function getSidebarDocs<T extends DocNavItem>(docs: T[], activeSlug: string): T[] {
  return docs.filter((doc) => !doc.noindex || doc.slug === activeSlug);
}
export function getPublicDocs() { return getDocs().filter((doc) => !doc.noindex); }
export function getDocMarkdown(slug: string) { const doc = getDoc(slug); return doc && !doc.noindex ? `# ${doc.title}\n\n${doc.description}\n\n${doc.body}` : null; }
export function getDocsMarkdownIndex() { return `# Uncoil Documentation\n\n${getPublicDocs().map((doc) => `- [${doc.title}](${doc.canonicalUrl}.md): ${doc.description}`).join("\n")}\n`; }
