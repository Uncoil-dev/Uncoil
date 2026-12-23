import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";
import { validateDiscordWebhookUrl, validateSlackWebhookUrl, validateTeamsWebhookUrl } from "./projects";

const SLACK_ERROR = "Slack webhook must be a valid Slack webhook URL";
const TEAMS_ERROR = "Teams webhook must be a valid Microsoft Teams webhook URL";
// Fake path built at runtime so no webhook-shaped secret sits in the source.
const fakePath = ["fake", "path", "value"].join("/");

const modules = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, import.meta.glob("./betterAuth/**/*.ts"));
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Acme", clerkOrgId: "org", clerkUserId: "owner" }));
  return {
    t,
    projectId,
    owner: t.withIdentity({ subject: "owner", orgId: "org", orgRole: "org:admin" }),
    member: t.withIdentity({ subject: "member", orgId: "org", orgRole: "org:member" }),
  };
}

describe("validateSlackWebhookUrl", () => {
  test("accepts an https hooks.slack.com /services/ address unchanged", () => {
    const url = `https://hooks.slack.com/services/${fakePath}`;
    expect(validateSlackWebhookUrl(url)).toBe(url);
  });

  test.each([
    ["http", `http://hooks.slack.com/services/${fakePath}`],
    ["another host", `https://example.com/services/${fakePath}`],
    ["a lookalike host", `https://hooks.slack.com.evil.example/services/${fakePath}`],
    ["a non-/services/ path", `https://hooks.slack.com/other/${fakePath}`],
    ["a non-URL", "not a url"],
  ])("rejects %s", (_name, url) => {
    expect(() => validateSlackWebhookUrl(url)).toThrow(SLACK_ERROR);
  });

  test("empty input returns undefined", () => {
    expect(validateSlackWebhookUrl(undefined)).toBeUndefined();
    expect(validateSlackWebhookUrl("")).toBeUndefined();
  });
});

describe("validateTeamsWebhookUrl", () => {
  test.each([
    `https://contoso.webhook.office.com/webhookb2/${fakePath}`,
    `https://prod-00.westus.logic.azure.com/workflows/${fakePath}`,
  ])("accepts %s", (url) => {
    expect(validateTeamsWebhookUrl(url)).toBe(url);
  });

  test.each([
    ["another host", `https://example.com/webhookb2/${fakePath}`],
    ["a lookalike host", `https://contoso.webhook.office.com.evil.example/${fakePath}`],
    ["http on a Teams host", `http://contoso.webhook.office.com/webhookb2/${fakePath}`],
    ["http on a Power Automate host", `http://prod-00.westus.logic.azure.com/workflows/${fakePath}`],
    ["a non-URL", "not a url"],
  ])("rejects %s", (_name, url) => {
    expect(() => validateTeamsWebhookUrl(url)).toThrow(TEAMS_ERROR);
  });

  test("empty input returns undefined", () => {
    expect(validateTeamsWebhookUrl(undefined)).toBeUndefined();
    expect(validateTeamsWebhookUrl("")).toBeUndefined();
  });
});

describe("validateDiscordWebhookUrl", () => {
  const DISCORD_ERROR = "Discord webhook must be a valid Discord webhook URL";

  test.each(["discord.com", "discordapp.com", "canary.discord.com", "ptb.discord.com"])("accepts an https %s /api/webhooks/ address unchanged", (host) => {
    const url = `https://${host}/api/webhooks/123/${fakePath}`;
    expect(validateDiscordWebhookUrl(url)).toBe(url);
  });

  test.each([
    "http://discord.com/api/webhooks/1/x",
    "https://evil.example/api/webhooks/1/x",
    "https://discord.com.evil.example/api/webhooks/1/x",
    "https://evil.example/?u=https://discord.com/api/webhooks/1/x",
    "https://user@evil.example/api/webhooks/1/x",
    "https://discord.com:8443/api/webhooks/1/x",
    "https://discord.com/channels/1/2",
    "https://hooks.slack.com/services/T/B/x",
    "not a url",
  ])("rejects %s", (url) => {
    expect(() => validateDiscordWebhookUrl(url)).toThrow(DISCORD_ERROR);
  });

  test("treats empty as not set", () => {
    expect(validateDiscordWebhookUrl(undefined)).toBeUndefined();
    expect(validateDiscordWebhookUrl("")).toBeUndefined();
  });
});

describe("discord webhook storage", () => {
  const url = "https://discord.com/api/webhooks/123/abc";

  const stored = (t: Awaited<ReturnType<typeof setup>>["t"], projectId: Awaited<ReturnType<typeof setup>>["projectId"]) =>
    t.run(async (ctx) => (await ctx.db.get(projectId))?.discordWebhookUrl);

  test("a non-admin member only learns whether a Discord link is set", async () => {
    const { owner, member, projectId } = await setup();
    await owner.mutation(api.projects.updateProject, { projectId, name: "Acme", discordWebhookUrl: url });
    const seen = await member.query(api.projects.getProjectById, { projectId });
    expect(seen).toMatchObject({ hasDiscordWebhook: true });
    expect(JSON.stringify(seen)).not.toContain("api/webhooks");
  });

  test("saving another setting keeps the link and an empty string clears it", async () => {
    const { t, owner, projectId } = await setup();
    await owner.mutation(api.projects.updateProject, { projectId, name: "Acme", discordWebhookUrl: url });
    await owner.mutation(api.projects.updateProject, { projectId, name: "Renamed" });
    expect(await stored(t, projectId)).toBe(url);
    await owner.mutation(api.projects.updateProject, { projectId, name: "Acme", discordWebhookUrl: "" });
    expect(await owner.query(api.projects.getProjectById, { projectId })).toMatchObject({ hasDiscordWebhook: false });
  });

  test("saving one panel leaves the name and the other panels' settings alone", async () => {
    const { t, owner, projectId } = await setup();
    const slack = `https://hooks.slack.com/services/${fakePath}`;
    await owner.mutation(api.projects.updateProject, { projectId, slackWebhookUrl: slack, retentionDays: 7 });
    await owner.mutation(api.projects.updateProject, { projectId, name: "Renamed" });
    const project = await t.run(async (ctx) => await ctx.db.get(projectId));
    expect(project).toMatchObject({ name: "Renamed", slackWebhookUrl: slack, retentionDays: 7 });
    await owner.mutation(api.projects.updateProject, { projectId, slackWebhookUrl: "" });
    expect(await t.run(async (ctx) => await ctx.db.get(projectId))).not.toHaveProperty("slackWebhookUrl");
  });

  test("a project name longer than 100 characters is rejected and the old name stays", async () => {
    const { t, owner, projectId } = await setup();
    await expect(owner.mutation(api.projects.updateProject, { projectId, name: "a".repeat(101) })).rejects.toThrow(/100 characters/);
    expect(await t.run(async (ctx) => (await ctx.db.get(projectId))?.name)).toBe("Acme");
    await owner.mutation(api.projects.updateProject, { projectId, name: "a".repeat(100) });
  });
});

describe("saved Slack and Teams addresses", () => {
  const slack = `https://hooks.slack.com/services/${fakePath}`;
  const teams = `https://contoso.webhook.office.com/webhookb2/${fakePath}`;
  async function withAddresses() {
    const s = await setup();
    await s.t.run((ctx) => ctx.db.patch(s.projectId, { slackWebhookUrl: slack, teamsWebhookUrl: teams }));
    const stored = () => s.t.run(async (ctx) => { const p = await ctx.db.get(s.projectId); return [p?.slackWebhookUrl, p?.teamsWebhookUrl]; });
    return { ...s, stored };
  }

  test.each(["org:admin", "member", "annotator", "viewer"])("someone who is %s sees where alerts go but never the address", async (orgRole) => {
    const { t, projectId } = await withAddresses();
    const person = t.withIdentity({ subject: "someone", orgId: "org", orgRole });
    const seen = [
      await person.query(api.projects.getProjectById, { projectId }), await person.query(api.projects.getProject, { projectId }),
      await person.query(api.projects.getById, { id: projectId }), await person.query(api.projects.getProjectForAdmin, { projectId }),
      await person.query(api.projects.getProjectsByOrg, {}), await person.query(api.projects.getProjectsByUserOrOrg, {}),
      await person.query(api.projects.getProjectManagementSummary, { projectId }),
    ];
    expect(JSON.stringify(seen)).not.toContain(fakePath);
    expect(seen[0]).toMatchObject({ slackWebhookUrl: "https://hooks.slack.com/services/••••", teamsWebhookUrl: "https://contoso.webhook.office.com/••••" });
  });

  test("a form that sends the masked addresses back with other changes keeps the real ones", async () => {
    const { owner, projectId, stored } = await withAddresses();
    const shown = await owner.query(api.projects.getProjectById, { projectId });
    await owner.mutation(api.projects.updateProject, { projectId, name: "Renamed", slackWebhookUrl: shown!.slackWebhookUrl!, teamsWebhookUrl: shown!.teamsWebhookUrl! });
    expect(await stored()).toEqual([slack, teams]);
    // Also when the address was replaced after the form was opened.
    const newer = `https://prod-12.westus.logic.azure.com/workflows/${fakePath}`;
    await owner.mutation(api.projects.updateProject, { projectId, teamsWebhookUrl: newer });
    await owner.mutation(api.projects.updateProject, { projectId, teamsWebhookUrl: shown!.teamsWebhookUrl! });
    expect(await stored()).toEqual([slack, newer]);
  });

  test("a masked address with something typed onto it is refused", async () => {
    const { owner, projectId, stored } = await withAddresses();
    await expect(owner.mutation(api.projects.updateProject, { projectId, slackWebhookUrl: "https://hooks.slack.com/services/••••/T1" })).rejects.toThrow(/Paste the full address/);
    expect(await stored()).toEqual([slack, teams]);
  });

  test("a masked address pasted where none is saved is refused, not quietly dropped", async () => {
    const { owner, projectId } = await setup();
    await expect(owner.mutation(api.projects.updateProject, { projectId, slackWebhookUrl: "https://hooks.slack.com/services/••••" })).rejects.toThrow(/Paste the full address/);
  });

  test("a test alert goes to the saved address, and a failed one does not repeat it", async () => {
    const { owner, projectId } = await withAddresses();
    const fetchMock = vi.fn(async (url: string) => { throw new TypeError(`error sending request for url (${url})`); });
    vi.stubGlobal("fetch", fetchMock);
    const failure = await owner.action(api.projects.sendTestAlert, { projectId, channel: "slack" }).then(() => "", (error: Error) => error.message);
    vi.unstubAllGlobals();
    expect(fetchMock.mock.calls[0][0]).toBe(slack);
    expect(failure).toContain("Slack test alert failed");
    expect(failure).not.toContain(fakePath);
  });
});

describe("test alerts", () => {
  afterEach(() => vi.unstubAllGlobals());

  test.each([
    ["slack", `https://hooks.slack.com/services/${fakePath}`],
    ["teams", `https://contoso.webhook.office.com/webhookb2/${fakePath}`],
    ["discord", `https://discord.com/api/webhooks/${fakePath}`],
  ] as const)("an internal test project never posts to %s", async (channel, address) => {
    const { t, owner, projectId } = await setup();
    await t.run((ctx) => ctx.db.patch(projectId, { isInternalTest: true, [`${channel}WebhookUrl`]: address }));
    const fetchMock = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(owner.action(api.projects.sendTestAlert, { projectId, channel })).rejects.toThrow(/internal test project/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test.each([
    ["slack", `https://hooks.slack.com/services/${fakePath}`, "Slack channel"],
    ["teams", `https://contoso.webhook.office.com/webhookb2/${fakePath}`, "Teams channel"],
    ["discord", `https://discord.com/api/webhooks/${fakePath}`, "Discord channel"],
  ] as const)("a %s test names the project, reports a refusal and is only for admins", async (channel, address, text) => {
    const { t, owner, member, projectId } = await setup();
    await expect(owner.action(api.projects.sendTestAlert, { projectId, channel })).rejects.toThrow(/before sending a test alert/);
    await t.run((ctx) => ctx.db.patch(projectId, { [`${channel}WebhookUrl`]: address }));
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(member.action(api.projects.sendTestAlert, { projectId, channel })).rejects.toThrow(/access denied/);
    expect(fetchMock).not.toHaveBeenCalled();
    await owner.action(api.projects.sendTestAlert, { projectId, channel });
    expect(fetchMock.mock.calls[0][0]).toBe(address);
    expect(String(fetchMock.mock.calls[0][1].body)).toMatch(new RegExp(`roject Acme is connected to this ${text}`));
    fetchMock.mockResolvedValueOnce(new Response("no", { status: 404 }));
    await expect(owner.action(api.projects.sendTestAlert, { projectId, channel })).rejects.toThrow(/test alert failed/);
  });

  test.each(["slack", "teams"] as const)("the %s test post is cut off after a timeout and does not follow redirects", async (channel) => {
    const fetchMock = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    const t = convexTest(schema, modules);
    const projectId = await t.run((ctx) => ctx.db.insert("projects", {
      name: "Acme", clerkOrgId: "org", clerkUserId: "owner",
      slackWebhookUrl: `https://hooks.slack.com/services/${fakePath}`,
      teamsWebhookUrl: `https://contoso.webhook.office.com/webhookb2/${fakePath}`,
    }));
    const owner = t.withIdentity({ subject: "owner", orgId: "org", orgRole: "org:admin" });

    await owner.action(api.projects.sendTestAlert, { projectId, channel });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.redirect).toBe("manual");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("project text settings", () => {

  async function setup() {
    const t = convexTest(schema, modules);
    const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Acme", clerkOrgId: "org", clerkUserId: "owner" }));
    return { t, projectId, owner: t.withIdentity({ subject: "owner", orgId: "org", orgRole: "org:admin" }) };
  }

  test("rejects a client name or report notes longer than the stored limit", async () => {
    const { owner, projectId } = await setup();
    await expect(
      owner.mutation(api.projects.updateProject, { projectId, name: "Acme", clientName: "c".repeat(101) }),
    ).rejects.toThrow("Client name must be 100 characters or fewer");
    await expect(
      owner.mutation(api.projects.updateProject, { projectId, name: "Acme", reportNotes: "n".repeat(1001) }),
    ).rejects.toThrow("Report notes must be 1000 characters or fewer");
  });

  test("saves a trimmed client name and notes at the limit", async () => {
    const { t, owner, projectId } = await setup();
    await owner.mutation(api.projects.updateProject, {
      projectId,
      name: "Acme",
      clientName: `  ${"c".repeat(100)}  `,
      reportNotes: "n".repeat(1000),
    });
    const saved = await t.run((ctx) => ctx.db.get(projectId));
    expect(saved?.clientName).toBe("c".repeat(100));
    expect(saved?.reportNotes).toHaveLength(1000);
  });
});

describe("redaction rule storage", () => {

  async function setup() {
    const t = convexTest(schema, modules);
    const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Acme", clerkOrgId: "org", clerkUserId: "owner" }));
    return { t, projectId, owner: t.withIdentity({ subject: "owner", orgId: "org", orgRole: "org:admin" }) };
  }

  test("a rule name that redaction does not know is rejected instead of silently ignored", async () => {
    const { t, owner, projectId } = await setup();
    await expect(
      owner.mutation(api.projects.updateProject, { projectId, name: "Acme", redactionRules: ["email", "passport"] }),
    ).rejects.toThrow("Unknown redaction rule: passport");
    expect((await t.run((ctx) => ctx.db.get(projectId)))?.redactionRules).toBeUndefined();
  });

  test("known rule names are saved", async () => {
    const { t, owner, projectId } = await setup();
    await owner.mutation(api.projects.updateProject, { projectId, name: "Acme", redactionRules: ["email", "ssn"] });
    expect((await t.run((ctx) => ctx.db.get(projectId)))?.redactionRules).toEqual(["email", "ssn"]);
  });
});
