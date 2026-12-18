// Single source for the public facts that identify Uncoil, used by the About page and the Organization schema.
export const ORG_PROFILES = [
  "https://github.com/Uncoil-dev/Uncoil",
  "https://www.npmjs.com/package/@uncoil.dev/sdk",
  "https://pypi.org/project/uncoil-sdk/",
] as const;

/**
 * Every public profile that belongs to Uncoil. Search engines read these as sameAs links to tell the
 * product apart from the dictionary word and from other companies called Uncoil.
 */
export const BRAND_PROFILES: readonly string[] = [
  ...ORG_PROFILES,
  "https://github.com/Uncoil-dev",
  "https://dev.to/uncoil",
  "https://peerlist.io/uncoil",
  "https://alternativeto.net/software/uncoil/about/",
];

const HOME = "https://www.uncoil.dev/";
export const ORG_ID = `${HOME}#organization`;

/** Organization and WebSite schema printed on every page, so Google shows "Uncoil" as the site name. */
export const BRAND_JSON_LD = [
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORG_ID,
    name: "Uncoil",
    alternateName: "uncoil.dev",
    url: HOME,
    logo: { "@type": "ImageObject", url: `${HOME}logo.png` },
    description: "Uncoil is an observability and evaluation platform for AI agents, at uncoil.dev.",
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
    description: "AI agent observability and evaluation.",
    publisher: { "@id": ORG_ID },
  },
] as const;
