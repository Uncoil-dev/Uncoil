// Single source for the public facts that identify Uncoil, used by the About page and the Organization schema.
export const ORG_PROFILES = [
  "https://github.com/Uncoil-dev/Uncoil",
  "https://www.npmjs.com/package/@uncoil.dev/sdk",
  "https://pypi.org/project/uncoil-sdk/",
] as const;

/** Uncoil's social accounts, shown in the site footer and listed in the Organization schema. */
export const SOCIAL_PROFILES = [
  ["GitHub", "https://github.com/Uncoil-dev"],
  ["LinkedIn", "https://www.linkedin.com/company/uncoil-dev"],
  ["X", "https://x.com/uncoil_dev"],
] as const;

/**
 * Every public profile that belongs to Uncoil. Search engines read these as sameAs links to tell the
 * product apart from the dictionary word and from other companies called Uncoil.
 */
export const BRAND_PROFILES: readonly string[] = [
  ...ORG_PROFILES,
  ...SOCIAL_PROFILES.map(([, url]) => url),
  "https://dev.to/uncoil",
  "https://peerlist.io/uncoil",
  "https://alternativeto.net/software/uncoil/about/",
];

/** The one line every profile, package and listing uses for Uncoil, so the name is tied to what it does. */
export const IDENTITY_LINE = "Uncoil is AI agent tracing for developers, at uncoil.dev.";

const HOME = "https://www.uncoil.dev/";
export const ORG_ID = `${HOME}#organization`;

/** Organization and WebSite schema printed on every page, so Google shows "Uncoil" as the site name. */
export const BRAND_JSON_LD = [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORG_ID,
    name: "Uncoil",
    alternateName: ["uncoil.dev", "Uncoil dev", "Uncoil AI agent observability"],
    url: HOME,
    logo: { "@type": "ImageObject", url: `${HOME}logo.png` },
    description: `${IDENTITY_LINE} It is an observability and evaluation platform that records every step of an agent run and shows which step failed, what the run cost and a prompt to fix it.`,
    slogan: "See the step where your AI agent failed",
    founder: { "@type": "Person", name: "Kristoffer Bon", url: "https://github.com/BN-KR" },
    knowsAbout: ["AI agent observability", "LLM tracing", "AI agent evaluation"],
    sameAs: BRAND_PROFILES,
  },
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${HOME}#website`,
    name: "Uncoil",
    alternateName: ["uncoil.dev", "Uncoil.dev"],
    url: HOME,
    inLanguage: "en",
    description: IDENTITY_LINE,
    publisher: { "@id": ORG_ID },
  },
] as const;
