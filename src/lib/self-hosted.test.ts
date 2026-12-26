import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectivePlanTier, projectPlanTier } from "./past-due-grace";
import { aiCheckDailyLimit, allowsCompanySignIn, dailySpanLimit, enforcedSpanLimit, ingestLimitPerMinute, memberLimit } from "./plan-limits";
import { maxProjects } from "./free-plan-limits";
import { planRetentionDays } from "./retention";
import { register } from "../instrumentation";
import { isSelfHosted, planDeletesHistory, uncoilOnly } from "./self-hosted";

const NAMES = ["UNCOIL_SELF_HOSTED", "SITE_URL", "NEXT_PUBLIC_SITE_URL", "STRIPE_SECRET_KEY", "STRIPE_SYNC_SECRET", "STRIPE_WEBHOOK_SECRET"] as const;
type Env = Partial<Record<(typeof NAMES)[number], string>>;
const setEnv = (env: Env) => { for (const name of NAMES) vi.stubEnv(name, env[name]); };

const OWN: Env = { UNCOIL_SELF_HOSTED: "true", SITE_URL: "https://traces.acme.example" };

beforeEach(() => setEnv({}));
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
    setEnv(env);
    expect(isSelfHosted()).toBe(false);
    for (const planTier of [undefined, "free", "pro", "team", "enterprise"]) {
      expect(projectPlanTier({ planTier }, 0)).toBe(planTier ?? "free");
      expect(effectivePlanTier(planTier, undefined, 0)).toBe(planTier ?? "free");
    }
  });

  it.each(["https://traces.acme.example", "http://10.0.0.5:3000", "http://localhost:3000", "https://uncoil.dev.acme.example", "https://notuncoil.dev"])("counts on a copy at %s", (site) => {
    setEnv({ ...OWN, SITE_URL: site, NEXT_PUBLIC_SITE_URL: site });
    expect(isSelfHosted()).toBe(true);
  });
});

it("lifts spans, projects, members, checks and history on a self-hosted copy, and leaves company sign-in off", () => {
  setEnv(OWN);
  const tier = projectPlanTier({ planTier: "free" as const }, 0);
  expect([enforcedSpanLimit(tier), dailySpanLimit(tier), maxProjects(tier), memberLimit([tier]), aiCheckDailyLimit(tier), planRetentionDays(tier)]).toEqual([null, null, null, null, null, null]);
  expect(ingestLimitPerMinute(tier, 6_000)).toBe(6_000);
  expect(allowsCompanySignIn([tier])).toBe(false);
  // An unpaid old plan has no meaning there either.
  expect(projectPlanTier({ planTier: "pro" as const, pastDueSince: 1 }, Date.now())).toBe(tier);
});

it("drops Uncoil's own inbox and ids on another address, and keeps them on the cloud or when the address is unknown", () => {
  for (const [site, expected] of [["https://traces.acme.example", undefined], ["https://eu.cloud.uncoil.dev", "x"], [undefined, "x"], ["nope", "x"]] as const) {
    setEnv({ SITE_URL: site });
    expect(uncoilOnly("x")).toBe(expected);
  }
  setEnv({ SITE_URL: "http://localhost:3000", NEXT_PUBLIC_SITE_URL: "https://eu.cloud.uncoil.dev" });
  expect(uncoilOnly("x")).toBe("x");
});

describe("planDeletesHistory", () => {
  const CLOUD = "https://eu.cloud.uncoil.dev";
  it.each<[string, Env]>([
    ["with its address", { SITE_URL: CLOUD, STRIPE_SYNC_SECRET: "s" }],
    ["with nothing set", {}],
    ["with an address that is not a URL", { SITE_URL: "eu.cloud.uncoil.dev" }],
    ["with the switch on by mistake", { SITE_URL: CLOUD, UNCOIL_SELF_HOSTED: "true" }],
    ["with one wrong address", { SITE_URL: "https://traces.acme.example", NEXT_PUBLIC_SITE_URL: CLOUD }],
  ])("stays on for Uncoil's cloud %s", (_name, env) => {
    setEnv(env);
    expect(planDeletesHistory()).toBe(true);
  });

  it.each<[string, Env]>([
    ["is set up right", OWN],
    ["has a mistyped switch", { ...OWN, UNCOIL_SELF_HOSTED: "True" }],
    ["lost the switch", { ...OWN, UNCOIL_SELF_HOSTED: undefined }],
    ["holds a Stripe secret", { ...OWN, STRIPE_SECRET_KEY: "x" }],
    ["has an address without https://", { ...OWN, SITE_URL: "traces.acme.example" }],
    ["lost its address", { ...OWN, SITE_URL: undefined }],
  ])("is off on a copy that %s", (_name, env) => {
    setEnv(env);
    expect(planDeletesHistory()).toBe(false);
  });
});

describe("starting the app", () => {
  const start = async (env: Env) => {
    const site = "https://traces.acme.example";
    setEnv({ SITE_URL: site, NEXT_PUBLIC_SITE_URL: site, ...env });
    const needed = ["NEXT_PUBLIC_CONVEX_URL", "NEXT_PUBLIC_CONVEX_SITE_URL", "UNCOIL_API_KEY_HASH_SECRET", "REDIS_URL", "INNGEST_EVENT_KEY", "CLICKHOUSE_URL", "CLICKHOUSE_USER", "CLICKHOUSE_PASSWORD"];
    for (const name of needed) vi.stubEnv(name, "x");
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PLAYWRIGHT_LOCAL_SERVER", "");
    vi.stubEnv("INNGEST_SERVE_ORIGIN", "");
    vi.stubEnv("NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND", "cloud");
    vi.stubEnv("NEXT_PUBLIC_UNCOIL_REGION", "eu");
    vi.stubEnv("UNCOIL_REGION", "eu");
    return register().then(() => "started", (error: Error) => error.message);
  };

  it.each<[string, Env, string]>([
    ["the switch is missing", {}, 'UNCOIL_SELF_HOSTED must be exactly "true" to run on your own address. It is not set.'],
    ["the switch is mistyped", { UNCOIL_SELF_HOSTED: "True" }, 'UNCOIL_SELF_HOSTED must be exactly "true" to run on your own address. It is "True".'],
    ["a Stripe secret is set", { UNCOIL_SELF_HOSTED: "true", STRIPE_SECRET_KEY: "sk_secret" }, "UNCOIL_SELF_HOSTED does not count while a Stripe secret is set. Remove STRIPE_SECRET_KEY."],
    ["the address has no https://", { UNCOIL_SELF_HOSTED: "true", NEXT_PUBLIC_SITE_URL: "traces.acme.example" }, 'NEXT_PUBLIC_SITE_URL must be a full address such as https://traces.example.com. It is "traces.acme.example".'],
    ["the switch is on and nothing is wrong", { UNCOIL_SELF_HOSTED: "true" }, "started"],
  ])("tells a copy's owner what to change when %s", async (_name, env, message) => {
    expect(await start(env)).toBe(message);
  });

  it("still pins Uncoil's cloud to its own address", async () => {
    expect(await start({ NEXT_PUBLIC_SITE_URL: "https://uncoil.dev" })).toMatch(/^NEXT_PUBLIC_SITE_URL must be https:.* for the EU deployment$/);
    expect(await start({ NEXT_PUBLIC_SITE_URL: "https://eu.cloud.uncoil.dev", SITE_URL: undefined })).toBe("started");
  });
});
