import { expect, test } from "vitest";
import { base32Decode, base32Encode, totpAt, verifyTotp } from "./adminTotp";

// RFC 6238 appendix B, SHA-1 seed.
const seed = new TextEncoder().encode("12345678901234567890");

test("codes match the RFC 6238 examples", async () => {
  expect(await totpAt(seed, 59, 8)).toBe("94287082");
  expect(await totpAt(seed, 1111111109, 8)).toBe("07081804");
  expect(await totpAt(seed, 2000000000, 8)).toBe("69279037");
  expect(await totpAt(seed, 20000000000, 8)).toBe("65353130");
});

test("setup keys round-trip and a code is accepted one step either side, not two", async () => {
  expect(base32Encode(seed)).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  expect(base32Decode("gezd gnbv gy3t qojq gezd gnbv gy3t qojq")).toEqual(seed);
  const now = 1_700_000_000_000;
  const code = await totpAt(seed, now / 1000);
  expect(await verifyTotp(seed, code, now)).toBe(true);
  expect(await verifyTotp(seed, code, now + 30_000)).toBe(true);
  expect(await verifyTotp(seed, code, now + 90_000)).toBe(false);
  expect(await verifyTotp(seed, "12345", now)).toBe(false);
});
