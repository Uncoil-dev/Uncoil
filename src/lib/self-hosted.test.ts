import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { projectPlanTier } from "./past-due-grace";
import { aiCheckDailyLimit, allowsCompanySignIn, dailySpanLimit, enforcedSpanLimit, ingestLimitPerMinute, memberLimit } from "./plan-limits";
import { maxProjects } from "./free-plan-limits";
import { planRetentionDays } from "./retention";
import { isSelfHosted, uncoilOnly } from "./self-hosted";

const NAMES = ["UNCOIL_SELF_HOSTED", "SITE_URL", "NEXT_PUBLIC_SITE_URL", "STRIPE_SECRET_KEY", "STRIPE_SYNC_SECRET", "STRIPE_WEBHOOK_SECRET"] as const;
type Env = Partial<Record<(typeof NAMES)[number], string>>;
const use = (env: Env) => { for (const name of NAMES) vi.stubEnv(name, env[name]); };

const OWN: Env = { UNCOIL_SELF_HOSTED: "true", SITE_URL: "https://traces.acme.example" };

beforeEach(() => use({}));
afterEach(() => vi.unstubAllEnvs());

/** Every way Uncoil's own cloud could end up with a wrong or missing setting. None may lift a limit. */
const STAYS_ON_PLANS: [string, Env][] = [
  ["nothing set", {}],
  ["the switch is missing", { ...OWN, UNCOIL_SELF_HOSTED: undefined }],
  ...["", "false", "0", "1", "yes", "TRUE", "True", " true", "true ", "\"true\"", "undefined"].map((value): [string, Env] => [`the switch is ${JSON.stringify(value)}`, { ...OWN, UNCOIL_SELF_HOSTED: value }]),
  ["no address is known", { UNCOIL_SELF_HOSTED: "true" }],
  ["the address is blank", { UNCOIL_SELF_HOSTED: "true", SITE_URL: " " }],
  ["the address is not a URL", { UNCOIL_SELF_HOSTED: "true", SITE_URL: "traces.acme.example" }],
  ["one of two addresses is not a URL", { ...OWN, NEXT_PUBLIC_SITE_URL: "nope" }],
  ...["https://eu.cloud.uncoil.dev", "https://EU.Cloud.Uncoil.Dev/", "https://eu.cloud.uncoil.dev.", "https://uncoil.dev", "https://staging.eu.cloud.uncoil.dev", "https://pr-12.preview.eu.cloud.uncoil.dev", "https://eu.cloud.tracify.tech", "https://eu.cloud.uncoil.dev:443/x", "https://user@eu.cloud.uncoil.dev"].flatMap((cloud): [string, Env][] => [
    [`SITE_URL is ${cloud}`, { ...OWN, SITE_URL: cloud }],
    [`only NEXT_PUBLIC_SITE_URL is ${cloud}`, { UNCOIL_SELF_HOSTED: "true", NEXT_PUBLIC_SITE_URL: cloud }],
    [`NEXT_PUBLIC_SITE_URL is ${cloud} beside another address`, { ...OWN, NEXT_PUBLIC_SITE_URL: cloud }],
  ]),
  ...(["STRIPE_SECRET_KEY", "STRIPE_SYNC_SECRET", "STRIPE_WEBHOOK_SECRET"] as const).map((name): [string, Env] => [`${name} is set`, { ...OWN, [name]: "x" }]),
];

describe("isSelfHosted", () => {
  it.each(STAYS_ON_PLANS)("keeps every plan as it is when %s", (_name, env) => {
    use(env);
    expect(isSelfHosted()).toBe(false);
    for (const planTier of [undefined, "free", "pro", "team", "enterprise"]) expect(projectPlanTier({ planTier }, 0)).toBe(planTier ?? "free");
  });

  it.each(["https://traces.acme.example", "http://10.0.0.5:3000", "http://localhost:3000", "https://uncoil.dev.acme.example", "https://notuncoil.dev"])("counts on a copy at %s", (site) => {
    use({ ...OWN, SITE_URL: site, NEXT_PUBLIC_SITE_URL: site });
    expect(isSelfHosted()).toBe(true);
  });
});

it("lifts spans, projects, members, checks and history on a self-hosted copy, and leaves company sign-in off", () => {
  use(OWN);
  const tier = projectPlanTier({ planTier: "free" as const }, 0);
  expect([enforcedSpanLimit(tier), dailySpanLimit(tier), maxProjects(tier), memberLimit([tier]), aiCheckDailyLimit(tier), planRetentionDays(tier)]).toEqual([null, null, null, null, null, null]);
  expect(ingestLimitPerMinute(tier, 6_000)).toBe(6_000);
  expect(allowsCompanySignIn([tier])).toBe(false);
  // An unpaid old plan has no meaning there either.
  expect(projectPlanTier({ planTier: "pro" as const, pastDueSince: 1 }, Date.now())).toBe(tier);
});

it("drops Uncoil's own inbox and ids on another address, and keeps them on the cloud or when the address is unknown", () => {
  for (const [site, expected] of [["https://traces.acme.example", undefined], ["https://eu.cloud.uncoil.dev", "x"], [undefined, "x"], ["nope", "x"]] as const) {
    use({ SITE_URL: site });
    expect(uncoilOnly("x")).toBe(expected);
  }
});
