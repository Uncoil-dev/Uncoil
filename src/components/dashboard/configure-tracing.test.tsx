import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { copyLabel } from "@/hooks/use-copy-text";

const copyState = vi.hoisted(() => ({ current: "idle" as "idle" | "copied" | "failed" }));

vi.mock("convex/react", () => ({ useQuery: () => undefined }));
vi.mock("@/hooks/use-copy-text", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/use-copy-text")>();
  return {
    ...actual,
    useCopyText: () => ({ state: copyState.current, copy: async () => undefined, label: (idle: string) => actual.copyLabel(copyState.current, idle) }),
  };
});

const { Copyable } = await import("./configure-tracing");

describe("setup page copy buttons", () => {
  const render = () => renderToStaticMarkup(createElement(Copyable, { label: "Install", value: "npm install \"@uncoil.dev/sdk\"" }));

  it("shows Copy failed when the clipboard write did not work", () => {
    copyState.current = "failed";
    expect(render()).toContain("Copy failed");
    expect(copyLabel("failed", "Copy")).toBe("Copy failed");
  });

  it("shows Copied only after a successful copy", () => {
    copyState.current = "copied";
    expect(render()).toContain("Copied");
    copyState.current = "idle";
    expect(render()).not.toContain("Copied");
  });
});
