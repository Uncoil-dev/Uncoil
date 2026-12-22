import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { ownerEmail } from "./ownerEmail";
import { sendEmail } from "./notify";
import { renderKeyPausedEmail } from "../src/lib/email-templates";
import { siteBase } from "./alertMessages";

/** Tells the project owner their key was paused and how to turn it back on. An account notice, so it ignores the failed-run email opt-out. Never throws. */
export const send = internalAction({
  args: { projectId: v.id("projects"), projectName: v.string(), ownerId: v.string(), pausedKey: v.string(), pausedAt: v.number() },
  handler: async (ctx, { projectId, projectName, ownerId, pausedKey, pausedAt }) => {
    try {
      const email = await ownerEmail(ctx, ownerId);
      if (!email) return;
      const origin = siteBase(process.env.SITE_URL || "https://eu.cloud.uncoil.dev");
      const result = await sendEmail({ to: [email], ...renderKeyPausedEmail({ projectName, projectId, pausedKey, origin }), idempotencyKey: `key-paused-${projectId}-${pausedAt}` });
      if (!result.ok) console.error("[key-paused-email] not sent", projectId, result.error);
    } catch (error) {
      console.error("[key-paused-email] failed", projectId, error);
    }
  },
});
