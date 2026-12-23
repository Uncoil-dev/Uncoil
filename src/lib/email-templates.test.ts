import assert from "node:assert/strict";
import test from "node:test";
import { renderAlertEmail, renderDayLimitEmail, renderFailureEmail, renderFirstTraceEmail, renderInviteEmail, renderKeyAddedEmail, renderLatePaymentEmail, renderKeyPausedEmail, renderSetupEmail, renderWelcomeEmail } from "./email-templates.ts";

const origin = "https://www.uncoil.dev";

test("welcome email escapes names and stays in the palette", () => {
  const email = renderWelcomeEmail({ name: '<script>alert(1)</script> Eve', origin });
  assert.ok(!email.html.includes("<script>"));
  assert.match(email.html, /#f4d44d/);
  assert.ok(!/border-radius/.test(email.html));
  assert.ok(email.text.includes(`${origin}/onboarding`));
});

test("welcome email sends people to the setup page and carries no code", () => {
  const email = renderWelcomeEmail({ origin });
  for (const body of [email.html, email.text]) {
    assert.ok(body.includes(`${origin}/onboarding`), "links the setup page");
    assert.ok(body.includes("tool call"), "says what they will see");
    assert.ok(!/pip install|npm install|init\(\)/.test(body), "no setup code");
  }
});

test("first-trace email links the trace, suggests a next step and escapes the name", () => {
  const email = renderFirstTraceEmail({ name: "<i>Eve</i> Doe", projectId: "p 1", runId: "run/2", origin });
  const trace = `${origin}/dashboard/p%201/tracing/run%2F2`;
  assert.ok(email.html.includes(trace));
  assert.ok(email.text.includes(trace));
  assert.ok(email.html.includes(`${origin}/dashboard/p%201/costs`));
  assert.ok(!email.html.includes("<i>Eve</i>"));
  assert.match(email.html, /#f4d44d/);
});

test("setup email carries the whole prompt and escapes the name", () => {
  const prompt = "Set up Uncoil.\n1. Install <sdk>\n2. Run doctor";
  const email = renderSetupEmail({ name: "<b>Eve</b>", projectId: "abc123", origin, prompt });
  assert.ok(email.text.includes(prompt));
  assert.ok(email.html.includes("Install &lt;sdk&gt;"));
  assert.ok(!email.html.includes("<b>Eve</b>"));
  assert.ok(email.html.includes(`${origin}/dashboard/abc123/quickstart`));
});

test("invite email names the inviter and workspace, links the invitation and escapes both", () => {
  const url = `${origin}/accept-invitation?id=inv_1`;
  const email = renderInviteEmail({ inviterName: "<b>Eve</b>", workspace: "Acme <AI>", role: "developer", url, origin });
  assert.ok(email.html.includes(url) && email.text.includes(url));
  assert.ok(!email.html.includes("<b>Eve</b>") && !email.html.includes("Acme <AI>"));
  assert.match(email.text, /Acme <AI>/);
  assert.match(email.html, /7 days/);
});

test("invite email still reads well without an inviter name", () => {
  const email = renderInviteEmail({ workspace: "Acme", role: "viewer", url: `${origin}/accept-invitation?id=x`, origin });
  assert.match(email.subject, /^A teammate invited you to Acme/);
});

test("invite email names the inviter with their email, so a handle-like name still says who", () => {
  const email = renderInviteEmail({ inviterName: "uncoil", inviterEmail: "admin@uncoil.dev", workspace: "Data Eng Test", role: "viewer", url: `${origin}/accept-invitation?id=x`, origin });
  assert.match(email.subject, /^uncoil \(admin@uncoil\.dev\) invited you to Data Eng Test/);
  assert.match(email.html, /uncoil \(admin@uncoil\.dev\) invited you/);
  const noName = renderInviteEmail({ inviterEmail: "jerry@example.com", workspace: "Acme", role: "viewer", url: `${origin}/accept-invitation?id=x`, origin });
  assert.match(noName.subject, /^jerry@example\.com invited you/);
});

test("emails pin their colours for Outlook dark mode, which repaints them otherwise", () => {
  const email = renderInviteEmail({ inviterName: "Eve", workspace: "Acme", role: "viewer", url: `${origin}/accept-invitation?id=x`, origin });
  assert.match(email.html, /\[data-ogsb\] \.ub-f4d44d,\.ub-f4d44d\[data-ogsb\]\{background-color:#f4d44d !important;?\}/);
  assert.match(email.html, /\[data-ogsc\] \.uc-090909,\.uc-090909\[data-ogsc\]\{color:#090909 !important;?\}/);
  assert.match(email.html, /<td class="ub-f4d44d" style="background:#f4d44d;/);
  assert.ok(!/class="[^"]*"[^>]*class=/.test(email.html));
});

test("failure email links the failed run, escapes the error and offers one-click unsubscribe", () => {
  const unsubscribe = "https://api.uncoil.dev/email/unsubscribe?t=abc";
  const email = renderFailureEmail({ projectName: "<b>Bot</b>", projectId: "p1", runId: "r 1", message: "Tool <x> timed out", cameBack: false, unsubscribe, origin });
  const run = `${origin}/dashboard/p1/tracing/r%201`;
  assert.ok(email.html.includes(run) && email.text.includes(run));
  assert.ok(!email.html.includes("<b>Bot</b>") && !email.html.includes("Tool <x>"));
  assert.ok(email.html.includes(unsubscribe) && email.text.includes(unsubscribe));
  assert.match(email.subject, /failed/);
});

test("failure email says when a resolved error came back", () => {
  const email = renderFailureEmail({ projectName: "Bot", projectId: "p1", runId: "r1", message: "boom", cameBack: true, unsubscribe: "https://x", origin });
  assert.match(email.subject, /came back/);
});

test("failure email carries the likely cause and fix when the error matches a known one", () => {
  const email = renderFailureEmail({ projectName: "Bot", projectId: "p1", runId: "r1", message: "OpenAI 429: rate limit reached for gpt-4o", cameBack: false, unsubscribe: "https://x", origin });
  assert.ok(email.html.includes("Why it failed") && email.html.includes("rate-limited"));
  assert.match(email.text, /Fix: Reduce concurrency/);
  assert.ok(email.html.includes("Open the run to fix it"));
  const plain = renderFailureEmail({ projectName: "Bot", projectId: "p1", runId: "r1", message: "boom", cameBack: false, unsubscribe: "https://x", origin });
  assert.ok(!plain.html.includes("Why it failed") && !plain.text.includes("Fix:"));
});

test("key paused email says why, links the API keys page and escapes the project name", () => {
  const email = renderKeyPausedEmail({ projectName: "<b>Bot</b>", projectId: "p 1", pausedKey: 'the extra key "<b>Laptop" (ending ab12)', origin });
  const keys = `${origin}/dashboard/p%201/settings?tab=API+Keys`;
  assert.ok(email.html.includes(keys) && email.text.includes(keys));
  assert.ok(!email.html.includes("<b>Bot</b>"));
  assert.match(email.text, /came from the extra key "<b>Laptop" \(ending ab12\)/);
  assert.ok(!email.html.includes("<b>Laptop"));
  assert.match(email.text, /300 calls a minute/);
  assert.match(email.text, /turn the same key back on/);
  assert.match(email.text, /gateway are refused/);
});

test("new-key email names the key and who approved it, links the keys page and escapes", () => {
  const email = renderKeyAddedEmail({ projectName: "<b>Bot</b>", projectId: "p 1", keyName: "<i>Laptop</i>", last4: "ab12", addedBy: "sam@example.com", origin });
  const keys = `${origin}/dashboard/p%201/settings?tab=API+Keys`;
  assert.ok(email.html.includes(keys) && email.text.includes(keys));
  assert.ok(!/<b>Bot|<i>/.test(email.html));
  for (const part of ["<i>Laptop</i>", "ending ab12", "sam@example.com approved it", "revoke the key"]) assert.ok(email.text.includes(part), part);
});

const alertEmail = (runs: Parameters<typeof renderAlertEmail>[0]["runs"]) => renderAlertEmail({
  projectName: "<b>Bot</b>", projectId: "p1", ruleName: "Failures <i>", message: "Failures <i>: 3 failed runs in the last hour (limit 0).", runs,
  runsLink: { label: "Open the failed runs", href: "/dashboard/p1/tracing?failedOnly=1&range=24h" }, origin,
});

test("alert email shows the project, the error with its fix and a button to the run, escaped", () => {
  const email = alertEmail([
    { runId: "r 1", cost: "$0.50", status: "failed" },
    { runId: "r2", cost: "$0.50", status: "failed", error: "OpenAI 429: rate limit reached for <x>" },
    { runId: "r3", cost: "$0.50", status: "failed", error: "OpenAI 429: rate limit reached for <x>" },
  ]);
  assert.equal(email.subject, "Uncoil alert: Failures <i> in <b>Bot</b>");
  assert.ok(!/<b>|<i>|<x>/.test(email.html));
  assert.match(email.text, /Error: OpenAI 429/);
  assert.match(email.text, /Open the run to fix it: https:\/\/www\.uncoil\.dev\/dashboard\/p1\/tracing\/r2\n/);
  assert.match(email.text, /no error text yet\nhttps:.*r%201\nsame error\nhttps:.*r3/);
  assert.ok(email.html.includes("Why it failed") && email.html.includes("/dashboard/p1/alerts"));
});

test("alert email with no run to blame opens the list the rule looked at", () => {
  const email = alertEmail([]);
  assert.match(email.text, /Open the failed runs: https:\/\/www\.uncoil\.dev\/dashboard\/p1\/tracing\?failedOnly=1/);
  assert.ok(!email.text.includes("Error:") && !email.html.includes("Run behind it"));
});

test("daily limit email says what is not saved, when saving starts again and has one button to the project's plans", () => {
  const args = { projectName: "<b>Bot</b>", projectId: "p 1", projects: 1, trial: true, at: Date.parse("2026-12-31T23:30:00Z"), origin };
  const email = renderDayLimitEmail(args);
  for (const body of [email.html, email.text]) {
    for (const part of ["10,000 spans a day", "Friday, January 1, 00:00 UTC", "$19 a month for 200k spans", "first 7 days are free", `${origin}/dashboard/p%201/billing`, `${origin}/dashboard/account?tab=email`]) assert.ok(body.includes(part), part);
  }
  assert.ok(!email.html.includes("<b>Bot</b>"));
  assert.equal(email.html.match(/&rarr;<\/a>/g)?.length, 1, "one button");
  const several = renderDayLimitEmail({ ...args, projects: 2, trial: false });
  assert.match(several.text, /Your 2 projects share that limit/);
  assert.ok(!/days are free/.test(several.text), "an account that had its trial is not offered another");
});

test("failed payment email names the plan and the day it ends, and links to one place to pay", () => {
  const since = Date.parse("2026-12-22T10:00:00Z");
  const state = { status: "past_due", planTier: "pro", pastDueSince: since };
  const email = renderLatePaymentEmail({ state, now: since + 600_000, origin });
  assert.equal(email.subject, "Your Uncoil payment failed: you keep Pro until December 29, 2026");
  for (const body of [email.html, email.text]) {
    for (const part of ["You keep Pro until December 29, 2026", "older than 30 days are deleted 30 days after that", `${origin}/dashboard/projects`]) assert.ok(body.includes(part), part);
  }
  assert.equal(email.html.match(/&rarr;<\/a>/g)?.length, 1, "one button");
  const late = renderLatePaymentEmail({ state, now: since + 8 * 86_400_000, origin });
  assert.equal(late.subject, "Your Uncoil payment failed, and your account is on Free");
  assert.ok(!late.text.includes("December 29"), "no promise of a day that has passed");
});
