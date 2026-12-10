import { defineConfig } from "vitest/config";

// The SDK's own config, so vitest does not pick up the app's vitest.config.ts two folders up
// (that one needs the app's dependencies, which the SDK publish job does not install).
export default defineConfig({
  test: {
    include: ["__tests__/**/*.test.ts"],
    // Test files run as separate processes; a shared spool folder would replay one file's spans into another.
    env: { UNCOIL_SPOOL: "off" },
    typecheck: { enabled: true, include: ["__tests__/**/*.test-d.ts"], tsconfig: "./tsconfig.test.json" },
  },
});
