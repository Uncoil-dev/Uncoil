import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const saved = vi.hoisted(() => ({ sdk: null as "python" | "typescript" | null }));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (query: Parameters<typeof getFunctionName>[0]) => (getFunctionName(query) === "projects:getProjectById" ? { onboardingSdk: saved.sdk } : []),
    useMutation: () => () => Promise.resolve(null),
  };
});

const { QuickstartGuide } = await import("./quickstart-guide");

function selectedTab(): string | undefined {
  const html = renderToStaticMarkup(createElement(QuickstartGuide, { projectId: "p1" }));
  return html.match(/role="tab" aria-selected="true"[^>]*>(\w+)</)?.[1];
}

describe("quickstart language", () => {
  it("preselects the language saved on the project", () => {
    saved.sdk = "typescript";
    expect(selectedTab()).toBe("typescript");
  });

  it("starts with Python when the project has no saved language", () => {
    saved.sdk = null;
    expect(selectedTab()).toBe("python");
  });
});

describe("quickstart progress steps", () => {
  it("names every step button, since the visible label is hidden on narrow screens", () => {
    const html = renderToStaticMarkup(createElement(QuickstartGuide, { projectId: "p1" }));
    const list = html.match(/<ol[^>]*aria-label="Setup progress"[\s\S]*?<\/ol>/)?.[0] ?? "";
    expect(list.match(/<button[^>]*aria-label="Step \d: [^"]+"/g)).toHaveLength(4);
  });
});
