/**
 * Lifecycle emails in the site's look: its paper grid as the ground, one quiet column, near-black panels, yellow as the
 * only accent, square corners, a dark footer. Email clients ignore web fonts and most CSS, so everything is inline tables.
 */
import { FAILURE_EMAILS_PER_OWNER_PER_DAY } from "./failure-email-limits.ts";
import { suggestGroupFix, type GroupFix } from "./error-group-fix.ts";
import { TRIAL_DAYS } from "./checkout-trial.ts";
import { FREE_DAILY_SPAN_LIMIT } from "./plan-limits.ts";
import { planById } from "./pricing-plans.ts";
import { freeDay, latePayment, latePaymentText, oldRunsDeleted, type PaymentState } from "./late-payment.ts";

const CREAM = "#eceae3";
const RULE = "#b9b7ad";
const INK = "#090909";
const YELLOW = "#f4d44d";
const MONO = "'SFMono-Regular',Menlo,Consolas,'Liberation Mono',monospace";
const SANS = "Arial,Helvetica,sans-serif";

export type RenderedEmail = { subject: string; html: string; text: string };

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] as string);
}

function firstName(name?: string) {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  return first.slice(0, 60) || "there";
}

function button(label: string, url: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="${INK}" style="background:${INK};border:2px solid ${YELLOW};border-right-width:6px;border-bottom-width:6px;padding:13px 20px;"><a href="${escapeHtml(url)}" style="color:${YELLOW};text-decoration:none;font-family:${SANS};font-size:16px;font-weight:700;">${escapeHtml(label)}&nbsp;&nbsp;&rarr;</a></td></tr></table>`;
}

function codePanel(label: string, lines: string[], wrap = false) {
  const body = lines.map((line) => `<div style="white-space:${wrap ? "pre-wrap;word-break:break-word" : "pre"};">${escapeHtml(line) || "&nbsp;"}</div>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${INK}" style="background:${INK};margin:0 0 10px;"><tr><td style="padding:16px 20px 4px;font-family:${SANS};font-size:14px;line-height:22px;color:${YELLOW};">${escapeHtml(label)}</td></tr><tr><td style="padding:0 20px 18px;font-family:${MONO};font-size:14px;line-height:23px;color:${CREAM};">${body}</td></tr></table>`;
}

/** A ruled box with a bold label above each line. */
function notePanel(rows: [label: string, body: string][]) {
  const row = (label: string, body: string) => `<tr><td style="padding:16px 20px 0;font-family:${SANS};font-size:15px;line-height:23px;font-weight:700;color:${INK};">${escapeHtml(label)}</td></tr><tr><td style="padding:2px 20px 0;font-family:${SANS};font-size:15px;line-height:24px;color:#33332f;">${escapeHtml(body)}</td></tr>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${RULE};margin:0 0 10px;">${rows.map(([label, body]) => row(label, body)).join("")}<tr><td style="height:18px;"></td></tr></table>`;
}

/** Why it failed and the fix, the same two lines the failing step shows in the dashboard. */
function fixPanel(fix: GroupFix) {
  return notePanel([["Why it failed", fix.cause], ["Fix", fix.fix]]);
}

function step(n: number, title: string, body: string) {
  return `<tr><td width="40" valign="top" style="padding:16px 0 0;border-top:1px solid ${RULE};font-family:${SANS};font-size:16px;line-height:24px;color:#77776f;">${n}</td><td style="padding:16px 0;border-top:1px solid ${RULE};"><p style="margin:0 0 3px;font-family:${SANS};font-size:16px;line-height:24px;font-weight:700;color:${INK};">${escapeHtml(title)}</p><p style="margin:0;font-family:${SANS};font-size:15px;line-height:24px;color:#4a4a45;">${body}</p></td></tr>`;
}

/** Dark text and its light twin, for mail apps that let an email bring its own dark colours (Apple Mail, Outlook on a Mac). */
const DARK_TEXT: Record<string, string> = { [INK]: "#f4f2ea", "#33332f": "#d6d4cb", "#4a4a45": "#bdbbb1", "#66645d": "#a9a79d", "#77776f": "#a9a79d" };

/** Gives each element with dark text a class, and the head the rules that turn those classes light in dark mode. */
function darkMode(html: string, assets: string): string {
  const body = html.replace(/<(\w+)((?:(?!style=)[^>])*)style="([^"]*)"/g, (tag, name: string, attrs: string, style: string) => {
    const colour = /(?:^|;)\s*color:\s*(#[0-9a-f]{6})/i.exec(style)?.[1]?.toLowerCase() ?? "";
    return DARK_TEXT[colour] ? `<${name}${attrs.trimEnd()} class="t${colour.slice(1)}" style="${style}"` : tag;
  });
  const text = Object.entries(DARK_TEXT).map(([from, to]) => `.t${from.slice(1)}{color:${to} !important}`).join("");
  return body.replace("</head>", `<style>:root{color-scheme:light dark;supported-color-schemes:light dark}@media (prefers-color-scheme:dark){.ground{background:#141412 url(${assets}/images/email/ink.png) center top repeat !important}${text}}</style></head>`);
}

/**
 * Most mail apps recolour an email in dark mode, and a style sheet can't stop them. Outlook turns every light background
 * into the same mid grey, so the paper has no background colour at all: ground.png is a see-through tint that makes paper
 * on white, and stays near-black on the app's own dark page. Dark panels and the text on them are left as they are, and so
 * are pictures, which is why the button is dark and the logo brings its own dark tile.
 */
function shell(args: { heading: string; greeting?: string; intro: string; content: string; footer: string; assets: string }) {
  const assets = escapeHtml(args.assets);
  const at = (file: string) => `${assets}/images/email/${file}`;
  const ground = (attrs: string, file: string, padding: string, body: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" ${attrs} background="${at(file)}" style="background-image:url(${at(file)});background-position:center top;"><tr><td align="center" style="padding:${padding};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;"><tr><td align="left" style="word-break:break-word;font-family:${SANS};">${body}</td></tr></table></td></tr></table>`;
  const logo = `<img src="${at("logo-tile.png")}" width="164" alt="Uncoil" style="display:block;border:0;outline:none;width:164px;height:auto;font-family:${SANS};font-size:22px;color:${INK};">`;
  const greeting = args.greeting ? `<p style="margin:0 0 14px;font-size:16px;line-height:27px;color:#33332f;">${escapeHtml(args.greeting)}</p>` : "";
  const main = `${logo}<div style="height:36px;line-height:36px;font-size:0;">&nbsp;</div>${greeting}<h1 style="margin:0 0 16px;font-family:${SANS};font-size:32px;line-height:38px;letter-spacing:-1px;font-weight:400;color:${INK};">${args.heading}</h1><p style="margin:0 0 26px;font-size:16px;line-height:27px;color:#33332f;">${args.intro}</p>${args.content}`;
  const footer = `<p style="margin:0;font-size:13px;line-height:21px;color:${RULE};">${args.footer}</p>`;
  return darkMode(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"></head><body style="margin:0;">${ground(`class="ground"`, "ground.png", "40px 24px 26px", main)}${ground(`bgcolor="${INK}"`, "ink.png", "28px 24px 34px", footer)}</body></html>`, assets);
}

function signoff() {
  return `<p style="margin:30px 0 24px;font-family:${SANS};font-size:16px;line-height:25px;color:${INK};">Kristoffer<br><span style="color:#66645d;">Founder, Uncoil</span></p>`;
}

/** A short letter from Kristoffer: it goes out in their name, and the question at the end is a real one. */
export function renderWelcomeEmail(args: { name?: string; origin: string; assets?: string }): RenderedEmail {
  const hi = `Hi ${firstName(args.name)},`;
  const url = `${args.origin}/onboarding`;
  const who = "I'm Kristoffer. I build Uncoil, and I read every reply to this email myself.";
  const start = "The best first step is to send one run from your own agent. On the setup page, pick “With my coding agent” and it does the setup from one prompt. Or pick “By hand” for the code.";
  const after = "Then you see every step of that run, and where it broke if it failed.";
  const question = "What does your agent do, and what goes wrong with it most often?";
  const reply = "Just reply. If the setup gives you trouble, tell me and I'll help you get it working.";
  const paragraph = (text: string) => `<p style="margin:0 0 20px;font-family:${SANS};font-size:16px;line-height:27px;color:#33332f;">${text}</p>`;
  const content = `${paragraph(start)}${paragraph(after)}${button("Send your first run", url)}<div style="height:30px;line-height:30px;font-size:0;">&nbsp;</div>${paragraph(`One question: <strong style="color:${INK};">${question}</strong>`)}${paragraph(reply)}${signoff()}`;
  const html = shell({ assets: args.assets ?? args.origin, heading: escapeHtml(hi), intro: who, content, footer: "You're getting this once because you created an Uncoil account." });
  const text = `${hi}\n\n${who}\n\n${start}\n\n${after}\n\nSend your first run: ${url}\n\nOne question: ${question}\n\n${reply}\n\nKristoffer\nFounder, Uncoil`;
  return { subject: "Welcome to Uncoil, and one question", html, text };
}

export function renderFirstTraceEmail(args: { name?: string; projectId: string; runId: string; origin: string; assets?: string }): RenderedEmail {
  const hi = `Hi ${firstName(args.name)},`;
  const project = `${args.origin}/dashboard/${encodeURIComponent(args.projectId)}`;
  const trace = `${project}/tracing/${encodeURIComponent(args.runId)}`;
  const costs = `${project}/costs`;
  const content = `${button("Open your trace", trace)}<p style="margin:28px 0 0;font-family:${SANS};font-size:16px;line-height:27px;color:#33332f;">Next, run your agent a few more times with real inputs, then open <a href="${escapeHtml(costs)}" style="color:${INK};font-weight:700;">Costs</a> to see which step spends the most.</p><p style="margin:16px 0 0;font-family:${SANS};font-size:16px;line-height:27px;color:#33332f;">Something look wrong in the trace? Reply to this email and I'll take a look.</p>${signoff()}`;
  const html = shell({ assets: args.assets ?? args.origin, greeting: hi, heading: "Your first trace is in.", intro: "Uncoil just received your agent's first run. Open it to see every step, model call, tool call, cost and error in order.", content, footer: `You're getting this once because your project received its first trace. Questions? <a href="mailto:hello@uncoil.dev" style="color:${CREAM};">hello@uncoil.dev</a>.` });
  const text = `${hi}\n\nUncoil just received your agent's first run. Open it to see every step, model call, tool call, cost and error in order:\n${trace}\n\nOne next step: run your agent a few more times with real inputs, then open Costs to see which step spends the most: ${costs}\n\nSomething look wrong in the trace? Reply and I'll take a look.\n\nKristoffer\nFounder, Uncoil\nhello@uncoil.dev`;
  return { subject: "Your first Uncoil trace is ready", html, text };
}

/** The setup prompt and steps, sent to the signed-in user's own address from the phone sign-up screen. */
export function renderSetupEmail(args: { name?: string; projectId: string; origin: string; prompt: string; assets?: string }): RenderedEmail {
  const hi = `Hi ${firstName(args.name)},`;
  const url = `${args.origin}/dashboard/${encodeURIComponent(args.projectId)}/quickstart`;
  const content = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">${step(1, "Open this email on your computer", "Open your project folder in a terminal or editor.")}${step(2, "Paste the prompt", "Paste it into Claude Code, Cursor or Codex.")}${step(3, "Approve the sign-in", "Your agent shows a link and a short code. Approve it in the browser. No key is ever pasted.")}</table>${codePanel("Prompt", args.prompt.split("\n"), true)}<div style="height:16px;"></div>${button("Open the setup", url)}<p style="margin:28px 0 0;font-family:${SANS};font-size:16px;line-height:27px;color:#33332f;">Stuck? Reply to this email and I'll help.</p>${signoff()}`;
  const html = shell({ assets: args.assets ?? args.origin, greeting: hi, heading: "Finish setup on your computer.", intro: "You asked for the setup steps by email. Paste the prompt below into your coding agent and it sends your first trace.", content, footer: `You're getting this once because you asked for it on the setup screen. Questions? <a href="mailto:hello@uncoil.dev" style="color:${CREAM};">hello@uncoil.dev</a>.` });
  const text = `${hi}\n\nYou asked for the setup steps by email.\n\n1. Open this email on your computer, in your project folder.\n2. Paste the prompt below into Claude Code, Cursor or Codex.\n3. Approve the sign-in link it shows. No key is ever pasted.\n\n--- prompt ---\n${args.prompt}\n--- end ---\n\nOpen the setup: ${url}\n\nStuck? Reply and I'll help.\n\nKristoffer\nFounder, Uncoil\nhello@uncoil.dev`;
  return { subject: "Your Uncoil setup steps", html, text };
}

/**
 * The emails someone has to act on to get in: confirm the address, choose a new password. Everything they need is real text
 * and a real button, so they still work where a mail app blocks pictures. They say who sent them and why, and tell someone who
 * did not ask for it what to do. The full link is only in the text version; the HTML has it behind words.
 */
function accountEmail(args: { subject: string; heading: string; body: string; action: string; url: string; why: string; after?: string; assets: string }): RenderedEmail {
  const small = (body: string, margin: string) => `<p style="margin:${margin};font-family:${SANS};font-size:14px;line-height:23px;color:#4a4a45;">${body}</p>`;
  const content = `${button(args.action, args.url)}${small(`If the button does not work, <a href="${escapeHtml(args.url)}" style="color:${INK};">use this link</a>.`, "24px 0 0")}${args.after ?? ""}`;
  const footer = `${escapeHtml(args.why)}<br><br>Questions? Reply to this email.<br>Uncoil, <a href="https://www.uncoil.dev" style="color:${CREAM};">www.uncoil.dev</a>`;
  const html = shell({ assets: args.assets, heading: escapeHtml(args.heading), intro: escapeHtml(args.body), content: `${content}<div style="height:14px;line-height:14px;font-size:0;">&nbsp;</div>`, footer });
  const text = `${args.heading}\n\n${args.body}\n\n${args.action}: ${args.url}\n\n${args.why}\n\nQuestions? Reply to this email.\nUncoil, https://www.uncoil.dev`;
  return { subject: args.subject, html, text };
}

export function renderConfirmEmail(args: { url: string; origin: string; assets?: string }): RenderedEmail {
  const assets = args.assets ?? args.origin;
  const seen = `<p style="margin:36px 0 12px;font-family:${SANS};font-size:16px;line-height:24px;font-weight:700;color:${INK};">What you get: the step that broke, and a fix to copy</p><img src="${escapeHtml(assets)}/images/email/newsletter-1/run.png" width="520" alt="A failed run in Uncoil, open on the step that broke" style="display:block;border:0;width:100%;max-width:520px;height:auto;font-family:${SANS};font-size:14px;color:#4a4a45;">`;
  return accountEmail({
    subject: "Confirm your email for Uncoil",
    heading: "Confirm your email",
    body: "You signed up for Uncoil with this address. Confirm it to finish setting up your account. The link works for 60 minutes, on any device.",
    action: "Confirm email",
    url: args.url,
    why: "If you did not sign up, do not press the button. You can ignore this email, and the address stays unconfirmed.",
    after: seen,
    assets,
  });
}

export function renderResetPasswordEmail(args: { url: string; origin: string; assets?: string }): RenderedEmail {
  return accountEmail({
    subject: "Reset your Uncoil password",
    heading: "Reset your password",
    body: "Someone asked for a new password for the Uncoil account with this address. Use the button to choose one. The link works for 60 minutes.",
    action: "Choose a new password",
    url: args.url,
    why: "If that was not you, ignore this email. Your password stays the same.",
    assets: args.assets ?? args.origin,
  });
}

/** Team invitation: who invited them, to which workspace, and one button to accept. The link lasts 7 days. */
export function renderInviteEmail(args: { inviterName?: string; inviterEmail?: string; workspace: string; role: string; url: string; origin: string; assets?: string }): RenderedEmail {
  const name = (args.inviterName ?? "").trim().slice(0, 80);
  const address = (args.inviterEmail ?? "").trim().slice(0, 120);
  // The address goes beside the name: a sign-up name can be a handle ("uncoil") that says nothing about who sent it.
  const inviter = name && address && name !== address ? `${name} (${address})` : name || address || "A teammate";
  const workspace = args.workspace.trim().slice(0, 80) || "their workspace";
  const role = args.role.trim().slice(0, 40) || "member";
  const intro = `${escapeHtml(inviter)} invited you to the Uncoil workspace <strong>${escapeHtml(workspace)}</strong> as ${escapeHtml(role)}. Uncoil shows every step, model call, tool call, cost and failure your AI agents make.`;
  const content = `${button("Accept the invitation", args.url)}<p style="margin:28px 0 0;font-family:${SANS};font-size:16px;line-height:27px;color:#33332f;">Sign in or create an account with this email address, then accept. The link works for 7 days. If you weren't expecting this, you can ignore it.</p>${signoff()}`;
  const html = shell({ assets: args.assets ?? args.origin, greeting: "Hi there,", heading: `You're invited to ${escapeHtml(workspace)}`, intro, content, footer: `You're getting this because ${escapeHtml(inviter)} invited this address. Questions? <a href="mailto:hello@uncoil.dev" style="color:${CREAM};">hello@uncoil.dev</a>.` });
  const text = `Hi there,\n\n${inviter} invited you to the Uncoil workspace "${workspace}" as ${role}.\n\nAccept the invitation: ${args.url}\n\nSign in or create an account with this email address, then accept. The link works for 7 days. If you weren't expecting this, you can ignore it.\n\nKristoffer\nFounder, Uncoil\nhello@uncoil.dev`;
  return { subject: `${inviter} invited you to ${workspace} on Uncoil`, html, text };
}

/** An error in a text email. Many errors already start with the word, and then it is not said twice. */
const errorLine = (error: string) => (/^Error:/.test(error) ? error : `Error: ${error}`);

/** Tells the project owner a run failed, or that an error they resolved came back. Sent at most once an hour per project, with a daily limit per owner. `hideError` leaves out the error and the fix read from it. */
export function renderFailureEmail(args: { projectName: string; projectId: string; runId: string; message: string; cameBack: boolean; unsubscribe: string; origin: string; hideError?: boolean; assets?: string }): RenderedEmail {
  const project = args.projectName.trim().slice(0, 80) || "your project";
  const error = args.hideError ? "The error text is not in this email. Open the run to read it." : args.message.trim().slice(0, 300) || "No error message was sent.";
  const base = `${args.origin}/dashboard/${encodeURIComponent(args.projectId)}`;
  const run = `${base}/tracing/${encodeURIComponent(args.runId)}`;
  const lead = args.cameBack ? `An error you marked resolved came back in <strong>${escapeHtml(project)}</strong>.` : `A run in <strong>${escapeHtml(project)}</strong> failed.`;
  const fix = args.hideError ? null : suggestGroupFix({ message: error });
  const content = `${codePanel("Error", [error], true)}${fix ? fixPanel(fix) : ""}<div style="height:16px;"></div>${button(fix ? "Open the run to fix it" : "Open the run", run)}<p style="margin:28px 0 0;font-family:${SANS};font-size:16px;line-height:27px;color:#33332f;">The run shows each step, so you can see where it broke. More failures within the hour are on the <a href="${escapeHtml(`${base}/tracing`)}" style="color:${INK};font-weight:700;">Tracing page</a>, not in more emails.</p>${signoff()}`;
  const html = shell({ assets: args.assets ?? args.origin, heading: args.cameBack ? `An error came back.` : `A run failed.`, intro: args.hideError ? lead : `${lead} Here is what it said.`, content, footer: `You get at most one of these an hour per project you own, and ${FAILURE_EMAILS_PER_OWNER_PER_DAY} a day in total. <a href="${escapeHtml(args.unsubscribe)}" style="color:${CREAM};">Stop failure emails</a>. Questions? <a href="mailto:hello@uncoil.dev" style="color:${CREAM};">hello@uncoil.dev</a>.` });
  const text = `${args.cameBack ? `An error you marked resolved came back in "${project}".` : `A run in "${project}" failed.`}\n\n${errorLine(error)}${fix ? `\n\nWhy it failed: ${fix.cause}\nFix: ${fix.fix}` : ""}\n\nOpen the run: ${run}\n\nYou get at most one of these an hour per project you own, and ${FAILURE_EMAILS_PER_OWNER_PER_DAY} a day in total. Stop failure emails: ${args.unsubscribe}\n\nKristoffer\nFounder, Uncoil`;
  return { subject: args.cameBack ? `Uncoil: an error came back in ${project}` : `Uncoil: a run failed in ${project}`, html, text };
}

/** Tells the project owner a terminal sign-in made one more key, so one they did not expect can be revoked. */
export function renderKeyAddedEmail(args: { projectName: string; projectId: string; keyName: string; last4: string; addedBy?: string; origin: string; assets?: string }): RenderedEmail {
  const project = args.projectName.trim().slice(0, 80) || "your project";
  const keys = `${args.origin}/dashboard/${encodeURIComponent(args.projectId)}/settings?tab=api-keys`;
  const by = args.addedBy ? ` ${args.addedBy} approved it.` : "";
  const what = `, "${args.keyName}" (ending ${args.last4}), made by a terminal sign-in.${by} It can send and read this project's data. The keys you already use keep working.`;
  const next = "If you or a teammate just connected a computer, there is nothing to do. If not, revoke the key on the API keys page, then change the password of the account that approved it.";
  const content = `${button("See the project's keys", keys)}<p style="margin:28px 0 0;font-family:${SANS};font-size:16px;line-height:27px;color:#33332f;">${next}</p>${signoff()}`;
  const html = shell({ assets: args.assets ?? args.origin, heading: "A new API key was made.", intro: `<strong>${escapeHtml(project)}</strong> has a new API key${escapeHtml(what)}`, content, footer: `You get this each time a terminal sign-in adds a key to a project you own. Questions? <a href="mailto:hello@uncoil.dev" style="color:${CREAM};">hello@uncoil.dev</a>.` });
  const text = `"${project}" has a new API key${what}\n\n${next}\n\nAPI keys page: ${keys}\n\nKristoffer\nFounder, Uncoil`;
  return { subject: `Uncoil: a new API key was made for ${project}`, html, text };
}

/**
 * Tells a Free account's owner that the daily limit turned data away: what is not saved, when saving starts again and how to
 * upgrade. Sent at most once a month per account. `at` is when data was refused.
 */
export function renderDayLimitEmail(args: { projectName: string; projectId: string; projects: number; trial: boolean; at: number; origin: string; assets?: string }): RenderedEmail {
  const project = args.projectName.trim().slice(0, 80) || "Your project";
  const limit = FREE_DAILY_SPAN_LIMIT.toLocaleString("en-US");
  const pro = planById("pro");
  const refused = new Date(args.at);
  const reset = new Date(Date.UTC(refused.getUTCFullYear(), refused.getUTCMonth(), refused.getUTCDate() + 1)).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  const billing = `${args.origin}/dashboard/${encodeURIComponent(args.projectId)}/billing`;
  const settings = `${args.origin}/dashboard/account?tab=email`;
  const lead = `The Free plan saves ${limit} spans a day. A span is one step of a run. ${args.projects > 1 ? `Your ${args.projects} projects share that limit, and together they reached it.` : `"${project}" reached that limit.`}`;
  const rows: [string, string][] = [
    ["Not saved", "New steps that go over the limit, with their text, cost and errors. Runs from the rest of the day can be missing or incomplete."],
    ["Saved again from", `${reset}, 00:00 UTC. Everything saved before the limit stays.`],
  ];
  const upgrade = `Pro has no daily limit. It is $${pro.monthly} a month for ${pro.spans} spans${args.trial ? `, and the first ${TRIAL_DAYS} days are free` : ""}. New data is saved again within about a minute of upgrading.`;
  const leave = "If this was one busy day, you can leave it as it is.";
  const often = "You get this at most once a month, even if you reach the limit again.";
  const paragraph = (text: string) => `<p style="margin:24px 0;font-family:${SANS};font-size:16px;line-height:27px;color:#33332f;">${escapeHtml(text)}</p>`;
  const content = `${notePanel(rows)}${paragraph(upgrade)}${button("Upgrade to Pro", billing)}${paragraph(leave)}${signoff()}`;
  const html = shell({ assets: args.assets ?? args.origin, heading: "You reached the daily limit.", intro: escapeHtml(lead), content, footer: `${often} To stop it, switch off Setup help in your <a href="${escapeHtml(settings)}" style="color:${CREAM};">email settings</a>. Questions? <a href="mailto:hello@uncoil.dev" style="color:${CREAM};">hello@uncoil.dev</a>.` });
  const text = `${lead}\n\n${rows.map(([label, body]) => `${label}: ${body}`).join("\n")}\n\n${upgrade}\n\nUpgrade to Pro: ${billing}\n\n${leave}\n\n${often} To stop it, switch off Setup help in your email settings: ${settings}\n\nKristoffer\nFounder, Uncoil`;
  return { subject: "You reached Uncoil's daily Free limit, so new data is not saved", html, text };
}

/** Tells the person who pays that a plan payment failed, the day the account moves to Free, and where to update the card. Sent once per failed payment. */
export function renderLatePaymentEmail(args: { state: PaymentState; now: number; origin: string; assets?: string }): RenderedEmail {
  const late = latePayment(args.state, args.now) ?? { plan: null, freeAt: null };
  const plan = late.plan ?? "your plan";
  const url = `${args.origin}/dashboard/projects`;
  const { failed, next } = latePaymentText(late);
  const lead = late.freeAt ? `${failed} You keep ${plan} until ${freeDay(late.freeAt)}.` : `${failed} ${next}`;
  const loss = late.freeAt ? `If it is still unpaid then, your account moves to Free. ${oldRunsDeleted()}, except the ones you kept. Pay before ${freeDay(late.freeAt)} (UTC) to keep your plan and its history.` : "";
  const how = "Press Update card at the top of the page, or open a project's Billing page and press Manage billing. Then change the card and pay the open invoice.";
  const done = "If you have already paid, there is nothing to do.";
  const paragraph = (text: string) => `<p style="margin:24px 0;font-family:${SANS};font-size:16px;line-height:27px;color:#33332f;">${escapeHtml(text)}</p>`;
  const content = `${loss ? paragraph(loss) : ""}${button("Update your card", url)}${paragraph(how)}${paragraph(done)}${signoff()}`;
  const html = shell({ assets: args.assets ?? args.origin, heading: "Your payment failed.", intro: escapeHtml(lead), content, footer: `You get this once for each failed payment, because you pay for this Uncoil account. Questions? <a href="mailto:hello@uncoil.dev" style="color:${CREAM};">hello@uncoil.dev</a>.` });
  const text = `${[lead, loss, `Update your card: ${url}`, how, done].filter(Boolean).join("\n\n")}\n\nKristoffer\nFounder, Uncoil`;
  return { subject: late.freeAt ? `Your Uncoil payment failed: you keep ${plan} until ${freeDay(late.freeAt)}` : "Your Uncoil payment failed, and your account is on Free", html, text };
}

/**
 * Tells the addresses on an alert rule what went over its limit and in which project, with a button to the run behind it,
 * and its error when the rule sends error text. A rule with no single run to blame opens the list of runs it looked at.
 */
export function renderAlertEmail(args: { projectName: string; projectId: string; ruleName: string; message: string; runs: { runId: string; url: string; about: string; error?: string }[]; runsLink: { label: string; href: string }; origin: string; assets?: string }): RenderedEmail {
  const project = args.projectName.trim().slice(0, 80) || "your project";
  const alerts = `${args.origin}/dashboard/${encodeURIComponent(args.projectId)}/alerts`;
  const all = { label: args.runsLink.label, url: `${args.origin}${args.runsLink.href}` };
  const first = args.runs.find((run) => run.error) ?? args.runs[0];
  const others = args.runs.filter((run) => run !== first);
  const fix = first?.error ? suggestGroupFix({ message: first.error }) : null;
  const main = first ? { label: fix ? "Open the run to fix it" : "Open the run", url: first.url } : all;
  const about = (run: (typeof args.runs)[number]) => (run.error ? `${run.about}. ${run.error === first?.error ? "Same error" : run.error}` : run.about);
  const short = (runId: string) => (runId.length > 60 ? `${runId.slice(0, 59)}…` : runId);
  const link = (label: string, url: string) => `<a href="${escapeHtml(url)}" style="color:${INK};font-weight:700;">${escapeHtml(label)}</a>`;
  const paragraph = (html: string) => `<p style="margin:16px 0 0;font-family:${SANS};font-size:16px;line-height:27px;color:#33332f;word-break:break-word;">${html}</p>`;
  const more = others.length ? paragraph(`Also behind this alert:${others.map((run) => `<br>${link(short(run.runId), run.url)}: ${escapeHtml(about(run))}`).join("")}`) : "";
  const content = `${first ? codePanel("Run behind it", [`${short(first.runId)}: ${first.about}`, ...(first.error ? [first.error] : [])], true) : ""}${fix ? fixPanel(fix) : ""}<div style="height:16px;"></div>${button(main.label, main.url)}<div style="height:12px;"></div>${more}${first ? paragraph(link(all.label, all.url)) : ""}${signoff()}`;
  const why = `You get this because your address is on the alert rule "${args.ruleName}".`;
  const html = shell({ assets: args.assets ?? args.origin, heading: "An alert fired.", intro: `A rule in <strong>${escapeHtml(project)}</strong> went over its limit. ${escapeHtml(args.message)}`, content, footer: `${escapeHtml(why)} Change or pause it on the <a href="${escapeHtml(alerts)}" style="color:${CREAM};">Alerts page</a>. Questions? <a href="mailto:hello@uncoil.dev" style="color:${CREAM};">hello@uncoil.dev</a>.` });
  const text = `An alert fired in "${project}".\n\n${args.message}${first ? `\n\nRun behind it: ${short(first.runId)}: ${first.about}${first.error ? `\n${errorLine(first.error)}` : ""}` : ""}${fix ? `\n\nWhy it failed: ${fix.cause}\nFix: ${fix.fix}` : ""}\n\n${main.label}: ${main.url}${others.length ? `\n\nAlso behind this alert:\n${others.map((run) => `${about(run)}\n${run.url}`).join("\n")}` : ""}${first ? `\n\n${all.label}: ${all.url}` : ""}\n\n${why} Change or pause it: ${alerts}\n\nKristoffer\nFounder, Uncoil`;
  return { subject: `Uncoil alert: ${args.ruleName} in ${project}`, html, text };
}

/** Tells the project owner their Free key was paused for sending too much. Sent once per pause. */
export function renderKeyPausedEmail(args: { projectName: string; projectId: string; pausedKey?: string; origin: string; assets?: string }): RenderedEmail {
  const project = args.projectName.trim().slice(0, 80) || "your project";
  const keys = `${args.origin}/dashboard/${encodeURIComponent(args.projectId)}/settings?tab=api-keys`;
  const key = args.pausedKey?.slice(0, 160) || "One key";
  const kept = "kept sending far more than the Free plan's 300 calls a minute.";
  const why = "New runs are not saved while the keys are paused. The runs you already have are safe. Agents that use the SDK keep running, but model calls sent through the Uncoil gateway are refused until the keys are back on.";
  const next = "Look for a loop, or lower the sample rate. Then turn the keys back on from the API keys page. If the traffic was not yours, replace or revoke that key there first.";
  const content = `${button("Open the API keys page", keys)}<p style="margin:28px 0 0;font-family:${SANS};font-size:16px;line-height:27px;color:#33332f;">${next}</p>${signoff()}`;
  const html = shell({ assets: args.assets ?? args.origin, heading: "Your API keys are paused.", intro: `We paused the API keys of <strong>${escapeHtml(project)}</strong>. ${escapeHtml(key[0].toUpperCase() + key.slice(1))} ${kept} ${why}`, content, footer: `You get this once each time keys are paused. Questions? <a href="mailto:hello@uncoil.dev" style="color:${CREAM};">hello@uncoil.dev</a>.` });
  const text = `We paused the API keys of "${project}". ${key[0].toUpperCase() + key.slice(1)} ${kept} ${why}\n\n${next}\n\nAPI keys page: ${keys}\n\nKristoffer\nFounder, Uncoil`;
  return { subject: `Uncoil: the API keys of ${project} are paused`, html, text };
}

/** One part of a notice email. All text is plain and escaped here. `meter` is a bar for a share of a limit that is used. */
export type NoticeBlock =
  | { text: string }
  | { title: string }
  | { meter: { label: string; percent: number; partial?: boolean } }
  | { rows: [label: string, body: string][] }
  /** Numbered lines. A line can be a link, and words between backticks are shown as code. */
  | { steps: { text: string; url?: string }[] }
  | { button: { label: string; url: string } }
  | { link: { label: string; url: string; before?: string } };

/** The bar is made of cell borders: Outlook dulls a yellow fill in dark mode, and leaves borders on a dark panel alone. */
function meter(label: string, percent: number, partial = false) {
  const filled = percent >= 100 ? 20 : Math.max(1, Math.floor(percent / 5));
  const cells = Array.from({ length: 20 }, (_, i) => `<td width="5%" style="border-top:12px solid ${i < filled ? YELLOW : "#3a3933"};font-size:0;line-height:0;"></td>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${INK}" style="background:${INK};margin:0 0 26px;"><tr><td style="padding:16px 8px 8px 20px;font-family:${SANS};font-size:14px;line-height:22px;color:${CREAM};">${escapeHtml(label)}</td><td align="right" style="padding:16px 20px 8px 8px;font-family:${MONO};font-size:16px;line-height:22px;font-weight:700;color:${YELLOW};white-space:nowrap;">${partial ? "at least " : ""}${percent}%</td></tr><tr><td colspan="2" style="padding:0 17px 17px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="3"><tr>${cells}</tr></table></td></tr></table>`;
}

function noticeBlock(block: NoticeBlock): string {
  const paragraph = (html: string) => `<p style="margin:0 0 20px;font-family:${SANS};font-size:16px;line-height:27px;color:#33332f;">${html}</p>`;
  const link = (label: string, url: string) => `<a href="${escapeHtml(url)}" style="color:${INK};font-weight:700;">${escapeHtml(label)}</a>`;
  if ("text" in block) return paragraph(escapeHtml(block.text));
  if ("title" in block) return `<p style="margin:26px 0 12px;font-family:${SANS};font-size:16px;line-height:24px;font-weight:700;color:${INK};">${escapeHtml(block.title)}</p>`;
  if ("meter" in block) return meter(block.meter.label, block.meter.percent, block.meter.partial);
  if ("rows" in block) return notePanel(block.rows);
  if ("button" in block) return `${button(block.button.label, block.button.url)}<div style="height:26px;line-height:26px;font-size:0;">&nbsp;</div>`;
  if ("link" in block) return paragraph(`${block.link.before ? `${escapeHtml(block.link.before)} ` : ""}${link(block.link.label, block.link.url)}${block.link.before ? "." : ""}`);
  const line = ({ text, url }: { text: string; url?: string }) => (url ? link(text, url) : escapeHtml(text).replace(/`([^`]+)`/g, `<code style="font-family:${MONO};font-size:14px;color:${INK};">$1</code>`));
  const cell = `padding:12px 0;border-top:1px solid ${RULE};font-family:${SANS};font-size:15px;line-height:24px;`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">${block.steps.map((item, i) => `<tr><td width="32" valign="top" style="${cell}color:#77776f;">${i + 1}</td><td style="${cell}color:#33332f;">${line(item)}</td></tr>`).join("")}</table>`;
}

/** The look for short notices about usage, budgets and setup. The caller writes the words; `why` says why it was sent and can end in a link. */
export function renderNotice(args: { heading: string; intro: string; blocks: NoticeBlock[]; why: string; whyLink?: { label: string; url: string }; origin: string }): string {
  const link = (label: string, url: string) => `<a href="${escapeHtml(url)}" style="color:${CREAM};">${escapeHtml(label)}</a>`;
  const footer = `${escapeHtml(args.why)} ${args.whyLink ? `${link(args.whyLink.label, args.whyLink.url)}. ` : ""}Questions? ${link("hello@uncoil.dev", "mailto:hello@uncoil.dev")}.`;
  return shell({ assets: args.origin, heading: escapeHtml(args.heading), intro: escapeHtml(args.intro), content: args.blocks.map(noticeBlock).join(""), footer });
}
