import { expect, test } from "vitest";
import { verifyPassword as betterAuthVerify } from "better-auth/crypto";
import { hashPasswordNative, verifyPasswordNative } from "./passwordHashing";

// Written by Better Auth's pure JavaScript scrypt, the hasher the default Convex runtime used
// for every account created before passwords moved to the Node.js runtime.
const EXISTING_HASH =
  "6c913e7f36b71be9967f567ebb0b4f8e:297b0a6587e51e90012fc66150e754b03ddd5901f2f40b8fff6f71fda9bdcee20805e8a955705e613daa50e00b57099d8c3dd79945b0527f9f538330337fb2c8";

test("existing accounts still sign in with their password", async () => {
  await expect(verifyPasswordNative(EXISTING_HASH, "correct horse battery")).resolves.toBe(true);
  await expect(verifyPasswordNative(EXISTING_HASH, "correct horse battery!")).resolves.toBe(false);
});

test("new hashes keep Better Auth's format, so its own verifier accepts them", async () => {
  const hash = await hashPasswordNative("a new password 123");
  expect(hash).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
  await expect(betterAuthVerify({ hash, password: "a new password 123" })).resolves.toBe(true);
  await expect(betterAuthVerify({ hash, password: "a new password 124" })).resolves.toBe(false);
});
