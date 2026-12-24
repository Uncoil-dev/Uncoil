# @uncoil/playwright

The Uncoil Playwright adapter captures browser-agent execution as ordinary Uncoil spans. It is an instrumentation source, not a replacement for Playwright's runner or Trace Viewer.

## Install

The package is not on npm yet. Clone this repository next to your project, build the reporter, then install it from your project folder:

```bash
git clone --depth 1 https://github.com/Uncoil-dev/Uncoil.git ../uncoil
npm ci --prefix ../uncoil/packages/playwright
npm install ../uncoil/packages/playwright @playwright/test
```

If Playwright refuses the reporter, name it by its file path in the config: `["./node_modules/@uncoil/playwright/dist/index.js", { environment: "ci" }]`.

Set `UNCOIL_API_KEY`, then add the reporter to `playwright.config.ts`:

```ts
import { defineConfig } from "@playwright/test";

export default defineConfig({
  reporter: [["@uncoil/playwright", { environment: "ci", release: process.env.GITHUB_SHA }]],
});
```

Playwright loads the reporter by its package name, so do not import it in the config.

The reporter emits test lifecycle and step spans automatically. Browser actions, network requests, console errors, assertions, screenshots, trace artifacts, and CI metadata are represented by the typed `PlaywrightEvent` contract and can be recorded through the reporter instance when a fixture or helper observes them.

Configure `traceArtifactUrl` when CI uploads `trace.zip`; the adapter preserves the artifact link as metadata and does not reimplement Playwright's artifact viewer.

The first release intentionally sends metadata and artifact references, not raw screenshots, request bodies, or test secrets. Use the existing Uncoil redaction and retention settings before sending sensitive values.
