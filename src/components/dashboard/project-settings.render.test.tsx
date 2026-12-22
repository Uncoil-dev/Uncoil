import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { getFunctionName } from "convex/server";
const canManageLinks = vi.hoisted(() => ({ value: true }));
vi.mock("convex/react", () => ({
  useQuery: (ref: Parameters<typeof getFunctionName>[0]) =>
    getFunctionName(ref) === "sharedTraces:canManage" ? canManageLinks.value : getFunctionName(ref) === "sharedTraces:listForProject" ? [] : { name: "Support agent", planTier: "pro" },
  useMutation: () => vi.fn(),
  useAction: () => vi.fn(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

import { ProjectSettings } from "./project-settings";

describe("ProjectSettings markup", () => {
  it("renders every section with the dark dashboard palette only", () => {
    const html = renderToStaticMarkup(<ProjectSettings projectId="p1" />);
    expect(html).toContain("Danger zone");
    expect(html).toContain("Alert thresholds");
    expect(html).not.toMatch(/bg-white|text-black|border-black|bg-\[#eceae3\]/);
  });

  it("does not tell a viewer that nothing is shared, because they are not allowed to know", () => {
    expect(renderToStaticMarkup(<ProjectSettings projectId="p1" />)).toContain("No run is shared right now.");
    canManageLinks.value = false;
    const html = renderToStaticMarkup(<ProjectSettings projectId="p1" />);
    canManageLinks.value = true;
    expect(html).not.toContain("No run is shared right now.");
    expect(html).toContain("see or create public share links");
  });
});
