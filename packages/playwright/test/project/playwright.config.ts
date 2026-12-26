import { defineConfig } from "@playwright/test";

export default defineConfig({
  outputDir: "../../node_modules/.cache/uncoil-reporter-test",
  reporter: [["@uncoil/playwright", { environment: "ci" }]],
});
