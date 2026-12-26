import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { ownerEmail } from "./ownerEmail";
import { sendEmail } from "./notify";
import { renderKeyAddedEmail } from "../src/lib/email-templates";
import { siteBase } from "./alertMessages";

/** Tells the project owner that a terminal sign-in added a key. An account notice, so it ignores the failed-run email opt-out. Never throws. */
export const send = internalAction({
  args: { projectId: v.id("projects"), projectName: v.string(), ownerId: v.string(), keyId: v.id("projectApiKeys"), keyName: v.string(), last4: v.string(), addedBy: v.optional(v.string()) },
  handler: async (ctx, { ownerId, keyId, ...key }) => {
    try {
      const email = await ownerEmail(ctx, ownerId);
      if (!email) return;
      const origin = siteBase(process.env.SITE_URL || "https://eu.cloud.uncoil.dev");
      const result = await sendEmail({ to: [email], ...renderKeyAddedEmail({ ...key, origin }), idempotencyKey: `key-added-${keyId}` });
      if (!result.ok) console.error("[key-added-email] not sent", key.projectId, result.error);
    } catch (error) {
      console.error("[key-added-email] failed", key.projectId, error);
    }
  },
});
