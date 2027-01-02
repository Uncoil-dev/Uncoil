import { existsSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { renderAlertEmail, renderConfirmEmail, renderDayLimitEmail, renderFailureEmail, renderFirstTraceEmail, renderInviteEmail, renderKeyAddedEmail, renderKeyPausedEmail, renderLatePaymentEmail, renderNotice, renderResetPasswordEmail, renderSetupEmail, renderWelcomeEmail } from "./email-templates.ts";

const origin = "https://www.uncoil.dev";

test("welcome email escapes names and stays in the palette", () => {
  const email = renderWelcomeEmail({ name: '<script>alert(1)</script> Eve', origin });
  assert.ok(!email.html.includes("<script>"));
  assert.match(email.html, /#f4d44d/);
  assert.ok(!/border-radius/.test(email.html));
  for (const file of ["ground.png", "ink.png"]) {
    assert.ok(email.html.includes(`${origin}/images/email/${file}`), `loads ${file}`);
    // Mail apps in dark mode darken the colour behind the picture and turn the text light. A solid light picture would hide that text.
    const colourType = readFileSync(new URL(`../../public/images/email/${file}`, import.meta.url))[25];
    assert.equal(colourType, 6, `${file} is see-through`);
  }
  assert.ok(email.text.includes(`${origin}/onboarding`));
});

test("welcome email sends people to the setup page instead of showing init() alone", () => {
  const email = renderWelcomeEmail({ origin });
  for (const body of [email.html, email.text]) {
    assert.ok(body.includes(`${origin}/onboarding`), "links the setup page");
    assert.ok(body.includes("What does your agent do"), "asks the one question");
    assert.ok(body.includes("Kristoffer"), "says who writes");
    assert.ok(!body.includes("init("), "init() alone splits one question into several runs");
  }
  const guide = readFileSync(new URL("../components/onboarding/connect-agent.tsx", import.meta.url), "utf8");
  for (const choice of ["With my coding agent", "By hand"]) {
    assert.ok(email.html.includes(choice) && email.text.includes(choice), `names the choice ${choice}`);
    assert.ok(guide.includes(`label: "${choice}"`), `the setup page still has ${choice}`);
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

test("account emails say who sent them, what to do if you did not ask, show no raw link and work without pictures", () => {
  const url = 'https://eu.cloud.uncoil.dev/api/auth/verify-email?token=a.b.c&callbackURL="x"';
  for (const email of [renderConfirmEmail({ url, origin }), renderResetPasswordEmail({ url, origin })]) {
    assert.ok(email.text.includes(url));
    assert.ok(email.html.includes('href="https://eu.cloud.uncoil.dev/api/auth/verify-email?token=a.b.c&amp;callbackURL=&quot;x&quot;"'));
    assert.equal(email.html.split("/verify-email").length, email.html.split('href="https://eu.cloud.uncoil.dev/api/auth/verify-email').length, "the link is behind words");
    for (const [, file] of email.html.matchAll(/<img src="https:\/\/www\.uncoil\.dev(\/[^"]+)"/g)) assert.ok(existsSync(new URL(`../../public${file}`, import.meta.url)), `${file} is on the site`);
    assert.ok(!/<a [^>]*>\s*<img/.test(email.html), "no link that is only a picture");
    for (const body of [email.html, email.text]) {
      assert.match(body, /60 minutes/);
      assert.match(body, /ignore this email/);
      assert.match(body, /www\.uncoil\.dev/);
    }
  }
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

test("emails have no light background, which Outlook turns mid grey in dark mode, and bring light text for apps that ask", () => {
  const failure = renderFailureEmail({ projectName: "Bot", projectId: "p1", runId: "r1", message: "OpenAI 429: rate limit reached", cameBack: false, unsubscribe: "https://x", origin });
  const welcome = renderWelcomeEmail({ origin });
  const notice = renderNotice({ heading: "h", intro: "i", blocks: [{ meter: { label: "Spans", percent: 80 } }, { title: "t" }, { rows: [["a", "b"]] }, { steps: [{ text: "run `x`" }, { text: "y", url: origin }] }, { button: { label: "Open", url: origin } }], why: "w", origin });
  for (const { html } of [failure, welcome, renderConfirmEmail({ url: origin, origin }), { html: notice }]) {
    const colours = [...html.matchAll(/(?:bgcolor="|background(?:-color)?:\s*)(#[0-9a-f]{6})/gi)].map(([, colour]) => colour);
    assert.ok(colours.length > 0 && colours.every((colour) => parseInt(colour.slice(1, 3), 16) < 0x20), `only dark backgrounds: ${colours}`);
    const [head, body] = html.split("</head>");
    for (const [, colour] of body.matchAll(/[;"]color:#([0-9a-f]{6})/g)) if (parseInt(colour.slice(0, 2), 16) < 0x80) assert.ok(head.includes(`.t${colour}{color:`) && body.includes(`class="t${colour}"`), `#${colour} has a light twin`);
    assert.ok(!/class="[^"]*"[^>]*class=/.test(html));
  }
});

test("notice emails escape every part, fill the bar by the share used and show backticks as code", () => {
  const evil = '<i>x</i>';
  const notice = (percent: number, atLeast = false) => renderNotice({ heading: evil, intro: evil, blocks: [{ meter: { label: evil, percent, atLeast } }, { text: evil }, { title: evil }, { rows: [[evil, evil]] }, { steps: [{ text: `${evil} \`npx <x>\`` }, { text: evil, url: 'https://x/"' }] }, { button: { label: evil, url: origin } }, { link: { before: evil, label: evil, url: origin } }], why: evil, whyLink: { label: evil, url: origin }, origin });
  const html = notice(81, true);
  assert.ok(!html.includes("<i>") && !html.includes("npx <x>") && html.includes("https://x/&quot;"));
  assert.match(html, /<code [^>]*>npx &lt;x&gt;<\/code>/);
  assert.ok(html.includes("at least 81%"));
  const filled = (percent: number) => notice(percent).match(/border-top:12px solid #f4d44d/g)?.length;
  assert.deepEqual([2, 81, 99, 100, 240].map(filled), [1, 16, 19, 20, 20]);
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

test("a text email says \"Error:\" once, also when the error starts with it", () => {
  const text = (message: string) => renderFailureEmail({ projectName: "Bot", projectId: "p1", runId: "r1", message, cameBack: false, unsubscribe: "https://x", origin }).text;
  assert.ok(text("Error: boom").includes("\n\nError: boom\n"));
  assert.ok(text("boom").includes("\n\nError: boom\n"));
});

test("failure email carries the likely cause and fix when the error matches a known one", () => {
  const email = renderFailureEmail({ projectName: "Bot", projectId: "p1", runId: "r1", message: "OpenAI 429: rate limit reached for gpt-4o", cameBack: false, unsubscribe: "https://x", origin });
  assert.ok(email.html.includes("Why it failed") && email.html.includes("rate-limited"));
  assert.match(email.text, /Fix: Reduce concurrency/);
  assert.ok(email.html.includes("Open the run to fix it"));
  const plain = renderFailureEmail({ projectName: "Bot", projectId: "p1", runId: "r1", message: "boom", cameBack: false, unsubscribe: "https://x", origin });
  assert.ok(!plain.html.includes("Why it failed") && !plain.text.includes("Fix:"));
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
    for (const part of ["You keep Pro until December 29, 2026", "older than 30 days are deleted 30 days later", `${origin}/dashboard/projects`]) assert.ok(body.includes(part), part);
  }
  assert.equal(email.html.match(/&rarr;<\/a>/g)?.length, 1, "one button");
  const late = renderLatePaymentEmail({ state, now: since + 8 * 86_400_000, origin });
  assert.equal(late.subject, "Your Uncoil payment failed, and your account is on Free");
  assert.ok(!late.text.includes("December 29"), "no promise of a day that has passed");
});

test("new-key email names the key and who approved it, links the keys page and escapes", () => {
  const email = renderKeyAddedEmail({ projectName: "<b>Bot</b>", projectId: "p 1", keyName: "<i>Laptop</i>", last4: "ab12", addedBy: "sam@example.com", origin });
  const keys = `${origin}/dashboard/p%201/settings?tab=api-keys`;
  assert.ok(email.html.includes(keys) && email.text.includes(keys));
  assert.ok(!/<b>Bot|<i>/.test(email.html));
  for (const part of ["<i>Laptop</i>", "ending ab12", "sam@example.com approved it", "revoke the key"]) assert.ok(email.text.includes(part), part);
});

test("alert email escapes names, and with no run to blame it opens the list the rule looked at", () => {
  const args = { projectName: "<b>Bot</b>", projectId: "p1", ruleName: "Slow <i>", message: "Slow <i>: 9s (limit 5s).", runsLink: { label: "Open the slowest runs", href: "/dashboard/p1/tracing?sort=latency" }, origin };
  const email = renderAlertEmail({ ...args, runs: [] });
  assert.equal(email.subject, "Uncoil alert: Slow <i> in <b>Bot</b>");
  assert.ok(!/<b>|<i>/.test(email.html));
  assert.match(email.text, /Open the slowest runs: https:\/\/www\.uncoil\.dev\/dashboard\/p1\/tracing\?sort=latency/);
  assert.ok(!email.text.includes("Run behind it"));
  assert.ok(!/<x>/.test(renderAlertEmail({ ...args, runs: [{ runId: "<x>", url: "https://www.uncoil.dev/r", about: "$0.50, failed" }] }).html));
});

test("alert email leads with the run whose error is known, with its likely fix, escaped", () => {
  const error = "OpenAI 429: rate limit reached for <x>";
  const run = (runId: string, error?: string) => ({ runId, url: `${origin}/r/${runId}`, about: "$0.50, failed", error });
  const email = renderAlertEmail({ projectName: "Bot", projectId: "p1", ruleName: "Failures", message: "Failures: 3 failed runs.", runs: [run("r1"), run("r2", error), run("r3", error)], runsLink: { label: "Open the failed runs", href: "/dashboard/p1/tracing" }, origin });
  assert.ok(!email.html.includes("<x>") && email.html.includes("Why it failed"));
  assert.match(email.text, /Run behind it: r2: \$0\.50, failed\nError: OpenAI 429: rate limit reached for <x>\n/);
  assert.match(email.text, /Open the run to fix it: https:\/\/www\.uncoil\.dev\/r\/r2\n/);
  assert.match(email.text, /\$0\.50, failed\nhttps:.*r1\n\$0\.50, failed\. Same error\nhttps:.*r3/);
});

test("key paused email says why, links the API keys page and escapes the project name", () => {
  const email = renderKeyPausedEmail({ projectName: "<b>Bot</b>", projectId: "p 1", pausedKey: `the extra key "<i>laptop</i>" (ending 1234)`, origin });
  const keys = `${origin}/dashboard/p%201/settings?tab=api-keys`;
  assert.ok(email.html.includes(keys) && email.text.includes(keys));
  assert.ok(!email.html.includes("<b>Bot</b>"));
  assert.match(email.text, /300 calls a minute/);
  assert.match(email.text, /turn the keys back on/);
  assert.match(email.text, /The extra key "<i>laptop<\/i>" \(ending 1234\) kept sending/);
  assert.ok(!email.html.includes("<i>laptop"));
  assert.match(email.text, /gateway are refused/);
});
