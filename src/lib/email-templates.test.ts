import assert from "node:assert/strict";
import test from "node:test";
import { renderFailureEmail, renderFirstTraceEmail, renderInviteEmail, renderLatePaymentEmail, renderSetupEmail, renderWelcomeEmail } from "./email-templates.ts";

const origin = "https://www.uncoil.dev";

test("welcome email escapes names and stays in the palette", () => {
  const email = renderWelcomeEmail({ name: '<script>alert(1)</script> Eve', origin });
  assert.ok(!email.html.includes("<script>"));
  assert.match(email.html, /#f4d44d/);
  assert.ok(!/border-radius/.test(email.html));
  assert.ok(email.text.includes(`${origin}/onboarding`));
});

test("welcome email shows the one-line init() setup for both SDKs", () => {
  const email = renderWelcomeEmail({ origin });
  for (const body of [email.html, email.text]) {
    assert.ok(body.includes("uncoil.init()"), "Python init");
    assert.ok(body.includes("init();"), "TypeScript init");
    assert.ok(body.includes("UNCOIL_API_KEY") && body.includes(".env.local"), "says where the key is saved");
    assert.ok(!body.includes("traceAgent") && !body.includes("trace_agent"), "no wrapper code");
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
