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
    const own = view({ on: false, canChange: true, ownCompany: "Mistral" });
    expect(own).toContain("the text goes to Mistral, the company you picked");
    expect(own).not.toContain(HOSTED_AI.name);
    expect(own).not.toContain("<button");
  });

  it("names only the company picked by a project with its own key, also with the switch on", () => {
    const own = view({ on: true, canChange: true, ownCompany: "Mistral" });
    expect(own).toContain("the text goes to Mistral, the company you picked");
    expect(own).not.toContain(HOSTED_AI.name);
  });

  it("says in the settings which AI a project with its own key uses, and when the switch counts", () => {
    const own = renderToStaticMarkup(createElement(HostedAiSettingsView, { state: { on: true, canChange: true, ownCompany: "Mistral" } }));
    expect(own).toMatch(/goes to Mistral.*isn&#x27;t used while you have your own key/);
  });

  it("says nothing once it is on", () => expect(view({ on: true, canChange: true, ownCompany: null })).toBe(""));
});
