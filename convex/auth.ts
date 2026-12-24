import { query } from "./functions";

export const getCurrentIdentity = query({
  args: {},
  handler: async (ctx) => await ctx.auth.getUserIdentity(),
});
