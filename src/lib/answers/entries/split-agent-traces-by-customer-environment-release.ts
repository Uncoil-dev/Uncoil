import type { Answer } from "../types";

export const splitTracesByCustomerEnvironmentRelease: Answer = {
  slug: "split-agent-traces-by-customer-environment-release",
  question: "How do I split agent traces by customer, environment and release?",
  title: "Splitting agent traces by customer, environment and release",
  answer:
    "Set endUserId, environment and release on the Uncoil client once, or pass them on a single call to override the client value. Add tags for anything else you want to filter on. Each run then carries those fields, so you can filter by customer, by staging versus production, and by release.",
  steps: [
    { heading: "Set the fields on the client", body: "Pass endUserId, environment, release and tags when you create the client. Every run it records carries them." },
    { heading: "Override per call where needed", body: "Pass the same fields on a single call when one run belongs to a different customer or carries an extra tag." },
    { heading: "Filter in the dashboard", body: "Run the agent in each environment, then filter the runs by customer, environment or release." },
  ],
  code: [
    {
      label: "TypeScript",
      text: `import { UncoilClient } from "@uncoil.dev/sdk";

const uncoil = new UncoilClient({
  environment: "production",
  release: "2026-11-30.1",
  endUserId: "customer_123",
  tags: ["checkout"],
});`,
    },
    {
      label: "Python",
      text: `import uncoil

client = uncoil.UncoilClient(
    environment="production",
    release="2026-11-30.1",
    end_user_id="customer_123",
    tags=["checkout"],
)`,
    },
  ],
  table: {
    caption: "Where each field can be set",
    columns: ["Field", "Client option", "Environment variable", "Per call"],
    rows: [
      ["Customer", "endUserId (Python: end_user_id)", "None", "endUserId (Python: end_user_id)"],
      ["Environment", "environment", "UNCOIL_ENVIRONMENT (Python SDK)", "environment"],
      ["Release", "release", "UNCOIL_RELEASE", "release"],
      ["Tags", "tags", "None", "tags"],
    ],
  },
  points: [
    { heading: "Release can be detected", body: "When no release is set, the SDKs fall back to UNCOIL_RELEASE and then platform commit variables." },
    { heading: "Keep customer ids opaque", body: "Use your own internal customer id rather than an email address or name." },
  ],
  link: { href: "/docs/tags-and-metadata", label: "Read about tags and metadata" },
  related: [
    { href: "/docs/quickstart", label: "Quickstart" },
    { href: "/product/trace-viewer", label: "Trace viewer" },
  ],
};
