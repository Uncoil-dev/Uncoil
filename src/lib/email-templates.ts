/**
 * Lifecycle emails in the site palette: cream page, near-black panels, yellow as the only accent,
 * square corners. Email clients ignore web fonts and most CSS, so everything is inline tables.
 */

const CREAM = "#eceae3";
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
  return `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:${YELLOW};border:1px solid ${INK};padding:14px 22px;"><a href="${escapeHtml(url)}" style="color:${INK};text-decoration:none;font-family:${MONO};font-size:13px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">${escapeHtml(label)}&nbsp; &rarr;</a></td></tr></table>`;
}

function codePanel(label: string, lines: string[], wrap = false) {
  const body = lines.map((line) => `<div style="white-space:${wrap ? "pre-wrap;word-break:break-word" : "pre"};">${escapeHtml(line) || "&nbsp;"}</div>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${INK};margin:0 0 8px;"><tr><td style="padding:16px 18px 6px;font-family:${MONO};font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:${YELLOW};">${escapeHtml(label)}</td></tr><tr><td style="padding:0 18px 16px;font-family:${MONO};font-size:13px;line-height:21px;color:${CREAM};">${body}</td></tr></table>`;
}

function step(n: number, title: string, body: string) {
  return `<tr><td width="52" valign="top" style="padding:14px 0 0;font-family:${MONO};font-size:13px;font-weight:700;color:${INK};"><span style="display:inline-block;background:${INK};color:${YELLOW};padding:3px 8px;">0${n}</span></td><td style="padding:12px 0 12px;border-bottom:1px solid #d9d6cb;"><p style="margin:0 0 3px;font-family:${SANS};font-size:15px;line-height:22px;font-weight:700;color:${INK};">${escapeHtml(title)}</p><p style="margin:0;font-family:${SANS};font-size:14px;line-height:22px;color:#4a4a45;">${body}</p></td></tr>`;
}

function shell(args: { tag: string; heading: string; greeting: string; intro: string; content: string; footer: string; hero: string; heroAlt: string; assets: string }) {
  const img = (file: string, alt: string, width: number, extra = "") => `<img src="${escapeHtml(args.assets)}/images/email/${file}" width="${width}" alt="${escapeHtml(alt)}" style="display:block;border:0;outline:none;width:100%;max-width:${width}px;height:auto;${extra}">`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"></head><body style="margin:0;background:${CREAM};"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${CREAM}" style="background:${CREAM};padding:28px 12px;"><tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f6f4ee" style="max-width:600px;background:#f6f4ee;border:1px solid ${INK};"><tr><td bgcolor="${INK}" style="background:${INK};padding:20px 28px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="150">${img("logo.png", "Uncoil", 150)}</td><td align="right" style="font-family:${MONO};font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:${YELLOW};">/ ${escapeHtml(args.tag)}</td></tr></table></td></tr><tr><td bgcolor="${INK}" style="background:${INK};line-height:0;font-size:0;">${img(args.hero, args.heroAlt, 600)}</td></tr><tr><td style="padding:36px 28px 6px;"><p style="margin:0 0 18px;font-family:${MONO};font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#77776f;">${escapeHtml(args.greeting)}</p><h1 style="margin:0;font-family:${MONO};font-size:34px;line-height:42px;letter-spacing:-1.5px;font-weight:700;color:${INK};">${args.heading}</h1></td></tr><tr><td style="padding:16px 28px 4px;"><p style="margin:0 0 28px;font-family:${SANS};font-size:16px;line-height:27px;color:#33332f;">${args.intro}</p>${args.content}</td></tr><tr><td bgcolor="${INK}" style="background:${INK};line-height:0;font-size:0;">${img("strip.png", "", 600)}</td></tr><tr><td bgcolor="${INK}" style="background:${INK};padding:22px 28px;font-family:${SANS};font-size:12px;line-height:19px;color:#b9b7ad;">${args.footer}</td></tr></table></td></tr></table></body></html>`;
}

/** Marks the one phrase in a heading that gets the yellow highlighter, the way the site does. */
function mark(text: string) {
  return `<span style="background:${YELLOW};padding:0 6px;">${escapeHtml(text)}</span>`;
}

function signoff() {
  return `<p style="margin:28px 0 24px;font-family:${SANS};font-size:15px;line-height:24px;color:${INK};">Kristoffer<br><span style="color:#77776f;">Founder, Uncoil</span></p>`;
}

export function renderWelcomeEmail(args: { name?: string; origin: string; assets?: string }): RenderedEmail {
  const hi = `Hi ${firstName(args.name)},`;
  const url = `${args.origin}/onboarding`;
  const content = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">${step(1, "Install the SDK", "One line for Python or TypeScript.")}${step(2, "Call init() once", "One line at startup traces every OpenAI and Anthropic call. Your agent keeps working as before.")}${step(3, "Run it once", "The trace shows up in your dashboard within seconds.")}</table>${codePanel("Python", ["pip install uncoil-sdk", "", "import uncoil", "uncoil.init()"])}${codePanel("TypeScript", ["npm install @uncoil.dev/sdk", "", 'import { init } from "@uncoil.dev/sdk";', "init();"])}<div style="height:16px;"></div>${button("Send your first trace", url)}<p style="margin:28px 0 0;font-family:${SANS};font-size:15px;line-height:25px;color:#33332f;">Building something real? Reply to this email and tell me what. I read every answer and I'm happy to help you get the first trace working.</p>${signoff()}`;
  const html = shell({ tag: "Welcome", hero: "welcome-hero.png", heroAlt: "A trace waterfall: spans cascading across the screen, the first trace arriving in yellow.", assets: args.assets ?? args.origin, greeting: hi.replace(/,$/, ""), heading: `See what your agent ${mark("actually did.")}`, intro: "Your account is ready. Send one trace and you'll see every step, model call, tool call, cost and failure in one place.", content, footer: `You're getting this because you created a Uncoil account. Questions? Just reply, or write to <a href="mailto:kb@uncoil.dev" style="color:${YELLOW};">kb@uncoil.dev</a>.` });
  const text = `${hi}\n\nYour Uncoil account is ready. Send one trace and you'll see every step, model call, tool call, cost and failure in one place.\n\n1. Install the SDK\n   pip install uncoil-sdk   (Python)\n   npm install @uncoil.dev/sdk   (TypeScript)\n2. Call init() once at startup\n   import uncoil; uncoil.init()   (Python)\n   import { init } from "@uncoil.dev/sdk"; init();   (TypeScript)\n3. Run it once. The trace shows up in your dashboard within seconds.\n\nSend your first trace: ${url}\n\nBuilding something real? Reply and tell me what. I'm happy to help you get the first trace working.\n\nKristoffer\nFounder, Uncoil\nkb@uncoil.dev`;
  return { subject: "Welcome to Uncoil. Send your first trace", html, text };
}

export function renderNoTraceEmail(args: { name?: string; projectName?: string; origin: string; projectId?: string; assets?: string }): RenderedEmail {
  const hi = `Hi ${firstName(args.name)},`;
  const project = (args.projectName ?? "").trim().slice(0, 80);
  const url = args.projectId ? `${args.origin}/dashboard/${encodeURIComponent(args.projectId)}/quickstart` : `${args.origin}/onboarding`;
  const docs = `${args.origin}/docs`;
  const intro = project
    ? `Your project <strong>${escapeHtml(project)}</strong> is set up, but no trace has arrived yet. That is usually one small thing. Start with the setup check, then look at the three most common causes:`
    : "Your project is set up, but no trace has arrived yet. That is usually one small thing. Start with the setup check, then look at the three most common causes:";
  const content = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">${step(1, "Run the setup check", "In your project folder, run " + "<span style=\"font-family:" + MONO + ";\">npx @uncoil.dev/sdk login</span> to save the key, then " + "<span style=\"font-family:" + MONO + ";\">npx @uncoil.dev/sdk doctor</span>. It checks the key, region and network and sends one test trace.")}${step(2, "The key isn't reaching your code", "Check that <span style=\"font-family:" + MONO + ";\">UNCOIL_API_KEY</span> is set in the environment where the agent runs, not only on your laptop.")}${step(3, "The agent never ran through the wrapper", "Make sure the function you wrapped is the one that actually gets called, then run it once.")}${step(4, "The key was lost", "The key is shown once. If you didn't save it, make a new one on the API keys page. It takes a few seconds.")}</table>${button("Pick up where you left off", url)}<p style="margin:28px 0 0;font-family:${SANS};font-size:15px;line-height:25px;color:#33332f;">Still stuck? Reply to this email with the error you see, or what your agent does, and I'll help you get it working. There is also a <a href="${escapeHtml(docs)}" style="color:${INK};font-weight:700;">setup guide in the docs</a>.</p>${signoff()}`;
  const html = shell({ tag: "Setup", hero: "no-trace-hero.png", heroAlt: "An empty trace waterfall: one yellow bar fading out, ghost outlines where the next spans should be.", assets: args.assets ?? args.origin, greeting: hi.replace(/,$/, ""), heading: `Your first trace is ${mark("one step away.")}`, intro, content, footer: `You're getting this once because your project hasn't received a trace yet. Reply to this email if you'd rather not hear from us. Questions? <a href="mailto:kb@uncoil.dev" style="color:${YELLOW};">kb@uncoil.dev</a>.` });
  const text = `${hi}\n\n${project ? `Your project "${project}" is set up` : "Your project is set up"}, but no trace has arrived yet. Start with the setup check, then look at the three most common causes:\n\n1. Run the setup check. In your project folder, run npx @uncoil.dev/sdk login to save the key, then npx @uncoil.dev/sdk doctor. It checks the key, region and network and sends one test trace.\n2. The key isn't reaching your code. Check UNCOIL_API_KEY is set where the agent runs.\n3. The agent never ran through the wrapper. Make sure the wrapped function is the one that gets called, then run it once.\n4. The key was lost. It is shown once; make a new one on the API keys page.\n\nPick up where you left off: ${url}\nSetup guide: ${docs}\n\nStill stuck? Reply with the error you see and I'll help.\n\nKristoffer\nFounder, Uncoil\nkb@uncoil.dev`;
  return { subject: "Your Uncoil project is waiting for its first trace", html, text };
}

/** Short day-three follow-up when there is still no trace: a plain note from the founder offering help. */
export function renderNoTraceFollowUpEmail(args: { name?: string; projectId?: string; origin: string }): RenderedEmail {
  const hi = `Hi ${firstName(args.name)},`;
  const url = args.projectId ? `${args.origin}/dashboard/${encodeURIComponent(args.projectId)}/quickstart` : `${args.origin}/onboarding`;
  const p = (body: string) => `<p style="margin:0 0 16px;font-family:${SANS};font-size:15px;line-height:24px;color:${INK};">${body}</p>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body style="margin:0;background:${CREAM};"><div style="max-width:560px;padding:28px 20px;">${p(escapeHtml(hi))}${p("Your project still hasn't sent a trace. If something is in the way, reply with what you see, even just the error or your stack, and I'll help you get it working.")}${p(`Or pick up the setup here: <a href="${escapeHtml(url)}" style="color:${INK};font-weight:700;">${escapeHtml(url)}</a>`)}${signoff()}</div></body></html>`;
  const text = `${hi}\n\nYour project still hasn't sent a trace. If something is in the way, reply with what you see, even just the error or your stack, and I'll help you get it working.\n\nOr pick up the setup here: ${url}\n\nKristoffer\nFounder, Uncoil`;
  return { subject: "Can I help you get your first trace in?", html, text };
}

export function renderFirstTraceEmail(args: { name?: string; projectId: string; runId: string; origin: string; assets?: string }): RenderedEmail {
  const hi = `Hi ${firstName(args.name)},`;
  const project = `${args.origin}/dashboard/${encodeURIComponent(args.projectId)}`;
  const trace = `${project}/tracing/${encodeURIComponent(args.runId)}`;
  const costs = `${project}/costs`;
  const content = `${button("Open your trace", trace)}<p style="margin:28px 0 0;font-family:${SANS};font-size:15px;line-height:25px;color:#33332f;"><strong>One next step:</strong> run your agent a few more times with real inputs, then open <a href="${escapeHtml(costs)}" style="color:${INK};font-weight:700;">Costs</a> to see which step spends the most.</p><p style="margin:16px 0 0;font-family:${SANS};font-size:15px;line-height:25px;color:#33332f;">Something look wrong in the trace? Reply to this email and I'll take a look.</p>${signoff()}`;
  const html = shell({ tag: "First trace", hero: "welcome-hero.png", heroAlt: "A trace waterfall: spans cascading across the screen, the first trace arriving in yellow.", assets: args.assets ?? args.origin, greeting: hi.replace(/,$/, ""), heading: `Your first trace is ${mark("in.")}`, intro: "Uncoil just received your agent's first run. Open it to see every step, model call, tool call, cost and error in order.", content, footer: `You're getting this once because your project received its first trace. Questions? <a href="mailto:kb@uncoil.dev" style="color:${YELLOW};">kb@uncoil.dev</a>.` });
  const text = `${hi}\n\nUncoil just received your agent's first run. Open it to see every step, model call, tool call, cost and error in order:\n${trace}\n\nOne next step: run your agent a few more times with real inputs, then open Costs to see which step spends the most: ${costs}\n\nSomething look wrong in the trace? Reply and I'll take a look.\n\nKristoffer\nFounder, Uncoil\nkb@uncoil.dev`;
  return { subject: "Your first Uncoil trace is ready", html, text };
}

/** The setup prompt and steps, sent to the signed-in user's own address from the phone sign-up screen. */
export function renderSetupEmail(args: { name?: string; projectId: string; origin: string; prompt: string; assets?: string }): RenderedEmail {
  const hi = `Hi ${firstName(args.name)},`;
  const url = `${args.origin}/dashboard/${encodeURIComponent(args.projectId)}/quickstart`;
  const content = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">${step(1, "Open this email on your computer", "Open your project folder in a terminal or editor.")}${step(2, "Paste the prompt", "Paste it into Claude Code, Cursor or Codex.")}${step(3, "Approve the sign-in", "Your agent shows a link and a short code. Approve it in the browser. No key is ever pasted.")}</table>${codePanel("Prompt", args.prompt.split("\n"), true)}<div style="height:16px;"></div>${button("Open the setup", url)}<p style="margin:28px 0 0;font-family:${SANS};font-size:15px;line-height:25px;color:#33332f;">Stuck? Reply to this email and I'll help.</p>${signoff()}`;
  const html = shell({ tag: "Setup", hero: "no-trace-hero.png", heroAlt: "An empty trace waterfall: one yellow bar fading out, ghost outlines where the next spans should be.", assets: args.assets ?? args.origin, greeting: hi.replace(/,$/, ""), heading: `Finish setup on your ${mark("computer.")}`, intro: "You asked for the setup steps by email. Paste the prompt below into your coding agent and it sends your first trace.", content, footer: `You're getting this once because you asked for it on the setup screen. Questions? <a href="mailto:kb@uncoil.dev" style="color:${YELLOW};">kb@uncoil.dev</a>.` });
  const text = `${hi}\n\nYou asked for the setup steps by email.\n\n1. Open this email on your computer, in your project folder.\n2. Paste the prompt below into Claude Code, Cursor or Codex.\n3. Approve the sign-in link it shows. No key is ever pasted.\n\n--- prompt ---\n${args.prompt}\n--- end ---\n\nOpen the setup: ${url}\n\nStuck? Reply and I'll help.\n\nKristoffer\nFounder, Uncoil\nkb@uncoil.dev`;
  return { subject: "Your Uncoil setup steps", html, text };
}

/** Team invitation: who invited them, to which workspace, and one button to accept. The link lasts 7 days. */
export function renderInviteEmail(args: { inviterName?: string; workspace: string; role: string; url: string; origin: string; assets?: string }): RenderedEmail {
  const inviter = (args.inviterName ?? "").trim().slice(0, 80) || "A teammate";
  const workspace = args.workspace.trim().slice(0, 80) || "their workspace";
  const role = args.role.trim().slice(0, 40) || "member";
  const intro = `${escapeHtml(inviter)} invited you to the Uncoil workspace <strong>${escapeHtml(workspace)}</strong> as ${escapeHtml(role)}. Uncoil shows every step, model call, tool call, cost and failure your AI agents make.`;
  const content = `${button("Accept the invitation", args.url)}<p style="margin:28px 0 0;font-family:${SANS};font-size:15px;line-height:25px;color:#33332f;">Sign in or create an account with this email address, then accept. The link works for 7 days. If you weren't expecting this, you can ignore it.</p>${signoff()}`;
  const html = shell({ tag: "Invite", hero: "welcome-hero.png", heroAlt: "A trace waterfall: spans cascading across the screen, the first trace arriving in yellow.", assets: args.assets ?? args.origin, greeting: "Hi there", heading: `You're invited to ${mark(workspace)}`, intro, content, footer: `You're getting this because ${escapeHtml(inviter)} invited this address. Questions? <a href="mailto:kb@uncoil.dev" style="color:${YELLOW};">kb@uncoil.dev</a>.` });
  const text = `Hi there,\n\n${inviter} invited you to the Uncoil workspace "${workspace}" as ${role}.\n\nAccept the invitation: ${args.url}\n\nSign in or create an account with this email address, then accept. The link works for 7 days. If you weren't expecting this, you can ignore it.\n\nKristoffer\nFounder, Uncoil\nkb@uncoil.dev`;
  return { subject: `${inviter} invited you to ${workspace} on Uncoil`, html, text };
}

/** Tells the project owner a run failed, or that an error they resolved came back. Sent at most once an hour per project. */
export function renderFailureEmail(args: { projectName: string; projectId: string; runId: string; message: string; cameBack: boolean; unsubscribe: string; origin: string; assets?: string }): RenderedEmail {
  const project = args.projectName.trim().slice(0, 80) || "your project";
  const error = args.message.trim().slice(0, 300) || "No error message was sent.";
  const base = `${args.origin}/dashboard/${encodeURIComponent(args.projectId)}`;
  const run = `${base}/tracing/${encodeURIComponent(args.runId)}`;
  const lead = args.cameBack ? `An error you marked resolved came back in <strong>${escapeHtml(project)}</strong>.` : `A run in <strong>${escapeHtml(project)}</strong> failed.`;
  const content = `${codePanel("Error", [error], true)}<div style="height:16px;"></div>${button("Open the run", run)}<p style="margin:28px 0 0;font-family:${SANS};font-size:15px;line-height:25px;color:#33332f;">The run shows each step, so you can see where it broke. More failures within the hour are on the <a href="${escapeHtml(`${base}/tracing`)}" style="color:${INK};font-weight:700;">Tracing page</a>, not in more emails.</p>${signoff()}`;
  const html = shell({ tag: args.cameBack ? "Came back" : "Failed run", hero: "no-trace-hero.png", heroAlt: "A trace waterfall with one yellow bar where the run stopped.", assets: args.assets ?? args.origin, greeting: "Heads up", heading: args.cameBack ? `An error ${mark("came back.")}` : `A run ${mark("failed.")}`, intro: `${lead} Here is what it said.`, content, footer: `You get at most one of these an hour, per project you own. <a href="${escapeHtml(args.unsubscribe)}" style="color:${YELLOW};">Stop failure emails</a>. Questions? <a href="mailto:kb@uncoil.dev" style="color:${YELLOW};">kb@uncoil.dev</a>.` });
  const text = `${args.cameBack ? `An error you marked resolved came back in "${project}".` : `A run in "${project}" failed.`}\n\nError: ${error}\n\nOpen the run: ${run}\n\nYou get at most one of these an hour, per project you own. Stop failure emails: ${args.unsubscribe}\n\nKristoffer\nFounder, Uncoil`;
  return { subject: args.cameBack ? `Uncoil: an error came back in ${project}` : `Uncoil: a run failed in ${project}`, html, text };
}
