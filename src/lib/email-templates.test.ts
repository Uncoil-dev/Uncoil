import assert from "node:assert/strict";
import test from "node:test";
import { renderFailureEmail, renderFirstTraceEmail, renderInviteEmail, renderKeyAddedEmail, renderKeyPausedEmail, renderSetupEmail, renderWelcomeEmail } from "./email-templates.ts";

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
