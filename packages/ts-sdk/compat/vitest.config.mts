import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["*.test.ts"],
    env: { UNCOIL_SPOOL: "off" },
    testTimeout: 20_000,
  },
});
