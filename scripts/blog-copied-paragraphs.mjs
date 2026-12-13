/**
 * Finds paragraphs that two published blog posts share, word for word or nearly so.
 * Copied text across posts reads as templated and competes with itself in search, so every
 * published post must say things in its own words.
 * Usage: node scripts/blog-copied-paragraphs.mjs   (exits 1 when it finds any)
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const MIN_WORDS = 20;
const SHINGLE = 6;
const OVERLAP = 0.5;

/** Plain words of a paragraph: no Markdoc tags, Markdown marks, links or punctuation. */
export function words(text) {
  return text
    .replace(/\{%[^%]*%\}/g, " ")
    .replace(/\]\([^)]*\)/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/** Prose paragraphs of a post body, leaving out code, tables, headings and tag-only blocks. */
export function paragraphs(body) {
  return body
    .replace(/```[\s\S]*?```/g, "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p && !/^(#|\||\{%|!\[)/.test(p))
    .filter((p) => words(p).length >= MIN_WORDS);
}

function shingles(list) {
  const out = new Set();
  for (let i = 0; i + SHINGLE <= list.length; i++) out.add(list.slice(i, i + SHINGLE).join(" "));
  return out;
}

/**
 * posts: [{ slug, body }]. Returns one entry per paragraph that mostly repeats text from
 * another post, naming both posts and the start of the paragraph.
 */
export function findCopiedParagraphs(posts) {
  const owners = new Map();
  for (const post of posts) {
    for (const s of shingles(words(post.body))) {
      if (!owners.has(s)) owners.set(s, new Set());
      owners.get(s).add(post.slug);
    }
  }
  const found = [];
  for (const post of posts) {
    for (const p of paragraphs(post.body)) {
      const own = [...shingles(words(p))];
      if (!own.length) continue;
      const counts = new Map();
      for (const s of own) for (const other of owners.get(s) ?? []) if (other !== post.slug) counts.set(other, (counts.get(other) ?? 0) + 1);
      for (const [other, n] of counts) {
        if (n / own.length >= OVERLAP) found.push({ slug: post.slug, other, start: p.slice(0, 80) });
      }
    }
  }
  return found;
}

/** Published posts from content/blog, with frontmatter removed. */
export function publishedPosts(dir = "content/blog") {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".mdoc"))
    .map((f) => readFileSync(join(dir, f), "utf8"))
    .filter((text) => !/^draft:\s*true\s*$/m.test(text.split(/\n---\s*\n/)[0]))
    .map((text) => {
      const slug = text.match(/^slug:\s*["']?([^"'\n]+)/m)?.[1]?.trim() ?? "";
      return { slug, body: text.replace(/^---[\s\S]*?\n---\s*\n/, "") };
    });
}

if (process.argv[1]?.endsWith("blog-copied-paragraphs.mjs")) {
  const found = findCopiedParagraphs(publishedPosts());
  for (const f of found) console.log(`${f.slug} repeats ${f.other}: ${f.start}...`);
  console.log(`${found.length} copied paragraph(s)`);
  process.exitCode = found.length ? 1 : 0;
}
