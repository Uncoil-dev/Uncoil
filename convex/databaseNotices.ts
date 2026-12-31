import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./functions";
import { sendEmail } from "./notify";
import { uncoilOnly } from "../src/lib/self-hosted";

/** Shares of the monthly allowance that each send one email. */
const LEVELS = [90, 75, 50];

export const lastNotice = internalQuery({
  args: {},
  handler: (ctx) => ctx.db.query("databaseNotices").first(),
});

/** Keeps a single row, so this never grows. */
export const markSent = internalMutation({
  args: { month: v.string(), level: v.number() },
  handler: async (ctx, notice) => {
    const row = await ctx.db.query("databaseNotices").first();
    if (row) await ctx.db.patch(row._id, notice);
    else await ctx.db.insert("databaseNotices", notice);
  },
});

/** Emails the operator once per level and month. Called by .github/workflows/backend-usage.yml with the usage Convex reports. */
export const warn = internalAction({
  args: { usedGb: v.number(), includedGb: v.number(), month: v.string() },
  handler: async (ctx, { usedGb, includedGb, month }): Promise<"below" | "already sent" | "sent"> => {
    const percent = Math.floor((usedGb / includedGb) * 100);
    const level = LEVELS.find((step) => percent >= step);
    if (level === undefined) return "below";
    const last = await ctx.runQuery(internal.databaseNotices.lastNotice, {});
    if (last && last.month === month && last.level >= level) return "already sent";
    const to = process.env.UNCOIL_ABUSE_ALERT_EMAIL || uncoilOnly("kb@uncoil.dev");
    if (!to) throw new Error("No address to warn");
    const lines = [
      `Uncoil has used ${usedGb.toFixed(2)} GB of the ${includedGb} GB of database traffic Convex includes for ${month}.`,
      "On Convex's free plan, sign-in and new runs can stop working at 100%. The count starts again on the 1st, 00:00 UTC.",
      "To keep them working, move Convex to a paid plan before then: https://dashboard.convex.dev",
    ];
    const result = await sendEmail({
      to: [to],
      subject: `Uncoil's database is at ${percent}% of this month's allowance`,
      text: lines.join("\n\n"),
      html: lines.map((line) => `<p>${line}</p>`).join(""),
      idempotencyKey: `database-notice-${month}-${level}`,
    });
    // Not marked as sent, so the next check tries again and the failed job shows on GitHub.
    if (!result.ok) throw new Error("The database warning email was not sent");
    await ctx.runMutation(internal.databaseNotices.markSent, { month, level });
    return "sent";
  },
});
