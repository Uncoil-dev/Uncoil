import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyRegionProbe,
  getApiKeyRegion,
  getRegionKeyNote,
  UNCOIL_REGIONS,
  getRegionForHostname,
  getRegionalApiKeyPrefix,
  getWrongRegion,
  getAvailableRegions,
  getUncoilRegion,
  ownOrigin,
  getStatusRegionSummary,
  isRegionAvailable,
  parseUncoilRegion,
} from "./regions.ts";

test("parses only supported regions", () => {
  assert.equal(parseUncoilRegion("EU"), "eu");
  assert.equal(parseUncoilRegion("us"), "us");
  assert.equal(parseUncoilRegion("jp"), null);
});

test("maps regional cloud hosts", () => {
  assert.equal(getRegionForHostname("eu.cloud.uncoil.dev"), "eu");
  assert.equal(getRegionForHostname("us.cloud.uncoil.dev:443"), "us");
  assert.equal(getRegionForHostname("www.uncoil.dev"), null);
});

test("maps a regional host written as a fully qualified name", () => {
  assert.equal(getRegionForHostname("eu.cloud.uncoil.dev."), "eu");
  assert.equal(getRegionForHostname("US.Cloud.Uncoil.dev.:443"), "us");
});

test("binds new keys to a region and assigns legacy keys to EU", () => {
  assert.equal(getRegionalApiKeyPrefix("eu"), "uncoil_sk_live_eu_");
  assert.equal(getRegionalApiKeyPrefix("us"), "uncoil_sk_live_us_");
  assert.equal(getApiKeyRegion("uncoil_sk_live_eu_abc"), "eu");
  assert.equal(getApiKeyRegion("uncoil_sk_live_us_abc"), "us");
  assert.equal(getApiKeyRegion("uncoil_sk_live_legacy"), "eu");
});

test("detects a credential sent to the wrong regional deployment", () => {
  assert.equal(getWrongRegion("uncoil_sk_live_us_abc", "eu")?.id, "us");
  assert.equal(getWrongRegion("uncoil_sk_live_eu_abc", "eu"), null);
});

test("offers only EU publicly while US stays dormant", () => {
  assert.equal(isRegionAvailable("eu"), true);
  assert.equal(isRegionAvailable("us"), false);
  assert.deepEqual(getAvailableRegions().map((region) => region.id), ["eu"]);
});

test("keeps the dormant US region routable for existing accounts and keys", () => {
  // Availability gates what is advertised, not what resolves. US hostname mapping and
  // key-region binding must keep working so a US credential is still identified as
  // US (and rejected as wrong-region) rather than silently treated as EU.
  assert.equal(getRegionForHostname("us.cloud.uncoil.dev"), "us");
  assert.equal(getApiKeyRegion("uncoil_sk_live_us_abc"), "us");
  assert.equal(getWrongRegion("uncoil_sk_live_us_abc", "eu")?.id, "us");
});

test("classifies regional health responses", () => {
  assert.equal(classifyRegionProbe("eu", true, { ok: true, region: "eu" }), "operational");
  assert.equal(classifyRegionProbe("eu", false, { ok: false, region: "eu" }), "degraded");
  assert.equal(classifyRegionProbe("eu", false, { ok: true, region: "eu" }), "degraded");
  assert.equal(classifyRegionProbe("eu", true, { ok: true, region: "us" }), "unavailable");
  assert.equal(classifyRegionProbe("eu", true, null), "unavailable");
  assert.equal(classifyRegionProbe("eu", true, { region: "eu" }), "unavailable");
});

test("describes the key step region from the shared region data", () => {
  for (const id of ["eu", "us"] as const) {
    const region = UNCOIL_REGIONS[id];
    const text = getRegionKeyNote(region);
    assert.ok(text.includes(region.name));
    assert.ok(text.includes(region.location));
  }
});

test("names the country that stores traces, not the one that stores accounts", () => {
  assert.equal(UNCOIL_REGIONS.eu.location, "Lauterbourg, France");
  assert.equal(getRegionKeyNote(UNCOIL_REGIONS.eu), "Your key is bound to Uncoil Europe. Traces are stored in Lauterbourg, France.");
});

test("status summary reflects the regions that are actually probed", () => {
  const [probes, region] = getStatusRegionSummary();
  assert.equal(probes[0], String(getAvailableRegions().length));
  assert.equal(region[0], getAvailableRegions().map((r) => r.shortName).join(" + "));
  assert.match(region[1], /^(Only region|Regions) available$/);
});

test("setup steps on a self-hosted copy name its own address, and the cloud keeps its own", () => {
  const before = process.env.NEXT_PUBLIC_SITE_URL;
  try {
    process.env.NEXT_PUBLIC_SITE_URL = "https://traces.acme.example:8443/";
    assert.equal(ownOrigin(), "https://traces.acme.example:8443");
    assert.equal(getUncoilRegion("eu").origin, "https://traces.acme.example:8443");
    assert.equal(getUncoilRegion("eu").hostname, "traces.acme.example:8443");
    assert.equal(getRegionKeyNote(getUncoilRegion("eu")), "Your key works only on traces.acme.example:8443.");
    for (const cloud of [undefined, "", "https://eu.cloud.uncoil.dev", "https://www.uncoil.dev"]) {
      if (cloud === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
      else process.env.NEXT_PUBLIC_SITE_URL = cloud;
      assert.equal(ownOrigin(), null);
      assert.equal(getUncoilRegion("eu").origin, UNCOIL_REGIONS.eu.origin);
    }
  } finally {
    if (before === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = before;
  }
});
