import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";

import { proxy } from "./proxy";

const originalDeploymentKind = process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND;

afterEach(() => {
  if (originalDeploymentKind === undefined) {
    delete process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND;
  } else {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = originalDeploymentKind;
  }
});

describe("deployment host routing", () => {
  it("keeps the post-region mode selector on the regional cloud host", () => {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "cloud";
    const response = proxy(new NextRequest("https://eu.cloud.uncoil.dev/cloud/mode?intent=build"));

    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("opens the admin host straight on the admin pages", () => {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "cloud";
    expect(proxy(new NextRequest("https://admin.uncoil.dev/")).headers.get("location")).toBe("https://admin.uncoil.dev/admin");
    expect(proxy(new NextRequest("https://admin.uncoil.dev/admin/leads")).headers.get("location")).toBeNull();
  });

  it("sends the old demo page and marketing-host demo links to the cloud sandbox", () => {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "marketing";
    expect(proxy(new NextRequest("https://www.uncoil.dev/demo")).headers.get("location")).toBe("https://eu.cloud.uncoil.dev/demo/project");
    expect(proxy(new NextRequest("https://www.uncoil.dev/demo/project/costs")).headers.get("location")).toBe("https://eu.cloud.uncoil.dev/demo/project/costs");
  });

  it("serves the demo project on the cloud host", () => {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "cloud";
    const response = proxy(new NextRequest("https://eu.cloud.uncoil.dev/demo/project/tracing"));
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("keeps the region directory on the marketing host", () => {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "cloud";
    const response = proxy(new NextRequest("https://eu.cloud.uncoil.dev/cloud"));

    expect(response.headers.get("location")).toBe("https://www.uncoil.dev/cloud");
  });

  it("sends direct production mode requests back through region selection", () => {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "marketing";
    const response = proxy(new NextRequest("https://www.uncoil.dev/cloud/mode?intent=build"));

    expect(response.headers.get("location")).toBe("https://www.uncoil.dev/cloud?next=%2Fcloud%2Fmode%3Fintent%3Dbuild");
  });

  it("keeps both localhost surfaces available for side-by-side review", () => {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "marketing";
    const response = proxy(new NextRequest("http://localhost:3000/cloud/mode"));

    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("serves the admin area on the cloud host and sends marketing-host visits through region selection", () => {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "cloud";
    const cloud = proxy(new NextRequest("https://eu.cloud.uncoil.dev/admin/leads"));
    expect(cloud.headers.get("location")).toBeNull();
    expect(cloud.headers.get("x-middleware-next")).toBe("1");

    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "marketing";
    const marketing = proxy(new NextRequest("https://www.uncoil.dev/admin"));
    expect(marketing.headers.get("location")).toBe("https://www.uncoil.dev/cloud?next=%2Fadmin");
  });

  it("sends a cold visit to the cloud root to sign-in", () => {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "cloud";
    const response = proxy(new NextRequest("https://eu.cloud.uncoil.dev/"));
    expect(response.headers.get("location")).toBe("https://eu.cloud.uncoil.dev/sign-in");
  });

  it("uses the forwarded public host when the server only sees its own bind address", () => {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "cloud";
    const headers = { host: "localhost:3000", "x-forwarded-host": "eu.cloud.uncoil.dev", "x-forwarded-proto": "https" };

    expect(proxy(new NextRequest("http://localhost:3000/", { headers })).headers.get("location")).toBe("https://eu.cloud.uncoil.dev/sign-in");
    expect(proxy(new NextRequest("http://localhost:3000/blog/x", { headers })).headers.get("location")).toBe("https://www.uncoil.dev/blog/x");
    expect(proxy(new NextRequest("http://localhost:3000/sign-in", { headers })).headers.get("location")).toBeNull();
  });

  it("still treats a genuine localhost host header as local", () => {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "cloud";
    const response = proxy(new NextRequest("http://localhost:3000/", { headers: { host: "localhost:3000" } }));
    expect(response.headers.get("location")).toBeNull();
  });

  it("keeps redirects on https when the router reports the request as http", () => {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "cloud";
    const headers = { host: "staging.eu.cloud.uncoil.dev", "x-forwarded-proto": "http" };
    const response = proxy(new NextRequest("http://staging.eu.cloud.uncoil.dev/", { headers }));
    expect(response.headers.get("location")).toBe("https://staging.eu.cloud.uncoil.dev/sign-in");
  });

  it("never sends noindex headers on the public marketing hosts, even from a cloud-flavoured build", () => {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "cloud";
    expect(proxy(new NextRequest("https://eu.cloud.uncoil.dev/sign-in")).headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(proxy(new NextRequest("https://www.uncoil.dev/sign-in", { headers: { "x-forwarded-host": "www.uncoil.dev" } })).headers.get("x-robots-tag")).toBeNull();
  });
});

describe("signed-in hint for the public site", () => {
  function cloudPage(cookie?: string) {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "cloud";
    return proxy(new NextRequest("https://eu.cloud.uncoil.dev/dashboard", { headers: cookie ? { cookie } : {} }));
  }

  it("tells the whole uncoil.dev domain which region a signed-in visitor uses", () => {
    const hint = cloudPage("__Secure-better-auth.session_token=abc").cookies.get("uncoil_signed_in");
    expect(hint?.value).toBe("eu");
    expect(hint?.domain).toBe(".uncoil.dev");
    expect(hint?.httpOnly).toBe(false);
  });

  it("removes the hint once the session cookie is gone, and leaves visitors without one alone", () => {
    expect(cloudPage("uncoil_signed_in=eu").cookies.get("uncoil_signed_in")?.maxAge).toBe(0);
    expect(cloudPage().cookies.get("uncoil_signed_in")).toBeUndefined();
  });
});

describe("removed pages", () => {
  it("answers 410 for retired glossary, folded answers and dropped posts", () => {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "marketing";
    for (const path of ["/glossary", "/glossary/token", "/use-cases/support", "/use-cases", "/answers", "/answers/track-ai-agent-costs", "/blog/ai-agent-monitoring", "/blog/ai-agent-monitoring/", "/blog/llm-tracing-explained", "/blog/tool-calling-reliability"]) {
      const response = proxy(new NextRequest(`https://www.uncoil.dev${path}`));
      expect(response.status, path).toBe(410);
      expect(response.headers.get("location")).toBeNull();
    }
  });

  it("keeps live pages and real redirects", () => {
    process.env.NEXT_PUBLIC_UNCOIL_DEPLOYMENT_KIND = "marketing";
    for (const path of ["/answers/prompt-tracing-for-ai-workflows", "/blog/ai-agent-observability-complete-guide", "/blog/debug-ai-agents-in-production", "/blog/langfuse-vs-uncoil", "/compare/langfuse"]) {
      expect(proxy(new NextRequest(`https://www.uncoil.dev${path}`)).status, path).not.toBe(410);
    }
  });
});
