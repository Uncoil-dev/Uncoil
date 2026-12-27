import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("convex/react", () => ({ useQuery: () => undefined, useMutation: () => () => {} }));
import { HOSTED_AI } from "@/lib/hosted-ai";
import { HostedAiNoticeView, HostedAiSettingsView, type HostedAiState } from "./hosted-ai-switch";

const view = (state: HostedAiState) => renderToStaticMarkup(createElement(HostedAiNoticeView, { projectId: "p1", state }));

describe("the notice about Uncoil's AI", () => {
  it("names who gets the text and where, and gives the button only to people who may use it", () => {
    const admin = view({ on: false, canChange: true, ownCompany: null });
    expect(admin).toContain(`${HOSTED_AI.name}, which ${HOSTED_AI.place}`);
    expect(admin).toContain("Turn on</button>");
    const member = view({ on: false, canChange: false, ownCompany: null });
    expect(member).toContain("Ask an owner or admin");
    expect(member).not.toContain("<button");
  });

  it("does not stop a project with its own key, but says where the text goes", () => {
    const own = view({ on: false, canChange: true, ownCompany: "Anthropic" });
    expect(own).toContain("the text goes to Anthropic, the company you picked");
    expect(own).not.toContain(HOSTED_AI.name);
    expect(own).not.toContain("<button");
  });

  it("names only the company picked by a project with its own key, also with the switch on", () => {
    const own = view({ on: true, canChange: true, ownCompany: "Anthropic" });
    expect(own).toContain("the text goes to Anthropic, the company you picked");
    expect(own).not.toContain(HOSTED_AI.name);
  });

  it("says in the settings which AI a project with its own key uses, and when the switch counts", () => {
    const own = renderToStaticMarkup(createElement(HostedAiSettingsView, { state: { on: true, canChange: true, ownCompany: "Anthropic" } }));
    expect(own).toMatch(/goes to Anthropic.*isn&#x27;t used while you have your own key/);
  });

  it("offers nothing to turn on while Uncoil's AI gives no answers, and points to an own key", () => {
    for (const on of [false, true]) {
      const down = renderToStaticMarkup(createElement(HostedAiNoticeView, { projectId: "p1", works: false, state: { on, canChange: true, ownCompany: null } }));
      expect(down).toContain("available right now");
      expect(down).toContain("/dashboard/p1/settings/llm-connections");
      expect(down).not.toContain("<button");
      expect(down).not.toContain(HOSTED_AI.name);
    }
    const settings = (on: boolean) => renderToStaticMarkup(createElement(HostedAiSettingsView, { works: false, state: { on, canChange: true, ownCompany: null } }));
    expect(settings(false)).not.toContain("<button");
    expect(settings(true)).toContain("Turn off</button>");
  });

  it("says nothing once it is on", () => expect(view({ on: true, canChange: true, ownCompany: null })).toBe(""));
});
