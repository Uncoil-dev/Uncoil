import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { voiceAddress } from "@/lib/voice-setup";
import { VoiceSetupView } from "./voice-setup";

const base = { origin: "https://eu.uncoil.test", platform: "retell" as const, onPlatform: () => {}, client: "", onClient: () => {}, project: { apiKeyScope: "full", mainKeyLastUsedAt: null }, canAdmin: true, apiKey: "", busy: false, error: false, onMakeKey: () => {}, done: null, failed: null, onCopy: () => {} };
const render = (props: Partial<Parameters<typeof VoiceSetupView>[0]>) => renderToStaticMarkup(createElement(VoiceSetupView, { ...base, ...props }));

describe("the address for a voice platform", () => {
  it("puts the key in Retell's address and leaves it out of Vapi's", () => {
    expect(voiceAddress("retell", "https://eu.uncoil.test", "k1", " Fjord & Sons ")).toBe("https://eu.uncoil.test/api/webhooks/retell?key=k1&client=Fjord%20%26%20Sons");
    expect(voiceAddress("vapi", "https://eu.uncoil.test", "k1", "Fjord")).toBe("https://eu.uncoil.test/api/webhooks/vapi?client=Fjord");
    expect(voiceAddress("vapi", "https://eu.uncoil.test", "k1", " ")).toBe("https://eu.uncoil.test/api/webhooks/vapi");
  });

  it("shows the finished address once the key is made, and Vapi's key on its own", () => {
    expect(render({ apiKey: "k1" })).toContain("https://eu.uncoil.test/api/webhooks/retell?key=k1</code>");
    const vapi = render({ apiKey: "k1", platform: "vapi" });
    expect(vapi).toContain('aria-label="Copy the Vapi key"');
    expect(vapi).not.toContain("key=k1");
  });

  it("keeps the key out of links and masks it, since analytics records both", () => {
    const html = render({ apiKey: "k1" });
    expect(html.match(/<a [^>]*>/g)?.join("")).not.toContain("k1");
    expect(html).toMatch(/<div data-clarity-mask="true" class="ph-no-capture[^>]*><code[^>]*>[^<]*key=k1/);
  });
});

describe("making the key", () => {
  it("makes it with one button on a project nothing sends to yet", () => {
    expect(render({})).toContain("Make the address");
    expect(render({})).not.toContain("New project");
  });

  it("warns before replacing a key that is in use, and offers a new project first", () => {
    const html = render({ project: { apiKeyScope: "full", mainKeyLastUsedAt: 1 } });
    expect(html).toContain('href="/onboarding/project"');
    expect(html).toContain("Replace the key here");
    expect(html).not.toContain("Make the address");
  });

  it("tells someone adding a client to use the saved address again, also when calls already arrive", () => {
    const html = render({ project: { apiKeyScope: "ingest", mainKeyLastUsedAt: 1 } });
    expect(html).toContain("for every client");
    expect(html).not.toContain("New project");
  });

  it("offers no key to someone who may not make one, and waits until that is known", () => {
    expect(render({ canAdmin: false })).not.toContain("Make the address");
    expect(render({ canAdmin: undefined })).toMatch(/<button[^>]*disabled=""[^>]*>Make the address/);
  });
});
