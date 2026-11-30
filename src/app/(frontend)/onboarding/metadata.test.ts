import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/onboarding/onboarding-entry-router", () => ({}));
vi.mock("@/components/onboarding/onboarding-shell", () => ({}));
vi.mock("@/components/onboarding/project-step", () => ({}));
vi.mock("@/components/onboarding/api-key-step", () => ({}));
vi.mock("@/components/onboarding/install-step", () => ({}));

import { metadata as layout } from "./layout";
import { metadata as entry } from "./page";
import { metadata as project } from "./project/page";
import { metadata as apiKey } from "./api-key/page";
import { metadata as install } from "./install/page";

describe("onboarding page titles", () => {
  it("gives each step its own title", () => {
    expect(entry.title).toBe("Set up Uncoil · Uncoil");
    expect(project.title).toBe("Create a project · Uncoil");
    expect(apiKey.title).toBe("Create an API key · Uncoil");
    expect(install.title).toBe("Install the SDK · Uncoil");
  });

  it("keeps the layout noindex", () => {
    expect(layout.robots).toEqual({ index: false, follow: false });
  });
});
