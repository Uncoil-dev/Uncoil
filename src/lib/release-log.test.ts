import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseReleases } from "./changelog-feed";

const source = readFileSync(resolve(process.cwd(), "docs/releases.md"), "utf8");
const releases = parseReleases(source);
const pagesDir = resolve(process.cwd(), "src/app/(frontend)");

describe("release log data", () => {
  it("has unique version codes", () => {
    const codes = releases.map((r) => r.code);
    expect(codes.filter((code, i) => codes.indexOf(code) !== i)).toEqual([]);
  });

  it("lists releases newest first with real calendar dates that are not in the future", () => {
    const today = new Date().toISOString().slice(0, 10);
    for (const r of releases) {
      const parsed = new Date(`${r.date}T00:00:00Z`);
      expect(parsed.toISOString().slice(0, 10), `${r.code} date`).toBe(r.date);
      expect(r.date <= today, `${r.code} is dated in the future`).toBe(true);
    }
    const dates = releases.map((r) => r.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it("only mentions public pages that exist", () => {
    const missing: string[] = [];
    for (const item of source.match(/^- .+$/gm) ?? []) {
      for (const m of item.matchAll(
        /(?:^|[\s(])\/((?:[a-z][a-z0-9.-]*)(?:\/[a-z][a-z0-9.-]*)*)(?=[\s).,;:]|$)/g,
      )) {
        const route = m[1].replace(/\.+$/, "");
        if (route === "api" || route.startsWith("api/")) continue;
        if (
          !existsSync(resolve(pagesDir, route, "page.tsx")) &&
          !existsSync(resolve(pagesDir, route, "route.ts"))
        ) {
          missing.push(`/${route}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
