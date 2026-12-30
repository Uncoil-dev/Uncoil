import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ConvexHttpClient } from "convex/browser";
import { api } from "convex/_generated/api";
import { ogImageUrl } from "@/lib/seo";
import { NO_TOKENS, costText, outputRepeatsError, parseTime, sentNoTokens, unknownCostStep } from "@/components/dashboard/tracing/format";
import { formatCurrency } from "@/lib/utils";
import { mapInTurns } from "@/lib/map-in-turns";
import { redactForShare } from "@/lib/redaction";
import { findFailure, sharedFailure, type SharedFailure } from "@/lib/shared-failure";
import { isFailed } from "@/lib/trace-diff";
import { AGENT_REPLY, CALLER, spokenLines } from "@/lib/voice-calls/spoken";
import { getSpansForRun } from "@/lib/tinybird";
import { SharedTraceView, type SharedSpan } from "@/components/share/shared-trace-view";

export const dynamic = "force-dynamic";
const MAX_SPANS = 500;

/** One format for every time, because the steps are put in order by comparing them as text. */
const iso = (value: string) => { const time = parseTime(value); return Number.isFinite(time) ? new Date(time).toISOString() : value; };

/** Our SDKs write the amounts into the error when a spend limit stops a run, so a link without cost drops them there. */
function withoutAmounts(text: string) {
  if (!/Uncoil guard stopped the run|cost ceiling[^:.]{0,20} reached/i.test(text)) return text;
  return text.replace(/\$\s?\d(?:[\d.,]*\d)?(?:e[+-]?\d+)?/gi, "[hidden]").replace(/\b\d(?:[\d.,]*\d)?(?:e[+-]?\d+)?(?= tokens\b)/gi, "[hidden]");
}

/**
 * A step's own name is the customer's text, so it is cleaned, and left out of links that hide text unless it is one of ours.
 * Links made before the page showed names get none.
 */
function stepName(name: string | undefined, hideContent: boolean, showNames: boolean) {
  if (!showNames) return "";
  if (hideContent) return name === AGENT_REPLY || name === CALLER ? name : "";
  return redactForShare(name ?? "");
}

async function resolveToken(token: string) {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) return null;
  // No sign-in: the unguessable link is the permission, and revoking it makes this query return null.
  return new ConvexHttpClient(url).query(api.sharedTraces.resolve, { token });
}

// The link preview shows only the run's headline numbers. Never inputs, outputs or user data.
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const shared = await resolveToken(token).catch(() => null);
  const robots = { index: false, follow: false };
  if (!shared) return { title: "Shared run", robots };
  const failed = shared.status === "failed";
  const steps = `${shared.spanCount} step${shared.spanCount === 1 ? "" : "s"}`;
  const cost = shared.totalCostUsd === null ? "" : ` · ${costText(shared.totalCostUsd, shared.unknownCostSteps, formatCurrency)}`;
  const title = `${failed ? "Failed agent run" : "Agent run"} · ${steps}${cost}`;
  const description = `A read-only trace shared from Uncoil${shared.primaryModel ? `, main model ${shared.primaryModel}` : ""}. Open it to see every step, input and output.`;
  const image = ogImageUrl({ title, kicker: failed ? "Shared run · failed" : "Shared run", sub: shared.primaryModel ?? "See every step of this agent run", kind: "page" });
  return {
    title,
    description,
    robots,
    openGraph: { title, description, type: "website", siteName: "Uncoil", images: [{ url: image, width: 1200, height: 630, alt: title }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function SharedTracePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const shared = await resolveToken(token);
  if (!shared) notFound();

  // Links made with "hide inputs and outputs" show timing, cost and structure only; the text never leaves the server.
  const hideContent = shared.hideContent === true;
  // Token counts go with the cost, because the one can be worked out from the other.
  const hideCost = shared.totalCostUsd === null;
  const shown = (text: string | undefined) => {
    if (hideContent) return "";
    const clean = redactForShare(text ?? "");
    return hideCost ? withoutAmounts(clean) : clean;
  };
  let spans: SharedSpan[] = [];
  let failure: SharedFailure | null = null;
  let runName = "";
  let unavailable = false;
  // The steps also carry the mark for runs saved before the run summary counted it.
  let unknownCostSteps = shared.unknownCostSteps ?? 0;
  try {
    const rows = await getSpansForRun(shared.runId, shared.projectId);
    unknownCostSteps = Math.max(unknownCostSteps, rows.filter(unknownCostStep).length);
    const recorded = rows.map((span) => ({ ...span, createdAt: iso(span.createdAt) }));
    const listed = recorded.slice(0, MAX_SPANS);
    // Only what is needed to read the trace. User ids, sessions, metadata, tags and stack traces stay private.
    const cleaned = await mapInTurns(listed, (span) => ({
      spanId: span.spanId,
      parentSpanId: span.parentSpanId || "",
      spanType: span.spanType,
      modelId: span.modelId,
      // A model call can carry a name of its own here. The page shows the model instead, and so does everything made from this.
      toolName: span.modelId ? "" : span.toolName,
      traceName: stepName(span.traceName, hideContent, shared.showNames === true),
      input: shown(span.input),
      output: shown(span.output),
      errorType: shown(span.errorType),
      errorMessage: shown(span.errorMessage),
      timedOut: span.timedOut,
      latencyMs: Number(span.latencyMs) || 0,
      createdAt: span.createdAt,
    }));
    const labelOf = (span: (typeof cleaned)[number] | undefined) => span ? span.modelId || span.toolName || span.traceName || span.spanType : "";
    const found = findFailure(recorded, { isRunning: shared.status === "running", hideContent });
    failure = found && sharedFailure(cleaned, found, { nameOf: (id) => labelOf(cleaned.find((span) => span.spanId === id)), hideContent });
    spans = cleaned.map((span, i) => ({
      spanId: span.spanId,
      parentSpanId: span.parentSpanId,
      spanType: span.spanType,
      failed: isFailed(listed[i]),
      label: labelOf(span),
      spoken: spokenLines({ ...listed[i], input: span.input, output: span.output }),
      input: span.input,
      output: failure && isFailed(listed[i]) && outputRepeatsError(span) ? "" : span.output,
      latencyMs: span.latencyMs,
      cost: hideCost ? "" : costText(listed[i].costUsd, Number(unknownCostStep(listed[i])), formatCurrency) + (sentNoTokens(listed[i]) ? ` (${NO_TOKENS})` : ""),
      inputTokens: hideCost ? 0 : Number(listed[i].inputTokens) || 0,
      outputTokens: hideCost ? 0 : Number(listed[i].outputTokens) || 0,
      errorMessage: span.errorMessage,
      createdAt: span.createdAt,
    }));
    runName = (cleaned.find((span) => !span.parentSpanId) ?? cleaned[0])?.traceName ?? "";
  } catch {
    unavailable = true;
  }

  return (
    <SharedTraceView
      run={{
        // The page of a failed run doesn't show the id, so it doesn't get it.
        runId: failure ? "" : shared.runId,
        status: shared.status,
        spanCount: shared.spanCount,
        totalCost: shared.totalCostUsd === null ? "" : costText(shared.totalCostUsd, unknownCostSteps, formatCurrency),
        startedAt: shared.startedAt,
        finishedAt: shared.finishedAt ?? null,
        primaryModel: shared.primaryModel ?? null,
      }}
      spans={spans}
      failure={failure}
      runName={runName}
      expiresAt={shared.expiresAt ?? null}
      unavailable={unavailable}
    />
  );
}
