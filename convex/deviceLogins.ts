import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalMutation, internalQuery, mutation, query } from "./functions";
import { addProjectKey, canAccessProject, canAdminProject, insertProjectWithKey, newPlaintextApiKey, rotateProjectKey } from "./projects";
import { MAX_EXTRA_KEYS } from "./projectApiKeys";

/** How long a terminal sign-in request stays valid. */
export const DEVICE_LOGIN_TTL_MS = 10 * 60 * 1000;
/** Most open requests at once, so nobody can fill the table by calling start in a loop. */
const MAX_OPEN_REQUESTS = 500;
// No vowels or look-alike characters, so a code read aloud or typed by hand is not misread.
const CODE_ALPHABET = "BCDFGHJKLMNPQRSTVWXZ";
const MAX_PROJECT_NAME = 80;

function newUserCode() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const letters = Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
  return `${letters.slice(0, 4)}-${letters.slice(4)}`;
}

export function normalizeUserCode(code: string) {
  const letters = code.toUpperCase().replace(/[^A-Z]/g, "");
  return letters.length === 8 ? `${letters.slice(0, 4)}-${letters.slice(4)}` : "";
}

function fromBase64(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function toBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function importPublicKey(spkiBase64: string) {
  return crypto.subtle.importKey("spki", fromBase64(spkiBase64), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
}

/** Only the holder of the matching private key (the terminal that asked) can read the result. */
async function encryptFor(spkiBase64: string, text: string) {
  const key = await importPublicKey(spkiBase64);
  const cipher = await crypto.subtle.encrypt({ name: "RSA-OAEP" }, key, new TextEncoder().encode(text));
  return toBase64(new Uint8Array(cipher));
}

/** The terminal asks for a sign-in. Returns the short code the person confirms in the browser. */
export const start = mutation({
  args: {
    deviceCodeHash: v.string(),
    publicKey: v.string(),
    newProjectName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!/^[0-9a-f]{64}$/.test(args.deviceCodeHash)) throw new Error("Invalid request");
    if (args.publicKey.length < 300 || args.publicKey.length > 1000) throw new Error("Invalid public key");
    try {
      await importPublicKey(args.publicKey);
    } catch {
      throw new Error("Invalid public key");
    }
    const newProjectName = args.newProjectName?.trim().slice(0, MAX_PROJECT_NAME) || undefined;

    const now = Date.now();
    const open = await ctx.db.query("deviceLogins").withIndex("by_expiresAt", (q) => q.gt("expiresAt", now)).take(MAX_OPEN_REQUESTS + 1);
    if (open.length > MAX_OPEN_REQUESTS) throw new Error("Too many sign-in requests right now. Try again in a few minutes.");

    let userCode = newUserCode();
    for (let attempt = 0; attempt < 5; attempt++) {
      const clash = await ctx.db.query("deviceLogins").withIndex("by_userCode", (q) => q.eq("userCode", userCode)).first();
      if (!clash || clash.expiresAt <= now) break;
      userCode = newUserCode();
    }

    const expiresAt = now + DEVICE_LOGIN_TTL_MS;
    await ctx.db.insert("deviceLogins", {
      deviceCodeHash: args.deviceCodeHash,
      userCode,
      publicKey: args.publicKey,
      status: "pending",
      createdAt: now,
      expiresAt,
      newProjectName,
    });
    return { userCode, expiresAt };
  },
});

/** The terminal asks whether the person has confirmed yet. The encrypted key is handed over once, then erased. */
export const poll = mutation({
  args: { deviceCodeHash: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("deviceLogins").withIndex("by_deviceCodeHash", (q) => q.eq("deviceCodeHash", args.deviceCodeHash)).unique();
    if (!row || row.status === "consumed") return { status: "expired" as const };
    if (row.expiresAt <= Date.now()) return { status: "expired" as const };
    if (row.status === "pending") return { status: "pending" as const };
    if (row.status === "denied") return { status: "denied" as const };
    const { encryptedKey, projectId, projectName } = row;
    await ctx.db.patch(row._id, { status: "consumed", encryptedKey: undefined });
    if (!encryptedKey || !projectId) return { status: "expired" as const };
    return { status: "approved" as const, encryptedKey, projectId: String(projectId), projectName: projectName ?? "" };
  },
});

/** What the browser page shows before the person confirms. */
export const lookup = query({
  args: { userCode: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const userCode = normalizeUserCode(args.userCode);
    if (!userCode) return { state: "invalid" as const };
    const row = await ctx.db.query("deviceLogins").withIndex("by_userCode", (q) => q.eq("userCode", userCode)).order("desc").first();
    if (!row) return { state: "invalid" as const };
    if (row.expiresAt <= Date.now()) return { state: "expired" as const };
    if (row.status !== "pending") return { state: "done" as const };
    return { state: "pending" as const, userCode, newProjectName: row.newProjectName ?? null, expiresAt: row.expiresAt };
  },
});

/** Error the page can show as is: `code` says what failed, `message` says what to do. */
function approvalError(code: string, message: string) {
  return new ConvexError({ code, message });
}

const approveArgs = {
  userCode: v.string(),
  projectId: v.optional(v.id("projects")),
  newProjectName: v.optional(v.string()),
  /**
   * What the new key is called in the project's key list, such as the computer it is for. The current page always sends it, even empty.
   * A page without it says the old key is replaced and has no list to revoke an extra key from, so there the key is replaced.
   */
  keyName: v.optional(v.string()),
  /** Sent by a page without key names, when the person agreed to replace a key that is in use. */
  confirmReplace: v.optional(v.boolean()),
};

/** The terminal's public key for a code that can still be approved. */
export const publicKeyFor = internalQuery({
  args: { userCode: v.string() },
  handler: async (ctx, args) => {
    const userCode = normalizeUserCode(args.userCode);
    const row = userCode ? await ctx.db.query("deviceLogins").withIndex("by_userCode", (q) => q.eq("userCode", userCode)).order("desc").first() : null;
    if (!row || row.expiresAt <= Date.now()) throw approvalError("code_expired", "This code has expired. Run the login command in your terminal again.");
    if (row.status !== "pending") throw approvalError("code_used", "This code was already used. Run the login command in your terminal again for a fresh code.");
    return row.publicKey;
  },
});

/** Saves the choice: gives the project one more key or makes a new project, and stores the key encrypted for the terminal. */
export const completeApproval = internalMutation({
  args: { ...approveArgs, plaintextApiKey: v.string(), encryptedKey: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw approvalError("not_authenticated", "Your sign-in expired. Sign in again, then reopen the link from your terminal.");
    const userCode = normalizeUserCode(args.userCode);
    const row = userCode ? await ctx.db.query("deviceLogins").withIndex("by_userCode", (q) => q.eq("userCode", userCode)).order("desc").first() : null;
    if (!row || row.expiresAt <= Date.now()) throw approvalError("code_expired", "This code has expired. Run the login command in your terminal again.");
    if (row.status !== "pending") throw approvalError("code_used", "This code was already used. Run the login command in your terminal again for a fresh code.");

    let result: { projectId: string; name: string };
    if (args.projectId) {
      const project = await ctx.db.get(args.projectId);
      if (!project || !canAccessProject(project, identity)) throw approvalError("project_not_found", "We could not find that project on your account. Pick another one or create a new one.");
      if (!canAdminProject(project, identity)) throw approvalError("not_project_admin", "Only a project admin can make a new key for this project. Pick a project you manage or create a new one.");
      if (args.keyName === undefined) {
        if (project.apiKeyStatus === "active" && project.apiKeyLastUsedAt && !args.confirmReplace) {
          throw approvalError("replace_confirm_required", "This project is already sending data. Tick the box to confirm replacing its key.");
        }
        await rotateProjectKey(ctx, project, identity, "Project API key replaced by terminal sign-in", args.plaintextApiKey);
      } else if (project.apiKeyStatus === "paused") throw approvalError("key_paused", "This project's keys are paused, so a new one would not work yet. Turn them back on from the project's API keys page, then connect again.");
      else if (project.apiKeyStatus === "active") {
        const added = await addProjectKey(ctx, project, identity, args.keyName, args.plaintextApiKey);
        if (!added) throw approvalError("key_limit", `This project already has ${MAX_EXTRA_KEYS} extra keys. Revoke one you no longer use on the project's API keys page, then connect again.`);
      } else {
        // No working key to keep, so the new one becomes the project's main key.
        await rotateProjectKey(ctx, project, identity, "Project API key made by terminal sign-in", args.plaintextApiKey);
      }
      result = { projectId: String(project._id), name: project.name };
    } else {
      const name = (args.newProjectName ?? row.newProjectName ?? "").trim().slice(0, MAX_PROJECT_NAME) || "My first project";
      const created = await insertProjectWithKey(ctx, identity, name, undefined, args.plaintextApiKey);
      result = { projectId: String(created.projectId), name };
    }

    await ctx.db.patch(row._id, {
      status: "approved",
      // Give the terminal time to collect the key even if the person confirmed at the last minute.
      expiresAt: Math.max(row.expiresAt, Date.now() + 2 * 60 * 1000),
      approvedBy: identity.subject,
      projectId: result.projectId as typeof row.projectId,
      projectName: result.name,
      encryptedKey: args.encryptedKey,
    });
    return { projectId: result.projectId, projectName: result.name };
  },
});

/**
 * The signed-in person confirms: pick a project (it gets one more key, and those it has keep working) or make a new one.
 * This is an action because encrypting for the terminal needs secure randomness, which mutations do not allow.
 * The key is made and encrypted first, then one mutation saves everything, so a failure changes nothing.
 */
export const approve = action({
  args: approveArgs,
  handler: async (ctx, args): Promise<{ projectId: string; projectName: string }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw approvalError("not_authenticated", "Your sign-in expired. Sign in again, then reopen the link from your terminal.");
    try {
      const publicKey = await ctx.runQuery(internal.deviceLogins.publicKeyFor, { userCode: args.userCode });
      const plaintextApiKey = newPlaintextApiKey();
      const encryptedKey = await encryptFor(publicKey, plaintextApiKey);
      return await ctx.runMutation(internal.deviceLogins.completeApproval, { ...args, plaintextApiKey, encryptedKey });
    } catch (error) {
      if (error instanceof ConvexError) throw error;
      // Logged with the real cause; the page gets a plain message and a code to quote.
      console.error("Terminal sign-in approval failed", error);
      throw approvalError("server_error", "Something went wrong on our side and no key was made. Run the login command again; if it keeps failing, contact support and quote this code.");
    }
  },
});

export const deny = mutation({
  args: { userCode: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const userCode = normalizeUserCode(args.userCode);
    const row = userCode ? await ctx.db.query("deviceLogins").withIndex("by_userCode", (q) => q.eq("userCode", userCode)).order("desc").first() : null;
    if (row && row.status === "pending") await ctx.db.patch(row._id, { status: "denied" });
    return null;
  },
});

export const cleanup = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db.query("deviceLogins").withIndex("by_expiresAt", (q) => q.lt("expiresAt", Date.now() - 60_000)).take(200);
    for (const row of old) await ctx.db.delete(row._id);
    return old.length;
  },
});
