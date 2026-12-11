import { afterEach, describe, expect, it, vi } from "vitest";

import { GET } from "./route";

afterEach(() => vi.unstubAllGlobals());

describe("GET /connect.md", () => {
  it("serves the connect skill as plain markdown without its frontmatter", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("---\nname: connect-uncoil\n---\n\n# Connect this coding agent to Uncoil\n\nStep one.\n")));
    const response = await GET();
    expect(response.headers.get("content-type")).toContain("text/markdown");
    expect(await response.text()).toBe("# Connect this coding agent to Uncoil\n\nStep one.\n");
  });

  it("still points the agent at the steps when GitHub cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await (await GET()).text()).toContain("raw.githubusercontent.com/Uncoil-dev/skill/main/skills/connect-uncoil/SKILL.md");
  });
});
