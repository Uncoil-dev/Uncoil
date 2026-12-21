"use node";

import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { v } from "convex/values";
import { internalAction } from "./_generated/server";

/**
 * Password hashing for sign-up and sign-in, run in the Node.js runtime.
 *
 * Better Auth falls back to a pure JavaScript scrypt in the default Convex runtime, which
 * made every sign-up and sign-in wait about 15 seconds. Node's native scrypt takes well under
 * a second. Parameters and the `salt:key` hex format match Better Auth's own Node build, so
 * existing password hashes keep working.
 */
const SCRYPT = { N: 16384, r: 16, p: 1, dkLen: 64 } as const;

function deriveKey(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, SCRYPT.dkLen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 128 * SCRYPT.N * SCRYPT.r * 2 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPasswordNative(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await deriveKey(password, salt)).toString("hex")}`;
}

export async function verifyPasswordNative(hash: string, password: string): Promise<boolean> {
  const [salt, key] = hash.split(":");
  if (!salt || !key) throw new Error("Invalid password hash");
  const actual = Buffer.from((await deriveKey(password, salt)).toString("hex"));
  const expected = Buffer.from(key);
  return actual.byteLength === expected.byteLength && timingSafeEqual(actual, expected);
}

export const hash = internalAction({
  args: { password: v.string() },
  returns: v.string(),
  handler: async (_ctx, { password }) => hashPasswordNative(password),
});

export const verify = internalAction({
  args: { hash: v.string(), password: v.string() },
  returns: v.boolean(),
  handler: async (_ctx, args) => verifyPasswordNative(args.hash, args.password),
});
