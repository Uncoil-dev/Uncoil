import { describe, expect, it } from "vitest";
import { SNIPPETS } from "./quickstart-guide";
import { SNIPPETS as SETUP_PAGE_SNIPPETS } from "./configure-tracing";

describe("quickstart instrument snippets", () => {
  it("turns on tracing in Python with uncoil.init() and no sample model data", () => {
    const code = SNIPPETS.python.code;
    expect(code).toMatch(/^import uncoil$/m);
    expect(code).toMatch(/^uncoil\.init\(\)/m);
    expect(code).not.toContain("What is Uncoil?");
  });

  it("turns on tracing in TypeScript with init() and no sample model data", () => {
    const code = SNIPPETS.typescript.code;
    expect(code).toContain('import { init } from "@uncoil.dev/sdk";');
    expect(code).toMatch(/^const tracing = init\(\);/m);
    expect(code).toContain("await tracing.ready;");
    expect(code).toMatch(/^main\(\);/m);
    expect(code).not.toContain("What is Uncoil?");
  });

  it("points to the setup check command for each language while waiting for the first trace", () => {
    expect(SNIPPETS.python.doctor).toBe("python -m uncoil doctor");
    expect(SNIPPETS.typescript.doctor).toBe("npx @uncoil.dev/sdk doctor");
  });

  it("waits for TypeScript instrumentation to finish on the setup page too, so the first model call is traced", () => {
    expect(SETUP_PAGE_SNIPPETS.typescript.code).toContain("await init().ready;");
  });
});
