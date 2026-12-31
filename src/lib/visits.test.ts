import { afterEach, describe, expect, it, vi } from "vitest";
import { isBot, parseVisit, sendVisit, siteName, visitDay, visitPage, visitSource } from "./visits";

const SITE = "https://www.uncoil.dev";
const CLOUD = "https://eu.cloud.uncoil.dev";
const REFUSED = `uncoil_consent=${encodeURIComponent(JSON.stringify({ version: "2026-12-19", analytics: false, marketing: false }))}`;

function open(address: string, { referrer = "", cookie = "", type = "navigate", webdriver = false, framed = false, fetch = vi.fn().mockResolvedValue(null) } = {}, first = true) {
  const win = { location: new URL(address), navigator: { webdriver }, document: { referrer, cookie }, performance: { getEntriesByType: () => [{ type }] }, fetch } as Record<string, unknown>;
  win.self = win;
  win.top = framed ? {} : win;
  vi.stubGlobal("window", win);
  sendVisit(win as unknown as Window, first);
  return fetch;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe("sendVisit", () => {
  it("sends the kind of page and the site name, and nothing from the addresses", () => {
    const fetch = open(`${SITE}/blog/a-post?email=ada@example.com#secret`, { referrer: "https://old.reddit.com/r/secret/comments/1?user=ada" });
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(`${CLOUD}/api/visit`);
    expect(JSON.parse(init.body)).toEqual({ page: "blog", source: "reddit.com" });
    expect(init).toMatchObject({ credentials: "omit", mode: "no-cors", keepalive: true, referrerPolicy: "strict-origin" });
  });

  it("counts a move inside the site as ours, whatever the first referrer was", () => {
    const fetch = open(`${SITE}/pricing?utm_source=reddit`, { referrer: "https://www.reddit.com/" }, false);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ page: "pricing", source: "uncoil.dev" });
  });

  it.each([
    ["a refusal in the consent banner", `${SITE}/`, { cookie: REFUSED }],
    ["our own browser", `${SITE}/`, { cookie: "uncoil_own_visit=1" }],
    ["an automated browser", `${SITE}/`, { webdriver: true }],
    ["a page inside another page", `${SITE}/`, { framed: true }],
    ["a reload", `${SITE}/`, { type: "reload" }],
    ["a customer's dashboard", `${CLOUD}/dashboard/p1/runs/r1`, {}],
    ["the sign-in page", `${CLOUD}/sign-in`, {}],
    ["a self-hosted or local copy", "http://localhost:3000/", {}],
  ])("sends nothing for %s", (_, address, options) => {
    expect(open(address, options)).not.toHaveBeenCalled();
  });

  it("never throws into the page", async () => {
    expect(() => open(`${SITE}/`, { fetch: vi.fn(() => { throw new Error("blocked"); }) })).not.toThrow();
    open(`${SITE}/`, { fetch: vi.fn().mockRejectedValue(new Error("offline")) });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});

it.each([
  [SITE, "/", "homepage"], [SITE, "/de", "homepage"], [SITE, "/no/pricing", "pricing"], [SITE, "/docs/start", "docs"], [SITE, "/pricing-old", "other"],
  [CLOUD, "/sign-up/check-email", "sign-up"], [CLOUD, "/pricing/checkout", "checkout"], [CLOUD, "/demo/project", "demo"], [CLOUD, "/", null],
])("names the page at %s%s", (origin, path, page) => expect(visitPage(origin, path)).toBe(page));

it.each([
  ["old.reddit.com", "reddit.com"], ["com.reddit.frontpage", "reddit.com"], ["t.co", "x.com"], ["acme-corp.slack.com", "slack.com"], ["www.google.co.uk", "google.co.uk"],
  ["news.ycombinator.com", "ycombinator.com"], ["localhost", "other"], ["192.168.1.4", "other"], ["a|b.com", "other"], ["constructor", "other"], ["<b>.com", "other"],
  ["jane.abc.no", "abc.no"],
  ["mail.vg.no", "vg.no"],
])("shortens %s to %s", (host, name) => expect(siteName(host)).toBe(name));

it("uses a known campaign name when the app hides where the visitor came from, and ignores any other", () => {
  expect(visitSource("", "?utm_source=Reddit")).toBe("reddit.com");
  expect(visitSource("", "?utm_source=ada@example.com")).toBe("unknown");
  expect(visitSource(`${SITE}/`, "?utm_source=reddit")).toBe("uncoil.dev");
  expect(visitSource("android-app://com.reddit.frontpage/", "")).toBe("reddit.com");
});

it("accepts only known pages and plain site names from outside", () => {
  expect(parseVisit('{"page":"homepage","source":"www.reddit.com"}')).toEqual({ page: "homepage", source: "reddit.com" });
  expect(parseVisit('{"page":"homepage","source":"ada@example.com"}')).toEqual({ page: "homepage", source: "other" });
  for (const text of ["", "null", "{}", '{"page":"admin","source":"x.com"}', '{"page":"homepage"}', `{"page":"homepage","source":"${"a".repeat(300)}.com"}`]) expect(parseVisit(text)).toBeNull();
});

it("tells bots from browsers", () => {
  for (const agent of [null, "Googlebot/2.1", "Mozilla/5.0 HeadlessChrome/140", "curl/8"]) expect(isBot(agent)).toBe(true);
  for (const agent of [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Reddit/2026.50",
  ]) expect(isBot(agent)).toBe(false);
});

it("adds up pages, and leaves moves inside our site out of the arrivals", () => {
  expect(visitDay("2027-01-05", { "homepage|reddit.com": "4", "homepage|unknown": "2", "sign-up|uncoil.dev": "3" }))
    .toEqual({ day: "2027-01-05", pages: { homepage: 6, "sign-up": 3 }, sources: { "reddit.com": 4, unknown: 2 } });
});
