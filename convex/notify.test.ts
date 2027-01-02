import { afterEach, expect, test, vi } from "vitest";
import { emailsLeft } from "./emailProviders";
import { explainFailure, postJson, sendEmail, signWebhookBody } from "./notify";
import { isBlockedIp, webhookBlockReason } from "./webhookGuard";
import { siteBase, slackEscape, slackPayload, webhookPayload } from "./alertMessages";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

const publicDns = async () => ["93.184.216.34"];
const reply = (status: number, body = "") => new Response(status === 204 ? null : body, { status });

test("a good Slack post says ok", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(reply(200, "ok"));
  expect(await postJson("slack", "https://hooks.slack.com/services/x", {})).toEqual({ ok: true, status: 200 });
});

test("Slack answering 200 with an error word counts as a failure with a plain reason", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(reply(200, "invalid_token"));
  const result = await postJson("slack", "https://hooks.slack.com/services/x", {});
  expect(result.ok).toBe(false);
  expect(result.error).toMatch(/no longer works/);
});

test("a dead Slack link (404 no_service) is explained", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(reply(404, "no_service"));
  const result = await postJson("slack", "https://hooks.slack.com/services/x", {});
  expect(result.error).toMatch(/new incoming webhook/);
  expect(fetchMock).toHaveBeenCalledTimes(1); // 4xx is not retried
});

test("server errors are retried once, then reported", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(reply(503));
  const result = await postJson("webhook", "https://example.com/hook", {}, publicDns);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(result).toMatchObject({ ok: false, status: 503 });
  expect(result.error).toMatch(/server error/);
});

test("a retry that works counts as delivered", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(reply(502)).mockResolvedValueOnce(reply(204));
  expect(await postJson("webhook", "https://example.com/hook", {}, publicDns)).toEqual({ ok: true, status: 204 });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("network errors never throw", async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("boom"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  const result = await postJson("webhook", "https://example.com/hook", {}, publicDns);
  expect(result.ok).toBe(false);
  expect(result.error).toMatch(/Could not reach/);
});

test("redirects are explained, not followed", () => {
  expect(explainFailure("webhook", 302, "")).toMatch(/redirected/);
  expect(explainFailure("webhook", 401, "")).toMatch(/refused/);
});

test("Slack messages escape user text and link to the dashboard", () => {
  expect(slackEscape("a <b> & c")).toBe("a &lt;b&gt; &amp; c");
  const payload = slackPayload({ event: "alert.fired", ruleName: "Cost <spike>", metric: "cost_usd", threshold: 5, value: 9, message: "Too much", projectId: "p1", dashboardUrl: "https://x/dashboard/p1/alerts", at: "2026-01-01T00:00:00Z" });
  expect(payload.text).toContain("Cost &lt;spike&gt;");
  expect(JSON.stringify(payload.blocks)).toContain("https://x/dashboard/p1/alerts");
});

test("webhook messages keep a stable shape for each event", () => {
  const base = { ruleId: "r1", ruleName: "R", metric: "failed_runs", threshold: 2, value: 3, message: "m", projectId: "p1", dashboardUrl: "u", at: "t" };
  expect(webhookPayload({ ...base, event: "alert.resolved" })).toEqual({ event: "alert.resolved", rule: { id: "r1", name: "R", metric: "failed_runs", threshold: 2 }, value: 3, message: "m", projectId: "p1", projectName: null, dashboardUrl: "u", firedAt: "t", runs: [] });
  expect(webhookPayload({ event: "alert.test", ruleName: "R", metric: "failed_runs", threshold: 2, message: "m", projectId: "p1", dashboardUrl: "u", at: "t" }).value).toBeNull();
});

const email = { to: ["a@example.com"], subject: "Hi", text: "t", html: "<p>t</p>", idempotencyKey: "k1" };

test("sendEmail says ok when the provider accepts the email", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.spyOn(globalThis, "fetch").mockResolvedValue(reply(200, "{}"));
  expect(await sendEmail(email)).toEqual({ ok: true, status: 200 });
});

test("sendEmail reports a provider error instead of hiding it", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.spyOn(globalThis, "fetch").mockResolvedValue(reply(422, "{}"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await sendEmail(email)).toMatchObject({ ok: false, status: 422 });
});

test("sendEmail reports a network failure without throwing", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("boom"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  const result = await sendEmail(email);
  expect(result.ok).toBe(false);
  expect(result.error).toBeTruthy();
});

test("sendEmail without an email key sends nothing and says so", async () => {
  vi.stubEnv("RESEND_API_KEY", "");
  const fetchMock = vi.spyOn(globalThis, "fetch");
  vi.spyOn(console, "info").mockImplementation(() => {});
  expect(await sendEmail(email)).toEqual({ ok: false, error: "Email is not set up" });
  expect(fetchMock).not.toHaveBeenCalled();
});

test("sendEmail asks the provider to send replies to the founder", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("EMAIL_REPLY_TO", "founder@example.com");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(reply(200, "{}"));
  await sendEmail(email);
  const sent = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
  expect(sent.reply_to).toBe("founder@example.com");
});

test("sendEmail goes through Brevo when Resend hits its daily cap", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("BREVO_API_KEY", "xkeysib_test");
  vi.stubEnv("EMAIL_FROM", "Uncoil <alerts@uncoil.dev>");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(reply(429, "{}")).mockResolvedValueOnce(reply(201, "{}"));
  expect(await sendEmail(email)).toEqual({ ok: true, status: 201 });
  const [url, init] = fetchMock.mock.calls[1];
  expect(url).toBe("https://api.brevo.com/v3/smtp/email");
  expect((init?.headers as Record<string, string>)["api-key"]).toBe("xkeysib_test");
  const sent = JSON.parse(String(init?.body));
  expect(sent.sender).toEqual({ name: "Uncoil", email: "alerts@uncoil.dev" });
  expect(sent.to).toEqual(email.to.map((address) => ({ email: address })));
  expect(sent.replyTo).toEqual({ email: "kb@uncoil.dev" });
});

test("sendEmail goes through Brevo when Resend is down or its key is refused", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("BREVO_API_KEY", "xkeysib_test");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  for (const first of [reply(503, "{}"), reply(401, "{}")]) {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(first).mockResolvedValueOnce(reply(201, "{}"));
    expect(await sendEmail(email)).toEqual({ ok: true, status: 201 });
    expect(fetchMock.mock.calls[1][0]).toBe("https://api.brevo.com/v3/smtp/email");
    fetchMock.mockRestore();
  }
});

test("sendEmail does not retry through Brevo when Resend rejects the email itself", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("BREVO_API_KEY", "xkeysib_test");
  vi.spyOn(console, "error").mockImplementation(() => {});
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(reply(422, "{}"));
  expect(await sendEmail(email)).toMatchObject({ ok: false, status: 422 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("sendEmail uses Brevo alone when only its key is set", async () => {
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("BREVO_API_KEY", "xkeysib_test");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(reply(201, "{}"));
  expect(await sendEmail(email)).toEqual({ ok: true, status: 201 });
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["https://api.brevo.com/v3/smtp/email"]);
});

test("Brevo gets the email again without extra headers when it refuses them", async () => {
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("BREVO_API_KEY", "xkeysib_test");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(reply(400, "{}")).mockResolvedValueOnce(reply(201, "{}"));
  expect(await sendEmail({ ...email, headers: { "List-Unsubscribe": "<https://uncoil.dev/u>" } })).toMatchObject({ ok: true });
  expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).headers).toEqual({ "List-Unsubscribe": "<https://uncoil.dev/u>" });
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).headers).toBeUndefined();
});

test("links in outgoing messages use the canonical host and never a doubled slash", () => {
  expect(siteBase("https://app.example.com/")).toBe("https://app.example.com");
  expect(siteBase(" https://app.example.com// ")).toBe("https://app.example.com");
  expect(siteBase("")).toBe("https://www.uncoil.dev");
  expect(siteBase(undefined)).toBe("https://www.uncoil.dev");
});

const fakeDns = (map: Record<string, string[]>) => async (host: string) => map[host] ?? [];

test("a webhook whose name now resolves to an internal address is not called", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(reply(200, "ok"));
  const result = await postJson("webhook", "https://hooks.example.com/x", {}, fakeDns({ "hooks.example.com": ["93.184.216.34", "169.254.169.254"] }));
  expect(result.ok).toBe(false);
  expect(result.error).toMatch(/private network/);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("a webhook that resolves to public addresses is sent", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(reply(204));
  const result = await postJson("webhook", "https://hooks.example.com/x", {}, fakeDns({ "hooks.example.com": ["93.184.216.34", "2606:2800:220:1::1"] }));
  expect(result).toEqual({ ok: true, status: 204 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("failed lookups block the send instead of skipping the check", async () => {
  expect(await webhookBlockReason("https://nowhere.example.com/x", fakeDns({}))).toMatch(/nothing was sent/);
  expect(await webhookBlockReason("https://x.example.com/", async () => { throw new Error("down"); })).toMatch(/nothing was sent/);
});

test("private, loopback, metadata and mapped addresses are blocked, public ones are not", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe"]) expect(isBlockedIp(ip), ip).toBe(true);
  for (const ip of ["93.184.216.34", "8.8.8.8", "2606:2800:220:1::1", "::ffff:5db8:d822"]) expect(isBlockedIp(ip), ip).toBe(false);
});

test("a webhook with a signing secret carries a signature the receiver can recompute", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(reply(204));
  await postJson("webhook", "https://example.com/hook", { a: 1 }, publicDns, "s3cret-s3cret-s3cret");
  const init = fetchMock.mock.calls[0][1] as RequestInit;
  const header = (init.headers as Record<string, string>)["X-Uncoil-Signature"];
  const [, t, sig] = header.match(/^t=(\d+),v1=([0-9a-f]{64})$/)!;
  expect(sig).toBe(await signWebhookBody("s3cret-s3cret-s3cret", Number(t), init.body as string));
  // independent check with node's HMAC
  const { createHmac } = await import("node:crypto");
  expect(sig).toBe(createHmac("sha256", "s3cret-s3cret-s3cret").update(`${t}.${init.body}`).digest("hex"));
});

test("a webhook without a secret is sent unsigned", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(reply(204));
  await postJson("webhook", "https://example.com/hook", {}, publicDns);
  expect((fetchMock.mock.calls[0][1] as RequestInit).headers).not.toHaveProperty("X-Uncoil-Signature");
});

const usage = (used: number) => reply(200, JSON.stringify({ emails: { daily: { used, limit: 100 }, monthly: { used, limit: 3000 } } }));
const sentTo = (fetchMock: { mock: { calls: unknown[][] } }) => fetchMock.mock.calls.map(([url]) => String(url));

test("routine email leaves the last Resend sends of the day to account email and goes through Brevo", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("BREVO_API_KEY", "xkeysib_test");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(usage(80)).mockResolvedValueOnce(reply(201, "{}"));
  expect(await sendEmail({ ...email, priority: "routine" })).toEqual({ ok: true, status: 201 });
  expect(sentTo(fetchMock)).toEqual(["https://api.resend.com/usage", "https://api.brevo.com/v3/smtp/email"]);
});

test("routine email is skipped near the cap when Brevo is not set up", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("BREVO_API_KEY", "");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(usage(99));
  expect((await sendEmail({ ...email, priority: "routine" })).ok).toBe(false);
  expect(sentTo(fetchMock)).toEqual(["https://api.resend.com/usage"]);
});

test("account email still goes through Resend near the cap, without reading the count", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("BREVO_API_KEY", "xkeysib_test");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(reply(200, "{}"));
  expect(await sendEmail(email)).toEqual({ ok: true, status: 200 });
  expect(sentTo(fetchMock)).toEqual(["https://api.resend.com/emails"]);
});

test("routine email sends as usual when the count cannot be read", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(reply(401, "{}")).mockResolvedValueOnce(reply(200, "{}"));
  expect(await sendEmail({ ...email, priority: "routine" })).toEqual({ ok: true, status: 200 });
  expect(sentTo(fetchMock)).toEqual(["https://api.resend.com/usage", "https://api.resend.com/emails"]);
});

const brevoAccount = (credits: number) => reply(200, JSON.stringify({ plan: [{ type: "sms", creditsType: "sendLimit", credits: 9 }, { type: "free", creditsType: "sendLimit", credits }] }));

test.each([
  ["room at both", usage(40), brevoAccount(300), 360],
  ["Resend's day used up", usage(100), brevoAccount(12), 12],
  ["both used up", usage(100), brevoAccount(0), 0],
  ["no count from Resend, room at Brevo", reply(401), brevoAccount(300), null],
  ["no count from Resend, Brevo used up", reply(401), brevoAccount(0), 0],
  ["no count from Brevo", usage(100), reply(500), null],
])("emails left: %s", async (_name, resend, brevo, left) => {
  const answer = async (url: unknown) => (String(url).includes("resend") ? resend : brevo);
  expect(await emailsLeft({ RESEND_API_KEY: "re_test", BREVO_API_KEY: "xkeysib_test" }, answer as typeof fetch)).toBe(left);
});

const errorEmail = { ...email, text: "Error: card of Ann declined", html: "<p>card of Ann declined</p>", withoutRunText: { subject: "s", text: "Open the run", html: "<p>Open the run</p>" } };

test("an email with a customer's error text goes through Brevo only when that is switched on", async () => {
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("BREVO_API_KEY", "xkeysib_test");
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => reply(200, "{}"));
  expect((await sendEmail(errorEmail)).ok).toBe(true);
  expect(sentTo(fetchMock)).toEqual(["https://api.resend.com/emails"]);
  fetchMock.mockClear();
  vi.stubEnv("ERROR_EMAILS_VIA_BREVO", "1");
  expect((await sendEmail({ ...errorEmail, priority: "routine" })).ok).toBe(true);
  expect(sentTo(fetchMock)).toEqual(["https://api.brevo.com/v3/smtp/email"]);
  expect(String(fetchMock.mock.calls[0][1]?.body)).toContain("card of Ann declined");
});

test.each([["refuses the email", "xkeysib_test"], ["has no key", ""]])("Resend never gets the error text when Brevo %s", async (_, brevoKey) => {
  vi.stubEnv("ERROR_EMAILS_VIA_BREVO", "1");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("BREVO_API_KEY", brevoKey);
  vi.spyOn(console, "error").mockImplementation(() => {});
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => reply(String(url).includes("brevo") ? 402 : 200, "{}"));
  expect((await sendEmail(errorEmail)).ok).toBe(true);
  const toResend = fetchMock.mock.calls.filter(([url]) => String(url) === "https://api.resend.com/emails");
  expect(toResend).toHaveLength(1);
  expect(String(toResend[0][1]?.body)).toContain("Open the run");
  expect(String(toResend[0][1]?.body)).not.toContain("Ann");
});

test("an error email that both providers refuse is reported as not sent, after one try each", async () => {
  vi.stubEnv("ERROR_EMAILS_VIA_BREVO", "1");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("BREVO_API_KEY", "xkeysib_test");
  vi.spyOn(console, "error").mockImplementation(() => {});
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => reply(500, "{}"));
  expect((await sendEmail(errorEmail)).ok).toBe(false);
  expect(sentTo(fetchMock)).toEqual(["https://api.brevo.com/v3/smtp/email", "https://api.resend.com/emails"]);
});
