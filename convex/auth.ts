import { components } from "./_generated/api";
import { query } from "./_generated/server";

export const getCurrentIdentity = query({
  args: {},
  handler: async (ctx) => await ctx.auth.getUserIdentity(),
});

/** Whether the signed-in person confirmed the email on their account. Read from the account row, never from the token. */
export const isEmailConfirmed = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return false;
    const account = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: "user",
      where: [{ field: "_id", value: identity.subject }],
    })) as { emailVerified?: boolean } | null;
    return account?.emailVerified === true;
  },
});
