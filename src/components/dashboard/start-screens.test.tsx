import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("convex/react", () => ({ useMutation: () => vi.fn(), useQuery: () => undefined }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: { user: { emailVerified: true } } }) } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

import { DashboardStartState } from "./dashboard-start-state";
import { NoProjectStart } from "./no-project-start";

vi.stubGlobal("window", { sessionStorage: { getItem: () => null }, addEventListener: () => {}, removeEventListener: () => {} });

const LIGHT = /bg-white|text-black|border-black|bg-\[#f3f2ed\]|text-\[#eceae3\]/;

describe("dashboard start screens", () => {
  it("no-project start uses the dark palette and leads with one yellow create action", () => {
    const html = renderToStaticMarkup(createElement(NoProjectStart));
    expect(html).not.toMatch(LIGHT);
    expect(html).toContain("Create my project");
    expect(html).toContain("bg-[#F4D44D]");
  });

  it("start state uses the dark palette and a yellow primary link", () => {
    const html = renderToStaticMarkup(createElement(DashboardStartState));
    expect(html).not.toMatch(LIGHT);
    expect(html).toContain("Create project");
    expect(html).toContain("bg-[#F4D44D]");
  });
});
