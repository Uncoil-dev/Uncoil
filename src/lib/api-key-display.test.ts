import assert from "node:assert/strict";
import test from "node:test";
import { maskApiKey } from "./api-key-display.ts";

test("maskApiKey joins the stored prefix and last four characters", () => {
  assert.equal(
    maskApiKey({ apiKeyPrefix: "uncoil_sk_live_eu_", apiKeyLast4: "ab12" }),
    "uncoil_sk_live_eu_************ab12",
  );
});

test("maskApiKey never prints undefined for projects without stored key parts", () => {
  assert.equal(maskApiKey({}), "No key issued");
  assert.equal(maskApiKey({ apiKeyPrefix: "uncoil_sk_live_", apiKeyLast4: undefined }), "No key issued");
});
