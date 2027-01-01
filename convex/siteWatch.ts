import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./functions";
import { sendEmail } from "./notify";
import { uncoilOnly } from "../src/lib/self-hosted";

/**
 * Opens the public site and the app from outside the server they run on, and emails the operator when one goes down or
 * comes back. The sites' own error reports cannot cover this, because a server that is down cannot send one.
 */
const SITES = ["https://www.uncoil.dev/", "https://eu.cloud.uncoil.dev/api/health/region"];
const TIMEOUT_MS = 15_000;
/** A restart during an update takes a few seconds, so a site only counts as down when a second look fails too. */
const SECOND_LOOK_MS = 60_000;

/** What is wrong with a page, or null when it opens. */
async function problem(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, { headers: { "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (response.ok) return null;
    const body = (await response.json().catch(() => null)) as { dependencies?: Record<string, { ok?: boolean }> } | null;
    const broken = Object.entries(body?.dependencies ?? {}).filter(([, part]) => part.ok === false).map(([name]) => name);
    return `It answered ${response.status}.${broken.length ? ` Not working: ${broken.join(", ")}.` : ""}`;
  } catch {
    return `It could not be reached, or took longer than ${TIMEOUT_MS / 1000} seconds.`;
  }
}

/** The sites the operator was told are down. */
export const downSites = internalQuery({
  args: {},
  handler: async (ctx) => (await ctx.db.query("siteOutages").take(SITES.length)).map((row) => ({ url: row.url, since: row.since })),
});

export const setDown = internalMutation({
  args: { url: v.string(), since: v.union(v.number(), v.null()) },
  handler: async (ctx, { url, since }) => {
    const row = await ctx.db.query("siteOutages").withIndex("by_url", (q) => q.eq("url", url)).unique();
    if (since === null) {
      if (row) await ctx.db.delete(row._id);
    } else if (!row) await ctx.db.insert("siteOutages", { url, since });
  },
});

export const check = internalAction({
  args: {},
  handler: async (ctx) => {
    const to = process.env.UNCOIL_ABUSE_ALERT_EMAIL || uncoilOnly("kb@uncoil.dev");
    // Someone else's copy of Uncoil has no reason to watch these addresses.
    if (!to || !uncoilOnly("yes")) return;
    const known = await ctx.runQuery(internal.siteWatch.downSites, {});
    await Promise.all(SITES.map(async (url) => {
      const outage = known.find((row) => row.url === url);
      let wrong = await problem(url);
      if (wrong && !outage) {
        await new Promise((resolve) => setTimeout(resolve, SECOND_LOOK_MS));
        wrong = await problem(url);
      }
      if (Boolean(wrong) === Boolean(outage)) return;
      const since = outage?.since ?? Date.now();
      const host = new URL(url).hostname;
      const lines = wrong
        ? [`${url} does not work. ${wrong}`, "Two checks a minute apart failed. You get one more email when it works again."]
        : [`${url} works again, after about ${Math.max(1, Math.round((Date.now() - since) / 60_000))} minutes.`];
      const result = await sendEmail({
        to: [to],
        subject: wrong ? `${host} is down` : `${host} is back`,
        text: lines.join("\n\n"),
        html: lines.map((line) => `<p>${line}</p>`).join(""),
        idempotencyKey: `site-${wrong ? "down" : "back"}-${host}-${since}`,
      });
      // Not remembered when the email failed, so the next check tries again.
      if (!result.ok) return console.error("[site-watch] email not sent", host, result.error);
      await ctx.runMutation(internal.siteWatch.setDown, { url, since: wrong ? since : null });
    }));
  },
});
