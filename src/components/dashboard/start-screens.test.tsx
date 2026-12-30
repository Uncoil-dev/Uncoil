import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("convex/react", () => ({ useMutation: () => vi.fn(), useQuery: () => ({ planTier: "free", spans: 0, projects: 0, maxProjects: 2, hasCustomer: false, hasSubscription: false }) }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: { user: { name: "Dana Miller", emailVerified: true } } }) } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

import { DashboardStartState } from "./dashboard-start-state";
import { NoProjectStart } from "./no-project-start";
import { sampleRows } from "./sample-run-card";
import { firstName } from "@/lib/first-name";
import { DEMO_VOICE_RUN_ID } from "@/lib/demo/voice-call";

vi.stubGlobal("window", { sessionStorage: { getItem: () => null }, addEventListener: () => {}, removeEventListener: () => {} });

const LIGHT = /bg-white|text-black|border-black|bg-\[#f3f2ed\]|text-\[#eceae3\]/;

describe("dashboard start screens", () => {
  it("no-project start uses the dark palette and leads with one yellow create action", () => {
    const html = renderToStaticMarkup(createElement(NoProjectStart));
    expect(html).not.toMatch(LIGHT);
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain("Welcome, Dana");
    expect(html).toContain("Create my first project");
    expect(html).toContain("bg-[#f4d44d]");
    expect(html).not.toContain("spans this month");
  });

  it("no-project start asks for the project's name before making it", () => {
    const html = renderToStaticMarkup(createElement(NoProjectStart));
    expect(html).toMatch(/<form.*<label for="project-name".*Project name.*<input id="project-name"[^>]*value="my-first-agent".*<button type="submit".*<\/form>/);
  });

  it("no-project start opens the same failed call the sample card tells about", () => {
    const html = renderToStaticMarkup(createElement(NoProjectStart));
    expect(html).toContain(`trace=${DEMO_VOICE_RUN_ID}`);
    expect(sampleRows().map(({ who, kind }) => [who, kind])).toEqual([["Caller", "caller"], ["check_availability", "ok"], ["book_appointment", "failed"], ["Agent", "agent"]]);
  });

  it("greets by first name, never by an email address", () => {
    expect(firstName("Dana Miller")).toBe("Dana");
    expect(firstName("dana@example.com")).toBe("");
    expect(firstName(undefined)).toBe("");
  });

  it("start state uses the dark palette and a yellow primary link", () => {
    const html = renderToStaticMarkup(createElement(DashboardStartState));
    expect(html).not.toMatch(LIGHT);
    expect(html).toContain("Create project");
    expect(html).toContain("bg-[#F4D44D]");
  });
});
