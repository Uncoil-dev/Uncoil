import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("convex/react", () => ({ useQuery: () => undefined, useMutation: () => () => {} }));
import { HOSTED_AI } from "@/lib/hosted-ai";
import { HostedAiNoticeView, type HostedAiState } from "./hosted-ai-switch";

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
    expect(own).toContain("Ask AI on a run doesn't work with your own key yet".replace("'", "&#x27;"));
    expect(own).not.toContain(HOSTED_AI.name);
    expect(own).not.toContain("<button");
  });

  it("names Uncoil's AI too when a project has its own key and the switch on", () => {
    expect(view({ on: true, canChange: true, ownCompany: "Mistral" })).toMatch(new RegExp(`goes to Mistral.*Ask AI on a run goes to ${HOSTED_AI.name}, which ${HOSTED_AI.place}, and so does all other text while your key`));
  });

  it("says nothing once it is on", () => expect(view({ on: true, canChange: true, ownCompany: null })).toBe(""));
});
