import type { Answer } from "../types";

export const sendOpenTelemetryTraces: Answer = {
  slug: "send-opentelemetry-traces-from-an-ai-agent",
  question: "How do I send OpenTelemetry traces from my agent?",
  title: "Sending OpenTelemetry traces from an AI agent",
  answer:
    "Point your existing OpenTelemetry exporter at https://eu.cloud.uncoil.dev/api/otel and send your project API key as a bearer token. Uncoil accepts OTLP over HTTP with a JSON body, so you keep your instrumentation and change only the exporter settings.",
  steps: [
    { heading: "Install the OTLP HTTP exporter", body: "In Python, install opentelemetry-sdk and opentelemetry-exporter-otlp-proto-http." },
    { heading: "Set the endpoint", body: "Use https://eu.cloud.uncoil.dev/api/otel as the traces endpoint." },
    { heading: "Authenticate with your project key", body: "Send the key in an Authorization header as a bearer token, from server-side code only." },
    { heading: "Choose the JSON protocol", body: "Set the protocol to http/json, because Uncoil takes OTLP HTTP JSON." },
  ],
  code: [
    {
      label: "Exporter settings",
      text: `export OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=https://eu.cloud.uncoil.dev/api/otel
export OTEL_EXPORTER_OTLP_HEADERS=Authorization=Bearer%20uncoil_sk_live_...
export OTEL_EXPORTER_OTLP_PROTOCOL=http/json`,
    },
  ],
  points: [
    { heading: "JSON only", body: "Uncoil takes OTLP over HTTP with JSON bodies. Set the exporter protocol to http/json." },
    { heading: "Richer traces", body: "Framework instrumentation can add model, token, retrieval, embedding and tool attributes. Add session and deployment attributes when you want grouping in the dashboard." },
    { heading: "Keep the key on the server", body: "API keys belong in server-side code and can be rotated in the project settings." },
  ],
  link: { href: "/integrations/opentelemetry", label: "OpenTelemetry integration" },
  related: [
    { href: "/docs/integrations", label: "OpenTelemetry and integrations docs" },
    { href: "/docs/api", label: "API reference" },
  ],
};
