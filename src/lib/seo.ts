import type { Metadata } from "next";

export const SITE_URL = "https://www.uncoil.dev";
export const SITE_NAME = "Uncoil";

type PageMetadataInput = {
  title: string;
  description: string;
  /** Canonical path such as `/pricing`. Always the final www URL, no redirects. */
  path: string;
  /** Optional absolute or root-relative image. Falls back to the generated site card. */
  image?: string;
  type?: "website" | "article";
};

const TITLE_SUFFIX = " | Uncoil";
const TITLE_MAX = 60;
const DESCRIPTION_MIN = 110;
const DESCRIPTION_MAX = 160;
const DESCRIPTION_TAILS = [
  "Uncoil is AI agent observability.",
  "Trace runs, tool calls, cost and quality in one place.",
  "Start free with 10,000 spans a month.",
];

/**
 * Keeps the full `<title>` (page title + " | Uncoil") within 60 characters so search results do not cut it.
 * Fits as-is when it can, drops the brand suffix when the title alone fits, and otherwise shortens the
 * title at its last natural break (colon, dash, bracket, comma) or word.
 */
export function fitTitle(title: string): NonNullable<Metadata["title"]> {
  const clean = title.replace(/\s+/g, " ").trim();
  if (clean.length + TITLE_SUFFIX.length <= TITLE_MAX) return clean;
  if (clean.length <= TITLE_MAX) return { absolute: clean };
  const window = clean.slice(0, TITLE_MAX + 1);
  for (const marks of [[": ", " - ", " — ", " ("], [", "]]) {
    const at = Math.max(...marks.map((mark) => window.lastIndexOf(mark)));
    if (at >= 25 && at <= TITLE_MAX) return { absolute: clean.slice(0, at).trim() };
  }
  const cut = window.lastIndexOf(" ", TITLE_MAX - 1);
  return { absolute: clean.slice(0, cut > 0 ? cut : TITLE_MAX - 1).replace(/[\s,:;-]+$/, "") };
}

/** Plain string form of {@link fitTitle}, for Open Graph and X titles. */
export function fitTitleText(title: string) {
  const fitted = fitTitle(title);
  return typeof fitted === "string" ? `${fitted}${TITLE_SUFFIX}` : (fitted as { absolute: string }).absolute;
}

/**
 * Keeps a meta description between 110 and 160 characters: trims long ones at a sentence or word
 * boundary and tops short ones up with a short Uncoil line so snippets are neither cut nor thin.
 */
export function fitDescription(description: string) {
  let text = description.replace(/\s+/g, " ").trim();
  if (text.length > DESCRIPTION_MAX) {
    const window = text.slice(0, DESCRIPTION_MAX);
    const sentence = Math.max(window.lastIndexOf(". "), window.lastIndexOf("? "), window.lastIndexOf("! "));
    if (sentence >= DESCRIPTION_MIN - 1) return window.slice(0, sentence + 1);
    const cut = text.slice(0, DESCRIPTION_MAX - 1).lastIndexOf(" ");
    return `${text.slice(0, cut).replace(/[\s,;:.-]+$/, "")}…`;
  }
  if (!/[.!?…]$/.test(text)) text += ".";
  for (const tail of DESCRIPTION_TAILS) {
    if (text.length >= DESCRIPTION_MIN) break;
    if (text.length + 1 + tail.length <= DESCRIPTION_MAX) text += ` ${tail}`;
  }
  return text;
}

/**
 * One place that builds the title, canonical, Open Graph and X card values so
 * every public page ships the full set the SEO release checklist requires.
 */
export function pageMetadata({ title, description, path, image, type = "website" }: PageMetadataInput): Metadata {
  const card = image ?? ogImageUrl({ title, kicker: kickerForPath(path) });
  const images = [{ url: card, width: 1200, height: 630, alt: `${title} | ${SITE_NAME}` }];
  const shareTitle = fitTitleText(title);
  description = fitDescription(description);
  return {
    title: fitTitle(title),
    description,
    alternates: { canonical: path },
    openGraph: { title: shareTitle, description, url: path, siteName: SITE_NAME, locale: "en_US", type, images },
    twitter: { card: "summary_large_image", title: shareTitle, description, images: [card] },
  };
}

/** Utility routes (auth, onboarding, checkout, previews) must never be indexed. */
export const noIndex: Metadata = { robots: { index: false, follow: false } };

/** Keeps docs flagged `noindex` in frontmatter out of search results; other docs keep their page metadata unchanged. */
export function docMetadata(doc: { noindex: boolean }, metadata: Metadata): Metadata {
  return doc.noindex ? { ...metadata, ...noIndex } : metadata;
}

export function breadcrumbJsonLd(items: ReadonlyArray<{ name: string; path: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: `${SITE_URL}${item.path}`,
    })),
  };
}

/** Two-level Home > page trail. */
export function pageBreadcrumbJsonLd(name: string, path: string) {
  return breadcrumbJsonLd([{ name: "Home", path: "/" }, { name, path }]);
}

export function faqJsonLd(items: ReadonlyArray<{ q: string; a: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}

const publisher = { "@type": "Organization", name: SITE_NAME, url: SITE_URL, logo: { "@type": "ImageObject", url: `${SITE_URL}/logo.png` } };

const HEADLINE_MAX = 110;

/** Schema.org Article headlines are capped at 110 characters; cut at a word boundary, never inside a surrogate pair. */
function fitHeadline(headline: string) {
  const clean = headline.replace(/\s+/g, " ").trim();
  const chars = Array.from(clean);
  if (chars.length <= HEADLINE_MAX) return clean;
  const head = chars.slice(0, HEADLINE_MAX).join("");
  const cut = chars[HEADLINE_MAX] === " " ? head.length : head.lastIndexOf(" ");
  return (cut > 0 ? head.slice(0, cut) : head).replace(/[\s,:;-]+$/, "");
}

/** Article markup for blog posts (`Article`) and docs pages (`TechArticle`). Google and Ahrefs both expect one of them. */
export function articleJsonLd({ headline, description, path, image, datePublished, dateModified, author, type = "Article" }: {
  type?: "Article" | "TechArticle";
  headline: string;
  description: string;
  path: string;
  image?: string;
  datePublished?: string;
  dateModified?: string;
  author?: string;
}) {
  const url = path.startsWith("http") ? path : `${SITE_URL}${path}`;
  const picture = image ? (image.startsWith("http") ? image : `${SITE_URL}${image}`) : `${SITE_URL}${ogImageUrl({ title: headline, kicker: kickerForPath(path) })}`;
  return {
    "@context": "https://schema.org",
    "@type": type,
    headline: fitHeadline(headline),
    description,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    image: [picture],
    ...(datePublished ? { datePublished } : {}),
    ...(dateModified || datePublished ? { dateModified: dateModified ?? datePublished } : {}),
    author: author && author !== "Uncoil Team" ? { "@type": "Person", name: author } : { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
    publisher,
  };
}

/**
 * Product pages use plain WebPage data. A Product or SoftwareApplication type makes Google ask for
 * review and aggregateRating fields. Uncoil has no real reviews, and fake ones can get the site penalised.
 */
export function productJsonLd({ name, description, path }: { name: string; description: string; path: string }) {
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name,
    description,
    url: `${SITE_URL}${path}`,
    isPartOf: { "@type": "WebSite", name: SITE_NAME, url: SITE_URL },
    publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
  };
}

export function itemListJsonLd(name: string, items: ReadonlyArray<{ name: string; path: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name,
    numberOfItems: items.length,
    itemListElement: items.map((item, index) => ({ "@type": "ListItem", position: index + 1, name: item.name, url: `${SITE_URL}${item.path}` })),
  };
}

/** Serialises JSON-LD safely for an inline script tag. */
export function jsonLdString(data: unknown) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/**
 * Share-card URL for a page. Rendered by `/og` in the Dissolve style (ink, cream, yellow
 * pixel bars) with the page's own title on it.
 */
export function ogImageUrl({ title, kicker, sub, kind }: { title: string; kicker?: string; sub?: string; kind?: "home" | "page" | "blog" }) {
  const query = new URLSearchParams({ title });
  if (kicker) query.set("kicker", kicker);
  if (sub) query.set("sub", sub);
  if (kind) query.set("kind", kind);
  return `/og?${query.toString()}`;
}

/** Picks a share-card label from the route so each page type reads differently. */
export function kickerForPath(path: string) {
  if (path.startsWith("/blog")) return "Blog";
  if (path.startsWith("/docs")) return "Documentation";
  if (path.startsWith("/product")) return "Product";
  if (path.startsWith("/use-cases")) return "Use case";
  if (path.startsWith("/pricing")) return "Pricing";
  if (path.startsWith("/compare")) return "Comparison";
  if (path.startsWith("/integrations")) return "Integration";
  if (path.startsWith("/glossary")) return "Glossary";
  if (path.startsWith("/answers")) return "Answer";
  if (path.startsWith("/tools")) return "Free tool";
  if (path.startsWith("/changelog")) return "Changelog";
  return "AI agent observability";
}

const OG_DEFAULT_TITLE = "Every agent run, on the record.";
const OG_DEFAULT_KICKER = "AI agent observability";

/**
 * Reads the `/og` query into card text. Blank or whitespace-only values fall back to the defaults so a
 * link like `/og?title=` never renders an empty card, and overlong text is cut to what the card can hold.
 */
export function parseOgParams(params: URLSearchParams) {
  const clean = (value: string | null, max: number) => (value ?? "").replace(/\s+/g, " ").trim().slice(0, max).trim();
  return {
    kind: params.get("kind") ?? "page",
    title: clean(params.get("title"), 110) || OG_DEFAULT_TITLE,
    kicker: clean(params.get("kicker"), 48) || OG_DEFAULT_KICKER,
    sub: clean(params.get("sub"), 90) || undefined,
  };
}
